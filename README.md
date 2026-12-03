# Les Paniers du Marais : maquette en ligne

Maquette cliquable de l'app de commande de l'association ADAME des marais. Elle s'installe sur un téléphone ou un PC et fonctionne hors ligne.

**Adresse :** https://tabazen.github.io/collectif-achat-app/

Toutes les données (producteurs, produits, acheteurs, paiements) sont **fictives**. Aucun e-mail ne part, aucun paiement réel n'est possible, et ce que vous faites reste dans votre navigateur. Le lien « Réinitialiser la démo », en bas de page, remet tout à zéro.

## Ce que fait l'app

Le menu « Voir en tant que », en haut à droite, permet de passer d'un rôle à l'autre.

- **Acheteur** : il commande du samedi au mardi soir, puis paie **une seule fois** en ligne pour tout son panier. Le montant est réparti automatiquement entre les producteurs. Il peut aussi payer sur place, le vendredi, les producteurs présents. Il retire sa commande le vendredi au local, ou désigne quelqu'un pour le faire.
- **Producteur** : il gère ses produits et son stock, voit ses commandes et le montant de son versement, déclare une rupture et répond aux demandes d'annulation et aux réclamations. Il suit aussi son indicateur de fiabilité.
- **Bénévole** : il tient la liste de retrait du vendredi, saisit les commandes des adhérents sans smartphone et signale les commandes non retirées. Les bénévoles ne manipulent jamais d'argent.
- **Administrateur** : il dispose du tableau de bord, des réglages de paiement, de l'analyse du mois, du calendrier et de la validation des producteurs.

L'association met en relation acheteurs et producteurs. Chaque producteur est seul vendeur de ses produits, et l'association ne détient jamais l'argent.

## Règles de la charte

| Moment | Règle |
|---|---|
| Jusqu'à la clôture (mardi 20 h) | L'acheteur annule librement, en totalité ou en partie, et il est remboursé intégralement. Les frais de paiement non rendus sont à la charge de l'association. |
| À la clôture | Une commande non payée en ligne est annulée automatiquement, sauf si elle a été saisie par un bénévole. |
| Après la clôture | La commande est ferme. L'acheteur peut **demander** une annulation, que le producteur accepte ou refuse avant le jeudi 18 h. Si elle est acceptée, les frais sont déduits du remboursement. |
| Jusqu'au jeudi 18 h | Le producteur déclare ses ruptures : l'acheteur est prévenu et remboursé. Après, un produit manquant compte comme « non livré ». |
| Vendredi, fin du retrait (19 h) | Une commande non retirée reste due et les produits frais sont donnés. À 2 non-retraits en 3 mois, le paiement en ligne devient obligatoire. |
| Jusqu'au samedi 19 h | L'acheteur peut faire une réclamation, avec une photo. Le producteur rembourse, fait un avoir ou remplace le produit ; sans réponse de sa part, l'association tranche. |

**Frais d'un remboursement** (la part que le prestataire de paiement ne rend pas) : ils sont payés par celui qui en est la cause.

| Cause | Qui paie |
|---|---|
| Annulation avant la clôture | L'association |
| Annulation après la clôture | L'acheteur |
| Rupture, produit non livré, réclamation, absence du producteur | Le producteur |

**Fiabilité des producteurs** : chaque producteur voit son taux d'articles livrés, avec un objectif de 97 %. C'est un suivi sans sanction : si un producteur passe sous l'objectif, le bureau prend contact avec lui.

Les frais de paiement affichés (1,5 % + 0,25 €) sont des **exemples**, à remplacer par les tarifs du prestataire retenu (Stripe Connect, Mangopay ou Lemonway).

## Faire une démonstration

1. En « Acheteur », remplissez un panier, validez, puis simulez le paiement.
2. En « Administrateur », ouvrez l'onglet **Calendrier**. Les boutons font avancer la semaine : clôture, après jeudi 18 h, fin du retrait, fin des réclamations. Chaque règle se déclenche au bon moment.
3. Passez d'un rôle à l'autre pour voir ce que chacun reçoit. L'onglet « E-mails envoyés » liste les messages qui seraient partis.

## Installer l'app

**Sur un téléphone Android :** ouvrez l'adresse dans Chrome, puis menu ⋮ → **Installer l'application**.

**Sur un PC Windows :** ouvrez PowerShell et collez les lignes ci-dessous. Elles téléchargent la dernière version dans votre dossier personnel (`PaniersDuMarais`), gardent l'ancienne version de côté et créent une icône sur le bureau et dans le menu Démarrer.

```powershell
$dest = "$env:USERPROFILE\PaniersDuMarais"
$zip  = "$env:TEMP\paniers.zip"
$tmp  = "$env:TEMP\paniers-extract"
Invoke-WebRequest "https://github.com/Tabazen/collectif-achat-app/archive/refs/heads/main.zip" -OutFile $zip
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive $zip $tmp
if (Test-Path $dest) { Rename-Item $dest -NewName ("PaniersDuMarais-ancien-" + (Get-Date -Format "yyyyMMdd-HHmm")) }
Move-Item "$tmp\collectif-achat-app-main" $dest
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap "$dest\icons\icon-192.png"
$ico = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
$fs = [IO.File]::Create("$dest\icons\logo.ico"); $ico.Save($fs); $fs.Close(); $bmp.Dispose()
$ws = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath("Desktop"), [Environment]::GetFolderPath("Programs"))) {
  $s = $ws.CreateShortcut("$dir\Les Paniers du Marais.lnk")
  $s.TargetPath = "$dest\index.html"; $s.IconLocation = "$dest\icons\logo.ico"; $s.Save()
}
Start-Process "$dest\index.html"
```

## Mettre à jour

| Fichier | Contenu |
|---|---|
| `index.html` | La page |
| `style.css` | La mise en forme |
| `data.js` | Les données de démonstration |
| `app.js` | Le fonctionnement |
| `sw.js` | La mise en mémoire pour le hors-ligne |
| `icons/` | Le logo et les icônes |

Après une modification :
- augmentez le numéro de version dans `sw.js` (par exemple `paniers-marais-v4` → `v5`) pour que les téléphones récupèrent la nouvelle version ;
- si les données de démonstration changent, changez aussi `STORE_KEY` au début de `app.js` (par exemple `maquette-paniers-marais-v6` → `v7`) pour que chacun reparte des nouveaux exemples.
