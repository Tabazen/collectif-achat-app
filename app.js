// Maquette cliquable : tout tourne dans le navigateur, l'état est gardé dans localStorage.
(function () {
  "use strict";

  // Changer la clé quand les données de démonstration changent : chacun repart des nouveaux exemples.
  const STORE_KEY = "maquette-paniers-marais-v3";
  const ACHETEUR_DEMO = { nom: "Camille D.", tel: "06 00 00 00 99" };
  const MOT_BIO = /\b(bio|biologiques?|agriculture biologique|AB)\b/i;

  // ---------- État ----------

  function etatInitial() {
    const d = JSON.parse(JSON.stringify(window.DEMO_DATA));
    return {
      role: "acheteur",
      phase: "ouverte",          // ouverte | close | annulee
      horsLigne: false,
      enAttenteSync: 0,
      avis: {},            // réponses à l'enquête du mois, par public
      producteurCourant: 2, // Le Verger de la Taute : présent vendredi, avec des paiements sur place à encaisser
      reglages: d.reglages,
      producteurs: d.producteurs,
      produits: d.produits,
      commandes: d.commandes.map(c => ({
        num: c.num, acheteur: c.acheteur, tel: c.tel, tiers: !!c.tiers, saisiePar: c.saisiePar || "",
        lignes: c.lignes.map(([pid, qte]) => ({ pid, qte, prix: d.produits.find(p => p.id === pid).prix })),
        payes: c.payes, remis: c.remis, nonLivres: [], surPlace: c.surPlace || [],
      })),
      // Producteurs présents ce vendredi : eux seuls acceptent le paiement sur place.
      presents: d.producteurs.filter(p => p.paiements.some(m => m.type === "retrait")).map(p => p.id),
      choixPaiement: {},
      panier: {},
      majeur: false,
      emails: [],
      prochainNum: 107,
    };
  }

  // Complète un état enregistré par une version plus ancienne de la maquette.
  function completer(etat) {
    const neuf = etatInitial();
    if (!etat.presents) etat.presents = neuf.presents;
    if (!etat.choixPaiement) etat.choixPaiement = {};
    if (!etat.avis) etat.avis = {};
    etat.commandes.forEach(c => { if (!c.surPlace) c.surPlace = []; });
    return etat;
  }

  function charger() {
    try {
      const brut = localStorage.getItem(STORE_KEY);
      if (brut) return completer(JSON.parse(brut));
    } catch (e) { /* stockage indisponible : on repart de zéro */ }
    return etatInitial();
  }

  let S = charger();

  function sauver() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* sans effet */ }
  }

  // ---------- Outils ----------

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const euros = n => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
  const prod = id => S.producteurs.find(p => p.id === id);
  const produit = id => S.produits.find(p => p.id === id);
  const cat = c => window.DEMO_DATA.categories[c];

  function prochainVendredi() {
    const d = new Date();
    d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
    return d;
  }
  function numeroSemaine(d) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const jour = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - jour);
    const debut = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - debut) / 86400000 + 1) / 7);
  }
  const VENDREDI = prochainVendredi();
  const SEMAINE = numeroSemaine(VENDREDI);
  const dateLongue = d => d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const reference = (num, pid) => `ADM-S${SEMAINE}-${String(num).padStart(4, "0")}-F${String(pid).padStart(2, "0")}`;

  function badge(p) {
    if (p.certifie && certValide(p)) return '<span class="badge ab">Certifié AB</span>';
    return '<span class="badge local">Producteur local</span>';
  }
  function certValide(p) { return p.certifie && p.certFin && new Date(p.certFin) >= new Date(new Date().toDateString()); }
  function joursAvantFin(p) { return Math.round((new Date(p.certFin) - new Date(new Date().toDateString())) / 86400000); }

  function maCommande() { return S.commandes.find(c => c.acheteur === ACHETEUR_DEMO.nom); }

  // Quantité déjà commandée par les autres acheteurs (on exclut la commande en cours de modification).
  function commandeParAutres(pid, exclureNum) {
    return S.commandes.filter(c => c.num !== exclureNum)
      .reduce((s, c) => s + c.lignes.filter(l => l.pid === pid).reduce((a, l) => a + l.qte, 0), 0);
  }
  function restant(pid, exclureNum) { return Math.max(0, produit(pid).stock - commandeParAutres(pid, exclureNum)); }

  function parProducteur(lignes) {
    const groupes = {};
    lignes.forEach(l => {
      const p = produit(l.pid);
      (groupes[p.prod] = groupes[p.prod] || []).push(l);
    });
    return groupes;
  }
  const montant = lignes => lignes.reduce((s, l) => s + l.qte * l.prix, 0);

  function toast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove("show"), 3200);
  }
  // Confirmation en deux clics, car les boîtes confirm() ne s'affichent pas partout.
  function confirmer(el, texte) {
    if (el.dataset.arme) return true;
    const initial = el.textContent;
    el.dataset.arme = "1";
    el.textContent = texte;
    el.classList.add("arme");
    setTimeout(() => { if (el.isConnected) { delete el.dataset.arme; el.textContent = initial; el.classList.remove("arme"); } }, 4000);
    return false;
  }

  function email(dest, sujet) {
    S.emails.unshift({ quand: new Date().toLocaleString("fr-FR"), dest, sujet });
    S.emails = S.emails.slice(0, 40);
  }

  // ---------- Navigation ----------

  const ONGLETS = {
    acheteur: [["#/", "Accueil"], ["#/catalogue", "Catalogue"], ["#/panier", "Panier"], ["#/commande", "Ma commande"], ["#/producteurs", "Producteurs"], ["#/avis", "Mon avis"]],
    producteur: [["#/p/commandes", "Mes commandes"], ["#/p/produits", "Mes produits"], ["#/p/fiche", "Ma fiche"], ["#/p/recap", "Récapitulatif"], ["#/p/avis", "Mon avis"]],
    benevole: [["#/b/retrait", "Retrait du vendredi"], ["#/b/tiers", "Commande pour un tiers"], ["#/b/avis", "Mon avis"]],
    admin: [["#/a/tableau", "Tableau de bord"], ["#/a/analyse", "Analyse du mois"], ["#/a/calendrier", "Calendrier"], ["#/a/producteurs", "Producteurs"], ["#/a/emails", "E-mails envoyés"]],
  };
  const ACCUEIL = { acheteur: "#/", producteur: "#/p/commandes", benevole: "#/b/retrait", admin: "#/a/tableau" };

  function route() { return location.hash || ACCUEIL[S.role]; }

  function rendre() {
    const r = route();
    document.getElementById("role").value = S.role;
    const nbPanier = Object.values(S.panier).reduce((a, b) => a + b, 0);
    document.getElementById("tabs").innerHTML = ONGLETS[S.role].map(([h, t]) =>
      `<a href="${h}" class="${h === r ? "active" : ""}">${t}${h === "#/panier" && nbPanier ? ` (${nbPanier})` : ""}</a>`).join("");

    const R = S.reglages;
    let bandeau = "";
    if (S.horsLigne) bandeau = `<div class="phase offline gutter">Hors ligne (simulation). ${S.enAttenteSync} remise(s) en attente d'envoi.</div>`;
    else if (S.phase === "ouverte") bandeau = `<div class="phase ouverte gutter">Commandes ouvertes jusqu'au ${R.cloture.jour} ${R.cloture.heure}. Retrait ${dateLongue(VENDREDI)}, ${R.retrait.debut}–${R.retrait.fin}.</div>`;
    else if (S.phase === "close") bandeau = `<div class="phase close gutter">Commandes closes. Retrait ${dateLongue(VENDREDI)}, ${R.retrait.debut}–${R.retrait.fin}. Réouverture ${R.ouverture.jour} ${R.ouverture.heure}.</div>`;
    else bandeau = `<div class="phase close gutter">Pas de retrait cette semaine. Réouverture la semaine prochaine.</div>`;
    document.getElementById("phase-banner").innerHTML = bandeau;

    const vue = trouverVue(r);
    document.getElementById("main").innerHTML = vue();
    sauver();
  }

  function trouverVue(r) {
    if (r === "#/legal") return vueLegal;
    const m = r.match(/^#\/producteur\/(\d+)$/);
    if (m) return () => vueFicheProducteur(+m[1]);
    const table = {
      "#/": vueAccueil, "#/catalogue": vueCatalogue, "#/panier": vuePanier, "#/commande": vueCommande, "#/producteurs": vueProducteurs,
      "#/p/commandes": vuePCommandes, "#/p/produits": vuePProduits, "#/p/fiche": vuePFiche, "#/p/recap": vuePRecap,
      "#/b/retrait": vueRetrait, "#/b/tiers": vueTiers,
      "#/a/tableau": vueTableau, "#/a/calendrier": vueCalendrier, "#/a/producteurs": vueAProducteurs, "#/a/emails": vueEmails, "#/a/analyse": vueAnalyse,
      "#/avis": () => vueAvis("acheteurs"), "#/p/avis": () => vueAvis("producteurs"), "#/b/avis": () => vueAvis("benevoles"),
    };
    return table[r] || vueAccueil;
  }

  // ---------- Vues acheteur ----------

  function vueAccueil() {
    const c = maCommande();
    const actifs = S.producteurs.filter(p => p.valide).length;
    return `
      <h1>Bonjour ${esc(ACHETEUR_DEMO.nom.split(" ")[0])}</h1>
      <div class="card stack">
        <h2 style="margin-top:0">Retrait ${dateLongue(VENDREDI)}</h2>
        <p>${esc(window.DEMO_DATA.association.lieu)}, de ${S.reglages.retrait.debut} à ${S.reglages.retrait.fin}.</p>
        ${c ? `<p>Vous avez une commande de <strong>${euros(montant(c.lignes))}</strong> chez ${Object.keys(parProducteur(c.lignes)).length} producteur(s).</p>
               <a class="btn" href="#/commande">Voir ma commande</a>`
            : S.phase === "ouverte" ? `<a class="btn" href="#/catalogue">Commander cette semaine</a>` : `<p class="muted">Les commandes sont closes pour cette semaine.</p>`}
      </div>
      <div class="card">
        <h2 style="margin-top:0">Comment ça marche</h2>
        <ol>
          <li>Vous choisissez vos produits du ${S.reglages.ouverture.jour} au ${S.reglages.cloture.jour} ${S.reglages.cloture.heure}.</li>
          <li>Vous payez <strong>directement chaque producteur</strong>, avec le lien ou le RIB affiché. L'association ne touche jamais l'argent.</li>
          <li>Vous retirez votre commande le vendredi au local.</li>
        </ol>
        <p class="muted">${actifs} producteurs locaux, dans un rayon de 30 km.</p>
      </div>
      ${avisDe("acheteurs").envoye ? "" : `<div class="card row spread">
        <span><strong>Enquête du mois :</strong> 2 minutes pour nous dire ce qui va et ce qui ne va pas.</span>
        <a class="btn secondaire" href="#/avis">Donner mon avis</a></div>`}
      <div class="card">
        <h2 style="margin-top:0">Pas de smartphone ?</h2>
        <p>Un bénévole peut passer votre commande à votre place. Appelez l'association (numéro à compléter).</p>
      </div>`;
  }

  let filtre = { cat: "", prod: "", q: "" };

  function carteProduit(p, opts) {
    const pr = prod(p.prod);
    const c = maCommande();
    const reste = restant(p.id, opts.exclure !== undefined ? opts.exclure : (c && c.num));
    const qte = opts.panier[p.id] || 0;
    const ouvert = opts.forcer || S.phase === "ouverte";
    const epuise = reste === 0;
    return `
      <div class="card product ${epuise && !qte ? "epuise" : ""}">
        <div class="vignette" aria-hidden="true">${cat(p.cat).icone}</div>
        <h3>${esc(p.nom)}</h3>
        <div class="muted">${esc(p.unite)}</div>
        <div><a href="#/producteur/${pr.id}">${esc(pr.nom)}</a> ${badge(pr)}</div>
        ${p.allergenes ? `<div class="muted">Allergènes : ${esc(p.allergenes)}</div>` : ""}
        ${p.alcool ? `<div class="muted">Contient de l'alcool. Vente interdite aux mineurs.</div>` : ""}
        <div class="row spread">
          <span class="prix">${euros(p.prix)}</span>
          ${epuise ? '<span class="badge alerte">Épuisé</span>' : reste <= 3 ? `<span class="badge attente">Plus que ${reste}</span>` : ""}
        </div>
        ${ouvert ? `<div class="qty" aria-label="Quantité">
            <button class="secondaire" data-action="${opts.action}" data-pid="${p.id}" data-delta="-1" ${qte ? "" : "disabled"} aria-label="Retirer un ${esc(p.nom)}">−</button>
            <span aria-live="polite">${qte}</span>
            <button data-action="${opts.action}" data-pid="${p.id}" data-delta="1" ${qte >= reste ? "disabled" : ""} aria-label="Ajouter un ${esc(p.nom)}">+</button>
          </div>` : ""}
      </div>`;
  }

  function produitsVisibles() {
    return S.produits.filter(p => p.actif && prod(p.prod).valide)
      .filter(p => !filtre.cat || p.cat === filtre.cat)
      .filter(p => !filtre.prod || p.prod === +filtre.prod)
      .filter(p => !filtre.q || (p.nom + " " + prod(p.prod).nom).toLowerCase().includes(filtre.q.toLowerCase()));
  }

  function barreFiltres() {
    const cats = window.DEMO_DATA.categories;
    return `<div class="filters">
      <input type="search" placeholder="Rechercher un produit" value="${esc(filtre.q)}" data-filtre="q" aria-label="Rechercher">
      <select data-filtre="cat" aria-label="Catégorie"><option value="">Toutes les catégories</option>
        ${Object.entries(cats).map(([k, v]) => `<option value="${k}" ${filtre.cat === k ? "selected" : ""}>${v.icone} ${v.nom}</option>`).join("")}</select>
      <select data-filtre="prod" aria-label="Producteur"><option value="">Tous les producteurs</option>
        ${S.producteurs.filter(p => p.valide).map(p => `<option value="${p.id}" ${+filtre.prod === p.id ? "selected" : ""}>${esc(p.nom)}</option>`).join("")}</select>
    </div>`;
  }

  function vueCatalogue() {
    const liste = produitsVisibles();
    return `
      <div class="row spread"><h1>Catalogue de la semaine ${SEMAINE}</h1>
        <a class="btn" href="#/panier">Voir le panier</a></div>
      ${S.phase !== "ouverte" ? '<p class="notice">Les commandes sont closes. Le catalogue reste consultable.</p>' : ""}
      ${barreFiltres()}
      <div class="grid">${liste.map(p => carteProduit(p, { panier: S.panier, action: "panier" })).join("") || '<p class="muted">Aucun produit ne correspond.</p>'}</div>
      ${barrePanier()}`;
  }

  // Résumé du panier toujours visible pendant les achats, surtout utile sur téléphone.
  function barrePanier() {
    const lignes = lignesPanier();
    if (!lignes.length) return "";
    const nb = lignes.reduce((s, l) => s + l.qte, 0);
    return `<div class="card row spread barre-bas no-print">
      <span>${nb} article${nb > 1 ? "s" : ""} · <strong>${euros(montant(lignes))}</strong></span>
      <a class="btn" href="#/panier">Voir le panier</a></div>`;
  }

  function lignesPanier() {
    return Object.entries(S.panier).filter(([, q]) => q > 0).map(([pid, qte]) => ({ pid: +pid, qte, prix: produit(+pid).prix }));
  }

  function vuePanier() {
    const lignes = lignesPanier();
    const c = maCommande();
    if (!lignes.length) return `<h1>Panier</h1><div class="card"><p>Votre panier est vide.</p><a class="btn" href="#/catalogue">Aller au catalogue</a></div>`;
    const groupes = parProducteur(lignes);
    const alcool = lignes.some(l => produit(l.pid).alcool);
    return `
      <h1>${c ? "Modifier ma commande" : "Panier"}</h1>
      ${Object.entries(groupes).map(([pid, ls]) => `
        <div class="card">
          <div class="row spread"><h3>${esc(prod(+pid).nom)}</h3><strong>${euros(montant(ls))}</strong></div>
          <table><tbody>${ls.map(l => `<tr><td>${esc(produit(l.pid).nom)} <span class="muted">(${esc(produit(l.pid).unite)})</span></td>
            <td style="width:140px"><div class="qty">
              <button class="secondaire petit" data-action="panier" data-pid="${l.pid}" data-delta="-1" aria-label="Retirer un ${esc(produit(l.pid).nom)}">−</button>
              <span aria-live="polite">${l.qte}</span>
              <button class="petit" data-action="panier" data-pid="${l.pid}" data-delta="1" ${l.qte >= restant(l.pid, c && c.num) ? "disabled" : ""} aria-label="Ajouter un ${esc(produit(l.pid).nom)}">+</button></div></td>
            <td style="width:90px;text-align:right">${euros(l.qte * l.prix)}</td></tr>`).join("")}</tbody></table>
          ${choixPaiementHtml(+pid)}
        </div>`).join("")}
      <div class="card stack">
        <div class="row spread"><span>Total</span><span class="total">${euros(montant(lignes))}</span></div>
        ${resumePaiements(groupes)}
        ${alcool ? `<label class="row"><input type="checkbox" data-action="majeur" ${S.majeur ? "checked" : ""}> Je certifie avoir 18 ans ou plus (produits alcoolisés).</label>` : ""}
        <label class="row"><input type="checkbox" data-action="cgu" ${S.cgu ? "checked" : ""}> J'ai lu les <a href="#/legal">conditions d'utilisation</a>. Je paierai chaque producteur directement.</label>
        <div class="row">
          <button data-action="valider" ${S.phase !== "ouverte" ? "disabled" : ""}>${c ? "Enregistrer les modifications" : "Valider ma commande"}</button>
          <a class="btn secondaire" href="#/catalogue">Continuer mes achats</a>
        </div>
        ${S.erreurPanier ? `<p class="error" role="alert">${esc(S.erreurPanier)}</p>` : ""}
        ${S.phase !== "ouverte" ? '<p class="error">Les commandes sont closes.</p>' : ""}
      </div>`;
  }

  // Répartition du total entre paiements en ligne et paiements sur place, selon les choix de l'acheteur.
  function resumePaiements(groupes) {
    const pids = Object.keys(groupes).map(Number);
    const place = pids.filter(pid => S.presents.includes(pid) && S.choixPaiement[pid] === "place");
    const ligne = pids.filter(pid => !place.includes(pid));
    const somme = liste => liste.reduce((s, pid) => s + montant(groupes[pid]), 0);
    const morceaux = [];
    if (ligne.length) morceaux.push(`<li>${euros(somme(ligne))} en ligne, en ${ligne.length} paiement${ligne.length > 1 ? "s" : ""} (un par producteur)</li>`);
    if (place.length) morceaux.push(`<li>${euros(somme(place))} sur place vendredi (${place.map(pid => esc(prod(pid).nom)).join(", ")})</li>`);
    return `<ul class="muted" style="margin:0">${morceaux.join("")}</ul>`;
  }

  // Choix du mode de paiement, proposé seulement pour un producteur présent le vendredi.
  function choixPaiementHtml(pid) {
    const p = prod(pid);
    if (!S.presents.includes(pid)) {
      return `<p class="muted" style="margin:.5rem 0 0">Paiement en ligne uniquement : ${esc(p.nom)} ne sera pas présent vendredi.</p>`;
    }
    const choix = S.choixPaiement[pid] || "ligne";
    return `<fieldset class="choix-paiement">
      <legend>Comment payer ${esc(p.nom)} ?</legend>
      <label><input type="radio" name="paie-${pid}" data-action="choix-paiement" data-pid="${pid}" value="ligne" ${choix === "ligne" ? "checked" : ""}> En ligne, dès maintenant</label>
      <label><input type="radio" name="paie-${pid}" data-action="choix-paiement" data-pid="${pid}" value="place" ${choix === "place" ? "checked" : ""}> Sur place, vendredi, directement au producteur (espèces, chèque${p.paiements.some(m => m.libelle === "SumUp") ? " ou carte" : ""})</label>
    </fieldset>`;
  }

  function blocsPaiement(c) {
    const groupes = parProducteur(c.lignes);
    return Object.entries(groupes).map(([pidStr, ls]) => {
      const pid = +pidStr, p = prod(pid);
      const paye = c.payes.includes(pid);
      const surPlace = c.surPlace.includes(pid) && !paye;
      const nonLivres = ls.filter(l => c.nonLivres.includes(l.pid));
      const du = montant(ls.filter(l => !c.nonLivres.includes(l.pid)));
      return `
        <div class="card pay-block stack">
          <div class="row spread"><h3>${esc(p.nom)} ${badge(p)}</h3>
            ${paye ? '<span class="badge ok">Payé</span>' : surPlace ? '<span class="badge local">À payer sur place</span>' : '<span class="badge attente">À payer</span>'}</div>
          <ul>${ls.map(l => `<li class="${c.nonLivres.includes(l.pid) ? "strike" : ""}">${l.qte} × ${esc(produit(l.pid).nom)} (${esc(produit(l.pid).unite)}) – ${euros(l.qte * l.prix)}</li>`).join("")}</ul>
          ${nonLivres.length ? `<p class="notice">Produit non livré cette semaine. Règle du producteur : ${esc(p.regleManquant)}</p>` : ""}
          <div class="row spread"><span>Montant à payer au producteur</span><strong>${euros(du)}</strong></div>
          ${surPlace ? `<p class="notice" style="margin:0">Réglez <strong>${euros(du)}</strong> directement au producteur (${esc(p.nom)}), présent au local vendredi de ${S.reglages.retrait.debut} à ${S.reglages.retrait.fin}. Le producteur vous remet votre commande après paiement. Les bénévoles n'encaissent rien.</p>
            <div><button class="secondaire petit" data-action="passer-en-ligne" data-num="${c.num}" data-pid="${pid}">Payer en ligne plutôt</button></div>` : ""}
          ${paye || surPlace ? "" : `<div><span class="muted">Référence à indiquer :</span> <span class="ref">${reference(c.num, pid)}</span></div>
          <div class="row">${p.paiements.map(m => m.type === "lien"
            ? `<button class="secondaire" data-action="lien-demo" data-libelle="${esc(m.libelle)}">Payer avec ${esc(m.libelle)}</button>`
            : m.type === "rib" ? `<span>Virement : <span class="ref">${esc(m.valeur)}</span></span>`
            : `<span class="badge local">${esc(m.libelle)}</span>`).join("")}</div>`}
        </div>`;
    }).join("");
  }

  function vueCommande() {
    const c = maCommande();
    if (!c) return `<h1>Ma commande</h1><div class="card"><p>Aucune commande cette semaine.</p>${S.phase === "ouverte" ? '<a class="btn" href="#/catalogue">Commander</a>' : ""}</div>`;
    return `
      <h1>Ma commande n° ${c.num}</h1>
      ${S.flash ? `<div class="succes" role="status"><strong>${esc(S.flash)}</strong><br>Étape suivante : payez chaque producteur ci-dessous, avec la référence indiquée. Un e-mail récapitulatif vous est envoyé.</div>` : ""}
      <p>Retrait ${dateLongue(VENDREDI)}, ${S.reglages.retrait.debut}–${S.reglages.retrait.fin}, ${esc(window.DEMO_DATA.association.lieu)}.</p>
      <p class="notice">Payez chaque producteur séparément. L'association et les bénévoles ne reçoivent aucun argent.</p>
      ${blocsPaiement(c)}
      ${S.phase === "ouverte" ? `<div class="row no-print">
        <button class="secondaire" data-action="modifier">Modifier</button>
        <button class="danger" data-action="annuler">Annuler ma commande</button></div>` : '<p class="muted">Les commandes sont closes : modification impossible.</p>'}`;
  }

  function vueProducteurs() {
    return `<h1>Les producteurs</h1><div class="grid">${S.producteurs.filter(p => p.valide).map(p => `
      <div class="card stack"><h3><a href="#/producteur/${p.id}">${esc(p.nom)}</a></h3>
        <div>${badge(p)} <span class="muted">${esc(p.commune)}, ${p.km} km</span></div>
        <p>${esc(p.presentation)}</p></div>`).join("")}</div>`;
  }

  function vueFicheProducteur(id) {
    const p = prod(id);
    if (!p) return "<p>Producteur introuvable.</p>";
    const ps = S.produits.filter(x => x.prod === id && x.actif);
    return `
      <a href="#/producteurs">← Tous les producteurs</a>
      <h1>${esc(p.nom)} ${badge(p)}</h1>
      <div class="card stack">
        <p>${esc(p.presentation)}</p>
        ${p.pratiques ? `<p><strong>Pratiques :</strong> ${esc(p.pratiques)}</p>` : ""}
        <p class="muted">${esc(p.commune)}, à ${p.km} km du local.</p>
        <p><strong>Produit manquant :</strong> ${esc(p.regleManquant)}<br><strong>Non payé au retrait :</strong> ${esc(p.regleNonPaye)}</p>
        <p><strong>Moyens de paiement :</strong> ${p.paiements.map(m => esc(m.libelle)).join(", ")}</p>
      </div>
      <div class="grid">${ps.map(x => carteProduit(x, { panier: S.panier, action: "panier" })).join("")}</div>
      ${barrePanier()}`;
  }

  // ---------- Vues producteur ----------

  function selecteurProducteur() {
    return `<label class="row no-print"><span class="muted">Producteur affiché (démo) :</span>
      <select data-action="choisir-producteur">${S.producteurs.map(p => `<option value="${p.id}" ${p.id === S.producteurCourant ? "selected" : ""}>${esc(p.nom)}${S.presents.includes(p.id) ? " (présent vendredi)" : ""}</option>`).join("")}</select></label>`;
  }

  // Sous-commande à payer sur place et pas encore encaissée : seul le producteur peut la remettre.
  function attendEncaissement(c, pid) { return c.surPlace.includes(pid) && !c.payes.includes(pid) && !c.remis.includes(pid); }

  function sousCommandes(pid) {
    return S.commandes.map(c => ({ c, ls: c.lignes.filter(l => produit(l.pid).prod === pid) })).filter(x => x.ls.length);
  }

  function vuePCommandes() {
    const pid = S.producteurCourant, p = prod(pid);
    const sc = sousCommandes(pid);
    const totaux = {};
    sc.forEach(({ ls }) => ls.forEach(l => { totaux[l.pid] = (totaux[l.pid] || 0) + l.qte; }));
    const present = S.presents.includes(pid);
    const aEncaisser = sc.filter(({ c }) => c.surPlace.includes(pid) && !c.payes.includes(pid));
    const totalSurPlace = aEncaisser.reduce((s, { c, ls }) => s + montant(ls.filter(l => !c.nonLivres.includes(l.pid))), 0);
    return `
      ${selecteurProducteur()}
      <h1>Commandes de la semaine ${SEMAINE}</h1>
      ${!p.valide ? '<p class="error">Votre compte attend la validation d\'un administrateur. Votre fiche n\'est pas encore publique.</p>' : ""}
      <div class="card stack">
        <h2 style="margin-top:0">Vendredi ${dateLongue(VENDREDI).replace(/^vendredi /, "")}</h2>
        <label class="row"><input type="checkbox" data-action="presence" ${present ? "checked" : ""}>
          Je serai présent au local et j'accepte le paiement sur place</label>
        ${present ? `<p class="muted" style="margin:0">Les acheteurs peuvent choisir de vous payer sur place. Vous encaissez vous-même et remettez la commande après paiement : les bénévoles ne touchent pas à l'argent.</p>`
          : `<p class="muted" style="margin:0">Vos acheteurs paient uniquement en ligne cette semaine.</p>`}
        ${aEncaisser.length ? `<div class="notice"><strong>À encaisser sur place : ${euros(totalSurPlace)}</strong> (${aEncaisser.length} commande${aEncaisser.length > 1 ? "s" : ""})
          <ul style="margin:.4rem 0 0">${aEncaisser.map(({ c, ls }) => `<li>${esc(c.acheteur)} : ${euros(montant(ls.filter(l => !c.nonLivres.includes(l.pid))))}</li>`).join("")}</ul></div>` : ""}
      </div>
      <div class="card"><h2 style="margin-top:0">À préparer pour vendredi</h2>
        ${Object.keys(totaux).length ? `<table><thead><tr><th>Produit</th><th>Quantité</th></tr></thead><tbody>
          ${Object.entries(totaux).map(([id, q]) => `<tr><td>${esc(produit(+id).nom)} (${esc(produit(+id).unite)})</td><td><strong>${q}</strong></td></tr>`).join("")}</tbody></table>`
          : '<p class="muted">Aucune commande pour l\'instant.</p>'}
        <p class="row no-print" style="margin-top:.75rem"><button class="secondaire" data-action="imprimer">Imprimer le bon de commande</button></p>
      </div>
      <h2>Par acheteur</h2>
      ${sc.map(({ c, ls }) => {
        const paye = c.payes.includes(pid);
        const surPlace = c.surPlace.includes(pid);
        return `<div class="card stack">
          <div class="row spread"><h3>${esc(c.acheteur)} ${c.tiers ? '<span class="badge local">Saisie par un bénévole</span>' : ""}
            ${surPlace ? '<span class="badge local">Paiement sur place</span>' : '<span class="badge ab">Paiement en ligne</span>'}</h3>
            <span class="ref">${reference(c.num, pid)}</span></div>
          <div class="muted">${c.tel ? esc(c.tel) : "Pas de téléphone"}</div>
          <ul>${ls.map(l => `<li class="${c.nonLivres.includes(l.pid) ? "strike" : ""}">${l.qte} × ${esc(produit(l.pid).nom)} – ${euros(l.qte * l.prix)}
            ${c.nonLivres.includes(l.pid)
              ? ` <span class="badge alerte">Non livré</span> <button class="linklike no-print" data-action="annuler-non-livre" data-num="${c.num}" data-pid="${l.pid}">Annuler le signalement</button>`
              : ` <button class="linklike no-print" data-action="non-livre" data-num="${c.num}" data-pid="${l.pid}">Signaler non livré</button>`}</li>`).join("")}</ul>
          <div class="row spread"><strong>${euros(montant(ls.filter(l => !c.nonLivres.includes(l.pid))))}</strong>
            <label class="row"><input type="checkbox" data-action="paye" data-num="${c.num}" ${paye ? "checked" : ""}> ${surPlace ? "Encaissé sur place" : "Payé"}</label></div>
        </div>`;
      }).join("")}`;
  }

  function vuePProduits() {
    const pid = S.producteurCourant, p = prod(pid);
    const ps = S.produits.filter(x => x.prod === pid);
    return `
      ${selecteurProducteur()}
      <h1>Mes produits</h1>
      ${!certValide(p) ? '<p class="notice">Vous n\'avez pas de certificat AB valide : les mots « bio », « biologique » et « AB » sont refusés dans vos noms de produits.</p>' : ""}
      <div class="table-wrap"><table>
        <thead><tr><th>Actif</th><th>Nom</th><th>Unité</th><th>Prix (€)</th><th>Stock / semaine</th><th>Commandé</th><th></th></tr></thead>
        <tbody>${ps.map(x => `<tr data-row="${x.id}">
          <td><input type="checkbox" data-champ="actif" ${x.actif ? "checked" : ""} aria-label="Actif : ${esc(x.nom)}"></td>
          <td><input type="text" data-champ="nom" value="${esc(x.nom)}" aria-label="Nom"></td>
          <td><input type="text" data-champ="unite" value="${esc(x.unite)}" aria-label="Unité : ${esc(x.nom)}"></td>
          <td><input type="number" step="0.1" min="0" data-champ="prix" value="${x.prix}" aria-label="Prix : ${esc(x.nom)}"></td>
          <td><input type="number" step="1" min="0" data-champ="stock" value="${x.stock}" aria-label="Stock : ${esc(x.nom)}"></td>
          <td>${commandeParAutres(x.id)}</td>
          <td><button class="petit secondaire" data-action="enregistrer-produit" data-pid="${x.id}">Enregistré</button></td>
        </tr>
        ${S.erreurProduit && S.erreurProduit.pid === x.id ? `<tr><td colspan="7"><p class="error" role="alert" style="margin:0">${esc(S.erreurProduit.msg)}</p></td></tr>` : ""}`).join("")}</tbody></table></div>
      <p class="muted">Une ligne modifiée est surlignée tant qu'elle n'est pas enregistrée.</p>
      <div class="card stack" style="margin-top:1rem">
        <h2 style="margin-top:0">Ajouter un produit</h2>
        <div class="row">
          <label class="field">Nom<input type="text" id="np-nom"></label>
          <label class="field">Unité ou lot<input type="text" id="np-unite" placeholder="ex. sac de 2 kg"></label>
          <label class="field">Prix fixe (€)<input type="number" id="np-prix" step="0.1" min="0"></label>
          <label class="field">Stock / semaine<input type="number" id="np-stock" step="1" min="0" value="10"></label>
          <label class="field">Catégorie<select id="np-cat">${Object.entries(window.DEMO_DATA.categories).map(([k, v]) => `<option value="${k}">${v.nom}</option>`).join("")}</select></label>
        </div>
        <label class="row"><input type="checkbox" id="np-alcool"> Contient de l'alcool</label>
        <p class="muted">Prix fixe par unité ou par lot : pas de vente au poids réel. La photo sera celle de la catégorie si vous n'en fournissez pas.</p>
        <div><button data-action="ajouter-produit">Ajouter</button></div>
      </div>
      <p class="muted">Astuce démo : essayez d'écrire « bio » dans un nom de produit d'un producteur non certifié.</p>`;
  }

  function vuePFiche() {
    const p = prod(S.producteurCourant);
    return `
      ${selecteurProducteur()}
      <h1>Ma fiche</h1>
      <div class="card stack">
        <div>${badge(p)} ${p.valide ? '<span class="badge ok">Fiche publiée</span>' : '<span class="badge attente">En attente de validation</span>'}</div>
        <p><strong>${esc(p.nom)}</strong>, ${esc(p.commune)} (${p.km} km)</p>
        <p>${esc(p.presentation)}</p>
        ${p.pratiques ? `<p><strong>Pratiques :</strong> ${esc(p.pratiques)}</p>` : ""}
        <h2>Certificat AB</h2>
        ${p.certifie ? `<p>Valable jusqu'au ${new Date(p.certFin).toLocaleDateString("fr-FR")}${certValide(p) && joursAvantFin(p) <= 30 ? ` <span class="badge alerte">Expire dans ${joursAvantFin(p)} jours</span>` : ""}${!certValide(p) ? ' <span class="badge alerte">Expiré</span>' : ""}</p>`
          : `<p class="muted">Aucun certificat déposé. Vos produits sont affichés avec le badge « Producteur local ».</p>`}
        <p><button class="secondaire" data-action="demo">Déposer un certificat (PDF ou photo)</button></p>
        <h2>Moyens de paiement</h2>
        <ul>${p.paiements.map(m => `<li>${esc(m.libelle)} : <span class="ref">${esc(m.valeur)}</span></li>`).join("")}</ul>
        <h2>Mes règles</h2>
        <p><strong>Produit manquant :</strong> ${esc(p.regleManquant)}</p>
        <p><strong>Non payé au retrait :</strong> ${esc(p.regleNonPaye)}</p>
        <p><button class="secondaire" data-action="demo">Modifier ma fiche</button></p>
      </div>`;
  }

  function vuePRecap() {
    const pid = S.producteurCourant;
    const sc = sousCommandes(pid);
    const total = sc.reduce((s, x) => s + montant(x.ls.filter(l => !x.c.nonLivres.includes(l.pid))), 0);
    const payes = sc.filter(x => x.c.payes.includes(pid)).length;
    return `
      ${selecteurProducteur()}
      <h1>Récapitulatif</h1>
      <div class="grid">
        <div class="card"><div class="muted">Commandes cette semaine</div><div class="total">${sc.length}</div></div>
        <div class="card"><div class="muted">Montant de la semaine</div><div class="total">${euros(total)}</div></div>
        <div class="card"><div class="muted">Sous-commandes payées</div><div class="total">${payes} / ${sc.length}</div></div>
      </div>
      <div class="card stack">
        <p>Le bilan mensuel (commandes, quantités par produit, montants, état des paiements) sert à établir vos factures. L'app n'en émet pas.</p>
        <div class="row"><button class="secondaire" data-action="demo">Télécharger le bilan du mois (tableur)</button>
          <button class="secondaire" data-action="demo">Télécharger le bilan du mois (PDF)</button></div>
      </div>
      ${blocMoisProducteur(pid)}`;
  }

  // Ce que le producteur voit de l'analyse mensuelle : ses ventes et les avis sur ses produits, jamais ceux des autres.
  function blocMoisProducteur(pid) {
    const ventes = window.DEMO_DATA.analyse.ventesParProducteur[pid];
    const avis = window.DEMO_DATA.analyse.avisProduits[pid];
    const mois = window.DEMO_DATA.analyse.mois;
    return `<h2>Votre bilan : ${esc(mois)} (exemple)</h2>
      <div class="grid">
        <div class="card"><div class="muted">Vos ventes du mois</div><div class="total">${ventes ? euros(ventes) : "–"}</div></div>
        <div class="card"><div class="muted">Note moyenne des acheteurs</div><div class="total">${avis ? avis.note.toLocaleString("fr-FR", { minimumFractionDigits: 1 }) + " / 5" : "–"}</div>
          <small>${avis ? `${avis.n} avis` : "Pas encore d'avis"}</small></div>
      </div>
      ${avis && avis.commentaires.length ? `<div class="card stack"><h3>Ce que disent les acheteurs</h3>
        <ul>${avis.commentaires.map(c => `<li>« ${esc(c)} »</li>`).join("")}</ul>
        <small>Avis anonymes, issus de l'enquête mensuelle.</small></div>` : ""}`;
  }

  // ---------- Vues bénévole ----------

  let rechercheRetrait = "", vueParProducteur = false;

  function vueRetrait() {
    const cmds = S.commandes.slice().sort((a, b) => a.acheteur.localeCompare(b.acheteur, "fr"))
      .filter(c => !rechercheRetrait || c.acheteur.toLowerCase().includes(rechercheRetrait.toLowerCase()));
    const nbSous = S.commandes.reduce((s, c) => s + Object.keys(parProducteur(c.lignes)).length, 0);
    const nbRemis = S.commandes.reduce((s, c) => s + c.remis.length, 0);
    const entete = `
      <div class="row spread"><h1>Retrait du ${dateLongue(VENDREDI)}</h1>
        <div class="row no-print">
          <button class="secondaire" data-action="imprimer">Imprimer (PDF)</button>
          <button class="${S.horsLigne ? "" : "secondaire"}" data-action="hors-ligne">${S.horsLigne ? "Revenir en ligne" : "Simuler hors ligne"}</button>
        </div></div>
      <p class="notice">Rappel : les bénévoles ne manipulent jamais d'argent. Un acheteur qui n'a pas payé règle directement le producteur, selon sa règle.</p>
      <p><strong>${nbRemis}</strong> remise(s) sur <strong>${nbSous}</strong> · ${S.commandes.length} acheteurs</p>
      <div class="row no-print" style="margin-bottom:1rem">
        <input type="search" placeholder="Chercher un nom" value="${esc(rechercheRetrait)}" data-action="recherche-retrait" aria-label="Chercher un nom">
        <label class="row"><input type="checkbox" data-action="vue-producteur" ${vueParProducteur ? "checked" : ""}> Vue par producteur</label>
      </div>`;
    if (vueParProducteur) {
      return entete + S.producteurs.map(p => {
        const sc = sousCommandes(p.id);
        if (!sc.length) return "";
        return `<div class="card"><h3>${esc(p.nom)}</h3><ul>${sc.map(({ c, ls }) => `<li>${esc(c.acheteur)} : ${ls.map(l => `${l.qte} × ${esc(produit(l.pid).nom)}`).join(", ")} ${c.remis.includes(p.id) ? '<span class="badge ok">Remis</span>' : ""}</li>`).join("")}</ul></div>`;
      }).join("");
    }
    return entete + cmds.map(c => {
      const g = parProducteur(c.lignes);
      const toutFait = Object.keys(g).every(pid => c.remis.includes(+pid));
      const enAttente = Object.keys(g).map(Number).filter(pid => attendEncaissement(c, pid));
      const remettables = Object.keys(g).map(Number).filter(pid => !c.remis.includes(pid) && !enAttente.includes(pid));
      return `<div class="card stack">
        <div class="row spread"><h3>${esc(c.acheteur)} ${c.tiers ? '<span class="badge local">Sans compte</span>' : ""}</h3>
          <span class="row"><span class="muted">n° ${c.num}</span>
          ${toutFait ? '<span class="badge ok">Tout remis</span>' : remettables.length ? `<button class="petit no-print" data-action="tout-remis" data-num="${c.num}">${enAttente.length ? "Remettre le reste" : "Tout remettre"}</button>` : ""}</span></div>
        ${Object.entries(g).map(([pidStr, ls]) => {
          const pid = +pidStr, fait = c.remis.includes(pid), attente = enAttente.includes(pid);
          const du = montant(ls.filter(l => !c.nonLivres.includes(l.pid)));
          return `<label class="pickup card ${fait ? "done" : ""}" style="margin:0">
            <input type="checkbox" data-action="remis" data-num="${c.num}" data-pid="${pid}" ${fait ? "checked" : ""} ${attente ? "disabled" : ""}>
            <span><strong>${esc(prod(pid).nom)}</strong> ${c.payes.includes(pid) ? '<span class="badge ok">Payé</span>'
              : attente ? `<span class="badge local">Paiement sur place : ${euros(du)}</span><br><span class="muted">Envoyer l'acheteur au stand du producteur (${esc(prod(pid).nom)}) : il encaisse et remet la commande lui-même.</span>`
              : `<span class="badge attente">Non payé : ${esc(prod(pid).regleNonPaye)}</span>`}<br>
              ${ls.filter(l => !c.nonLivres.includes(l.pid)).map(l => `${l.qte} × ${esc(produit(l.pid).nom)}`).join(", ") || '<span class="muted">Rien à remettre</span>'}</span>
          </label>`;
        }).join("")}
      </div>`;
    }).join("");
  }

  let tiers = { nom: "", tel: "", commune: "", panier: {} };

  function vueTiers() {
    const lignes = Object.entries(tiers.panier).filter(([, q]) => q > 0).map(([pid, qte]) => ({ pid: +pid, qte, prix: produit(+pid).prix }));
    return `
      <h1>Commande pour un adhérent sans smartphone</h1>
      <div class="card stack">
        <div class="row">
          <label class="field">Nom<input type="text" data-tiers="nom" value="${esc(tiers.nom)}"></label>
          <label class="field">Téléphone<input type="text" data-tiers="tel" value="${esc(tiers.tel)}"></label>
          <label class="field">Commune<input type="text" data-tiers="commune" value="${esc(tiers.commune)}"></label>
        </div>
        <p class="muted">La commande sera marquée « saisie par un bénévole ». L'adhérent paiera chaque producteur directement (au retrait ou par virement).</p>
      </div>
      ${S.phase !== "ouverte" ? '<p class="error">Les commandes sont closes.</p>' : ""}
      ${barreFiltres()}
      <div class="grid">${produitsVisibles().map(p => carteProduit(p, { panier: tiers.panier, action: "tiers-panier", exclure: -1 })).join("")}</div>
      <div class="card row spread barre-bas">
        <span>${lignes.length} produit(s) · <strong>${euros(montant(lignes))}</strong></span>
        <button data-action="valider-tiers" ${lignes.length && S.phase === "ouverte" ? "" : "disabled"}>Enregistrer la commande</button>
      </div>`;
  }

  // ---------- Vues administrateur ----------

  function vueTableau() {
    const ruptures = S.produits.filter(p => p.actif && restant(p.id, -1) === 0);
    const certs = S.producteurs.filter(p => p.certifie && joursAvantFin(p) <= 30);
    const attente = S.producteurs.filter(p => !p.valide);
    const total = S.commandes.reduce((s, c) => s + montant(c.lignes), 0);
    return `
      <h1>Tableau de bord, semaine ${SEMAINE}</h1>
      <div class="grid">
        <div class="card"><div class="muted">Commandes</div><div class="total">${S.commandes.length}</div></div>
        <div class="card"><div class="muted">Volume total (pour information)</div><div class="total">${euros(total)}</div><small>Payé directement aux producteurs, jamais à l'association.</small></div>
        <div class="card"><div class="muted">Producteurs actifs</div><div class="total">${S.producteurs.filter(p => p.valide).length}</div></div>
        <div class="card"><div class="muted">État</div><div class="total">${{ ouverte: "Ouvert", close: "Clos", annulee: "Annulé" }[S.phase]}</div></div>
        <div class="card"><div class="muted">Paiements sur place prévus</div><div class="total">${S.commandes.reduce((n, c) => n + c.surPlace.filter(pid => !c.payes.includes(pid)).length, 0)}</div>
          <small>${S.presents.length} producteur(s) présent(s) vendredi : ${S.presents.map(pid => esc(prod(pid).nom)).join(", ") || "aucun"}</small></div>
      </div>
      <h2>À surveiller</h2>
      <div class="card stack">
        ${attente.map(p => `<p><span class="badge attente">À valider</span> ${esc(p.nom)} attend la validation de son compte. <a href="#/a/producteurs">Valider</a></p>`).join("")}
        ${certs.map(p => `<p><span class="badge alerte">Certificat</span> ${esc(p.nom)} : certificat AB ${joursAvantFin(p) < 0 ? "expiré" : `à renouveler dans ${joursAvantFin(p)} jours`}.</p>`).join("")}
        ${ruptures.map(p => `<p><span class="badge alerte">Épuisé</span> ${esc(p.nom)} (${esc(prod(p.prod).nom)})</p>`).join("")}
        ${!attente.length && !certs.length && !ruptures.length ? '<p class="muted">Rien à signaler.</p>' : ""}
      </div>
      <div class="row no-print"><button class="secondaire" data-action="demo">Exporter les commandes (tableur)</button></div>`;
  }

  function vueCalendrier() {
    const R = S.reglages;
    const jours = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
    const ligne = (cle, libelle) => `<tr><td>${libelle}</td>
      <td><select data-reglage="${cle}.jour">${jours.map(j => `<option ${R[cle].jour === j ? "selected" : ""}>${j}</option>`).join("")}</select></td>
      <td><input type="time" data-reglage="${cle}.heure" value="${R[cle].heure}"></td></tr>`;
    return `
      <h1>Calendrier de la semaine</h1>
      <div class="table-wrap"><table>
        <thead><tr><th>Étape</th><th>Jour</th><th>Heure</th></tr></thead>
        <tbody>
          ${ligne("ouverture", "Ouverture des commandes")}
          ${ligne("rappelCloture", "Rappel avant clôture (e-mail)")}
          ${ligne("cloture", "Clôture des commandes")}
          ${ligne("rappelRetrait", "Rappel de retrait (e-mail)")}
          <tr><td>Retrait</td><td>${R.retrait.jour}</td>
            <td><input type="time" data-reglage="retrait.debut" value="${R.retrait.debut}"> à <input type="time" data-reglage="retrait.fin" value="${R.retrait.fin}"></td></tr>
        </tbody></table></div>
      <h2>Simuler l'état de la semaine (démo)</h2>
      <div class="card row">
        <button class="${S.phase === "ouverte" ? "" : "secondaire"}" data-action="phase" data-phase="ouverte">Commandes ouvertes</button>
        <button class="${S.phase === "close" ? "" : "secondaire"}" data-action="phase" data-phase="close">Clôturer maintenant</button>
        <button class="${S.phase === "annulee" ? "" : "secondaire"}" data-action="phase" data-phase="annulee">Annuler cette semaine</button>
      </div>
      <p class="muted">À la clôture, chaque producteur reçoit son bon de commande par e-mail (voir « E-mails envoyés »).</p>`;
  }

  function vueAProducteurs() {
    return `
      <h1>Producteurs</h1>
      <div class="table-wrap"><table>
        <thead><tr><th>Producteur</th><th>Commune</th><th>Badge</th><th>Certificat AB</th><th>Compte</th></tr></thead>
        <tbody>${S.producteurs.map(p => `<tr>
          <td>${esc(p.nom)}</td><td>${esc(p.commune)} (${p.km} km)</td><td>${badge(p)}</td>
          <td>${p.certifie ? `${new Date(p.certFin).toLocaleDateString("fr-FR")} ${joursAvantFin(p) <= 30 ? `<span class="badge alerte">${joursAvantFin(p) < 0 ? "Expiré" : joursAvantFin(p) + " j"}</span>` : ""}` : '<span class="muted">Aucun</span>'}</td>
          <td>${p.valide ? '<span class="badge ok">Validé</span>' : `<button class="petit" data-action="valider-producteur" data-pid="${p.id}">Valider</button>`}</td>
        </tr>`).join("")}</tbody></table></div>
      <p class="muted">Le badge « Certifié AB » n'apparaît qu'avec un certificat en cours de validité, vérifié par un administrateur.</p>`;
  }

  function vueEmails() {
    return `
      <h1>E-mails envoyés (simulation)</h1>
      <p class="muted">Dans la maquette, aucun e-mail ne part. Cette liste montre ce que l'app enverrait.</p>
      ${S.emails.length ? `<div class="table-wrap"><table><thead><tr><th>Quand</th><th>À</th><th>Sujet</th></tr></thead>
        <tbody>${S.emails.map(e => `<tr><td>${esc(e.quand)}</td><td>${esc(e.dest)}</td><td>${esc(e.sujet)}</td></tr>`).join("")}</tbody></table></div>`
        : '<div class="card"><p>Aucun e-mail pour l\'instant. Passez une commande ou clôturez la semaine.</p></div>'}`;
  }

  function vueLegal() {
    return `
      <h1>Mentions légales, CGU et confidentialité</h1>
      <div class="card stack">
        <p class="notice">Textes provisoires de la maquette, à faire relire. Ce ne sont pas des avis juridiques.</p>
        <h2>Éditeur</h2><p>Association ADAME des marais, loi 1901, Marchésieux (50190). Adresse, numéro RNA et responsable de publication à compléter. Hébergeur à compléter.</p>
        <h2>Rôle de l'association</h2><p>L'association met en relation des acheteurs et des producteurs locaux et prête un lieu de retrait. Elle ne vend aucun produit et n'encaisse aucune somme. Chaque producteur est seul vendeur de ses produits, responsable de leur qualité, de leur étiquetage, des informations affichées et de leur prix.</p>
        <h2>Bio</h2><p>Seuls les produits portant le badge « Certifié AB » sont issus de l'agriculture biologique certifiée. Les autres producteurs décrivent librement leurs pratiques.</p>
        <h2>Alcool</h2><p>La vente d'alcool aux mineurs est interdite. L'abus d'alcool est dangereux pour la santé, à consommer avec modération.</p>
        <h2>Données personnelles</h2><p>Responsable de traitement : l'association. Données : nom, e-mail, téléphone facultatif, commune, commandes. Un producteur ne voit que les acheteurs de ses propres commandes. Conservation : 3 ans après la dernière commande. Vous pouvez consulter, exporter et supprimer vos données depuis votre compte. Hébergement dans l'Union européenne. Seuls des cookies techniques sont utilisés.</p>
      </div>`;
  }

  // ---------- Enquête mensuelle ----------

  const A = window.DEMO_DATA.analyse;
  const QUESTIONNAIRES = {
    acheteurs: [
      { id: "produits", type: "note", libelle: "La qualité et la fraîcheur des produits" },
      { id: "parProducteur", type: "notesProducteurs", libelle: "Votre note pour chaque producteur chez qui vous avez acheté ce mois-ci" },
      { id: "organisation", type: "note", libelle: "L'organisation des commandes et du retrait (horaires, attente, accueil)" },
      { id: "plateforme", type: "note", libelle: "La facilité d'utilisation de l'app" },
      { id: "local", type: "note", libelle: "Le local (accès, stationnement, propreté)" },
      { id: "recommandation", type: "dix", libelle: "Recommanderiez-vous le collectif à un proche ? (0 : pas du tout, 10 : certainement)" },
      { id: "souhait", type: "texte", libelle: "Un produit que vous aimeriez trouver ?" },
      { id: "remarque", type: "texte", libelle: "Une remarque, une idée ?" },
    ],
    producteurs: [
      { id: "plateforme", type: "note", libelle: "L'app (catalogue, commandes, récapitulatifs)" },
      { id: "organisation", type: "note", libelle: "L'organisation (calendrier, dépôt du vendredi, communication)" },
      { id: "paiements", type: "note", libelle: "Les paiements (rapidité, pointage, paiement sur place)" },
      { id: "local", type: "note", libelle: "Le local (accès, froid, place pour votre stand)" },
      { id: "ventes", type: "choix", libelle: "Vos ventes ce mois-ci par rapport à vos attentes", choix: [["inferieures", "Inférieures"], ["conformes", "Conformes"], ["superieures", "Supérieures"]] },
      { id: "heures", type: "choix", libelle: "Temps passé pour le collectif ce mois-ci", choix: [["1", "Moins de 2 h"], ["3", "2 à 5 h"], ["6", "Plus de 5 h"]] },
      { id: "remarque", type: "texte", libelle: "Une remarque, une idée ?" },
    ],
    benevoles: [
      { id: "organisation", type: "note", libelle: "L'organisation des vendredis (consignes, répartition des tâches)" },
      { id: "plateforme", type: "note", libelle: "L'app (liste de retrait, saisie pour un tiers)" },
      { id: "local", type: "note", libelle: "Le local (installation, rangement, froid)" },
      { id: "charge", type: "choix", libelle: "Votre charge de bénévole", choix: [["legere", "Légère"], ["adaptee", "Adaptée"], ["lourde", "Trop lourde"]] },
      { id: "ambiance", type: "note", libelle: "L'ambiance et la relation avec les producteurs et les acheteurs" },
      { id: "vendredis", type: "choix", libelle: "Combien de vendredis pouvez-vous assurer le mois prochain ?", choix: [["0", "0"], ["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]] },
      { id: "remarque", type: "texte", libelle: "Une remarque, une idée ?" },
    ],
  };
  const PUBLICS = { acheteurs: "Acheteurs", producteurs: "Producteurs", benevoles: "Bénévoles" };
  const AXES = { produits: "Produits", organisation: "Organisation", plateforme: "App", local: "Local", paiements: "Paiements", ambiance: "Ambiance" };
  const NIVEAUX = ["Très insatisfait", "Insatisfait", "Moyen", "Satisfait", "Très satisfait"];

  function avisDe(pub) { return S.avis[pub] || (S.avis[pub] = { reponses: {}, envoye: false }); }

  function champNote(pub, q, valeur, max) {
    const nom = `q-${pub}-${q}`;
    const options = max === 10
      ? Array.from({ length: 11 }, (_, i) => [String(i), String(i)])
      : [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5", "5"], ["0", "Sans avis"]];
    return `<div class="echelle" role="radiogroup">
      ${options.map(([v, t]) => `<label class="pastille ${valeur === v ? "choisie" : ""}" ${max === 5 && v !== "0" ? `title="${NIVEAUX[+v - 1]}"` : ""}>
        <input type="radio" name="${nom}" value="${v}" data-avis="${pub}" data-q="${q}" ${valeur === v ? "checked" : ""}>${t}</label>`).join("")}
    </div>
    ${max === 5 ? '<div class="echelle-legende muted"><span>1 : très insatisfait</span><span>5 : très satisfait</span></div>' : ""}`;
  }

  function champQuestion(pub, q, rep) {
    if (q.type === "note") return champNote(pub, q.id, rep[q.id], 5);
    if (q.type === "dix") return champNote(pub, q.id, rep[q.id], 10);
    if (q.type === "texte") return `<textarea rows="2" data-avis="${pub}" data-q="${q.id}" aria-label="${esc(q.libelle)}">${esc(rep[q.id] || "")}</textarea>`;
    if (q.type === "choix") return `<div class="echelle" role="radiogroup">${q.choix.map(([v, t]) => `<label class="pastille large ${rep[q.id] === v ? "choisie" : ""}">
      <input type="radio" name="q-${pub}-${q.id}" value="${v}" data-avis="${pub}" data-q="${q.id}" ${rep[q.id] === v ? "checked" : ""}>${t}</label>`).join("")}</div>`;
    if (q.type === "notesProducteurs") {
      // Dans l'app réelle : les producteurs des commandes du mois de l'acheteur.
      const c = maCommande();
      const pids = c ? Object.keys(parProducteur(c.lignes)).map(Number) : [1, 2, 8];
      return pids.map(pid => `<div class="sous-question"><strong>${esc(prod(pid).nom)}</strong>${champNote(pub, "prod-" + pid, rep["prod-" + pid], 5)}</div>`).join("");
    }
    return "";
  }

  function vueAvis(pub) {
    const a = avisDe(pub);
    const qs = QUESTIONNAIRES[pub];
    const entete = `${pub === "producteurs" ? selecteurProducteur() : ""}
      <h1>Enquête du mois</h1>
      <p class="muted">Ouverte jusqu'au mercredi ${S.reglages.cloture.heure}. Environ 2 minutes. Réponse facultative.
      ${pub === "acheteurs" ? "Les producteurs voient les notes sur leurs produits sans votre nom." : "Vos réponses ne sont vues que par le bureau de l'association."}</p>`;
    if (a.envoye) {
      const faites = A.actions.filter(x => x.statut !== "À faire");
      return `${entete}
        <div class="succes" role="status"><strong>Merci, votre avis est enregistré.</strong><br>Les résultats sont examinés par le bureau la semaine prochaine.</div>
        <div class="card stack"><h2 style="margin-top:0">Vous nous avez dit, nous avons fait</h2>
          <ul>${faites.map(x => `<li><strong>${esc(x.statut)} :</strong> ${esc(x.quoi)}</li>`).join("")}</ul></div>
        <button class="secondaire" data-action="modifier-avis" data-public="${pub}">Modifier mes réponses</button>`;
    }
    return `${entete}
      ${qs.map((q, i) => `<div class="card stack question">
        <h2 class="q-titre">${i + 1}. ${esc(q.libelle)}</h2>
        ${champQuestion(pub, q, a.reponses)}
      </div>`).join("")}
      <div class="card row spread barre-bas">
        <span class="muted">${Object.keys(a.reponses).length} réponse(s) donnée(s)</span>
        <button data-action="envoyer-avis" data-public="${pub}">Envoyer mon avis</button>
      </div>`;
  }

  // Barres horizontales simples ; la valeur est toujours écrite en clair à côté.
  function barres(items, max, format) {
    return `<div class="barres">${items.map(it => `<div class="barre-ligne">
      <span class="barre-libelle">${esc(it.libelle)}</span>
      <span class="barre-piste"><span class="barre ${it.alerte ? "alerte" : ""}" style="width:${Math.max(2, Math.round(100 * it.valeur / max))}%"></span></span>
      <span class="barre-valeur">${format(it.valeur)}${it.alerte ? ' <span class="badge alerte">Action</span>' : ""}</span>
    </div>`).join("")}</div>`;
  }

  const SEUIL = 3.5;
  const note = v => v.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " / 5";
  const pct = (a, b) => Math.round(100 * a / b);

  function blocEnquete(pub) {
    const e = A.enquete[pub];
    const taux = pct(e.reponses, e.cibles);
    const extra = pub === "acheteurs"
      ? `<p><strong>Recommandation :</strong> ${e.recommandation.toLocaleString("fr-FR")} / 10 · <strong>Produits souhaités :</strong> ${e.souhaits.map(esc).join(", ")}</p>`
      : pub === "producteurs"
        ? `<p><strong>Ventes par rapport aux attentes :</strong> ${e.ventes.inferieures} inférieures, ${e.ventes.conformes} conformes, ${e.ventes.superieures} supérieures · <strong>Temps moyen :</strong> ${e.heures.toLocaleString("fr-FR")} h</p>`
        : `<p><strong>Charge :</strong> ${e.charge.legere} légère, ${e.charge.adaptee} adaptée, <strong>${e.charge.lourde} trop lourde</strong> · <strong>Vendredis proposés le mois prochain :</strong> ${e.vendredis}</p>`;
    return `<div class="card stack">
      <div class="row spread"><h3>${PUBLICS[pub]}</h3>
        <span class="${taux < 30 ? "badge alerte" : "muted"}">${e.reponses} réponses sur ${e.cibles} (${taux} %)</span></div>
      ${barres(Object.entries(e.notes).map(([k, v]) => ({ libelle: AXES[k], valeur: v, alerte: v < SEUIL })), 5, note)}
      ${extra}
      <details><summary>Commentaires (${e.commentaires.length})</summary><ul>${e.commentaires.map(c => `<li>« ${esc(c)} »</li>`).join("")}</ul></details>
    </div>`;
  }

  function vueAnalyse() {
    const h = A.historique, dernier = h[h.length - 1], avant = h[h.length - 2];
    const evol = (a, b) => { const v = Math.round(100 * (a - b) / b); return `${v >= 0 ? "+" : ""}${v} % sur un mois`; };
    const vp = Object.entries(A.ventesParProducteur).map(([pid, v]) => ({ libelle: prod(+pid).nom, valeur: v })).sort((x, y) => y.valeur - x.valeur);
    const vc = Object.entries(A.ventesParCategorie).map(([k, v]) => ({ libelle: cat(k).nom, valeur: v })).sort((x, y) => y.valeur - x.valeur);
    const f = A.fiabilite;
    const demo = Object.entries(S.avis).filter(([, a]) => a.envoye).map(([p]) => PUBLICS[p]);
    return `
      <h1>Analyse du mois : ${esc(A.mois)}</h1>
      <p class="notice">Données fictives de démonstration. Dans l'app réelle, les chiffres d'achat sont calculés automatiquement et l'enquête est ouverte le dernier vendredi du mois.</p>
      ${demo.length ? `<p class="muted">Vos réponses de démonstration (${demo.join(", ")}) seraient ajoutées aux résultats à la clôture de l'enquête.</p>` : ""}

      <h2>1. Les achats</h2>
      <div class="grid">
        <div class="card"><div class="muted">Commandes</div><div class="total">${dernier.commandes}</div><small>${evol(dernier.commandes, avant.commandes)}</small></div>
        <div class="card"><div class="muted">Ventes</div><div class="total">${euros(dernier.ventes)}</div><small>${evol(dernier.ventes, avant.ventes)}</small></div>
        <div class="card"><div class="muted">Panier moyen</div><div class="total">${euros(dernier.ventes / dernier.commandes)}</div><small>${euros(avant.ventes / avant.commandes)} le mois précédent</small></div>
        <div class="card"><div class="muted">Acheteurs actifs</div><div class="total">${dernier.acheteurs}</div><small>dont ${dernier.nouveaux} nouveaux · fidélité ${A.fidelite} %</small></div>
      </div>
      <div class="card stack"><h3>Ventes des 4 derniers mois</h3>
        ${barres(h.map(m => ({ libelle: m.mois, valeur: m.ventes })), Math.max(...h.map(m => m.ventes)), euros)}</div>
      <div class="grid deux">
        <div class="card stack"><h3>Ventes par producteur</h3>${barres(vp, vp[0].valeur, euros)}
          <small>Chaque producteur ne voit que ses propres ventes.</small></div>
        <div class="card stack"><h3>Ventes par catégorie</h3>${barres(vc, vc[0].valeur, euros)}</div>
      </div>
      <div class="card"><h3>Fiabilité et paiements</h3>
        <ul>
          <li>${f.epuises} produits épuisés avant la clôture</li>
          <li>${f.nonLivres} produits non livrés, ${f.nonRetires} commandes non retirées</li>
          <li>${f.surPlace} paiements sur place · délai moyen de paiement en ligne : ${f.delaiPaiement}</li>
        </ul></div>

      <h2>2. L'enquête de satisfaction</h2>
      <p class="muted">Une note inférieure à ${SEUIL.toLocaleString("fr-FR")} / 5 déclenche une action. Un taux de réponse inférieur à 30 % est signalé.</p>
      ${blocEnquete("acheteurs")}
      ${blocEnquete("producteurs")}
      ${blocEnquete("benevoles")}

      <h2>3. Le plan d'actions</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Action</th><th>Qui</th><th>Pour quand</th><th>Statut</th></tr></thead>
        <tbody>${A.actions.map(x => `<tr><td>${esc(x.quoi)}</td><td>${esc(x.qui)}</td><td>${esc(x.quand)}</td>
          <td><span class="badge ${x.statut === "Fait" ? "ok" : x.statut === "En cours" ? "attente" : "local"}">${esc(x.statut)}</span></td></tr>`).join("")}</tbody>
      </table></div>
      <p class="row no-print" style="margin-top:1rem"><button class="secondaire" data-action="demo">Exporter le compte rendu de la revue mensuelle</button></p>`;
  }

  // ---------- Actions ----------

  function changerPanier(panier, pid, delta, exclure) {
    const max = restant(pid, exclure);
    const q = Math.max(0, Math.min(max, (panier[pid] || 0) + delta));
    if (q) panier[pid] = q; else delete panier[pid];
  }

  const actions = {
    panier(el) { const c = maCommande(); changerPanier(S.panier, +el.dataset.pid, +el.dataset.delta, c && c.num); rendre(); },
    "tiers-panier"(el) { changerPanier(tiers.panier, +el.dataset.pid, +el.dataset.delta, -1); rendre(); },
    majeur(el) { S.majeur = el.checked; if (el.checked && S.erreurPanier && S.erreurPanier.includes("18 ans")) S.erreurPanier = ""; rendre(); },
    "envoyer-avis"(el) {
      const a = avisDe(el.dataset.public);
      if (!Object.keys(a.reponses).length) { toast("Répondez au moins à une question avant d'envoyer."); return; }
      a.envoye = true;
      rendre();
      window.scrollTo(0, 0);
    },
    "modifier-avis"(el) { avisDe(el.dataset.public).envoye = false; rendre(); },
    "choix-paiement"(el) { S.choixPaiement[+el.dataset.pid] = el.value; rendre(); },
    presence(el) {
      const pid = S.producteurCourant;
      const concernes = S.commandes.filter(c => c.surPlace.includes(pid) && !c.payes.includes(pid));
      if (el.checked) {
        S.presents = [...new Set([...S.presents, pid])];
        toast("Présence enregistrée : vos acheteurs peuvent choisir de vous payer sur place.");
      } else {
        if (concernes.length && !el.dataset.arme) {
          // Décocher prévient des acheteurs : on demande une confirmation explicite.
          el.checked = true;
          el.dataset.arme = "1";
          toast(`${concernes.length} acheteur(s) avaient choisi de vous payer sur place. Décochez à nouveau pour confirmer : ils seront invités à payer en ligne.`);
          setTimeout(() => { delete el.dataset.arme; }, 5000);
          return;
        }
        S.presents = S.presents.filter(x => x !== pid);
        concernes.forEach(c => {
          c.surPlace = c.surPlace.filter(x => x !== pid);
          email(c.acheteur, `${prod(pid).nom} ne sera pas présent : merci de payer en ligne`);
        });
        toast(concernes.length ? `${concernes.length} acheteur(s) prévenu(s) de payer en ligne.` : "Absence enregistrée : paiement en ligne uniquement.");
      }
      rendre();
    },
    "passer-en-ligne"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num), pid = +el.dataset.pid;
      c.surPlace = c.surPlace.filter(x => x !== pid);
      email(prod(pid).nom, `Commande n° ${c.num} : ${c.acheteur} paiera en ligne`);
      toast(`Vous paierez ${prod(pid).nom} en ligne. Le producteur en est informé.`);
      rendre();
    },
    cgu(el) { S.cgu = el.checked; if (el.checked && S.erreurPanier && S.erreurPanier.includes("conditions")) S.erreurPanier = ""; rendre(); },
    valider() {
      const lignes = lignesPanier();
      if (lignes.some(l => produit(l.pid).alcool) && !S.majeur) { S.erreurPanier = "Votre panier contient de l'alcool : cochez la case « Je certifie avoir 18 ans ou plus » pour valider."; return rendre(); }
      if (!S.cgu) { S.erreurPanier = "Cochez la case « J'ai lu les conditions d'utilisation » pour valider."; return rendre(); }
      S.erreurPanier = "";
      const modification = !!maCommande();
      let c = maCommande();
      if (c) { c.lignes = lignes; c.payes = c.payes.filter(pid => lignes.some(l => produit(l.pid).prod === pid)); }
      else { c = { num: S.prochainNum++, acheteur: ACHETEUR_DEMO.nom, tel: ACHETEUR_DEMO.tel, tiers: false, saisiePar: "", lignes, payes: [], remis: [], nonLivres: [], surPlace: [] }; S.commandes.push(c); }
      c.surPlace = Object.keys(parProducteur(lignes)).map(Number)
        .filter(pid => S.presents.includes(pid) && S.choixPaiement[pid] === "place" && !c.payes.includes(pid));
      S.panier = {}; S.cgu = false; S.choixPaiement = {};
      email(ACHETEUR_DEMO.nom, `Confirmation de votre commande n° ${c.num}`);
      S.flash = modification ? "Modifications enregistrées." : "Commande enregistrée.";
      location.hash = "#/commande";
      rendre();
    },
    modifier() {
      const c = maCommande();
      S.panier = {};
      c.lignes.forEach(l => { S.panier[l.pid] = l.qte; });
      S.choixPaiement = {};
      c.surPlace.forEach(pid => { S.choixPaiement[pid] = "place"; });
      location.hash = "#/panier";
    },
    annuler(el) {
      if (!confirmer(el, "Confirmer l'annulation")) return;
      S.commandes = S.commandes.filter(c => c !== maCommande());
      email(ACHETEUR_DEMO.nom, "Annulation de votre commande");
      toast("Commande annulée.");
      rendre();
    },
    "lien-demo"(el) { toast(`Lien de démonstration : ici, la page de paiement ${el.dataset.libelle} du producteur s'ouvrirait.`); },
    demo() { toast("Fonction prévue dans l'app réelle. Elle n'est pas active dans la maquette."); },
    imprimer() {
      // L'afficheur des pages publiées bloque l'impression ; elle reste possible en ouvrant index.html en local.
      if (window.MAQUETTE_PUBLIEE) return toast("Impression indisponible dans la version en ligne. Elle fonctionne en ouvrant la maquette sur le PC.");
      window.print();
    },
    "choisir-producteur"(el) { S.producteurCourant = +el.value; rendre(); },
    paye(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num), pid = S.producteurCourant;
      c.payes = el.checked ? [...new Set([...c.payes, pid])] : c.payes.filter(x => x !== pid);
      // Paiement sur place : le producteur encaisse puis remet lui-même la commande.
      if (c.surPlace.includes(pid)) c.remis = el.checked ? [...new Set([...c.remis, pid])] : c.remis.filter(x => x !== pid);
      toast(el.checked ? (c.surPlace.includes(pid) ? "Encaissé et remis." : "Marqué payé.") : "Marqué non payé.");
      rendre();
    },
    "non-livre"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      if (!confirmer(el, `Confirmer : prévenir ${c.acheteur}`)) return;
      c.nonLivres.push(+el.dataset.pid);
      email(c.acheteur, `Produit non livré : ${produit(+el.dataset.pid).nom}`);
      toast(`${c.acheteur} serait prévenu(e) par e-mail.`);
      rendre();
    },
    "annuler-non-livre"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      c.nonLivres = c.nonLivres.filter(pid => pid !== +el.dataset.pid);
      email(c.acheteur, `Finalement livré : ${produit(+el.dataset.pid).nom}`);
      toast(`Signalement annulé. ${c.acheteur} serait prévenu(e) que le produit sera bien livré.`);
      rendre();
    },
    "enregistrer-produit"(el) {
      const tr = el.closest("tr"), x = produit(+el.dataset.pid), p = prod(x.prod);
      const val = ch => tr.querySelector(`[data-champ="${ch}"]`);
      const nom = val("nom").value.trim();
      const refus = !nom ? "Le nom du produit est obligatoire."
        : (!certValide(p) && MOT_BIO.test(nom)) ? `« ${nom} » n'est pas enregistré : sans certificat AB valide, les mots « bio », « biologique » et « AB » sont interdits. Décrivez plutôt vos pratiques (par exemple « sans traitement »).`
        : "";
      if (refus) {
        S.erreurProduit = { pid: x.id, msg: refus };
        tr.insertAdjacentHTML("afterend", `<tr class="ligne-erreur"><td colspan="7"><p class="error" role="alert" style="margin:0">${esc(refus)}</p></td></tr>`);
        const suivante = tr.nextElementSibling.nextElementSibling;
        if (suivante && suivante.classList.contains("ligne-erreur")) suivante.remove();
        return;
      }
      S.erreurProduit = null;
      Object.assign(x, { nom, unite: val("unite").value.trim(), prix: Math.max(0, +val("prix").value), stock: Math.max(0, Math.round(+val("stock").value)), actif: val("actif").checked });
      toast(`« ${nom} » enregistré.`);
      rendre();
    },
    "ajouter-produit"() {
      const p = prod(S.producteurCourant);
      const v = id => document.getElementById(id);
      const nom = v("np-nom").value.trim();
      if (!nom || !v("np-unite").value.trim() || !(+v("np-prix").value > 0)) return toast("Nom, unité et prix sont obligatoires.");
      if (!certValide(p) && MOT_BIO.test(nom)) return toast("Refusé : sans certificat AB valide, les mots « bio », « biologique » et « AB » sont interdits.");
      const id = Math.max(...S.produits.map(x => x.id)) + 1;
      S.produits.push({ id, prod: p.id, cat: v("np-cat").value, nom, unite: v("np-unite").value.trim(), prix: +v("np-prix").value, stock: Math.max(0, Math.round(+v("np-stock").value)), actif: true, alcool: v("np-alcool").checked, allergenes: "", conservation: "" });
      toast("Produit ajouté.");
      rendre();
    },
    remis(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num), pid = +el.dataset.pid;
      c.remis = el.checked ? [...new Set([...c.remis, pid])] : c.remis.filter(x => x !== pid);
      if (S.horsLigne) S.enAttenteSync++;
      rendre();
    },
    "tout-remis"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      const pids = Object.keys(parProducteur(c.lignes)).map(Number);
      const aRemettre = pids.filter(pid => !c.remis.includes(pid) && !attendEncaissement(c, pid));
      const restent = pids.filter(pid => attendEncaissement(c, pid));
      if (S.horsLigne) S.enAttenteSync += aRemettre.length;
      c.remis = [...c.remis, ...aRemettre];
      toast(restent.length
        ? `Remis. Reste à régler sur place : ${restent.map(pid => prod(pid).nom).join(", ")}.`
        : `Commande n° ${c.num} (${c.acheteur}) entièrement remise.`);
      rendre();
    },
    "hors-ligne"() {
      if (S.horsLigne) { toast(`${S.enAttenteSync} remise(s) synchronisée(s).`); S.enAttenteSync = 0; }
      else toast("Hors ligne : la liste reste utilisable, les coches seront envoyées au retour du réseau.");
      S.horsLigne = !S.horsLigne;
      rendre();
    },
    "vue-producteur"(el) { vueParProducteur = el.checked; rendre(); },
    "valider-tiers"() {
      if (!tiers.nom.trim()) return toast("Indiquez le nom de l'adhérent.");
      const lignes = Object.entries(tiers.panier).filter(([, q]) => q > 0).map(([pid, qte]) => ({ pid: +pid, qte, prix: produit(+pid).prix }));
      // Une personne sans smartphone paie sur place les producteurs présents, en ligne ou par virement les autres.
      const surPlace = Object.keys(parProducteur(lignes)).map(Number).filter(pid => S.presents.includes(pid));
      S.commandes.push({ num: S.prochainNum++, acheteur: tiers.nom.trim(), tel: tiers.tel.trim(), tiers: true, saisiePar: "Bénévole", lignes, payes: [], remis: [], nonLivres: [], surPlace });
      toast(`Commande enregistrée pour ${tiers.nom.trim()}.${surPlace.length ? ` Paiement sur place : ${surPlace.map(pid => prod(pid).nom).join(", ")}.` : ""}`);
      tiers = { nom: "", tel: "", commune: "", panier: {} };
      location.hash = "#/b/retrait";
      rendre();
    },
    phase(el) {
      const avant = S.phase;
      if (el.dataset.phase === avant) return;
      if (el.dataset.phase === "close" && !confirmer(el, `Confirmer : envoyer les bons de commande`)) return;
      if (el.dataset.phase === "annulee" && !confirmer(el, `Confirmer : prévenir ${S.commandes.length} acheteurs`)) return;
      S.phase = el.dataset.phase;
      if (S.phase === "close" && avant !== "close") {
        S.producteurs.filter(p => sousCommandes(p.id).length).forEach(p => email(p.nom, `Bon de commande de la semaine ${SEMAINE}`));
        toast("Semaine clôturée. Les bons de commande seraient envoyés aux producteurs.");
      } else if (S.phase === "annulee") {
        S.commandes.forEach(c => email(c.acheteur, "Pas de retrait cette semaine"));
        toast("Semaine annulée. Les acheteurs seraient prévenus.");
      } else toast("Commandes ouvertes.");
      rendre();
    },
    "valider-producteur"(el) { prod(+el.dataset.pid).valide = true; email(prod(+el.dataset.pid).nom, "Votre compte producteur est validé"); toast("Producteur validé."); rendre(); },
    reset(el) {
      if (!confirmer(el, "Cliquer à nouveau pour tout remettre à zéro")) return;
      S = etatInitial(); filtre = { cat: "", prod: "", q: "" }; tiers = { nom: "", tel: "", commune: "", panier: {} };
      location.hash = ""; rendre();
    },
  };

  document.addEventListener("click", e => {
    const el = e.target.closest("[data-action]");
    if (!el || el.tagName === "SELECT" || (el.tagName === "INPUT" && el.type !== "checkbox" && el.type !== "button")) return;
    const f = actions[el.dataset.action];
    if (f) f(el);
  });

  document.addEventListener("change", e => {
    const el = e.target;
    if (el.dataset.filtre && el.tagName === "SELECT") { filtre[el.dataset.filtre] = el.value; rendre(); }
    else if (el.type === "radio" && el.dataset.avis) {
      avisDe(el.dataset.avis).reponses[el.dataset.q] = el.value;
      el.closest(".echelle").querySelectorAll(".pastille").forEach(l => l.classList.toggle("choisie", l.contains(el)));
      sauver();
      const compteur = document.querySelector(".barre-bas .muted");
      if (compteur) compteur.textContent = `${Object.keys(avisDe(el.dataset.avis).reponses).length} réponse(s) donnée(s)`;
    }
    else if ((el.tagName === "SELECT" || el.type === "radio") && el.dataset.action) actions[el.dataset.action](el);
    else if (el.dataset.reglage) {
      const [cle, champ] = el.dataset.reglage.split(".");
      S.reglages[cle][champ] = el.value;
      toast("Réglage enregistré.");
      rendre();
    }
  });

  // Les champs texte gardent le focus : on met à jour l'état sans tout redessiner à chaque frappe.
  document.addEventListener("input", e => {
    const el = e.target;
    if (el.dataset.filtre === "q") { filtre.q = el.value; debounceRendre(el); }
    else if (el.dataset.action === "recherche-retrait") { rechercheRetrait = el.value; debounceRendre(el); }
    else if (el.dataset.tiers) tiers[el.dataset.tiers] = el.value;
    else if (el.tagName === "TEXTAREA" && el.dataset.avis) {
      const rep = avisDe(el.dataset.avis).reponses;
      if (el.value.trim()) rep[el.dataset.q] = el.value; else delete rep[el.dataset.q];
      sauver();
    }
    else if (el.dataset.champ) {
      // Ligne de produit modifiée mais pas encore enregistrée : on la signale.
      const tr = el.closest("tr");
      tr.classList.add("modifie");
      const btn = tr.querySelector('[data-action="enregistrer-produit"]');
      btn.classList.remove("secondaire");
      btn.textContent = "Enregistrer";
    }
  });

  function debounceRendre(el) {
    clearTimeout(debounceRendre.t);
    const sel = el.dataset.filtre ? `[data-filtre="${el.dataset.filtre}"]` : `[data-action="${el.dataset.action}"]`;
    debounceRendre.t = setTimeout(() => {
      rendre();
      const nouveau = document.querySelector(sel);
      if (nouveau) { nouveau.focus(); nouveau.setSelectionRange(nouveau.value.length, nouveau.value.length); }
    }, 250);
  }

  document.getElementById("role").addEventListener("change", e => {
    S.role = e.target.value;
    location.hash = ACCUEIL[S.role];
    rendre();
  });

  window.addEventListener("hashchange", () => {
    // Les messages liés à un écran ne doivent pas réapparaître plus tard.
    if (route() !== "#/commande") S.flash = "";
    if (route() !== "#/panier") S.erreurPanier = "";
    if (route() !== "#/p/produits") S.erreurProduit = null;
    rendre();
    window.scrollTo(0, 0);
  });
  rendre();
})();
