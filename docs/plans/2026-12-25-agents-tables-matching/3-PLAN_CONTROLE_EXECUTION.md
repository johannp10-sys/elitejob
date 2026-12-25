# Plan 3 : contrôle de l'exécution des Plans 1 (agents) et 2 (tables et matching)

> Statut : **proposé, en attente de l'OK de Patrick**. Rédigé le 25/12/2026.
> Point de départ : 616 tests verts sur la branche de la PR #10 (commit `f00d8c5`), 44 migrations en base.

## Résultat attendu

Aucun lot n'est déclaré terminé sans preuve : tests verts relancés, données vérifiées en base de test, relectures faites et rapportées, et OK de Patrick avant toute fusion ou envoi à Supabase.

## Contrôles communs à chaque lot (agents A1 à A9, tables T1 à T4)

| N° | Contrôle | Preuve attendue | Skill ou outil |
|---|---|---|---|
| 1 | Plan du lot restitué avant de coder (besoins, risques, étapes) | message au fil, OK de Patrick | `superpowers:writing-plans` |
| 2 | Test écrit avant le code, vu en échec puis vert | sortie de test avant/après | `superpowers:test-driven-development` |
| 3 | `npm run typecheck`, `npm run lint`, `npm test` : tout vert, nombre de tests ≥ 616 + nouveaux | sortie complète des trois commandes | `superpowers:verification-before-completion` |
| 4 | Migration rejouée sur base de test PGlite depuis zéro (toutes les migrations) | test de migration vert | `supabase:supabase-postgres-best-practices` |
| 5 | Relecture de la migration SQL (RLS sans policy, index, contraintes, ordre des dépendances, pas de pays codé en dur) | constats rapportés à Patrick, y compris ceux non corrigés | `supabase:supabase-postgres-best-practices` ici ; `ecc:database-reviewer` sur le poste de Patrick (CLAUDE.md §10) |
| 6 | Relecture du code par plusieurs angles : exactitude, sécurité, architecture, interfaces, preuves de tests, respect de CLAUDE.md | rapport des 6 relecteurs | agents `review-council:*` (correctness, security, architecture, interface, test-evidence, policy-boundary) |
| 7 | Relecture TypeScript | constats rapportés | `engineering:code-review` ici ; `ecc:typescript-reviewer` sur le poste de Patrick |
| 8 | Fiche de suivi mise à jour à la fin du lot, avant le suivant | fiche à jour ici et dans `docs/` | — |
| 9 | Aucune migration envoyée en base, aucune fusion, sans l'OK écrit de Patrick | message de Patrick | — |
| 10 | Aucun secret, jeton ni donnée personnelle dans le dépôt | recherche dans le diff | `review-council:security-reviewer` |

## Contrôles par lot de tables (Plan 2)

1. **T1 référentiels** : un test par niveau de la grille de Patrick qui vérifie le rang en base : BEPC = BFEM = CAP ; BAC = BEP = BT = niveau terminale ; BAC+1 ; BTS = DUT = DTS au niveau BAC+2 ; licence = ingénieur des travaux au niveau BAC+3 ; maîtrise = master I ; DESS = DEA = master II = ingénieur de conception ; une offre « BAC+2 minimum » accepte un candidat titulaire d'un BTS, d'un DUT ou d'un DTS, une offre « niveau BAC » accepte un BEP ; un test par synonyme de métier relevé dans l'étude (magasinier, storekeeper, gestionnaire de stock → même métier).
2. **T2 candidat** : un test par champ rempli, vérifié en base (diplôme avec niveau et spécialité, expérience avec secteur et dates, compétence liée au référentiel, langue avec niveau, permis) ; calcul des mois d'expérience vérifié sur des cas faits exprès (postes qui se chevauchent, stage, année sans mois, poste en cours) ; reprise des `declarations_cv` existantes vérifiée sur la base de test (même nombre de diplômes et d'expériences avant et après).
   **T2b recherche de profils** :
   - « comptable, 2 ans » trouve un comptable de 2 ans et un « accountant » de 5 ans ; pas un comptable de 1 an, ni un caissier de 10 ans dont 1 an comme comptable ;
   - « comptable, licence, 2 ans en cabinet » trouve un comptable licencié (ou de niveau supérieur) avec 2 ans en cabinet ; pas un BTS, ni un licencié avec 5 ans en entreprise et 1 an en cabinet ;
   - « comptable, 2 ans en entreprise, licence minimum, 40 ans au plus » trouve un licencié et un titulaire de master ; un candidat de 40 ans passe, un candidat de 41 ans non, testé la veille et le jour de l'anniversaire ; la date de naissance n'est jamais rendue ;
   - même diplôme, cadre différent : pour « juriste d'entreprise, 2 ans », un juriste avec 5 ans en cabinet ne sort pas ;
   - richesse de l'expérience : à diplôme et années égaux, l'informaticien de société informatique sort avant celui de PME, et le juriste de cabinet avant celui d'entreprise quand aucun cadre n'est demandé ; avec le filtre « PME », seuls les profils de PME sortent ;
   - années par cadre : un comptable avec 3 ans en ONG et 1 an en entreprise est trouvé pour « 2 ans en ONG », pas pour « 2 ans en entreprise » ; son profil montre « ONG : 3 ans, entreprise : 1 an » ; cadre absent du CV = « à préciser », jamais compté dans un cadre ;
   - chaque filtre seul, puis tous ensemble ; aucun résultat = message clair ; pages sans doublon ;
   - candidat Bronze ou Argent jamais affiché ;
   - réponse de l'API relue champ par champ : ni nom, ni email, ni téléphone, ni employeur, ni école ;
   - entreprise non certifiée : recherche permise, abonnement permis, révélation refusée ; entreprise certifiée : révélation permise ;
   - test de charge sur 1 000 candidats ; écran vérifié sur ordinateur et téléphone.
3. **T3 offres** : jeu d'essai tiré des 39 offres relevées en détail dans l'étude du 25/12 (plages de niveaux, « ou équivalent », minimum et fourchette d'expérience, exigences éliminatoires BOSIET/H2S/permis, offre réservée aux femmes, limite d'âge, offre sans date limite, offre à deux dates) ; chaque cas vérifié en base après écriture.
4. **T4 matching** :
   - test du garde-fou : jamais plus de 50 candidats notés, aucun appel IA au-delà (DT-001 / DT-010) ;
   - test de charge sur 1 000 candidats (preuve déjà exigée par CLAUDE.md) ;
   - un test par filtre éliminatoire (niveau insuffisant, certification absente, permis absent, genre ou âge écrit) ;
   - 10 couples offre / CV préparés depuis l'étude, classés à la main et validés par Patrick, puis comparés au classement calculé : écart expliqué critère par critère ;
   - changement d'un poids dans la table → nouveau calcul et nouvelle version dans `scores_matching`.

## Contrôles par agent (Plan 1)

1. **A1 #22** : chaque tâche gratuite part bien vers le fournisseur gratuit (journal) ; aucune donnée d'identité envoyée ; plafond par candidat respecté ; repli propre si le quota est épuisé.
2. **A2 #8/#8a/#8b** : sur 5 CV fictifs écrits au format SN/RCI (rubriques relevées dans l'étude), chaque champ attendu présent en base ; intitulé non reconnu envoyé dans la file de l'administrateur ; correction faite par le candidat jamais écrasée.
3. **A3 certification** : un test par correction (1 à 27) ; parcours complet niveau 1 → 4 rejoué de bout en bout (démonstration `demonstration-parcours.test.ts` étendue) ; avoir créé à l'arrêt.
4. **A4 #24 et formulaire** : les cas du jeu d'essai T3 passés par le tri, contradiction en-tête/texte marquée « à vérifier » ; modifier et clore une offre testés par l'API.
5. **A5 #9/#10** et **A6 #11/#12** : lecture de `scores_matching` sans recalcul ; pas de double recommandation ; détail par critère affiché.
6. **A7 #17/#16** : chaque ligne de commande nomme le service, la quantité et la tranche ; prix des niveaux obtenus masqués ; liste déroulante multi-CV.
7. **A8 #18/#20/console** : listes candidats et recruteurs par pays (RCI, SN d'abord) ; écrans des référentiels et des poids.
8. **Recette des interfaces** : chaque écran touché refait dans le navigateur aux 4 largeurs, avec la vraie API et des données fictives (méthode de la recette du 20/12), avec `design:design-critique` et `design:accessibility-review`.

## Rapport d'exécution

À la fin de chaque lot : rapport numéroté au fil (ce qui est fait, preuves, constats des relectures, ce qui reste), fiche de suivi mise à jour, puis demande d'OK pour le lot suivant.
