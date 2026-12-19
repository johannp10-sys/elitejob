# Elite Job • Fiche de contrôle des interfaces pour Claude

Revue du 19 décembre 2026 sur [la version 503bfd4e](https://github.com/johannp10-sys/elitejob/tree/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828) de la branche `claude/etape1-routeur-cgu`. Le rapport illustré associé est **EliteJob_Audit_Interfaces_503bfd4e.pdf**. Les pistes graphiques restent à valider. Aucune modification du dépôt n’a été réalisée pendant cette revue.

## Direction graphique

Conserver le bleu nuit, le fond crème, les accents dorés et Inter. Réserver le premier niveau de lecture à la tâche en cours. Préserver un accès explicite à l’aide, aux commandes, au compte et à la déconnexion. Sur ordinateur, le bandeau de bienvenue et l’en-tête occupent actuellement 484 px sur 900 chez le candidat et le recruteur.

## Les trois premières corrections

### 01 • Console superadmin • PDF p. 4 et 5

- [ ] Remplacer les identifiants des indicateurs par des libellés français. Appliquer la structure visuelle des compteurs à chaque carte et séparer le nombre, le libellé et l’unité.
- [ ] Distinguer les statistiques de la période des données à ce jour. Utiliser un tiret si le montant n’a pas de sens et conserver le zéro lorsqu’il est mesuré.
- [ ] Rejouer les huit indicateurs, puis des libellés longs et plusieurs devises. Contrôler l’absence de chevauchement interne même si la page ne déborde pas. Vérifier que le déplacement horizontal reste limité aux éventuels tableaux.

Fichiers concernés — `web/console.js` (62 et 122–135), `web/style.css` (195–198). Vérifier la signification des chiffres dans `supabase/migrations/20261211010000_avoirs.sql` (581–626).

### 02 • Recruteur • PDF p. 3

- [ ] Traduire le code produit reçu, par exemple `abonnement_or`. Le dictionnaire des paliers attend actuellement `or`. Éviter de dupliquer le mot « Abonnement » dans la liste détaillée.
- [ ] Vérifier le forfait Or avec 3 révélations utilisées sur 150. Les 147 restantes doivent être lisibles séparément. Refaire le contrôle avec Platinium, un forfait épuisé, un forfait illimité et aucun forfait.

Fichiers concernés — `web/espace-recruteur.js` (62–78), `web/espaces-outils.js` (16–42) et `web/style.css`.

### 03 • Erreurs de saisie • PDF p. 8 et 10

- [ ] Sur une fiche candidat, simuler un échec HTTP 503 à l’envoi du commentaire. Garder le texte, réactiver le bouton et afficher l’erreur sous le champ. Vérifier la nouvelle tentative et la suppression du brouillon uniquement après envoi accepté.
- [ ] Sur chacune des deux inscriptions, renseigner uniquement le pays et accepter les conditions. Après validation, placer le focus sur le premier champ invalide. Associer le message au champ, conserver les valeurs correctes et vérifier la lecture au clavier.

Fichiers concernés — `web/espace-recruteur.js` (149–193), `web/inscription-candidat.js`, `web/inscription-recruteur.js` et `web/espaces-outils.js` (190–194).

## Parcours et présentation

### 04 • Navigation et reprise après connexion • PDF p. 6 et 7

- [ ] Réserver au défilement la hauteur réelle de l’en-tête fixe augmentée de 12 px. Le prototype local a utilisé `scroll-padding-top` sur le document avec recalcul par `ResizeObserver`.
- [ ] Cliquer sur chacune des cinq ancres par rôle aux quatre largeurs. Vérifier que le titre entier se situe sous l’en-tête et dans la fenêtre. Avant correction, 36 titres étaient masqués sur 40 clics. Avec la règle locale, les 40 titres étaient visibles.
- [ ] Depuis l’application mobile, ouvrir « Diagnostic de CV » puis « Analyse de plusieurs CV » avec le rôle approprié. Après connexion, retrouver le service choisi. Vérifier aussi l’offre sélectionnée et la distinction entre connexion et création de compte.

Fichiers concernés — `web/style.css`, `web/app/index.html`, `web/connexion.js`, `web/offres-publiques.js` et les deux pages d’espace.

### 05 • Accueils selon l’état du compte • PDF p. 2, 3 et 11

- [ ] Candidat avec Or payé et Argent validé, attestation à corriger. Présenter le motif et le bouton de correction dans la première vue. Vérifier la destination exacte dans le formulaire de pièces. Tester aussi le premier dépôt, le dossier en attente et le profil visible.
- [ ] Entreprise certifiée avec trois offres. Mettre la publication, l’analyse et l’accès aux candidats en tête. Sur un nouveau compte non certifié, expliquer la prochaine étape et les documents requis.
- [ ] Montrer les statistiques pertinentes pour le statut actuel. Rendre le cinquième compteur candidat visuellement cohérent avec les quatre autres lorsqu’ils sont utiles.

Fichiers concernés — `web/espace-candidat.html`, `web/espace-candidat.js` (311–343), `web/depot-pieces.html`, `web/espace-recruteur.html` (33–64) et `web/style.css`.

### 06 • Comparaison et réglages • PDF p. 8 et 9

- [ ] Distinguer la compatibilité avec l’offre du score général. Donner un repère anonyme à chaque profil et afficher l’effet sur le quota ou le montant applicable avant la révélation.
- [ ] Sur mobile, rendre accessibles sur le même dossier le rang, le nom du CV, la note et le détail des points forts et faibles. Vérifier la position de la bulle d’aide.
- [ ] Dans la console, conserver une référence à la ligne modifiée. Pour les prix, filtrer les 38 lignes et distinguer les 5 tranches de CV. Pour les pays et routes IA, rendre explicites la nouvelle valeur et le moment de l’enregistrement. Vérifier les actions sur données de test.

Fichiers concernés — `web/espace-recruteur.js` (179–203 et 322–348), `web/console.js` (154–191, 413–427 et 495–509).

### 07 • Lisibilité et clavier • PDF p. 9, 10 et 12

- [ ] Afficher les noms des quatre niveaux en bleu nuit sur fond clair. Garder les couleurs métalliques sur les bordures. Recontrôler le [contraste du texte](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).
- [ ] Dans le dépôt mobile, séparer l’intitulé et le statut de la ligne photo. Contrôler recto, verso, passeport, CV et autres pièces.
- [ ] Dans les dix onglets de la console, vérifier le focus visible, les flèches et l’activation au clavier. Contrôler la [lecture des tableaux sur écran étroit](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html).

## Retour attendu pour le contrôle qualité

Utiliser les dimensions de référence **320 × 720, 390 × 844, 768 × 1 024 et 1 440 × 900**. Distinguer les mesures en navigateur des essais sur appareils physiques. Pour chaque lot, joindre la référence du commit, les captures avant et après et les cas encore non vérifiés. Le contrôle initial utilise des données fictives.

| Lot | Réalisé | Vérifié | Bloqué ou restant | Preuve |
| --- | --- | --- | --- | --- |
| 01 • Console | | | | |
| 02 • Forfait | | | | |
| 03 • Erreurs | | | | |
| 04 • Navigation | | | | |
| 05 • Accueils | | | | |
| 06 • Comparaison et réglages | | | | |
| 07 • Accessibilité | | | | |
