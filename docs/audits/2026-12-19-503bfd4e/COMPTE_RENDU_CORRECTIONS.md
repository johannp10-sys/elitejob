# Elite Job • Compte rendu des corrections de l'audit du 19 décembre 2026

Branche de travail : `claude/corrections-audit-2026-12-19` (partie de `claude/etape1-routeur-cgu`, version auditée 503bfd4e).
## Fiche de suivi — mise à jour le 20/12/2026

> Règle : cette fiche est mise à jour à chaque étape terminée, avant d'en commencer une autre. Un point n'est coché que vérifié.

### Fait
1. ✅ Corrections des 5 lots codées et testées (DT-046 à DT-050) ; corrections d'interface 01 à 07 codées.
2. ✅ Décisions du fondateur toutes tranchées et appliquées (DT-051, DT-053) ; profil modifiable (DT-054).
3. ✅ Démonstration de bout en bout réussie (DT-052) ; 520 tests verts, types et lint sans erreur.
4. ✅ 9 migrations envoyées dans Supabase le 20/12/2026 sur accord du fondateur (`20261219010000` à `20261219050000`, `20261220010000` à `20261220040000`) ; empreinte de chaque fichier comparée à la base : identique. Base : 38 migrations, aucune en attente.
5. ✅ Contrôle de la base après envoi : aucune fonction ni table accessible aux rôles `anon` et `authenticated` ; protection par ligne active sur toutes les tables ; prix multi-CV vérifiés (50 CV = 60 000 F, 51 = 60 900 F, 500 = 361 250 F).

### Reste — Claude, sans dépendance
6. ✅ Recette visuelle des interfaces 01 à 07 dans Chrome aux quatre largeurs (20/12/2026) : 68 pages sur 68 sans défaut après corrections ; 10 défauts corrigés, dont une double commande possible de la certification. Détail : `RECETTE_INTERFACES_2026-12-20.md`. Restent hors de portée ici : téléphone physique et lecteur d'écran réel.
7. ✅ Stockage : Supabase lu le 20/12/2026, aucun espace de stockage n'existe encore (rien de public) ; le code crée `pieces-candidats` privé et refuse d'y écrire s'il est public (test ajouté dans `pieces.test.ts`).
8. ✅ Envoyé sur GitHub le 20/12/2026 sur accord du fondateur : cette fiche (d84918d), corrections de la relecture SQL des lots 2, 3, 4 et `CLAUDE.md` (296e89d). Les fichiers de migration du dépôt sont identiques à ceux de la base.
9. ⬜ Défauts mineurs connus, sans effet tant qu'il n'y a pas de paiement réel : `commandes_reglees_par_avoir` compte les avoirs libérés ; ancien email du recruteur non prévenu d'un changement ; téléphone du recruteur non affiché dans son formulaire ; `prefiltrer_candidats_pour_offre` sans `search_path` figé (antérieur à l'audit, migration à relire par le fondateur).
10. ✅ Commande en attente d'une analyse multi-CV : « Régler » reprend le paiement déjà ouvert (avant : erreur sans issue). Vérifié dans Chrome, test mis à jour (20/12/2026).
11. ⬜ Comparaison du classement IA sur profils annotés (lot 2) : possible seulement une fois le scoreur réel branché dans #10.

### Reste — fondateur ou prestataires
12. ⬜ Ouvrir les comptes Brevo (emails), Orange (SMS) et PayDunya (bac à sable) ; refaire alors le test de la notification de paiement perdue avec PayDunya.
13. ⬜ Définir sur le serveur, hors du chat : `DEEPSEEK_API_KEY`, `ELITEJOB_SECRET_JETONS`, `ELITEJOB_PLAFOND_IA_JOUR_USD`, `NODE_ENV=production` sur la Lambda.
14. ⬜ Installer les tâches planifiées une fois le serveur en ligne : relance des paiements (5 min), purge des CV multi-CV (1 fois par jour), sourcing (lundi et jeudi).
15. ⬜ Console : connexion fondateur, onglet « Pays et paiement », liste « À faire » de chaque pays (CGU, agrégateur réel, lois, FAQ).
16. ⬜ Essais sur téléphone physique (Android, iPhone) et avec un lecteur d'écran réel (impossible ici).
17. ⬜ À décider : en-tête sur téléphone (menu sur 2 à 3 lignes, 153 à 181 px) et slogan en anglais du pied de page.
18. ⬜ Mise en ligne : règle `frame-ancestors` de la console à envoyer en en-tête HTTP (la balise `<meta>` est ignorée).
19. ⬜ Aiguillage selon l'appareil (téléphone → `app/`, ordinateur → `index.html`) : attend le go et la décision tablette.
20. ⬜ Versions Android et iPhone (Capacitor) : plan et 5 décisions dans le doc « Elite Job — versions Android et iPhone ».

### Historique (texte d'origine, conservé)
~~**À faire par le fondateur :** pousser les migrations~~ (fait le 20/12/2026, point 4) ; installer les tâches planifiées listées dans `VERIFICATION_RECETTE.md` (point 14) ; ~~trancher les décisions ci-dessous~~ (fait).

**Décisions du fondateur : toutes tranchées** (F1 le 20/12/2026, DT-051 ; les autres le 20/12/2026, DT-053) : C3 100 % IA sans réexamen humain ; R1 certification payée avant la vérification au tarif du pays déclaré ; R3 accès limité aux candidats qui résident dans le pays de l'abonnement, pendant sa période ; F2 PayDunya (SN, CI) en multi-agrégateur ; F3 réservation d'un avoir 2 mois ; I1 priorités ; I3 7 jours. Appliquées dans la migration `20261220030000_decisions_fondateur.sql` et le code ; tests `src/test-support/decisions-2026-12-20.test.ts` ; la démonstration paie désormais la certification avant d'envoyer les pièces.

Toutes les preuves ci-dessous sont **locales** : base PostgreSQL en mémoire qui rejoue les vraies migrations, services simulés, aucun envoi, paiement ou appel IA réel. Aucune vérification n'a été faite sur la base Supabase en ligne ni sur un téléphone physique.

| Lot | Réalisé et commit | Vérifié et preuve | Bloqué et motif | Restant |
| --- | --- | --- | --- | --- |
| 1 · Candidat | E1, C1, C2, V1, V2 (DT-046) | Voir ci-dessous | ~~Migration à pousser~~ en base le 20/12/2026 | Recette visuelle (fiche, point 6) |
| 2 · Recruteur | R1, R2, R3 (partie technique), V3 (DT-047) | Voir ci-dessous | ~~Migration à pousser~~ en base ; ~~facturation de la certification et portée de l'abonnement à décider~~ tranchées (DT-053) | Comparaison du classement IA sur profils annotés (point 11) |
| 3 · Analyse multi-CV | M1, M2, M3, M4, I2, I3 (DT-048) | Voir ci-dessous | ~~Migration à pousser~~ en base ; ~~délai des CV à décider~~ 7 jours (DT-053) | Réouverture d'une commande en attente (point 10) |
| 4 · Services payés | F2, F3, S1, S2, S4 (DT-049) | Voir ci-dessous | ~~Migration à pousser~~ en base ; ~~réservation des avoirs à décider~~ 2 mois (DT-053) ; correction payante fermée en attendant sa livraison | Test de notification perdue avec PayDunya réel (point 12) |
| 5 · Avant le pilote | I1, E2, E3 (DT-050) | Voir ci-dessous | ~~Migration à pousser~~ en base ; montant du plafond IA à régler sur le serveur (point 13) ; contrôles en ligne (points 7 et 15) | Comptes Brevo, Orange et PayDunya (point 12) |

## Lot 1 · Candidat

| Réf. | Correction | Test qui reproduit le cas | Résultat |
| --- | --- | --- | --- |
| V1 | Palier validé recalculé par la base à chaque niveau écrit et à chaque paiement confirmé (`fn_recalculer_palier_valide`, déclencheurs). L'Agent #23 n'a plus de calcul propre. | `src/test-support/audit-lot1-candidat.test.ts` : pièces puis Or payé deux fois ; Or payé puis pièces ; plafond, trou et suspension. | Or validé et visible dans les deux ordres, une seule fourniture ; suspension = rétrogradation immédiate. |
| V2 | CV envoyé par l'écran des pièces lu par l'Agent #8 : profil et score enregistrés. Diagnostic gratuit toujours sans enregistrement. | Même fichier : offre compatible, offre incompatible, niveau suspendu (fonction SQL réelle de pré-filtrage). | Profil Or remonté par l'offre compatible, exclu sinon. |
| C1 | Code de connexion = email confirmé ; téléphone confirmé par SMS depuis l'espace (une minute entre deux envois, cinq essais par code). | `audit-lot1-candidat.test.ts` (code faux puis bon) ; `src/api/espaces.test.ts` (envoi, trop rapproché, déjà confirmé, code faux, code bon, session exigée). | L'email seul ne valide jamais le téléphone. |
| C2 | Déclarations du CV rangées par version (`declarations_cv`) et comparées aux pièces des niveaux 2 et 3 ; pièce déposée avant le CV relue à l'arrivée du CV. | `src/agents/certification/declarations.test.ts` (dossier conforme, contradictoire, incomplet) ; `src/agents/analyse-cv/analyse-cv.test.ts` (déclarations enregistrées). | CV non lu = en attente ; contradiction = suspendu et corrigible ; correspondance = validé. |
| E1 | Version des CGU publiée avec son texte (empreinte contrôlée par la base, texte jamais modifié) ; page `web/cgu.html` ; motif clair sans version ; CGU fictives de recette pour la base de démonstration. | `audit-lot1-candidat.test.ts`, `src/api/espaces.test.ts`, `src/api/console.test.ts`, `src/test-support/donnees-fictives.test.ts`. | Texte servi par version ou par public et pays ; refus d'un texte différent de l'empreinte. |

Régression : suite complète verte (voir le dernier commit). Deux anciens tests posaient un palier validé à la main sans niveaux validés ; ils déclarent désormais les niveaux, la base calculant le palier.

Limites de la preuve : l'enchaînement complet de l'Agent #23 (lecture IA réelle) n'est pas rejoué ici ; les comparaisons, la base et les routes le sont séparément. L'écran candidat n'a pas pu être vu dans un vrai navigateur dans cet environnement.

## Lot 2 · Recruteur

| Réf. | Correction | Test qui reproduit le cas | Résultat |
| --- | --- | --- | --- |
| R1 | RCCM et IFU envoyés depuis l'espace, lus par l'Agent #6 ; demande gardée et montrée (statut, motifs, responsable). | `src/test-support/audit-lot2-recruteur.test.ts` (demande, recruteur étranger refusé, décision unique) ; `src/api/espaces.test.ts` (dépôt, chemins d'une autre entreprise ou inversés refusés, entreprise déjà certifiée). | Publication fermée tant que #6 n'a pas certifié ; motif visible. |
| R2 | Historiques paginés avec recherche et totaux indépendants. | `audit-lot2-recruteur.test.ts` : 50, 51, 101 révélations sur 150 ; 3 pages ; recherche ; premier profil rouvert. | 101 profils consultables, 49 droits restants, aucun débit en plus. |
| R3, S3 | « Être repéré pour cette offre » ; offre et service gardés à travers la connexion. | `web/offres-publiques.test.mjs`. | Le candidat ne contacte jamais le recruteur ; l'offre est rappelée. |
| V3 | Moteur tracé par profil, repli tracé, deux scores expliqués. | `src/agents/matching/agent-10-matching/moteur.test.ts`. | Formule par défaut ; IA possible avec repli. |

## Lot 3 · Analyse multi-CV

| Réf. | Correction | Test qui reproduit le cas | Résultat |
| --- | --- | --- | --- |
| M1 | Analyse refusée si l'entreprise n'est pas facturable ; analyse à régler payable depuis l'espace, une commande en attente à la fois. | `src/test-support/audit-lot3-multi-cv.test.ts` (pays tarifaire manquant puis régularisé) ; `src/api/espaces.test.ts` (route `analyse-payer`). | Le nouvel essai produit une seule commande payable. |
| M4 | Commandes de l'analyse gardées ; remplacement d'une commande en attente refusé ; confirmation tardive signalée. | `audit-lot3-multi-cv.test.ts` (ancienne commande confirmée après la nouvelle ; deux confirmations). | Livraison unique ; anomalie `analyse_deja_reglee` visible pour le rapprochement. |
| M2, M3 | Numéro rattaché au fichier et à son nom ; réservation avant l’IA ; doublons écartés ; reprise par les CV manquants du serveur. | `audit-lot3-multi-cv.test.ts` (12 CV, coupure, reprise dans un autre ordre, double envoi ; essai de 500 CV : 3 passes, 500 lectures IA, 49 doubles envois écartés, 23 pannes reprises, aucun manquant ni doublon) ; `src/agents/analyse-cv/analyse-multi-cv/analyse-multi-cv.test.ts` (doublon dans un lot, deux lots simultanés) ; `web/espaces-outils.test.mjs` (rattachement par nom). | 12 résultats, aucun doublon ; une seule lecture IA par numéro. |
| I2 | Tâche IA annulée au délai, place gardée jusqu'à sa vraie fin. | `src/agents/transversal/agent-22-deepseek/orchestration.test.ts`. | Aucune tâche ne dépasse le plafond simultané. |
| I3 | Coordonnées masquées avant l'IA ; suppressions tracées ; purge quotidienne. | `analyse-multi-cv.test.ts` (masquage, suppression échouée) ; `audit-lot3-multi-cv.test.ts` (abandon, purge). | Fichiers lus ou abandonnés repris par la purge ; échec compté. |

Régression : suite complète verte (488 tests), vérification des types et lint sans erreur.

Limites de la preuve : stockage et IA simulés ; la purge doit être planifiée sur le serveur (`npx tsx src/agents/analyse-cv/analyse-multi-cv/purger.ts`, une fois par jour). Le délai de 7 jours est provisoire. Une commande en attente ne peut pas encore être rouverte depuis l'espace (lot 4, F2).

## Lot 4 · Services payés et récupération

| Réf. | Correction | Test qui reproduit le cas | Résultat |
| --- | --- | --- | --- |
| F2 | Jeton gardé à l'ouverture ; relance par jeton ; statut relu au retour de paiement ; tâche planifiée. | `src/agents/transversal/agent-17-paiement/adaptateur-paydunya.test.ts` (adaptateur réel, transport fictif : notification perdue, puis tardive et répétée) ; `src/test-support/audit-lot4-services.test.ts` (jetons, relances espacées) ; `src/api/espaces.test.ts` (`paiement-verifier`). | Le rattrapage relit `confirm/<jeton>` et confirme ; une commande réglée n'est plus relue. |
| F3 | Avoir réservé puis consommé ; libéré par un nouveau panier ou le délai ; repris s'il est libre. | `audit-lot4-services.test.ts` : panier abandonné, nouveau panier, paiement tardif de l'ancien ; délai dépassé, reprise, avoir pris ailleurs. | L'avoir de 500 F n'a qu'une destination vérifiable ; écart signalé (`avoir_deja_utilise`). |
| S1 | Correction payante fermée (écran, API, base, courriels) ; « Mes documents » : rédaction, droits restants, ouverture, copie, téléchargement. | `audit-lot4-services.test.ts` (pack : trois droits, document retrouvé, document d'un autre refusé) ; `espaces.test.ts` (rédaction depuis le dernier CV lu, sans CV, document). | Les trois documents du pack se retrouvent depuis une nouvelle session. |
| S2 | Entretiens en cours et terminés renvoyés par l'espace ; reprise sans rachat. | `audit-lot4-services.test.ts` (entretien commencé, droit utilisé, session renvoyée). | Reprise possible sur un second appareil. |
| S4 | File de relecture des commentaires, responsable, décision tracée. | `audit-lot4-services.test.ts` (prise en charge, transmission, double décision refusée, sans droit refusé) ; `src/api/console.test.ts`. | Le commentaire transmis apparaît chez le candidat. |

Régression : suite complète verte (499 tests), vérification des types et lint sans erreur. Un ancien test commandait la correction payante : il commande désormais la simulation.

Limites de la preuve : PayDunya en bac à sable simulé (aucun appel réel) ; tâches planifiées à installer sur le serveur (`npx tsx src/agents/transversal/agent-17-paiement/relancer.ts` toutes les 5 minutes). ~~Le tableau de bord de la console compte encore une réservation d'avoir comme « utilisée »~~ : corrigé le 20/12/2026 (DT-052, migration `20261220020000`), avoirs réservés comptés à part. Rédaction IA simulée ; écrans non vus dans un vrai navigateur.

## Lot 5 · Avant le pilote

| Réf. | Correction | Test qui reproduit le cas | Résultat |
| --- | --- | --- | --- |
| I1 | Priorités décrites (console) ; supervision illisible = prudence. | `src/agents/transversal/agent-20-supervision/supervision.test.ts` (plafond atteint : #1 admis, #8 différé ; journal illisible : #25 et #26a attendent, #1 et #15 passent, relecture après une minute). | Aucune dépense facultative quand la dépense du jour est inconnue. |
| E2 | Appels SQL du code comparés au catalogue après migrations. | `src/test-support/appels-sql.test.ts`. | Aucun écart ; chaque fonction de la console exige un acteur. |
| E3 | Conditions d'ouverture d'un pays vérifiées par la base et montrées dans la console. | `src/test-support/audit-lot5-exploitation.test.ts` (base neuve : manques nommés ; tout réuni : prêt ; droit exigé). | Le Burkina n'est « prêt » qu'avec CGU, agrégateur réel, lois et règles, source active et FAQ. |

Régression : suite complète verte (503 tests), vérification des types et lint sans erreur.

Limites : les contrôles sur la base en ligne, le stockage et les prestataires sont listés dans `VERIFICATION_RECETTE.md`.

## Corrections d'interface (01 à 07)

| Lot | Correction | Où | Preuve |
| --- | --- | --- | --- |
| 01 · Console | Indicateurs en français ; « Sur la période » et « À ce jour » séparés ; nombre, libellé et montant distincts ; tiret quand un montant est sans objet, zéro gardé ; données de démonstration à part ; libellés longs sans chevauchement. | `web/console.js`, `web/espaces-outils.js` (`libelleIndicateur`), `web/style.css` | `web/espaces-outils.test.mjs` |
| 02 · Recruteur | Forfait lisible, révélations restantes à part (lot 2). | `web/espace-recruteur.js` | `web/espaces-outils.test.mjs` |
| 03 · Erreurs | Commentaire gardé après une erreur, « Réessayer » (lot 2) ; inscriptions : message sous chaque champ à corriger, focus sur le premier, valeurs gardées, lien message-champ pour les lecteurs d'écran. | `web/inscription-*.js`, `web/espaces-outils.js` (`signalerChamps`) | Relecture du code |
| 04 · Navigation | Défilement sous l'en-tête fixe, service et offre retrouvés après connexion (lots 1 et 2). | `web/espaces-outils.js`, `web/connexion.js` | `web/offres-publiques.test.mjs` |
| 05 · Accueils | Action principale selon l'état du compte (lots 1 et 2). | Deux espaces | Relecture du code |
| 06 · Comparaison et réglages | Résultats multi-CV en fiches (rang, nom, note, points forts et faibles ensemble) ; bulle d'aide qui ne cache plus la fin de page ; console : filtre de la grille, tranches numérotées, ligne gardée en place, ancienne et nouvelle valeur avec l'heure ; pays et routes IA : nouvelle valeur et heure dans le message, retour à l'ancienne valeur si l'enregistrement échoue. | `web/espace-recruteur.js`, `web/console.js`, `web/style.css` | Relecture du code |
| 07 · Lisibilité et clavier | Noms des niveaux en bleu nuit (lot 1) ; texte bronze assombri (contraste 4,5:1 atteint sur fond crème) ; dépôt mobile : intitulé et statut sur leur ligne, bouton dessous ; onglets de la console : un seul arrêt de tabulation, flèches, Début et Fin, panneau relié à son onglet. | `web/style.css`, `web/console.js` | Relecture du code |

Limites : aucun navigateur n'est disponible dans cet environnement (téléchargement de Chromium bloqué) : les écrans n'ont pas été vus ni mesurés aux quatre largeurs. La recette visuelle reste à faire sur un téléphone et un ordinateur.

## Démonstration de bout en bout (20/12/2026, DT-052)

Test : `src/test-support/demonstration-parcours.test.ts` — vraies routes de l'API (`/api/connexion`, `/api/recruteur`), Agent #21 et base locale qui rejoue les 36 migrations. Résultat : **réussi** ; suite complète verte (508 tests), types et lint sans erreur.

| Étape | Résultat | Réel ou simulé |
| --- | --- | --- |
| Candidat Or : niveaux 1 à 3 validés, palier Or payé | Or validé et visible, recalculé par la base | Pièces écrites en base (**manuel**) ; commande réelle, notification de l'agrégateur rejouée |
| Inscription du recruteur avec les CGU du pays | Compte créé, CGU de recette fictives publiées avec leur texte | Réel |
| Connexion par code | Session ouverte | Email du code intercepté (**Brevo à brancher**) |
| Offre avant certification | Refusée | Réel |
| Dépôt RCCM + IFU, Agent #6 | Entreprise certifiée, demande « certifiée » visible | Stockage des photos, lecture IA et site officiel de l'IFU simulés (**Storage, DeepSeek et site DGI à tester en recette**) |
| Abonnement Bronze | Facture de la base, paiement confirmé | Notification de l'agrégateur rejouée (**PayDunya en bac à sable à tester**) |
| Offre publiée, recherche | Profil remonté, sans nom, email ni téléphone | Pré-filtre SQL réel ; score IA simulé (**scoreur réel non branché dans #10**) |
| Révélation | Révélé, un débit du quota | Réel |
| Reconnexion par un nouveau code | Email et téléphone retrouvés dans « Mes révélations » ; seconde révélation sans second débit | Réel |

Observation : deux sessions ouvertes par le même compte dans la même seconde portent le même jeton signé (expiration identique). Sans conséquence de sécurité ; signalé pour la revue de fin de projet.

Relectures ECC (20/12/2026) : `database-reviewer` sur `20261220010000` et `20261220020000`, `typescript-reviewer` sur le code : rien de bloquant. Corrigé : tranches modifiées en place (historique lisible), réglage de l'auteur valable hors transaction, total arrondi au franc, avoirs expirés exclus des réservés, libellé de la dette client, protection de production par `estEnProduction()`, types et doubles de test. **Non corrigé, à connaître :** la protection de production suppose `NODE_ENV=production` sur la Lambda (à inscrire dans la liste de mise en ligne) ; `commandes_reglees_par_avoir` ne retire pas encore les commandes dont l'avoir a été libéré (défaut antérieur, sans effet tant qu'aucun paiement réel n'existe).
