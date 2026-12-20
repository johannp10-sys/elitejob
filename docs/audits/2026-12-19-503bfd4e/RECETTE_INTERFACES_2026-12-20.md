# Elite Job • Recette des interfaces 01 à 07 (20/12/2026)

Réponse au « Retour attendu pour le contrôle qualité » de `EliteJob_Recette_Interfaces_503bfd4e.md`.

**Conditions.** Mesures **en navigateur** (Google Chrome 158, sans appareil physique), aux quatre tailles de référence
320 × 720, 390 × 844, 768 × 1 024 et 1 440 × 900. Pages servies par `src/test-support/recette-interfaces/serveur.ts` :
vraie API (routes des espaces, de la console et du dépôt), toutes les migrations rejouées sur une base PGlite en mémoire,
**données fictives** (candidats « Candidat Test », entreprises du Burkina). Emails, paiements, lecture IA et stockage simulés.
Scripts de mesure : `src/test-support/recette-interfaces/navigateur/` ; résultats bruts et captures : `recette-2026-12-20/`.
Outils de revue utilisés : skills `frontend-design` et `accessibility-review` (WCAG 2.1 AA).

Résultat final : **68 pages mesurées sur 68 sans défaut** (aucun débordement horizontal, aucun « null » affiché, aucun
texte sous le seuil de contraste hors exceptions WCAG, aucune erreur JavaScript, 40 clics d'ancre sur 40 avec le titre
entier sous l'en-tête).

## Tableau de retour

| Lot | Réalisé | Vérifié (navigateur) | Bloqué ou restant | Preuve |
| --- | --- | --- | --- | --- |
| 01 • Console | Indicateurs en français, période / à ce jour, tiret ou zéro ; **fil d'activité traduit** (catégorie, événement, détail des produits) ; bouton « Afficher » mis en forme ; historique des prix : « Supprimé » au lieu de « 0 F » pour une ligne retirée | Oui : 1 440 et 320 px, aucun chevauchement, tableaux défilant seuls dans les 10 onglets | Plusieurs devises : non testable (zone UEMOA, XOF seul) | `vue-console-1440.png`, `console-fil-1440.png`, `i-07-console-320-0.png` |
| 02 • Forfait | (fait au lot 2) | Oui : Or 147 restantes sur 150, Platinium illimité, Bronze épuisé « 0 sur 2 », sans abonnement, entreprise non certifiée ; noms des cartes de services qui passaient sous l'étiquette « Payant » corrigés | — | `v-services.png`, `resultats.json` |
| 03 • Erreurs | (fait au lot 2) | Oui : commentaire en échec 503 → texte gardé, erreur sous le champ reliée au champ, focus, « Réessayer », brouillon vidé après succès ; inscriptions (pays + CGU seuls) → focus sur le premier champ, 10 et 4 messages reliés, valeurs gardées | Lecteur d'écran réel (VoiceOver, NVDA) non disponible ici | `i-03-commentaire-390.png`, `interactions.json` |
| 04 • Navigation | (fait aux lots 1 et 2) | Oui : 5 ancres candidat et 6 ancres recruteur aux 4 largeurs, titre entier visible ; depuis l'application, « Diagnostic de CV » et « Analyse de plusieurs CV » retrouvés après connexion ; espace choisi présélectionné | — | `i-04-candidat-390.png`, `resultats.json` |
| 05 • Accueils | **Corrigé : double commande possible de la certification (voir plus bas)** ; texte « null » affiché dans le bloc « à faire » (candidat) et « nullnull » (recruteur non certifié)** ; compteurs à zéro affichés à tort (attribut `hidden` écrasé par le style) ; **étape « Régler la certification » avant l'envoi des pièces (DT-053)** ; badge « Pas encore certifiée » au lieu de « Certification en attente » ; formulaire RCCM / IFU remis en colonnes ; titre « Votre attestation de travail est à corriger » | Oui : candidat à corriger (motif et bouton dans la première vue), premier dépôt, dossier en attente, profil visible ; entreprise certifiée avec 3 offres, entreprise non certifiée | — | `pv2-candidat-corriger.png`, `pv2-recruteur-noncertifie.png` |
| 06 • Comparaison et réglages | **Corrigé : une analyse multi-CV dont le paiement était déjà ouvert renvoyait une erreur sans issue ; « Régler » reprend désormais ce paiement** ; bulle d'aide qui cachait « Mentions légales » en bas de page | Oui : fiches multi-CV à 320 et 390 px (rang, nom, note, points forts et faibles sur la même fiche, sans défilement de côté) ; effet de la révélation affiché avant le clic ; console, prix : filtre et tranches ; 60 CV = 69 000 F (prix par tranches, DT-051) | Classement IA réel : scoreur non branché | `i-06-fiches-320.png`, `interactions2.json` |
| 07 • Lisibilité et clavier | **Corrigé : étoiles vides des avis à 1,24:1 (portées au-dessus de 3:1)** ; onglets du bas de l'application à 3,74:1 (portés à 6:1) ; volets dépliables sans repère (« Publier une offre », « Modifier mon profil » ressemblaient à du texte) ; champ de recherche des profils révélés réduit à 9 caractères | Oui : noms des niveaux lisibles ; dépôt mobile (recto, verso, passeport, CV, autres pièces : intitulé et statut au-dessus du bouton) ; console : flèches, Début, Fin, un seul arrêt de tabulation, contour de focus 3 px | Zoom 200 % sur appareil physique ; lecteur d'écran réel | `v-depot-320.png`, `a11y.json` |

## Défaut de paiement trouvé pendant la recette (corrigé)

**Une entreprise pouvait commander et payer deux fois sa certification**, qui n'est pas remboursable : chaque clic sur
« Commander » ouvrait une nouvelle commande. Désormais une commande de certification encore ouverte est reprise (même
référence) et une certification déjà réglée est refusée (`src/api/espaces.ts`, test `R1 (DT-053) : la certification ne se
commande pas deux fois`). Vérifié contre le serveur de recette : deux commandes successives renvoient la même référence.

## Relecture du code (agent `typescript-reviewer`)

Corrigé : quatre autres endroits pouvaient afficher « null » (historique des prix, anomalies, pays de la console ;
évaluation de la simulation d'entretien) ; serveur de recette limité au poste (127.0.0.1), refusé en production, secret
fictif imposé et clés des prestataires retirées au démarrage ; adresses mal encodées et requêtes HEAD ; lecture de l'état
« certification réglée » qui ne fait plus tomber l'espace si elle échoue ; lint des scripts de recette.
Non corrigé (outil de test, sans effet sur le site) : typage approximatif de quelques lignes du serveur de recette.

## Constats laissés en l'état (à décider par le fondateur)

1. **En-tête sur téléphone** : le menu tient sur deux à trois lignes et occupe 153 px (390 px de large) à 181 px (320 px)
   avant le contenu. Il reste lisible et toutes les ancres fonctionnent ; le réduire (menu repliable ou ligne défilante)
   changerait la navigation : non fait sans décision.
2. **Slogan en anglais** dans le pied de page (« Connecting Talent. Creating Opportunities. ») sur un site en français.
3. **Logo « Job »** en or sur blanc (2,8:1) : un logotype est exempté par la WCAG ; signalé seulement.
4. **Console** : la règle de sécurité `frame-ancestors` est placée dans une balise `<meta>`, que les navigateurs ignorent ;
   elle doit être envoyée en en-tête HTTP par l'hébergement (à inscrire dans la liste de mise en ligne).
5. **Liens du pied de page** (17 px de haut) : liens dans une phrase, exemptés du critère de taille de cible.

## Ce qui n'a pas pu être vérifié ici

- Essais sur **téléphone physique** (Android et iPhone), appareil photo réel du dépôt des pièces.
- **Lecteur d'écran** réel (VoiceOver, TalkBack, NVDA) : seuls les liens entre champs et messages, les rôles et le focus
  ont été mesurés.
- **Plusieurs devises** dans la console : la zone ne compte qu'une devise (XOF).
- Services réels (Brevo, Orange, PayDunya, DeepSeek, stockage Supabase) : simulés.
