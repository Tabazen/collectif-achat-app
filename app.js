// Maquette cliquable : tout tourne dans le navigateur, l'état est gardé dans localStorage.
(function () {
  "use strict";

  // Changer la clé quand les données de démonstration changent : chacun repart des nouveaux exemples.
  const STORE_KEY = "maquette-paniers-marais-v6";
  const ACHETEUR_DEMO = { nom: "Camille D.", tel: "06 00 00 00 99" };
  const MOT_BIO = /\b(bio|biologiques?|agriculture biologique|AB)\b/i;

  // ---------- État ----------

  function etatInitial() {
    const d = JSON.parse(JSON.stringify(window.DEMO_DATA));
    const etat = {
      role: "acheteur",
      phase: "ouverte",          // ouverte | close | annulee
      // Moment de la semaine une fois les commandes closes (simulé depuis le calendrier).
      moment: "avant-jeudi",     // avant-jeudi | apres-jeudi | apres-retrait | reclamations-closes
      // Commandes non retirées ces 3 derniers mois, par acheteur (historique fictif).
      nonRetraits: { "Camille D.": ["16/10/2026"], "Morgan T.": ["02/10/2026", "06/11/2026"] },
      absencesTardives: [],      // producteurs ayant annulé leur présence après la clôture
      fraisAsso: 0,              // frais de paiement d'annulations complètes pris en charge par l'association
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
      // Paiement unique : l'acheteur paie une fois, le prestataire répartit entre les producteurs.
      // Les frais sont des valeurs d'exemple, à remplacer par la grille du prestataire retenu.
      modePaiement: "unique",   // unique | direct
      paiement: { prestataire: "Stripe Connect", taux: 1.5, fixe: 0.25, commission: 0, quiPaie: "producteurs" },
    };
    // Dans la démo, les commandes déjà passées sont payées, sauf celle saisie par un bénévole (lien envoyé par SMS).
    // pu.pids : producteurs réglés par le paiement en ligne. Les producteurs « sur place » n'y figurent pas.
    etat.commandes.forEach(c => {
      c.pu = c.tiers ? { statut: "attente", pids: [] }
        : { statut: "paye", quand: "samedi (démo)", n: 1, pids: pidsCommande(c, etat.produits).filter(pid => !c.surPlace.includes(pid)) };
    });
    appliquerMode(etat, etat.modePaiement);
    return etat;
  }

  // Producteurs d'une commande. La liste des produits est passée en paramètre, car S n'existe pas encore pendant etatInitial.
  function pidsCommande(c, produits) {
    const ids = [];
    c.lignes.forEach(l => {
      const x = produits.find(p => p.id === l.pid);
      if (x && !ids.includes(x.prod)) ids.push(x.prod);
    });
    return ids;
  }

  // Passe toutes les commandes d'un mode de paiement à l'autre, en gardant les états du mode quitté.
  function appliquerMode(etat, mode) {
    etat.modePaiement = mode;
    etat.commandes.forEach(c => {
      if (!c.pu) c.pu = { statut: "attente", pids: [] };
      if (!c.pu.pids) c.pu.pids = [];
      if (!c.rembourse) c.rembourse = [];
      completerCommande(c);
      if (mode === "unique") {
        if (!c._unique) c._direct = { payes: c.payes.slice(), surPlace: c.surPlace.slice() };
        c._unique = true;
        // Le paiement sur place reste possible chez les producteurs présents ; le reste passe dans le paiement en ligne.
        c.surPlace = c._direct.surPlace.filter(pid => etat.presents.includes(pid) && !c.pu.pids.includes(pid));
        c.payes = [...new Set([...c.pu.pids, ...c._direct.payes.filter(pid => c.surPlace.includes(pid))])];
      } else {
        if (c._unique && c._direct) { c.payes = c._direct.payes; c.surPlace = c._direct.surPlace; }
        c._unique = false;
      }
    });
  }

  // Champs ajoutés au fil des versions : annulations, demandes, ruptures, réclamations, complément dû à un producteur absent.
  function completerCommande(c) {
    ["annules", "demandes", "ruptures", "reclamations", "complementPar"].forEach(k => { if (!c[k]) c[k] = []; });
    if (c.mandataire === undefined) c.mandataire = "";
  }

  // Complète un état enregistré par une version plus ancienne de la maquette.
  function completer(etat) {
    const neuf = etatInitial();
    if (!etat.presents) etat.presents = neuf.presents;
    if (!etat.choixPaiement) etat.choixPaiement = {};
    if (!etat.avis) etat.avis = {};
    etat.commandes.forEach(c => { if (!c.surPlace) c.surPlace = []; completerCommande(c); });
    ["moment", "nonRetraits", "absencesTardives", "fraisAsso"].forEach(k => { if (etat[k] === undefined) etat[k] = neuf[k]; });
    if (!etat.paiement) etat.paiement = neuf.paiement;
    if (!etat.modePaiement) appliquerMode(etat, "direct");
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

  // ---------- Paiement unique ----------

  const unique = () => S.modePaiement === "unique";
  const arrondi = n => Math.round(n * 100) / 100;
  const refUnique = num => `ADM-S${SEMAINE}-${String(num).padStart(4, "0")}`;
  // Versement aux producteurs le lundi qui suit le retrait.
  function dateVersement() { const d = new Date(VENDREDI); d.setDate(d.getDate() + 3); return d; }

  // Répartition d'une commande : part de chaque producteur, frais, commission, remboursements, montant versé.
  // Producteurs payés en ligne (tous sauf ceux choisis « sur place »), et ceux qui restent à payer en ligne.
  const enLigne = c => pidsCommande(c, S.produits).filter(pid => !c.surPlace.includes(pid));
  const resteEnLigne = c => enLigne(c).filter(pid => !(c.pu.pids || []).includes(pid));
  // attente | refuse | complement (un producteur a basculé en ligne après paiement) | paye | sans-objet (tout sur place)
  function statutPU(c) {
    if (!enLigne(c).length) return "sans-objet";
    if (!resteEnLigne(c).length) return "paye";
    if ((c.pu.pids || []).length) return "complement";
    return c.pu.statut === "refuse" ? "refuse" : "attente";
  }

  // Répartition de la partie en ligne d'une commande : part de chaque producteur, frais, commission, remboursements, montant versé.
  function repartition(c) {
    const P = S.paiement, pp = (c.pu && c.pu.pids) || [];
    // Articles annulés par l'acheteur après paiement en ligne : ils restent dans la part payée et sont remboursés sur la carte.
    const annulCarte = (c.annules || []).filter(a => a.mode === "carte");
    // Réclamations acceptées avec remboursement : remboursées sur la carte si la part a été payée en ligne.
    const reclRemb = (c.reclamations || []).filter(x => x.statut === "remboursement");
    const groupes = parProducteur(c.lignes);
    annulCarte.forEach(a => { if (!groupes[a.prod]) groupes[a.prod] = []; });
    const parts = Object.entries(groupes).filter(([pid]) => !c.surPlace.includes(+pid)).map(([pid, ls]) => {
      const paye = pp.includes(+pid);
      const mesAnnul = paye ? annulCarte.filter(a => a.prod === +pid) : [];
      const annule = montant(mesAnnul);
      const reclame = paye ? montant(ls.filter(l => reclRemb.some(x => x.pid === l.pid) && !c.nonLivres.includes(l.pid))) : 0;
      const fraisDe = qui => arrondi(mesAnnul.filter(a => a.fraisPar === qui).reduce((s, a) => s + (a.frais || 0), 0));
      return {
        pid: +pid, paye, annule,
        // Avant paiement, un produit non livré est simplement retiré. Après paiement, il est remboursé.
        brut: montant(paye ? ls : ls.filter(l => !c.nonLivres.includes(l.pid))) + annule,
        rembourse: (paye ? montant(ls.filter(l => c.nonLivres.includes(l.pid))) : 0) + annule + reclame,
        // Frais d'un remboursement non rendus par le prestataire, à la charge de celui qui en est la cause.
        fraisAsso: fraisDe("association"), fraisAcheteur: fraisDe("acheteur"),
      };
    });
    const base = parts.reduce((s, x) => s + x.brut, 0);
    // Part fixe des frais : une par paiement en ligne (deux si l'acheteur a dû payer un complément).
    const n = Math.max(1, (c.pu && c.pu.n) || 0);
    const frais = base > 0 ? arrondi(base * P.taux / 100 + P.fixe * n) : 0;
    // Un complément causé par l'absence d'un producteur : la part fixe en plus est à sa charge.
    const fautifs = (c.complementPar || []).filter(pid => parts.some(x => x.pid === pid));
    const extra = base > 0 && fautifs.length ? P.fixe * (n - 1) : 0;
    parts.forEach(x => {
      const part = (base ? (frais - extra) * x.brut / base : 0) + (fautifs.includes(x.pid) ? extra / fautifs.length : 0);
      // Les frais d'un remboursement pris en charge par l'association ou l'acheteur ne pèsent pas sur le producteur.
      x.frais = P.quiPaie === "producteurs" && base ? arrondi(Math.max(0, part - x.fraisAsso - x.fraisAcheteur)) : 0;
      x.commission = arrondi(x.brut * P.commission / 100);
      x.net = arrondi(x.brut - x.frais - x.commission - x.rembourse);
    });
    const somme = (liste, k) => arrondi(liste.reduce((s, x) => s + x[k], 0));
    const payees = parts.filter(x => x.paye), aPayer = parts.filter(x => !x.paye);
    const partFrais = montantBrut => base ? frais * montantBrut / base : 0;
    const acheteurPaieFrais = P.quiPaie === "acheteur";
    return {
      parts, base, frais,
      totalAcheteur: arrondi(base + (acheteurPaieFrais ? frais : 0)),
      reste: arrondi(somme(aPayer, "brut") + (acheteurPaieFrais ? partFrais(somme(aPayer, "brut")) : 0)),
      encaisse: arrondi(somme(payees, "brut") + (acheteurPaieFrais ? partFrais(somme(payees, "brut")) : 0)),
      fraisPaye: arrondi(partFrais(somme(payees, "brut"))),
      rembourse: somme(parts, "rembourse"),
      // Ce que l'acheteur reçoit vraiment : les remboursements, moins les frais retenus quand il en est la cause.
      rembourseAcheteur: arrondi(somme(parts, "rembourse") - somme(parts, "fraisAcheteur")),
      fraisAsso: somme(parts, "fraisAsso"), fraisAcheteur: somme(parts, "fraisAcheteur"),
      commission: somme(parts, "commission"),
      commissionPaye: somme(payees, "commission"),
    };
  }

  // Montant à régler sur place à chaque producteur présent choisi par l'acheteur.
  function partsSurPlace(c) {
    return Object.entries(parProducteur(c.lignes)).filter(([pid]) => c.surPlace.includes(+pid))
      .map(([pid, ls]) => ({ pid: +pid, du: montant(ls.filter(l => !c.nonLivres.includes(l.pid))), encaisse: c.payes.includes(+pid) }));
  }

  function tableRepartition(r, simple) {
    const P = S.paiement;
    const colFrais = !simple && P.quiPaie === "producteurs", colComm = !simple && P.commission > 0, colRemb = r.rembourse > 0;
    return `<div class="table-wrap"><table>
      <thead><tr><th>Producteur</th><th>Part</th>${colFrais ? "<th>Frais de paiement</th>" : ""}${colComm ? "<th>Commission association</th>" : ""}${colRemb ? "<th>Remboursé</th>" : ""}${simple ? "" : "<th>Versé au producteur</th>"}</tr></thead>
      <tbody>${r.parts.map(x => `<tr><td>${esc(prod(x.pid).nom)}</td><td>${euros(x.brut)}</td>
        ${colFrais ? `<td>−${euros(x.frais)}</td>` : ""}${colComm ? `<td>−${euros(x.commission)}</td>` : ""}
        ${colRemb ? `<td>${x.rembourse ? "−" + euros(x.rembourse) : ""}</td>` : ""}${simple ? "" : `<td><strong>${euros(x.net)}</strong></td>`}</tr>`).join("")}</tbody></table></div>`;
  }

  // Résumé affiché dans le panier en mode paiement unique.
  function resumeUnique(lignes) {
    const surPlace = Object.keys(parProducteur(lignes)).map(Number).filter(choisitSurPlace);
    const c = { lignes, nonLivres: [], surPlace, payes: [], pu: { statut: "attente", pids: [] } };
    const r = repartition(c), sp = partsSurPlace(c);
    const P = S.paiement;
    return `<div class="notice stack" style="margin:0">
      ${r.parts.length ? `<div><strong>Un seul paiement en ligne : ${euros(r.totalAcheteur)}</strong>${P.quiPaie === "acheteur" ? ` (dont ${euros(r.frais)} de frais de paiement)` : ""}.
        ${esc(P.prestataire)} verse ensuite automatiquement à ${r.parts.length > 1 ? `chacun des ${r.parts.length} producteurs sa part` : "ce producteur sa part"}.</div>` : ""}
      ${sp.length ? `<div><strong>Sur place vendredi : ${euros(sp.reduce((s, x) => s + x.du, 0))}</strong>, à régler directement à ${sp.map(x => esc(prod(x.pid).nom)).join(", ")}.</div>` : ""}
      <div>L'association ne détient jamais l'argent.</div>
    </div>`;
  }

  // ---------- Règles de la charte ----------

  const NON_RETRAITS_MAX = 2;      // commandes non retirées en 3 mois avant paiement en ligne obligatoire
  const OBJECTIF_FIABILITE = 97;   // % d'articles livrés attendu de chaque producteur
  const ORDRE_MOMENT = { "avant-jeudi": 0, "apres-jeudi": 1, "apres-retrait": 2, "reclamations-closes": 3 };
  const heure = h => h.replace(/^0/, "").replace(":00", " h").replace(":", " h ");
  const limiteJeudi = () => `${S.reglages.rappelRetrait.jour} ${heure(S.reglages.rappelRetrait.heure)}`;
  const limiteReclamation = () => `samedi ${heure(S.reglages.retrait.fin)}`;
  const avantJeudi = () => S.phase === "ouverte" || (S.phase === "close" && S.moment === "avant-jeudi");
  const apresRetrait = () => S.phase === "close" && ORDRE_MOMENT[S.moment] >= 2;
  const reclamationsOuvertes = () => S.phase === "close" && S.moment === "apres-retrait";
  const nbNonRetraits = nom => (S.nonRetraits[nom] || []).length;
  const enLigneObligatoire = nom => nbNonRetraits(nom) >= NON_RETRAITS_MAX;
  // Part des frais de paiement que le prestataire ne rend pas lors d'un remboursement (exemple : la part en pourcentage).
  const fraisRemb = m => arrondi(m * S.paiement.taux / 100);
  // Paiement sur place choisi par l'acheteur de la démo, s'il y a droit.
  const choisitSurPlace = pid => S.presents.includes(pid) && S.choixPaiement[pid] === "place" && !enLigneObligatoire(ACHETEUR_DEMO.nom);

  // ---------- Annulation partielle ----------

  let selAnnul = []; // produits cochés par l'acheteur pour annulation

  // Comment l'acheteur récupère son argent pour un article annulé chez ce producteur.
  // carte : remboursé par le prestataire | sur-place : déjà réglé au stand | producteur : déjà payé en direct | aucun : rien n'a été payé
  function modeRemboursement(c, prodId) {
    if (c.surPlace.includes(prodId)) return c.payes.includes(prodId) ? "sur-place" : "aucun";
    if (unique()) return c.pu.pids.includes(prodId) ? "carte" : "aucun";
    return c.payes.includes(prodId) ? "producteur" : "aucun";
  }
  function libelleRemb(mode, prodId) {
    const p = prod(prodId);
    return {
      carte: "Déjà payé en ligne : remboursé sur votre carte sous quelques jours",
      "sur-place": `Déjà réglé sur place : ${p.nom} vous rembourse vendredi à son stand`,
      producteur: `Déjà payé : ${p.nom} vous rembourse (${p.regleManquant.replace(/\.$/, "")})`,
    }[mode] || "Pas encore payé : rien à rembourser, le montant est simplement retiré";
  }
  const LIBELLE_COURT = { carte: "Remboursé sur la carte", "sur-place": "Remboursé sur place par le producteur", producteur: "Remboursé par le producteur", aucun: "Non payé, rien à rembourser" };

  // fraisAcheteur : après la clôture, les frais de paiement non rendus sont déduits du remboursement.
  function resumeAnnulation(c, lignes, fraisAcheteur) {
    const sommes = {};
    lignes.forEach(l => { const m = modeRemboursement(c, produit(l.pid).prod); sommes[m] = (sommes[m] || 0) + l.qte * l.prix; });
    const morceaux = [];
    if (sommes.carte) morceaux.push(fraisAcheteur
      ? `<strong>${euros(sommes.carte - fraisRemb(sommes.carte))}</strong> remboursés sur votre carte (${euros(sommes.carte)} moins ${euros(fraisRemb(sommes.carte))} de frais de paiement)`
      : `<strong>${euros(sommes.carte)}</strong> remboursés sur votre carte`);
    if (sommes["sur-place"]) morceaux.push(`<strong>${euros(sommes["sur-place"])}</strong> remboursés sur place vendredi par le producteur`);
    if (sommes.producteur) morceaux.push(`<strong>${euros(sommes.producteur)}</strong> remboursés directement par le producteur`);
    if (sommes.aucun) morceaux.push(`<strong>${euros(sommes.aucun)}</strong> retirés de ce qu'il vous reste à payer`);
    const tout = !fraisAcheteur && lignes.length === c.lignes.length;
    return (tout ? "Tous les articles sont cochés : c'est toute la commande qui sera annulée. " : "") + morceaux.join(", ") + ".";
  }

  // Bloc de l'acheteur : cocher des articles puis les annuler, avec le mode de remboursement affiché pour chacun.
  // Avant la clôture, l'annulation est libre. Après, c'est une demande que le producteur accepte ou refuse avant jeudi 18 h.
  function blocAnnulation(c) {
    if (S.phase === "annulee" || !c.lignes.length) return "";
    const ferme = S.phase !== "ouverte";
    if (ferme && !avantJeudi()) {
      return `<p class="muted no-print">Les demandes d'annulation se font jusqu'au ${limiteJeudi()}. Votre commande est maintenant due.</p>`;
    }
    const lignes = c.lignes.filter(l => !c.demandes.some(d => d.pid === l.pid && d.statut === "attente"));
    if (!lignes.length) return "";
    selAnnul = selAnnul.filter(pid => lignes.some(l => l.pid === pid));
    const sel = lignes.filter(l => selAnnul.includes(l.pid));
    const bouton = ferme
      ? `<button class="danger" data-action="demander-annulation" ${sel.length ? "" : "disabled"}>${sel.length ? `Demander l'annulation de ${sel.length} article${sel.length > 1 ? "s" : ""}` : "Demander l'annulation des articles cochés"}</button>`
      : `<button class="danger" data-action="annuler-articles" ${sel.length ? "" : "disabled"}>${!sel.length ? "Annuler les articles cochés"
        : sel.length === c.lignes.length ? "Annuler toute la commande"
        : `Annuler ${sel.length} article${sel.length > 1 ? "s" : ""} (${euros(montant(sel))})`}</button>`;
    return `<div class="card stack no-print">
      <h2 style="margin-top:0">${ferme ? "Demander l'annulation d'articles" : "Annuler certains articles"}</h2>
      <p class="muted" style="margin:0">${ferme
        ? `Les commandes sont closes : votre commande est ferme et les producteurs la préparent. Vous pouvez demander l'annulation d'articles : chaque producteur accepte ou refuse avant le ${limiteJeudi()}. S'il accepte, vous êtes remboursé, moins les frais de paiement que le prestataire ne rend pas.`
        : `Cochez les articles dont vous ne voulez plus. Le reste de votre commande est conservé. Jusqu'à la clôture du ${S.reglages.cloture.jour} ${heure(S.reglages.cloture.heure)}, l'annulation est libre et sans frais.`}</p>
      ${lignes.map(l => {
        const x = produit(l.pid), m = modeRemboursement(c, x.prod), mt = l.qte * l.prix;
        return `<label class="pickup"><input type="checkbox" data-action="sel-annul" data-pid="${l.pid}" ${selAnnul.includes(l.pid) ? "checked" : ""}>
          <span><strong>${l.qte} × ${esc(x.nom)}</strong> – ${euros(mt)} <span class="muted">(${esc(prod(x.prod).nom)})</span><br>
          <small class="muted">${esc(libelleRemb(m, x.prod))}${ferme && m === "carte" ? ` (moins ${euros(fraisRemb(mt))} de frais si le producteur accepte)` : ""}</small></span></label>`;
      }).join("")}
      ${sel.length ? `<p class="notice" style="margin:0">${ferme ? "Si le producteur accepte : " : ""}${resumeAnnulation(c, sel, ferme)}</p>` : ""}
      <div>${bouton}</div>
    </div>`;
  }

  // Historique des articles annulés, visible par l'acheteur.
  function blocHistoriqueAnnulations(c) {
    const demandes = c.demandes.filter(d => d.statut !== "acceptee");
    if (!c.annules.length && !demandes.length) return "";
    const statutDemande = { attente: `<span class="badge attente">Demande envoyée, réponse avant le ${limiteJeudi()}</span>`, refusee: '<span class="badge alerte">Refusée : l\'article reste dû</span>' };
    return `<div class="card stack"><h2 style="margin-top:0">Annulations</h2>
      <ul style="margin:0">${c.annules.map(a => `<li><span class="strike">${a.qte} × ${esc(produit(a.pid).nom)} – ${euros(a.qte * a.prix)}</span>
        <span class="muted">(${esc(prod(a.prod).nom)}, le ${esc(a.quand)})</span> <span class="badge ${a.mode === "aucun" ? "local" : "attente"}">${LIBELLE_COURT[a.mode]}${a.fraisPar === "acheteur" && a.frais ? `, moins ${euros(a.frais)} de frais` : ""}</span></li>`).join("")}
        ${demandes.map(d => `<li>${d.qte} × ${esc(produit(d.pid).nom)} – ${euros(d.qte * d.prix)} <span class="muted">(${esc(prod(d.prod).nom)})</span> ${statutDemande[d.statut]}</li>`).join("")}</ul></div>`;
  }

  // Retrait par une autre personne, désignée par l'acheteur.
  function blocMandataire(c) {
    if (S.phase === "annulee" || apresRetrait()) return c.mandataire ? `<p class="muted">Retrait confié à : <strong>${esc(c.mandataire)}</strong></p>` : "";
    return `<div class="card stack no-print">
      <h2 style="margin-top:0">Quelqu'un retire à votre place ?</h2>
      <div class="row" style="align-items:flex-end">
        <label class="field">Nom de la personne<input type="text" id="mandataire" value="${esc(c.mandataire)}" placeholder="ex. Jean D."></label>
        <button class="secondaire" data-action="mandataire" data-num="${c.num}">Enregistrer</button>
      </div>
      <small class="muted">Les bénévoles verront ce nom sur la liste de retrait. Une commande non retirée à ${heure(S.reglages.retrait.fin)} reste due : les produits frais sont donnés à une structure solidaire.</small>
    </div>`;
  }

  // Réclamation de l'acheteur : dans les 24 h qui suivent le retrait, avec une photo.
  const MOTIFS = ["Produit abîmé", "Erreur de produit ou de quantité", "Qualité insuffisante", "Date limite trop courte", "Autre"];
  function statutReclamation(c, x) {
    const p = prod(x.prod);
    return {
      attente: `<span class="badge attente">En attente de réponse de ${esc(p.nom)} (48 h)</span>`,
      remboursement: `<span class="badge ok">${modeRemboursement(c, x.prod) === "carte" ? "Remboursé sur votre carte" : `${esc(p.nom)} vous rembourse`}</span>`,
      avoir: `<span class="badge ok">Avoir de ${euros(x.montant)} chez ${esc(p.nom)}</span>`,
      remplacement: '<span class="badge ok">Remplacé la semaine prochaine</span>',
    }[x.statut] + (x.par === "association" ? ' <span class="badge local">Décision de l\'association</span>' : "");
  }
  function blocReclamation(c) {
    const remisLignes = c.lignes.filter(l => c.remis.includes(produit(l.pid).prod) && !c.nonLivres.includes(l.pid)
      && !c.reclamations.some(x => x.pid === l.pid));
    const liste = c.reclamations.length ? `<ul style="margin:0">${c.reclamations.map(x => `<li>${esc(produit(x.pid).nom)} : ${esc(x.motif)}
      <span class="muted">(photo : ${esc(x.photo)}, le ${esc(x.quand)})</span> ${statutReclamation(c, x)}</li>`).join("")}</ul>` : "";
    if (!apresRetrait() || (!remisLignes.length && !liste)) return "";
    const form = reclamationsOuvertes() && remisLignes.length ? `
      <div class="row" style="align-items:flex-end">
        <label class="field">Article<select id="recl-article">${remisLignes.map(l => `<option value="${l.pid}">${esc(produit(l.pid).nom)} (${esc(prod(produit(l.pid).prod).nom)})</option>`).join("")}</select></label>
        <label class="field">Problème<select id="recl-motif">${MOTIFS.map(m => `<option>${m}</option>`).join("")}</select></label>
        <label class="field">Photo (obligatoire)<input type="file" id="recl-photo" accept="image/*" capture="environment"></label>
      </div>
      <div><button class="secondaire" data-action="reclamer" data-num="${c.num}">Envoyer la réclamation</button></div>
      <small class="muted">Possible jusqu'au ${limiteReclamation()}, 24 h après le retrait. Le producteur répond sous 48 h : remboursement, avoir ou remplacement. Sans réponse, l'association tranche.</small>`
      : remisLignes.length && !reclamationsOuvertes() ? `<p class="muted" style="margin:0">Le délai de réclamation (${limiteReclamation()}, 24 h après le retrait) est dépassé.</p>` : "";
    return `<div class="card stack no-print"><h2 style="margin-top:0">Un problème avec un produit ?</h2>${form}${liste}</div>`;
  }

  // Retire des lignes d'une commande et trace le remboursement de chacune.
  // fraisPar : qui supporte les frais de paiement non rendus (association avant la clôture, acheteur après).
  function annulerLignes(c, lignes, fraisPar) {
    const resume = resumeAnnulation(c, lignes, fraisPar === "acheteur").replace(/<[^>]+>/g, "");
    const quand = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
    const pids = lignes.map(l => l.pid), parProd = {};
    lignes.forEach(l => {
      const prodId = produit(l.pid).prod, mode = modeRemboursement(c, prodId), mt = l.qte * l.prix;
      const frais = mode === "carte" ? fraisRemb(mt) : 0;
      c.annules.push({ pid: l.pid, prod: prodId, qte: l.qte, prix: l.prix, mode, quand, frais, fraisPar });
      if (mode === "carte") c.rembourse.push({ pid: l.pid, montant: arrondi(mt - (fraisPar === "acheteur" ? frais : 0)), quand, motif: "annulation" });
      (parProd[prodId] = parProd[prodId] || []).push(l);
    });
    c.lignes = c.lignes.filter(l => !pids.includes(l.pid));
    c.nonLivres = c.nonLivres.filter(pid => c.lignes.some(l => l.pid === pid));
    // Un producteur sans article restant sort de la commande (sur place, remis, payé). Le paiement en ligne déjà fait reste tracé dans pu.pids.
    const restants = pidsCommande(c, S.produits);
    c.surPlace = c.surPlace.filter(pid => restants.includes(pid));
    c.remis = c.remis.filter(pid => restants.includes(pid));
    c.payes = c.payes.filter(pid => restants.includes(pid));
    Object.entries(parProd).forEach(([prodId, ls]) => {
      const mode = c.annules.find(a => a.pid === ls[0].pid).mode;
      email(prod(+prodId).nom, `Commande n° ${c.num} : ${ls.map(l => `${l.qte} × ${produit(l.pid).nom}`).join(", ")} annulé`
        + (mode === "sur-place" || mode === "producteur" ? ` : remboursez ${euros(montant(ls))}` : mode === "carte" ? ` : ${euros(montant(ls))} remboursés sur la carte, déduits de votre versement` : ""));
    });
    return resume;
  }

  // Annulation complète de la commande de l'acheteur (bouton dédié, ou tous les articles cochés).
  function annulerCommande(c0) {
    const rembourse = unique() && c0 && c0.pu.pids.length ? arrondi(repartition(c0).encaisse - repartition(c0).rembourse) : 0;
    if (rembourse) S.fraisAsso = arrondi(S.fraisAsso + fraisRemb(rembourse));
    if (c0) c0.surPlace.forEach(pid => email(prod(pid).nom, `Commande n° ${c0.num} annulée : ${c0.payes.includes(pid) ? "remboursez l'acheteur à votre stand" : "rien à encaisser sur place"}`));
    S.commandes = S.commandes.filter(c => c !== c0);
    selAnnul = [];
    email(ACHETEUR_DEMO.nom, "Annulation de votre commande");
    if (rembourse) email(ACHETEUR_DEMO.nom, `Remboursement intégral : ${euros(rembourse)}`);
    toast(rembourse ? `Commande annulée. ${euros(rembourse)} vous sont remboursés sur votre carte.` : "Commande annulée.");
    rendre();
  }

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
    admin: [["#/a/tableau", "Tableau de bord"], ["#/a/paiements", "Paiements"], ["#/a/analyse", "Analyse du mois"], ["#/a/calendrier", "Calendrier"], ["#/a/producteurs", "Producteurs"], ["#/a/emails", "E-mails envoyés"]],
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
    else if (S.phase === "close") bandeau = `<div class="phase close gutter">${{
      "avant-jeudi": `Commandes closes. Retrait ${dateLongue(VENDREDI)}, ${R.retrait.debut}–${R.retrait.fin}. Réouverture ${R.ouverture.jour} ${R.ouverture.heure}.`,
      "apres-jeudi": `Commandes closes et dues (délai du ${limiteJeudi()} passé). Retrait ${dateLongue(VENDREDI)}, ${R.retrait.debut}–${R.retrait.fin}.`,
      "apres-retrait": `Retrait terminé. Réclamations possibles jusqu'au ${limiteReclamation()}.`,
      "reclamations-closes": `Semaine terminée. Réouverture ${R.ouverture.jour} ${R.ouverture.heure}.`,
    }[S.moment]}</div>`;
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
      "#/paiement": vuePaiement, "#/a/paiements": vueAPaiements,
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
          ${unique() ? `<li>Vous payez <strong>une seule fois</strong> par carte pour tout votre panier. Le paiement est réparti automatiquement entre les producteurs. Si un producteur a confirmé sa présence le vendredi, vous pouvez aussi le payer sur place. L'association ne touche jamais l'argent.</li>`
            : `<li>Vous payez <strong>directement chaque producteur</strong>, avec le lien ou le RIB affiché. L'association ne touche jamais l'argent.</li>`}
          <li>Jusqu'à la clôture, vous pouvez modifier ou annuler librement. Après, votre commande est ferme : une annulation se demande au producteur, avant le ${limiteJeudi()}.</li>
          <li>Vous retirez votre commande le vendredi au local, ou vous désignez quelqu'un. Une commande non retirée reste due.</li>
        </ol>
        <p class="muted">${actifs} producteurs locaux, dans un rayon de 30 km.</p>
      </div>
      ${nbNonRetraits(ACHETEUR_DEMO.nom) ? `<p class="notice">${enLigneObligatoire(ACHETEUR_DEMO.nom)
        ? `Vous avez ${nbNonRetraits(ACHETEUR_DEMO.nom)} commandes non retirées ces 3 derniers mois : le paiement en ligne à la commande est désormais obligatoire.`
        : `Vous avez ${nbNonRetraits(ACHETEUR_DEMO.nom)} commande non retirée ces 3 derniers mois. À ${NON_RETRAITS_MAX}, le paiement en ligne à la commande devient obligatoire.`}</p>` : ""}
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
        ${unique() ? resumeUnique(lignes) : resumePaiements(groupes)}
        ${alcool ? `<label class="row"><input type="checkbox" data-action="majeur" ${S.majeur ? "checked" : ""}> Je certifie avoir 18 ans ou plus (produits alcoolisés).</label>` : ""}
        <label class="row"><input type="checkbox" data-action="cgu" ${S.cgu ? "checked" : ""}> J'ai lu les <a href="#/legal">conditions d'utilisation</a>. ${unique() ? "Je paie en ligne en une fois (le montant est réparti entre les producteurs), et sur place les producteurs que j'ai choisis." : "Je paierai chaque producteur directement."}</label>
        <div class="row">
          <button data-action="valider" ${S.phase !== "ouverte" ? "disabled" : ""}>${c ? "Enregistrer les modifications" : unique() ? "Valider et payer" : "Valider ma commande"}</button>
          <a class="btn secondaire" href="#/catalogue">Continuer mes achats</a>
        </div>
        ${S.erreurPanier ? `<p class="error" role="alert">${esc(S.erreurPanier)}</p>` : ""}
        ${S.phase !== "ouverte" ? '<p class="error">Les commandes sont closes.</p>' : ""}
      </div>`;
  }

  // Répartition du total entre paiements en ligne et paiements sur place, selon les choix de l'acheteur.
  function resumePaiements(groupes) {
    const pids = Object.keys(groupes).map(Number);
    const place = pids.filter(choisitSurPlace);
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
      return `<p class="muted" style="margin:.5rem 0 0">Paiement en ligne uniquement : ${esc(p.nom)} n'a pas confirmé sa présence vendredi.</p>`;
    }
    if (enLigneObligatoire(ACHETEUR_DEMO.nom)) {
      return `<p class="muted" style="margin:.5rem 0 0">Paiement en ligne obligatoire : ${nbNonRetraits(ACHETEUR_DEMO.nom)} commandes non retirées ces 3 derniers mois.</p>`;
    }
    const choix = S.choixPaiement[pid] || "ligne";
    return `<fieldset class="choix-paiement">
      <legend>Comment payer ${esc(p.nom)} ? <span class="badge ok">Présent vendredi</span></legend>
      <label><input type="radio" name="paie-${pid}" data-action="choix-paiement" data-pid="${pid}" value="ligne" ${choix === "ligne" ? "checked" : ""}> ${unique() ? "En ligne, dans le paiement unique" : "En ligne, dès maintenant"}</label>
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
    if (unique()) return vueCommandeUnique(c);
    return `
      <h1>Ma commande n° ${c.num}</h1>
      ${S.flash ? `<div class="succes" role="status"><strong>${esc(S.flash)}</strong><br>Étape suivante : payez chaque producteur ci-dessous, avec la référence indiquée. Un e-mail récapitulatif vous est envoyé.</div>` : ""}
      <p>Retrait ${dateLongue(VENDREDI)}, ${S.reglages.retrait.debut}–${S.reglages.retrait.fin}, ${esc(window.DEMO_DATA.association.lieu)}.</p>
      <p class="notice">Payez chaque producteur séparément. L'association et les bénévoles ne reçoivent aucun argent.</p>
      ${blocsPaiement(c)}
      ${blocReclamation(c)}
      ${blocAnnulation(c)}
      ${blocHistoriqueAnnulations(c)}
      ${blocMandataire(c)}
      ${S.phase === "ouverte" ? `<div class="row no-print">
        <button class="secondaire" data-action="modifier">Modifier</button>
        <button class="danger" data-action="annuler">Annuler ma commande</button></div>` : '<p class="muted">Les commandes sont closes : modification impossible.</p>'}`;
  }

  function vueCommandeUnique(c) {
    const r = repartition(c), st = statutPU(c), sp = partsSurPlace(c);
    const dejaPaye = c.pu.pids.length > 0;
    const badgePU = { paye: '<span class="badge ok">Payé</span>', complement: '<span class="badge attente">Complément à payer</span>', refuse: '<span class="badge alerte">Refusé</span>' }[st] || '<span class="badge attente">À payer</span>';
    const suite = st === "paye" ? "Un reçu vous est envoyé par e-mail. Chaque producteur reçoit sa part automatiquement."
      : st === "sans-objet" ? "Rien à payer en ligne : vous réglez vos producteurs sur place vendredi."
      : "Il reste à payer la partie en ligne de votre commande, en une seule fois.";
    return `
      <h1>Ma commande n° ${c.num}</h1>
      ${S.flash ? `<div class="succes" role="status"><strong>${esc(S.flash)}</strong><br>${suite}</div>` : ""}
      <p>Retrait ${dateLongue(VENDREDI)}, ${S.reglages.retrait.debut}–${S.reglages.retrait.fin}, ${esc(window.DEMO_DATA.association.lieu)}.</p>
      ${r.parts.length ? `<div class="card pay-block stack">
        <div class="row spread"><h3>Paiement en ligne (une seule fois)</h3>${badgePU}</div>
        <div class="row spread"><span>${st === "paye" ? `Payé le ${esc(c.pu.quand)}` : st === "complement" ? "Reste à payer" : "Montant à payer en une fois"}</span>
          <span class="total">${euros(st === "paye" ? r.totalAcheteur : r.reste)}</span></div>
        ${st === "complement" ? `<p class="notice" style="margin:0">Un producteur que vous deviez payer sur place ne sera pas présent : sa part s'ajoute au paiement en ligne.</p>` : ""}
        <div><span class="muted">Référence :</span> <span class="ref">${refUnique(c.num)}</span> · <span class="muted">${r.parts.map(x => esc(prod(x.pid).nom)).join(", ")}</span></div>
        ${st === "paye" ? "" : `<div><a class="btn" href="#/paiement">Payer ${euros(r.reste)}</a></div>`}
        ${r.rembourseAcheteur ? `<p class="notice" style="margin:0">Remboursé : <strong>${euros(r.rembourseAcheteur)}</strong> pour des articles non livrés, annulés ou réclamés${r.fraisAcheteur ? ` (${euros(r.fraisAcheteur)} de frais de paiement retenus sur une annulation après la clôture)` : ""}. Le remboursement arrive sur votre carte sous quelques jours.</p>` : ""}
        ${st === "attente" || st === "refuse" ? (S.phase === "ouverte" ? `<p class="notice" style="margin:0">À payer avant la clôture du ${S.reglages.cloture.jour} ${heure(S.reglages.cloture.heure)}. Sans paiement à cette heure-là, la commande est annulée automatiquement.</p>` : "") : ""}
      </div>` : ""}
      ${sp.length ? `<div class="card pay-block stack">
        <div class="row spread"><h3>Paiement sur place, vendredi</h3>${sp.every(x => x.encaisse) ? '<span class="badge ok">Réglé</span>' : '<span class="badge local">À régler sur place</span>'}</div>
        ${sp.map(x => `<div class="row spread"><span>${esc(prod(x.pid).nom)} ${x.encaisse ? '<span class="badge ok">Encaissé</span>' : ""}</span><strong>${euros(x.du)}</strong></div>
          ${x.encaisse || S.phase !== "ouverte" ? "" : `<div><button class="secondaire petit" data-action="passer-en-ligne" data-num="${c.num}" data-pid="${x.pid}">Payer ${esc(prod(x.pid).nom)} en ligne plutôt</button></div>`}`).join("")}
        <p class="muted" style="margin:0">Réglez directement chaque producteur à son stand (espèces, chèque, ou carte s'il en accepte). Il vous remet sa partie de la commande après paiement. Les bénévoles n'encaissent rien.</p>
      </div>` : ""}
      ${Object.entries(parProducteur(c.lignes)).map(([pidStr, ls]) => {
        const p = prod(+pidStr), place = c.surPlace.includes(+pidStr), payeLigne = c.pu.pids.includes(+pidStr);
        return `<div class="card stack"><div class="row spread"><h3>${esc(p.nom)} ${badge(p)}</h3>
            <span class="row">${place ? '<span class="badge local">Sur place</span>' : '<span class="badge ab">En ligne</span>'}<strong>${euros(montant(ls))}</strong></span></div>
          <ul>${ls.map(l => {
            const nl = c.nonLivres.includes(l.pid);
            return `<li class="${nl ? "strike" : ""}">${l.qte} × ${esc(produit(l.pid).nom)} (${esc(produit(l.pid).unite)}) – ${euros(l.qte * l.prix)}${nl ? ` <span class="badge alerte">Non livré${payeLigne ? ", remboursé" : ""}</span>` : ""}</li>`;
          }).join("")}</ul></div>`;
      }).join("")}
      ${blocReclamation(c)}
      ${blocAnnulation(c)}
      ${blocHistoriqueAnnulations(c)}
      ${blocMandataire(c)}
      <p class="muted">${r.parts.length ? `Votre paiement en ligne est réparti automatiquement entre les producteurs par ${esc(S.paiement.prestataire)}. ` : ""}L'association ne détient jamais l'argent.</p>
      ${S.phase !== "ouverte" ? '<p class="muted">Les commandes sont closes : modification impossible.</p>'
        : dejaPaye ? `<div class="row no-print"><button class="danger" data-action="annuler">Annuler et être remboursé</button></div>
            <p class="muted">Commande déjà payée en ligne : vous pouvez annuler certains articles ci-dessus, ou toute la commande. Pour ajouter des produits, annulez-la puis repassez commande.</p>`
        : `<div class="row no-print"><button class="secondaire" data-action="modifier">Modifier</button>
            <button class="danger" data-action="annuler">Annuler ma commande</button></div>`}`;
  }

  // Page de paiement simulée. Dans l'app réelle, c'est la page sécurisée du prestataire : l'association ne voit jamais la carte.
  function vuePaiement() {
    const c = maCommande();
    if (!c) return `<h1>Paiement</h1><div class="card"><p>Aucune commande à payer.</p><a class="btn" href="#/catalogue">Aller au catalogue</a></div>`;
    const st = statutPU(c);
    if (st === "paye" || st === "sans-objet") return `<h1>Paiement</h1><div class="card"><p>${st === "paye" ? "La partie en ligne de cette commande est déjà payée." : "Rien à payer en ligne : vous réglez vos producteurs sur place vendredi."}</p><a class="btn" href="#/commande">Voir ma commande</a></div>`;
    const r = repartition(c), P = S.paiement, sp = partsSurPlace(c);
    const aPayer = Object.assign({}, r, { parts: r.parts.filter(x => !x.paye), rembourse: 0 });
    return `
      <h1>Paiement de la commande n° ${c.num}</h1>
      <div class="card stack">
        <p class="notice" style="margin:0">Simulation. Dans l'app réelle, vous seriez envoyé sur la page de paiement sécurisée de ${esc(P.prestataire)}. L'association ne voit jamais votre numéro de carte.</p>
        <div class="row spread"><span>${st === "complement" ? "Complément à payer" : "Montant à payer en une fois"}</span><span class="total">${euros(r.reste)}</span></div>
        ${P.quiPaie === "acheteur" ? `<small class="muted">Frais de paiement inclus.</small>` : ""}
        <h3>Répartition automatique entre les producteurs</h3>
        ${tableRepartition(aPayer, true)}
        ${sp.length ? `<p class="muted" style="margin:0">Hors paiement en ligne, à régler sur place vendredi : ${sp.map(x => `${esc(prod(x.pid).nom)} (${euros(x.du)})`).join(", ")}.</p>` : ""}
        ${c.pu.statut === "refuse" ? `<p class="error" role="alert">Paiement refusé par la banque (simulation). Aucun montant n'a été prélevé. Vous pouvez réessayer.</p>` : ""}
        <div class="row">
          <button data-action="payer-ok">Simuler un paiement accepté</button>
          <button class="secondaire" data-action="payer-refus">Simuler un refus de carte</button>
          <a class="btn secondaire" href="#/commande">Payer plus tard</a>
        </div>
        <small class="muted">Payer plus tard reste possible jusqu'à la clôture du ${S.reglages.cloture.jour} ${heure(S.reglages.cloture.heure)}. Sans paiement à cette heure-là, la commande est annulée automatiquement.</small>
      </div>`;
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
          : `<p class="muted" style="margin:0">Vos acheteurs paient uniquement en ligne cette semaine${unique() ? ", dans leur paiement unique" : ""}.</p>`}
        ${unique() ? blocPaiementProducteur(pid) : ""}
        ${aEncaisser.length ? `<div class="notice"><strong>À encaisser sur place : ${euros(totalSurPlace)}</strong> (${aEncaisser.length} commande${aEncaisser.length > 1 ? "s" : ""})
          <ul style="margin:.4rem 0 0">${aEncaisser.map(({ c, ls }) => `<li>${esc(c.acheteur)} : ${euros(montant(ls.filter(l => !c.nonLivres.includes(l.pid))))}</li>`).join("")}</ul></div>` : ""}
      </div>
      <div class="card"><h2 style="margin-top:0">À préparer pour vendredi</h2>
        ${Object.keys(totaux).length ? `<table><thead><tr><th>Produit</th><th>Quantité</th></tr></thead><tbody>
          ${Object.entries(totaux).map(([id, q]) => `<tr><td>${esc(produit(+id).nom)} (${esc(produit(+id).unite)})</td><td><strong>${q}</strong></td></tr>`).join("")}</tbody></table>`
          : '<p class="muted">Aucune commande pour l\'instant.</p>'}
        <p class="row no-print" style="margin-top:.75rem"><button class="secondaire" data-action="imprimer">Imprimer le bon de commande</button></p>
      </div>
      ${blocDemandesProducteur(pid)}
      ${blocReclamationsProducteur(pid)}
      <h2>Par acheteur</h2>
      <p class="muted">${avantJeudi()
        ? `Rupture de stock : déclarez-la avant le ${limiteJeudi()}. L'acheteur est prévenu et remboursé automatiquement.`
        : `Le délai de déclaration des ruptures (${limiteJeudi()}) est passé : un produit manquant compte comme « non livré » dans votre indicateur de fiabilité.`}
        Les frais de paiement d'un remboursement causé par une rupture sont à votre charge.</p>
      ${sc.map(({ c, ls }) => {
        const paye = c.payes.includes(pid);
        const surPlace = c.surPlace.includes(pid);
        // En paiement unique, la part de ce producteur est réglée soit en ligne (pu.pids), soit sur place (encaissée par lui).
        const pu = unique() && !surPlace, puPaye = pu && c.pu.pids.includes(pid);
        const badgePaiement = surPlace ? '<span class="badge local">Paiement sur place</span>'
          : pu ? (puPaye ? '<span class="badge ok">Payé en ligne (paiement unique)</span>' : '<span class="badge attente">Paiement en ligne en attente</span>')
          : '<span class="badge ab">Paiement en ligne</span>';
        return `<div class="card stack">
          <div class="row spread"><h3>${esc(c.acheteur)} ${c.tiers ? '<span class="badge local">Saisie par un bénévole</span>' : ""}
            ${badgePaiement}</h3>
            <span class="ref">${unique() ? refUnique(c.num) : reference(c.num, pid)}</span></div>
          <div class="muted">${c.tel ? esc(c.tel) : "Pas de téléphone"}</div>
          <ul>${ls.map(l => `<li class="${c.nonLivres.includes(l.pid) ? "strike" : ""}">${l.qte} × ${esc(produit(l.pid).nom)} – ${euros(l.qte * l.prix)}
            ${c.nonLivres.includes(l.pid)
              ? (puPaye ? ` <span class="badge alerte">Non livré, remboursé ${euros(l.qte * l.prix)}</span>`
                : ` <span class="badge alerte">Non livré</span> <button class="linklike no-print" data-action="annuler-non-livre" data-num="${c.num}" data-pid="${l.pid}">Annuler le signalement</button>`)
              : ` <button class="linklike no-print" data-action="non-livre" data-num="${c.num}" data-pid="${l.pid}">${avantJeudi() ? "Déclarer une rupture" : puPaye ? "Signaler non livré et rembourser" : "Signaler non livré"}</button>`}</li>`).join("")}</ul>
          <div class="row spread"><strong>${euros(montant(ls.filter(l => !c.nonLivres.includes(l.pid))))}</strong>
            ${pu ? `<span class="muted">${puPaye ? `Votre part versée : <strong>${euros(repartition(c).parts.find(x => x.pid === pid).net)}</strong>` : "Versement après paiement en ligne de l'acheteur"}</span>`
              : `<label class="row"><input type="checkbox" data-action="paye" data-num="${c.num}" ${paye ? "checked" : ""}> ${surPlace ? "Encaissé sur place" : "Payé"}</label>`}</div>
        </div>`;
      }).join("")}
      ${blocAnnulesProducteur(pid)}`;
  }

  // Demandes d'annulation reçues après la clôture : le producteur accepte ou refuse avant jeudi 18 h.
  function blocDemandesProducteur(pid) {
    const liste = [];
    S.commandes.forEach(c => c.demandes.filter(d => d.prod === pid).forEach(d => liste.push({ c, d })));
    if (!liste.length) return "";
    const attente = liste.filter(({ d }) => d.statut === "attente");
    return `<h2>Demandes d'annulation</h2>
      <div class="card stack">
        ${attente.length ? `<p class="notice" style="margin:0"><strong>${attente.length} demande${attente.length > 1 ? "s" : ""} à traiter avant le ${limiteJeudi()}.</strong> Sans réponse, la demande est refusée et la commande reste due.</p>` : ""}
        ${liste.map(({ c, d }) => `<div class="row spread"><span>${esc(c.acheteur)} <span class="muted">n° ${c.num}</span> : ${d.qte} × ${esc(produit(d.pid).nom)} – ${euros(d.qte * d.prix)}</span>
          ${d.statut === "attente" ? `<span class="row no-print"><button class="petit" data-action="repondre-demande" data-num="${c.num}" data-pid="${d.pid}" data-rep="oui">Accepter</button>
            <button class="petit secondaire" data-action="repondre-demande" data-num="${c.num}" data-pid="${d.pid}" data-rep="non">Refuser</button></span>`
          : d.statut === "acceptee" ? '<span class="badge ok">Acceptée</span>' : `<span class="badge alerte">Refusée${d.auto ? " (délai dépassé)" : ""}</span>`}</div>`).join("")}
        <small class="muted">Si vous acceptez, l'acheteur est remboursé, moins les frais de paiement non rendus par le prestataire (à sa charge), et l'article sort de votre bon de commande.</small>
      </div>`;
  }

  // Réclamations des acheteurs : le producteur répond sous 48 h.
  function blocReclamationsProducteur(pid) {
    const liste = [];
    S.commandes.forEach(c => c.reclamations.filter(x => x.prod === pid).forEach(x => liste.push({ c, x })));
    if (!liste.length) return "";
    return `<h2>Réclamations</h2>
      <div class="card stack">${liste.map(({ c, x }) => `<div class="stack">
        <div class="row spread"><span><strong>${esc(c.acheteur)}</strong> <span class="muted">n° ${c.num}</span> : ${esc(produit(x.pid).nom)} – ${euros(x.montant)}</span>${x.statut === "attente" ? "" : statutReclamation(c, x)}</div>
        <div class="muted">${esc(x.motif)} · photo : ${esc(x.photo)} · le ${esc(x.quand)}</div>
        ${x.statut === "attente" ? boutonsDecision(c, x) : ""}</div>`).join("<hr>")}
        <small class="muted">Répondez sous 48 h. Sans réponse, l'association tranche. Un remboursement sur carte est déduit de votre versement.</small>
      </div>`;
  }
  function boutonsDecision(c, x) {
    return `<div class="row no-print">${[["remboursement", "Rembourser"], ["avoir", "Faire un avoir"], ["remplacement", "Remplacer la semaine prochaine"]]
      .map(([dec, lib], i) => `<button class="petit ${i ? "secondaire" : ""}" data-action="decider-reclamation" data-num="${c.num}" data-id="${x.id}" data-dec="${dec}">${lib}</button>`).join("")}</div>`;
  }

  // Indicateur de fiabilité d'un producteur, sur les commandes de la semaine.
  function fiabiliteSemaine(pid) {
    const f = { lignes: 0, livrees: 0, rupturesPrevenues: 0, rupturesNonPrevenues: 0, absences: S.absencesTardives.includes(pid) ? 1 : 0, reclamations: 0 };
    S.commandes.forEach(c => {
      c.lignes.filter(l => produit(l.pid).prod === pid).forEach(l => { f.lignes++; if (!c.nonLivres.includes(l.pid)) f.livrees++; });
      c.ruptures.filter(r => produit(r.pid).prod === pid).forEach(r => { if (r.prevenue) f.rupturesPrevenues++; else f.rupturesNonPrevenues++; });
      f.reclamations += c.reclamations.filter(x => x.prod === pid).length;
    });
    return f;
  }
  const tauxLivre = f => f.lignes ? 100 * f.livrees / f.lignes : 100;
  const pourcent = v => v.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " %";

  function blocFiabilite(pid) {
    const mois = window.DEMO_DATA.analyse.fiabiliteProducteurs[pid], sem = fiabiliteSemaine(pid);
    const ligne = (lib, f) => f ? `<tr><td>${lib}</td><td><strong>${pourcent(tauxLivre(f))}</strong> ${tauxLivre(f) < OBJECTIF_FIABILITE ? '<span class="badge attente">Sous l\'objectif</span>' : ""}</td>
      <td>${f.rupturesPrevenues}</td><td>${f.rupturesNonPrevenues}</td><td>${f.absences}</td><td>${f.reclamations}</td></tr>` : "";
    return `<h2>Votre fiabilité</h2>
      <div class="card stack">
        <div class="table-wrap"><table>
          <thead><tr><th>Période</th><th>Articles livrés</th><th>Ruptures prévenues</th><th>Ruptures non prévenues</th><th>Absences non prévenues</th><th>Réclamations</th></tr></thead>
          <tbody>${ligne(`${esc(window.DEMO_DATA.analyse.mois)} (exemple)`, mois)}${ligne("Cette semaine", sem)}</tbody></table></div>
        <small class="muted">Objectif : ${OBJECTIF_FIABILITE} % d'articles livrés ou plus. C'est un indicateur de suivi, sans sanction : si vous passez en dessous, le bureau prend contact avec vous pour en parler.</small>
      </div>`;
  }

  // Articles annulés par les acheteurs chez ce producteur, avec ce qu'il doit faire (ou non) pour le remboursement.
  function blocAnnulesProducteur(pid) {
    const liste = [];
    S.commandes.forEach(c => (c.annules || []).filter(a => a.prod === pid).forEach(a => liste.push({ c, a })));
    if (!liste.length) return "";
    const aRembourser = liste.filter(({ a }) => a.mode === "sur-place" || a.mode === "producteur");
    return `<h2>Articles annulés par les acheteurs</h2>
      <div class="card stack">
        ${aRembourser.length ? `<p class="notice" style="margin:0"><strong>À rembourser par vous : ${euros(aRembourser.reduce((s, { a }) => s + a.qte * a.prix, 0))}</strong>. Ces articles vous avaient déjà été payés directement.</p>` : ""}
        <div class="table-wrap"><table>
          <thead><tr><th>Acheteur</th><th>Article</th><th>Montant</th><th>Remboursement</th><th>Annulé le</th></tr></thead>
          <tbody>${liste.map(({ c, a }) => `<tr><td>${esc(c.acheteur)} <span class="muted">n° ${c.num}</span></td><td>${a.qte} × ${esc(produit(a.pid).nom)}</td>
            <td>${euros(a.qte * a.prix)}</td><td>${a.fraisPar === "acheteur" ? "Annulation acceptée après la clôture. " : ""}${{ carte: "Remboursé sur la carte, déduit de votre versement", "sur-place": "À rembourser à votre stand vendredi", producteur: `À rembourser par vous (${esc(prod(pid).regleManquant.replace(/\.$/, ""))})`, aucun: "Non payé : rien à faire" }[a.mode]}</td>
            <td>${esc(a.quand)}</td></tr>`).join("")}</tbody></table></div>
        <small class="muted">Ces articles ne sont plus à préparer pour vendredi.</small>
      </div>`;
  }

  // Parts d'un producteur sur les commandes de la semaine, en mode paiement unique.
  // Seulement les parts payées en ligne : les ventes encaissées sur place ne passent pas par le prestataire.
  function partsProducteur(pid) {
    return sousCommandes(pid).map(({ c }) => ({ c, x: repartition(c).parts.find(x => x.pid === pid) })).filter(({ x }) => x);
  }

  function blocPaiementProducteur(pid) {
    const parts = partsProducteur(pid);
    const payees = parts.filter(({ x }) => x.paye);
    const net = payees.reduce((s, { x }) => s + x.net, 0);
    const attente = parts.length - payees.length;
    return `<p style="margin:0">Paiement unique activé : les acheteurs qui paient en ligne le font en une fois pour tout leur panier, et ${esc(S.paiement.prestataire)} vous verse automatiquement votre part.</p>
      <div class="notice"><strong>Versement prévu le ${dateLongue(dateVersement())} : ${euros(net)}</strong>
        (${payees.length} commande${payees.length > 1 ? "s" : ""} payée${payees.length > 1 ? "s" : ""})${attente ? `<br>${attente} commande${attente > 1 ? "s" : ""} en attente de paiement.` : ""}
        <a href="#/p/recap">Voir le détail</a></div>`;
  }

  // Relevé de versement de la semaine pour un producteur.
  function releveVersement(pid) {
    const P = S.paiement;
    const parts = partsProducteur(pid).filter(({ x }) => x.paye);
    if (!parts.length) return `<div class="card"><h2 style="margin-top:0">Votre versement de la semaine</h2><p class="muted">Aucune commande payée pour l'instant.</p></div>`;
    const t = k => parts.reduce((s, { x }) => s + x[k], 0);
    return `<div class="card stack">
      <h2 style="margin-top:0">Votre versement du ${dateLongue(dateVersement())}</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Commande</th><th>Ventes</th><th>Frais de paiement</th><th>Commission</th><th>Remboursé</th><th>Versé</th></tr></thead>
        <tbody>${parts.map(({ c, x }) => `<tr><td>n° ${c.num} · ${esc(c.acheteur)}</td><td>${euros(x.brut)}</td><td>${x.frais ? "−" + euros(x.frais) : "–"}</td><td>${x.commission ? "−" + euros(x.commission) : "–"}</td><td>${x.rembourse ? "−" + euros(x.rembourse) : "–"}</td><td>${euros(x.net)}</td></tr>`).join("")}
          <tr><th>Total</th><th>${euros(t("brut"))}</th><th>${t("frais") ? "−" + euros(t("frais")) : "–"}</th><th>${t("commission") ? "−" + euros(t("commission")) : "–"}</th><th>${t("rembourse") ? "−" + euros(t("rembourse")) : "–"}</th><th>${euros(t("net"))}</th></tr></tbody></table></div>
      <small class="muted">Virement de ${esc(P.prestataire)} sur votre compte bancaire. ${P.quiPaie === "producteurs" ? `Frais de paiement répartis au prorata de vos ventes (exemple : ${P.taux.toLocaleString("fr-FR")} % + ${euros(P.fixe)} par paiement).` : P.quiPaie === "association" ? "Les frais de paiement sont pris en charge par l'association." : "Les frais de paiement sont payés par l'acheteur."}</small>
    </div>`;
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
        ${unique() ? `<h2>Compte de paiement</h2>
          ${p.valide ? `<p><span class="badge ok">Vérifié</span> Compte ${esc(S.paiement.prestataire)} actif. Vos parts sont versées chaque lundi sur votre compte bancaire.</p>`
            : `<p><span class="badge attente">Vérification en cours</span> ${esc(S.paiement.prestataire)} vérifie votre identité, votre SIRET et votre RIB. Vous recevrez des paiements une fois le compte validé.</p>`}
          <p class="muted">L'association ne voit ni vos coordonnées bancaires ni vos pièces d'identité : c'est le prestataire de paiement qui les vérifie et les conserve.</p>
          <p><button class="secondaire" data-action="demo">Gérer mon compte de paiement</button></p>`
        : `<h2>Moyens de paiement</h2>
        <ul>${p.paiements.map(m => `<li>${esc(m.libelle)} : <span class="ref">${esc(m.valeur)}</span></li>`).join("")}</ul>`}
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
      ${unique() ? releveVersement(pid) : ""}
      ${blocFiabilite(pid)}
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
      .filter(c => !rechercheRetrait || (c.acheteur + " " + c.mandataire).toLowerCase().includes(rechercheRetrait.toLowerCase()));
    const nbSous = S.commandes.reduce((s, c) => s + Object.keys(parProducteur(c.lignes)).length, 0);
    const nbRemis = S.commandes.reduce((s, c) => s + c.remis.length, 0);
    const entete = `
      <div class="row spread"><h1>Retrait du ${dateLongue(VENDREDI)}</h1>
        <div class="row no-print">
          <button class="secondaire" data-action="imprimer">Imprimer (PDF)</button>
          <button class="${S.horsLigne ? "" : "secondaire"}" data-action="hors-ligne">${S.horsLigne ? "Revenir en ligne" : "Simuler hors ligne"}</button>
        </div></div>
      <p class="notice">Rappel : les bénévoles ne manipulent jamais d'argent. Un acheteur qui n'a pas payé règle directement le producteur, selon sa règle.</p>
      ${apresRetrait() ? `<p class="notice">Créneau terminé (${heure(S.reglages.retrait.fin)}). Marquez « Non retiré » les commandes qui restent : elles restent dues et les produits frais sont donnés à la structure solidaire.</p>`
        : `<p class="muted">Le bouton « Non retiré » apparaît à la fin du créneau (${heure(S.reglages.retrait.fin)}).</p>`}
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
        <div class="row spread"><h3>${esc(c.acheteur)} ${c.tiers ? '<span class="badge local">Sans compte</span>' : ""}
            ${nbNonRetraits(c.acheteur) ? `<span class="badge ${enLigneObligatoire(c.acheteur) ? "alerte" : "attente"}">${nbNonRetraits(c.acheteur)} non retirée${nbNonRetraits(c.acheteur) > 1 ? "s" : ""} en 3 mois</span>` : ""}</h3>
          <span class="row"><span class="muted">n° ${c.num}</span>
          ${c.nonRetire ? `<span class="badge alerte">Non retiré : produits frais donnés</span> <button class="linklike no-print" data-action="annuler-non-retire" data-num="${c.num}">Finalement retiré</button>`
            : toutFait ? '<span class="badge ok">Tout remis</span>'
            : `${remettables.length ? `<button class="petit no-print" data-action="tout-remis" data-num="${c.num}">${enAttente.length ? "Remettre le reste" : "Tout remettre"}</button>` : ""}
              ${apresRetrait() ? `<button class="petit danger no-print" data-action="non-retire" data-num="${c.num}">Non retiré</button>` : ""}`}</span></div>
        ${c.mandataire ? `<div><span class="badge local">Retrait par : ${esc(c.mandataire)}</span></div>` : ""}
        ${Object.entries(g).map(([pidStr, ls]) => {
          const pid = +pidStr, fait = c.remis.includes(pid), attente = enAttente.includes(pid);
          const du = montant(ls.filter(l => !c.nonLivres.includes(l.pid)));
          return `<label class="pickup card ${fait ? "done" : ""}" style="margin:0">
            <input type="checkbox" data-action="remis" data-num="${c.num}" data-pid="${pid}" ${fait ? "checked" : ""} ${attente ? "disabled" : ""}>
            <span><strong>${esc(prod(pid).nom)}</strong> ${c.payes.includes(pid) ? '<span class="badge ok">Payé</span>'
              : attente ? `<span class="badge local">Paiement sur place : ${euros(du)}</span><br><span class="muted">Envoyer l'acheteur au stand du producteur (${esc(prod(pid).nom)}) : il encaisse et remet la commande lui-même.</span>`
              : unique() ? `<span class="badge attente">Paiement en attente</span><br><span class="muted">Le lien de paiement a été envoyé à l'acheteur. Il peut payer sur son téléphone avant de repartir.</span>`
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
        <p class="muted">La commande sera marquée « saisie par un bénévole ». ${unique() ? "L'adhérent paie sur place les producteurs présents. Pour les autres, il reçoit un lien de paiement unique par SMS ou par e-mail, à régler avant le retrait. Les bénévoles n'encaissent rien." : "L'adhérent paiera chaque producteur directement (au retrait ou par virement)."}</p>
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
    const sousObjectif = S.producteurs.filter(p => { const f = window.DEMO_DATA.analyse.fiabiliteProducteurs[p.id]; return f && tauxLivre(f) < OBJECTIF_FIABILITE; });
    return `
      <h1>Tableau de bord, semaine ${SEMAINE}</h1>
      <div class="grid">
        <div class="card"><div class="muted">Commandes</div><div class="total">${S.commandes.length}</div></div>
        <div class="card"><div class="muted">Volume total (pour information)</div><div class="total">${euros(total)}</div><small>${unique() ? `Payé en une fois par les acheteurs, réparti par ${esc(S.paiement.prestataire)}. L'association ne détient jamais les fonds.` : "Payé directement aux producteurs, jamais à l'association."}</small></div>
        ${unique() ? `<div class="card"><div class="muted">Commandes en attente de paiement</div><div class="total">${S.commandes.filter(c => resteEnLigne(c).length).length}</div><small><a href="#/a/paiements">Voir les paiements</a></small></div>` : ""}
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
        ${blocAdminReclamations()}
        ${sousObjectif.map(p => `<p><span class="badge attente">Fiabilité</span> ${esc(p.nom)} : ${pourcent(tauxLivre(window.DEMO_DATA.analyse.fiabiliteProducteurs[p.id]))} d'articles livrés en ${esc(window.DEMO_DATA.analyse.mois)}, sous l'objectif de ${OBJECTIF_FIABILITE} %. Prendre contact pour en parler. <a href="#/a/analyse">Voir l'analyse</a></p>`).join("")}
        ${!attente.length && !certs.length && !ruptures.length && !reclamationsEnAttente().length && !sousObjectif.length ? '<p class="muted">Rien à signaler.</p>' : ""}
      </div>
      <div class="row no-print"><button class="secondaire" data-action="demo">Exporter les commandes (tableur)</button></div>`;
  }

  function reclamationsEnAttente() {
    const liste = [];
    S.commandes.forEach(c => c.reclamations.filter(x => x.statut === "attente").forEach(x => liste.push({ c, x })));
    return liste;
  }
  // Réclamations sans réponse : l'association peut trancher à la place du producteur.
  function blocAdminReclamations() {
    return reclamationsEnAttente().map(({ c, x }) => `<div class="stack"><p style="margin:0"><span class="badge alerte">Réclamation</span>
      ${esc(c.acheteur)} (n° ${c.num}) : ${esc(produit(x.pid).nom)} chez ${esc(prod(x.prod).nom)}, ${esc(x.motif.toLowerCase())}. En attente de réponse du producteur depuis le ${esc(x.quand)}.</p>
      <small class="muted">Sans réponse sous 48 h, l'association tranche :</small>${boutonsDecision(c, x)}</div>`).join("");
  }

  function vueAPaiements() {
    const P = S.paiement, u = unique();
    const payees = S.commandes.filter(c => c.pu.pids.length && repartition(c).parts.some(x => x.paye));
    const attente = S.commandes.filter(c => resteEnLigne(c).length);
    const reps = payees.map(c => repartition(c));
    const encaisse = reps.reduce((s, r) => s + r.encaisse, 0);
    const frais = reps.reduce((s, r) => s + r.fraisPaye, 0);
    const commission = reps.reduce((s, r) => s + r.commissionPaye, 0);
    // Ventes réglées sur place : hors prestataire, encaissées directement par les producteurs présents.
    const surPlaceTotal = S.commandes.reduce((s, c) => s + partsSurPlace(c).reduce((a, x) => a + x.du, 0), 0);
    const surPlaceEncaisse = S.commandes.reduce((s, c) => s + partsSurPlace(c).filter(x => x.encaisse).reduce((a, x) => a + x.du, 0), 0);
    const rembourse = reps.reduce((s, r) => s + r.rembourseAcheteur, 0);
    const fraisAsso = arrondi(S.fraisAsso + reps.reduce((s, r) => s + r.fraisAsso, 0));
    const fraisAcheteurs = reps.reduce((s, r) => s + r.fraisAcheteur, 0);
    // Total par producteur, toutes commandes payées confondues.
    const parProd = {};
    reps.forEach(r => r.parts.filter(x => x.paye).forEach(x => {
      const t = parProd[x.pid] || (parProd[x.pid] = { brut: 0, frais: 0, commission: 0, rembourse: 0, net: 0, n: 0 });
      ["brut", "frais", "commission", "rembourse", "net"].forEach(k => { t[k] += x[k]; });
      t.n++;
    }));
    const champ = (k, label, step, suffixe) => `<label class="field">${label}<span class="row" style="gap:.3rem"><input type="number" min="0" step="${step}" data-pchamp="${k}" value="${P[k]}" style="width:6rem">${suffixe}</span></label>`;
    return `
      <h1>Paiements</h1>
      <div class="card stack">
        <h2 style="margin-top:0">Mode de paiement</h2>
        <label class="field">Comment les acheteurs paient-ils ?
          <select data-action="mode-paiement">
            <option value="unique" ${u ? "selected" : ""}>Paiement unique, réparti automatiquement entre les producteurs</option>
            <option value="direct" ${u ? "" : "selected"}>Paiement direct à chaque producteur (lien, virement ou sur place)</option>
          </select></label>
        <p class="muted" style="margin:0">Démo : changez de mode pour comparer les deux fonctionnements devant le CA. Les commandes en cours suivent le mode choisi.</p>
      </div>
      ${u ? `
      <div class="card stack">
        <h2 style="margin-top:0">Comment l'argent circule</h2>
        <ol style="margin:0">
          <li>L'acheteur paie <strong>une fois</strong> par carte, sur la page sécurisée de ${esc(P.prestataire)}.</li>
          <li>${esc(P.prestataire)} garde les fonds sur des comptes protégés, au nom de chaque producteur. <strong>L'association ne les détient jamais.</strong></li>
          <li>Chaque producteur reçoit sa part par virement le lundi qui suit le retrait, ${P.quiPaie === "producteurs" ? "frais de paiement déduits" : "sans frais déduits"}${P.commission ? `, moins ${P.commission.toLocaleString("fr-FR")} % de commission pour l'association` : ""}.</li>
          <li>Un produit non livré est remboursé à l'acheteur, sur la part du producteur concerné uniquement.</li>
          <li><strong>Frais d'un remboursement</strong> (la part que le prestataire ne rend pas) : à la charge de celui qui en est la cause.
            <div class="table-wrap" style="margin-top:.4rem"><table><thead><tr><th>Cause</th><th>Qui paie</th></tr></thead><tbody>
              <tr><td>Annulation avant la clôture</td><td>L'association</td></tr>
              <tr><td>Annulation après la clôture, acceptée par le producteur</td><td>L'acheteur (déduit du remboursement)</td></tr>
              <tr><td>Rupture, produit non livré ou réclamation</td><td>Le producteur</td></tr>
              <tr><td>Producteur absent, l'acheteur doit payer un complément</td><td>Le producteur (part fixe du complément)</td></tr>
              <tr><td>Commande non retirée</td><td>Pas de remboursement</td></tr></tbody></table></div></li>
          <li><strong>Exception : le paiement sur place.</strong> Si un producteur confirme sa présence le vendredi, l'acheteur peut choisir de le payer directement à son stand. Sa part sort alors du paiement en ligne. S'il annule sa présence, ses acheteurs sont prévenus et sa part rejoint leur paiement en ligne.</li>
        </ol>
      </div>
      <div class="card stack">
        <h2 style="margin-top:0">Réglages</h2>
        <div class="row" style="align-items:flex-end">
          <label class="field">Prestataire (exemple)
            <select data-pchamp="prestataire">${["Stripe Connect", "Mangopay", "Lemonway"].map(n => `<option ${P.prestataire === n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          ${champ("taux", "Frais : pourcentage", "0.1", "%")}
          ${champ("fixe", "Frais : part fixe", "0.05", "€ par paiement")}
          ${champ("commission", "Commission association", "0.5", "%")}
          <label class="field">Qui paie les frais ?
            <select data-pchamp="quiPaie">
              <option value="producteurs" ${P.quiPaie === "producteurs" ? "selected" : ""}>Les producteurs, au prorata</option>
              <option value="association" ${P.quiPaie === "association" ? "selected" : ""}>L'association</option>
              <option value="acheteur" ${P.quiPaie === "acheteur" ? "selected" : ""}>L'acheteur (frais de service)</option>
            </select></label>
        </div>
        <p class="notice" style="margin:0">Les frais affichés sont des <strong>valeurs d'exemple</strong>. Remplacez-les par la grille à jour du prestataire retenu avant de présenter les chiffres.</p>
      </div>
      <div class="grid">
        <div class="card"><div class="muted">Payé par les acheteurs</div><div class="total">${euros(encaisse)}</div><small>${payees.length} paiement${payees.length > 1 ? "s" : ""} unique${payees.length > 1 ? "s" : ""}</small></div>
        <div class="card"><div class="muted">Frais de paiement</div><div class="total">${euros(frais)}</div><small>${{ producteurs: "Payés par les producteurs", association: "À la charge de l'association", acheteur: "Payés par les acheteurs" }[P.quiPaie]}</small></div>
        <div class="card"><div class="muted">Remboursements</div><div class="total">${euros(rembourse)}</div><small>Non livrés, annulations et réclamations</small></div>
        <div class="card"><div class="muted">Frais de remboursement pour l'association</div><div class="total">${euros(fraisAsso)}</div><small>Annulations avant la clôture.${fraisAcheteurs ? ` ${euros(fraisAcheteurs)} retenus aux acheteurs (annulations après la clôture).` : ""}</small></div>
        <div class="card"><div class="muted">Commission association</div><div class="total">${euros(commission)}</div>${P.quiPaie === "association" ? `<small>Solde après frais : ${euros(commission - frais)}</small>` : ""}</div>
        <div class="card"><div class="muted">Sur place (hors prestataire)</div><div class="total">${euros(surPlaceTotal)}</div><small>${euros(surPlaceEncaisse)} déjà encaissés par les producteurs présents</small></div>
        <div class="card"><div class="muted">En attente de paiement en ligne</div><div class="total">${attente.length}</div><small>${attente.map(c => esc(c.acheteur)).join(", ") || "Aucune"}</small></div>
      </div>
      <h2>Versements aux producteurs du ${dateLongue(dateVersement())}</h2>
      ${Object.keys(parProd).length ? `<div class="table-wrap"><table>
        <thead><tr><th>Producteur</th><th>Commandes</th><th>Ventes</th><th>Frais</th><th>Commission</th><th>Remboursé</th><th>À verser</th></tr></thead>
        <tbody>${Object.entries(parProd).map(([pid, t]) => `<tr><td>${esc(prod(+pid).nom)}</td><td>${t.n}</td><td>${euros(t.brut)}</td><td>${t.frais ? "−" + euros(t.frais) : "–"}</td><td>${t.commission ? "−" + euros(t.commission) : "–"}</td><td>${t.rembourse ? "−" + euros(t.rembourse) : "–"}</td><td><strong>${euros(t.net)}</strong></td></tr>`).join("")}</tbody></table></div>`
        : '<div class="card"><p class="muted">Aucune commande payée pour l\'instant.</p></div>'}
      <h2>Détail par commande</h2>
      ${payees.map(c => `<div class="card stack"><div class="row spread"><h3>n° ${c.num} · ${esc(c.acheteur)}</h3><span class="row"><span class="ref">${refUnique(c.num)}</span> <strong>${euros(repartition(c).totalAcheteur)}</strong></span></div>${tableRepartition(repartition(c))}</div>`).join("")}`
      : `<div class="card"><p>Mode actuel : chaque acheteur paie chaque producteur séparément, avec le lien, le RIB ou sur place. L'association ne voit pas les paiements ; les producteurs les pointent eux-mêmes.</p></div>`}`;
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
        ${[["avant-jeudi", `Clôture (${S.reglages.cloture.jour} ${heure(S.reglages.cloture.heure)})`], ["apres-jeudi", `Après ${limiteJeudi()}`],
          ["apres-retrait", `Fin du retrait (vendredi ${heure(S.reglages.retrait.fin)})`], ["reclamations-closes", `Fin des réclamations (${limiteReclamation()})`]]
          .map(([m, lib]) => `<button class="${S.phase === "close" && S.moment === m ? "" : "secondaire"}" data-action="phase" data-phase="close" data-moment="${m}">${lib}</button>`).join("")}
        <button class="${S.phase === "annulee" ? "" : "secondaire"}" data-action="phase" data-phase="annulee">Annuler cette semaine</button>
      </div>
      <p class="muted">À la clôture, chaque producteur reçoit son bon de commande par e-mail (voir « E-mails envoyés ») et les commandes non payées en ligne sont annulées. Après ${limiteJeudi()}, les demandes d'annulation sans réponse sont refusées.</p>`;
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
        ${unique() ? `<h2>Paiement</h2><p>Les paiements sont traités par ${esc(S.paiement.prestataire)}, établissement de paiement agréé (dénomination et numéro d'agrément à compléter). L'acheteur paie en une fois ; le prestataire répartit les fonds sur le compte de chaque producteur. Les fonds ne transitent jamais par l'association${S.paiement.commission ? `, qui perçoit une commission de ${S.paiement.commission.toLocaleString("fr-FR")} % pour couvrir ses frais de fonctionnement` : ""}. Un produit non livré est remboursé sur le moyen de paiement utilisé.</p>` : ""}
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

      <div class="card stack"><h3>Fiabilité des producteurs</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Producteur</th><th>Articles livrés</th><th>Ruptures prévenues</th><th>Ruptures non prévenues</th><th>Absences non prévenues</th><th>Réclamations</th></tr></thead>
          <tbody>${Object.entries(A.fiabiliteProducteurs).map(([pid, f]) => `<tr><td>${esc(prod(+pid).nom)}</td>
            <td><strong>${pourcent(tauxLivre(f))}</strong> ${tauxLivre(f) < OBJECTIF_FIABILITE ? '<span class="badge attente">Prendre contact</span>' : ""}</td>
            <td>${f.rupturesPrevenues}</td><td>${f.rupturesNonPrevenues}</td><td>${f.absences}</td><td>${f.reclamations}</td></tr>`).join("")}</tbody></table></div>
        <small>Objectif : ${OBJECTIF_FIABILITE} % d'articles livrés. Indicateur de suivi, sans sanction : sous l'objectif, le bureau prend contact avec le producteur pour en parler. Chaque producteur ne voit que ses propres chiffres.</small></div>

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
          toast(`${concernes.length} acheteur(s) avaient choisi de vous payer sur place. Décochez à nouveau pour confirmer : ils seront invités à payer en ligne.${S.phase !== "ouverte" ? " Après la clôture, cette absence compte dans votre fiabilité et les frais du paiement complémentaire sont à votre charge." : ""}`);
          setTimeout(() => { delete el.dataset.arme; }, 5000);
          return;
        }
        S.presents = S.presents.filter(x => x !== pid);
        if (S.phase !== "ouverte" && !S.absencesTardives.includes(pid)) S.absencesTardives.push(pid);
        concernes.forEach(c => {
          c.surPlace = c.surPlace.filter(x => x !== pid);
          // L'acheteur avait déjà payé le reste en ligne : il doit payer un complément, dont la part fixe revient à ce producteur.
          if (c.pu.pids.length && !c.complementPar.includes(pid)) c.complementPar.push(pid);
          // En paiement unique, sa part rejoint le paiement en ligne de l'acheteur (complément si celui-ci avait déjà payé).
          email(c.acheteur, unique()
            ? `${prod(pid).nom} ne sera pas présent : ${euros(repartition(c).reste)} à payer en ligne`
            : `${prod(pid).nom} ne sera pas présent : merci de payer en ligne`);
        });
        toast(concernes.length ? `${concernes.length} acheteur(s) prévenu(s) de payer en ligne.` : "Absence enregistrée : paiement en ligne uniquement.");
      }
      rendre();
    },
    "passer-en-ligne"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num), pid = +el.dataset.pid;
      c.surPlace = c.surPlace.filter(x => x !== pid);
      email(prod(pid).nom, `Commande n° ${c.num} : ${c.acheteur} paiera en ligne`);
      if (unique()) {
        toast(`${prod(pid).nom} est ajouté à votre paiement en ligne. Le producteur en est informé.`);
        location.hash = "#/paiement";
      } else toast(`Vous paierez ${prod(pid).nom} en ligne. Le producteur en est informé.`);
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
      else {
        c = { num: S.prochainNum++, acheteur: ACHETEUR_DEMO.nom, tel: ACHETEUR_DEMO.tel, tiers: false, saisiePar: "", lignes, payes: [], remis: [], nonLivres: [], surPlace: [],
          pu: { statut: "attente", pids: [] }, rembourse: [], annules: [], demandes: [], ruptures: [], reclamations: [], complementPar: [], mandataire: "", _unique: unique(), _direct: { payes: [], surPlace: [] } };
        S.commandes.push(c);
      }
      // Sur place : seulement chez un producteur qui a confirmé sa présence. Sinon, paiement en ligne.
      c.surPlace = Object.keys(parProducteur(lignes)).map(Number)
        .filter(pid => choisitSurPlace(pid) && !c.payes.includes(pid));
      S.panier = {}; S.cgu = false; S.choixPaiement = {};
      email(ACHETEUR_DEMO.nom, `Confirmation de votre commande n° ${c.num}`);
      c.surPlace.forEach(pid => email(prod(pid).nom, `Commande n° ${c.num} : ${c.acheteur} vous paiera sur place vendredi`));
      S.flash = modification ? "Modifications enregistrées." : "Commande enregistrée.";
      location.hash = unique() && resteEnLigne(c).length ? "#/paiement" : "#/commande";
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
      annulerCommande(maCommande());
    },
    "sel-annul"(el) {
      const pid = +el.dataset.pid;
      selAnnul = el.checked ? [...new Set([...selAnnul, pid])] : selAnnul.filter(x => x !== pid);
      rendre();
    },
    "annuler-articles"(el) {
      const c = maCommande();
      if (!c || S.phase !== "ouverte") return;
      const sel = c.lignes.filter(l => selAnnul.includes(l.pid));
      if (!sel.length) return;
      if (!confirmer(el, sel.length === c.lignes.length ? "Confirmer : annuler toute la commande" : `Confirmer l'annulation de ${sel.length} article${sel.length > 1 ? "s" : ""}`)) return;
      if (sel.length === c.lignes.length) return annulerCommande(c);
      // Avant la clôture, les frais non rendus par le prestataire sont pris en charge par l'association.
      const resume = annulerLignes(c, sel, "association");
      email(ACHETEUR_DEMO.nom, `Annulation partielle de votre commande n° ${c.num}`);
      selAnnul = [];
      S.flash = "";
      toast(`Articles annulés. ${resume}`);
      rendre();
    },
    "demander-annulation"(el) {
      const c = maCommande();
      if (!c || S.phase !== "close" || !avantJeudi()) return;
      const sel = c.lignes.filter(l => selAnnul.includes(l.pid) && !c.demandes.some(d => d.pid === l.pid && d.statut === "attente"));
      if (!sel.length) return;
      if (!confirmer(el, `Confirmer la demande (${sel.length} article${sel.length > 1 ? "s" : ""})`)) return;
      const quand = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
      const parProd = {};
      sel.forEach(l => {
        const prodId = produit(l.pid).prod;
        c.demandes.push({ pid: l.pid, prod: prodId, qte: l.qte, prix: l.prix, statut: "attente", quand });
        (parProd[prodId] = parProd[prodId] || []).push(l);
      });
      Object.entries(parProd).forEach(([prodId, ls]) => email(prod(+prodId).nom,
        `Demande d'annulation de ${c.acheteur} (n° ${c.num}) : ${ls.map(l => `${l.qte} × ${produit(l.pid).nom}`).join(", ")}. Réponse avant le ${limiteJeudi()}`));
      selAnnul = [];
      S.flash = "";
      toast(`Demande envoyée. Le producteur répond avant le ${limiteJeudi()} ; vous serez prévenu par e-mail.`);
      rendre();
    },
    "repondre-demande"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      const d = c && c.demandes.find(x => x.pid === +el.dataset.pid && x.statut === "attente");
      if (!d) return;
      if (el.dataset.rep === "oui") {
        if (!confirmer(el, "Confirmer : accepter")) return;
        d.statut = "acceptee";
        const ligne = c.lignes.find(l => l.pid === d.pid);
        const resume = ligne ? annulerLignes(c, [ligne], "acheteur") : "";
        email(c.acheteur, `Demande d'annulation acceptée : ${produit(d.pid).nom}. ${resume}`);
        toast(`Demande acceptée. ${c.acheteur} est prévenu(e) : ${resume.replace(/^./, x => x.toLowerCase())}`);
      } else {
        d.statut = "refusee";
        email(c.acheteur, `Demande d'annulation refusée : ${produit(d.pid).nom}. L'article reste dû`);
        toast(`Demande refusée. ${c.acheteur} est prévenu(e) : l'article reste dû.`);
      }
      rendre();
    },
    mandataire(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      c.mandataire = document.getElementById("mandataire").value.trim();
      toast(c.mandataire ? `${c.mandataire} pourra retirer votre commande. Les bénévoles verront son nom.` : "Personne désignée retirée.");
      rendre();
    },
    reclamer(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      if (!c || !reclamationsOuvertes()) return;
      const fichier = document.getElementById("recl-photo").files[0];
      if (!fichier) return toast("Ajoutez une photo du produit pour envoyer la réclamation.");
      const pid = +document.getElementById("recl-article").value, ligne = c.lignes.find(l => l.pid === pid);
      const x = { id: Date.now(), pid, prod: produit(pid).prod, motif: document.getElementById("recl-motif").value, photo: fichier.name,
        montant: ligne.qte * ligne.prix, quand: new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }), statut: "attente" };
      c.reclamations.push(x);
      email(prod(x.prod).nom, `Réclamation de ${c.acheteur} (n° ${c.num}) : ${produit(pid).nom}, ${x.motif.toLowerCase()}. Réponse sous 48 h`);
      toast(`Réclamation envoyée à ${prod(x.prod).nom}. Réponse sous 48 h, sinon l'association tranche.`);
      rendre();
    },
    "decider-reclamation"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      const x = c && c.reclamations.find(r => r.id === +el.dataset.id && r.statut === "attente");
      if (!x) return;
      x.statut = el.dataset.dec;
      x.par = S.role === "admin" ? "association" : "producteur";
      const carte = modeRemboursement(c, x.prod) === "carte";
      if (x.statut === "remboursement" && carte) c.rembourse.push({ pid: x.pid, montant: x.montant, quand: x.quand, motif: "reclamation" });
      const texte = { remboursement: carte ? `${euros(x.montant)} remboursés sur votre carte` : `${prod(x.prod).nom} vous rembourse ${euros(x.montant)}`,
        avoir: `avoir de ${euros(x.montant)} chez ${prod(x.prod).nom}`, remplacement: "produit remplacé la semaine prochaine" }[x.statut];
      email(c.acheteur, `Réclamation sur ${produit(x.pid).nom} : ${texte}`);
      if (x.par === "association") email(prod(x.prod).nom, `Réclamation de ${c.acheteur} tranchée par l'association : ${texte}`);
      toast(`Réclamation traitée : ${texte}. ${c.acheteur} est prévenu(e).`);
      rendre();
    },
    "non-retire"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      if (!c || !apresRetrait()) return;
      if (!confirmer(el, "Confirmer : non retiré")) return;
      c.nonRetire = true;
      const liste = S.nonRetraits[c.acheteur] = S.nonRetraits[c.acheteur] || [];
      liste.push(new Date().toLocaleDateString("fr-FR"));
      // La commande reste due : ce qui devait être payé sur place passe dans le paiement en ligne.
      const aPayer = c.surPlace.filter(pid => !c.payes.includes(pid));
      if (unique() && aPayer.length) {
        c.surPlace = c.surPlace.filter(pid => c.payes.includes(pid));
        email(c.acheteur, `Commande n° ${c.num} non retirée : lien de paiement de ${euros(repartition(c).reste)} pour la partie due`);
      }
      email(c.acheteur, `Commande n° ${c.num} non retirée : elle reste due, les produits frais ont été donnés`);
      const bloque = liste.length >= NON_RETRAITS_MAX;
      if (bloque) email(c.acheteur, "Paiement en ligne désormais obligatoire à la commande");
      toast(`${c.acheteur} : commande non retirée, produits frais donnés.${bloque ? ` ${liste.length} non-retraits en 3 mois : paiement en ligne obligatoire pour ses prochaines commandes.` : ""}`);
      rendre();
    },
    "annuler-non-retire"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      c.nonRetire = false;
      (S.nonRetraits[c.acheteur] || []).pop();
      toast(`${c.acheteur} : marqué comme retiré.`);
      rendre();
    },
    "payer-ok"() {
      const c = maCommande();
      if (!c) return;
      const nouveaux = resteEnLigne(c);
      const montantPaye = repartition(c).reste;
      c.pu = { statut: "paye", quand: new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }),
        n: (c.pu.n || 0) + 1, pids: [...new Set([...c.pu.pids, ...nouveaux])] };
      c.payes = [...new Set([...c.payes, ...nouveaux])];
      const r = repartition(c);
      email(c.acheteur, `Reçu de paiement : ${euros(montantPaye)} (commande n° ${c.num})`);
      r.parts.filter(x => nouveaux.includes(x.pid)).forEach(x => email(prod(x.pid).nom, `Commande n° ${c.num} payée : ${euros(x.net)} vous seront versés le ${dateLongue(dateVersement())}`));
      S.flash = "Paiement accepté.";
      location.hash = "#/commande";
      rendre();
    },
    "payer-refus"() {
      const c = maCommande();
      if (!c) return;
      c.pu.statut = "refuse";
      toast("Paiement refusé (simulation). Rien n'a été prélevé.");
      rendre();
    },
    "mode-paiement"(el) {
      appliquerMode(S, el.value);
      toast(el.value === "unique" ? "Paiement unique activé." : "Retour au paiement direct à chaque producteur.");
      rendre();
    },
    "reglage-paiement"(el) {
      const champ = el.dataset.pchamp;
      S.paiement[champ] = el.type === "number" ? Math.max(0, +el.value || 0) : el.value;
      toast("Réglage enregistré.");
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
      const ligne = c.lignes.find(l => l.pid === +el.dataset.pid);
      const aRembourser = unique() && c.pu.pids.includes(produit(ligne.pid).prod) && !c.surPlace.includes(produit(ligne.pid).prod) ? ligne.qte * ligne.prix : 0;
      if (!confirmer(el, aRembourser ? `Confirmer : rembourser ${euros(aRembourser)} à ${c.acheteur}` : `Confirmer : prévenir ${c.acheteur}`)) return;
      c.nonLivres.push(+el.dataset.pid);
      const prevenue = avantJeudi();
      c.ruptures.push({ pid: +el.dataset.pid, prevenue, quand: new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) });
      email(c.acheteur, `${prevenue ? "Rupture" : "Produit non livré"} : ${produit(+el.dataset.pid).nom}`);
      if (aRembourser) {
        c.rembourse.push({ pid: ligne.pid, montant: aRembourser, quand: new Date().toLocaleString("fr-FR") });
        email(c.acheteur, `Remboursement de ${euros(aRembourser)} sur votre carte`);
      }
      toast(`${prevenue ? "Rupture déclarée. " : "Non livré, hors délai du jeudi (compte dans votre fiabilité). "}${aRembourser ? `${euros(aRembourser)} remboursés à ${c.acheteur}, déduits de votre versement.` : `${c.acheteur} est prévenu(e) par e-mail.`}`);
      rendre();
    },
    "annuler-non-livre"(el) {
      const c = S.commandes.find(x => x.num === +el.dataset.num);
      c.nonLivres = c.nonLivres.filter(pid => pid !== +el.dataset.pid);
      c.ruptures = c.ruptures.filter(r => r.pid !== +el.dataset.pid);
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
      const ct = { num: S.prochainNum++, acheteur: tiers.nom.trim(), tel: tiers.tel.trim(), tiers: true, saisiePar: "Bénévole", lignes, payes: [], remis: [], nonLivres: [], surPlace,
        pu: { statut: "attente", pids: [] }, rembourse: [], annules: [], demandes: [], ruptures: [], reclamations: [], complementPar: [], mandataire: "", _unique: unique(), _direct: { payes: [], surPlace: [] } };
      S.commandes.push(ct);
      const enLigneTiers = unique() && resteEnLigne(ct).length;
      if (enLigneTiers) email(ct.acheteur, `Lien de paiement : ${euros(repartition(ct).reste)} pour votre commande`);
      toast(`Commande enregistrée pour ${ct.acheteur}.${surPlace.length ? ` Paiement sur place : ${surPlace.map(pid => prod(pid).nom).join(", ")}.` : ""}${enLigneTiers ? " Un lien de paiement unique lui est envoyé pour le reste." : ""}`);
      tiers = { nom: "", tel: "", commune: "", panier: {} };
      location.hash = "#/b/retrait";
      rendre();
    },
    phase(el) {
      const avant = S.phase, cible = el.dataset.phase, moment = el.dataset.moment || "avant-jeudi";
      if (cible === avant && (cible !== "close" || moment === S.moment)) return;
      if (cible === "close" && avant !== "close" && !confirmer(el, "Confirmer : clôturer et envoyer les bons de commande")) return;
      if (cible === "annulee" && !confirmer(el, `Confirmer : prévenir ${S.commandes.length} acheteurs`)) return;
      S.phase = cible;
      const msg = [];
      if (cible === "close") {
        if (avant !== "close") {
          // Paiement en ligne non fait à la clôture : la commande est annulée et le stock rendu (sauf saisie par un bénévole).
          const nonPayees = unique() ? S.commandes.filter(c => !c.tiers && enLigne(c).length && !c.pu.pids.length) : [];
          nonPayees.forEach(c => {
            email(c.acheteur, `Commande n° ${c.num} annulée : non payée à la clôture`);
            c.surPlace.forEach(pid => email(prod(pid).nom, `Commande n° ${c.num} annulée (non payée) : rien à encaisser sur place`));
          });
          S.commandes = S.commandes.filter(c => !nonPayees.includes(c));
          S.producteurs.filter(p => sousCommandes(p.id).length).forEach(p => email(p.nom, `Bon de commande de la semaine ${SEMAINE}`));
          msg.push("Semaine clôturée : les bons de commande seraient envoyés aux producteurs.");
          if (nonPayees.length) msg.push(`${nonPayees.length} commande${nonPayees.length > 1 ? "s" : ""} non payée${nonPayees.length > 1 ? "s" : ""} annulée${nonPayees.length > 1 ? "s" : ""} automatiquement.`);
        }
        S.moment = moment;
        if (ORDRE_MOMENT[moment] >= 1) {
          // Délai du jeudi passé : les demandes d'annulation sans réponse sont refusées.
          let n = 0;
          S.commandes.forEach(c => c.demandes.filter(d => d.statut === "attente").forEach(d => {
            d.statut = "refusee"; d.auto = true; n++;
            email(c.acheteur, `Demande d'annulation sans réponse avant le ${limiteJeudi()} : ${produit(d.pid).nom} reste dû`);
          }));
          if (n) msg.push(`${n} demande${n > 1 ? "s" : ""} d'annulation sans réponse refusée${n > 1 ? "s" : ""}.`);
        }
        if (avant === "close") msg.push({ "avant-jeudi": "Retour avant le jeudi.", "apres-jeudi": `Délai du ${limiteJeudi()} passé.`, "apres-retrait": "Créneau de retrait terminé.", "reclamations-closes": "Délai de réclamation passé." }[moment]);
      } else if (cible === "annulee") {
        S.commandes.forEach(c => email(c.acheteur, "Pas de retrait cette semaine"));
        msg.push("Semaine annulée. Les acheteurs seraient prévenus.");
      } else { S.moment = "avant-jeudi"; msg.push("Commandes ouvertes."); }
      toast(msg.join(" "));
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
    else if (el.dataset.pchamp) actions["reglage-paiement"](el);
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
