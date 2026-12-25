# Plan 1 : correction des agents de la chaîne (ceux qui alimentent la base)

> Statut : **proposé, en attente de l'OK de Patrick**. Rien n'est codé, rien n'est envoyé à Supabase.
> Rédigé le 25/12/2026 sur la branche de la PR #10 (commit `f00d8c5`).
> Va avec le Plan 2 (tables et matching) : chaque agent remplit les tables du lot correspondant ; un agent n'est corrigé qu'une fois sa table prête.
> Intègre les remarques de Patrick du 25/12 sur les tableaux de bord et les 26 corrections de certification (+ la 27e, SMS activable) déjà listées.

## Résultat attendu

Chaque agent écrit en base des données structurées et normalisées (diplôme avec niveau, expérience datée et rattachée à un secteur, compétences du référentiel, exigences d'offre), pour que le matching et les tableaux de bord affichent juste sans relecture humaine.

## Contraintes globales

1. Tout appel d'IA passe par le routeur #22 (DT-012) ; l'IA lit et explique, le code décide et calcule.
2. Accès à la base par #21 seulement (DT-005).
3. Aucun prix codé en dur ; aucun consentement séparé : les clauses vont dans les CGU (règle du 17/12).
4. Test écrit d'abord pour chaque champ rempli (`superpowers:test-driven-development`), base PGlite qui rejoue les migrations.
5. Les règles métier de Patrick s'appliquent telles qu'il les a dites (`regles-metier.md`), sans variante.

## Ordre d'exécution

| Ordre | Agents | Lot de table (Plan 2) |
|---|---|---|
| A1 | #22 routeur IA (modèles par tâche, IA gratuite pour les services gratuits) | aucun |
| A2 | #8, #8a, #8b analyse du CV | T1, T2 |
| A3 | #1, #1a, #2, #3, #4, #5, #23 certification (26 corrections + SMS activable) | T2 |
| A4 | #24 sourcing + formulaire d'offre du recruteur (API) | T1, T3 |
| A5 | #9 score de profil, #10 matching | T4 |
| A6 | #11 recommandations aux candidats, #12 classement côté recruteur | T4 |
| A7 | #17 paiement et rapports d'achat, #16 notifications et rapports | T2 |
| A8 | #18 statistiques, #20 supervision, console administrateur par pays | T2, T3, T4 |
| A9 | #13, #14, #26a services gratuits sur IA gratuite | A1 |

## A1. Agent #22 : routeur IA

- **Aujourd'hui** : point de passage unique des appels d'IA ; une route par tâche en base (`routes_ia`), modèle DeepSeek Flash par défaut, escalade vers Pro, secours, journal sans contenu ; tous les services, payants ou gratuits, passent par DeepSeek (payant).
- **À faire** :
  1. Permettre un fournisseur et un modèle par tâche (la table `modeles_ia` existe), pour router les tâches des services gratuits vers une IA gratuite (demande de Patrick : « une IA gratuite aussi, j'ai pas l'intention de payer les diagnostics des gens de ma poche »).
  2. Choix du fournisseur gratuit : document de recherche séparé à rendre avant ce lot (demande de Patrick du 25/12), avec ses limites (quota, langue française, conditions d'usage des données, pays du serveur).
  3. Plafond d'usage par candidat pour les services gratuits (limite déjà notée « reste » sur #26a).
- **Champs remplis** : `routes_ia` (fournisseur, modèle par tâche), `journal_appels_ia` (coût réel ou zéro).
- **Skills** : `engineering:architecture`, `superpowers:test-driven-development`, `review-council:security-reviewer` (aucune donnée de candidat vers un fournisseur non couvert par les CGU).

## A2. Agents #8, #8a, #8b : analyse du CV

- **Aujourd'hui** : #8a lit le CV par l'IA et rend secteurs, compétences, langues, expériences (poste, entreprise, début, fin, en cours) et diplômes (intitulé, établissement, année) ; calcule la séniorité en 3 tranches ; #8 enregistre le profil, le score #9 et la séniorité ; #8b fait le diagnostic gratuit (professionnalisme, présentation, fautes, dates). Aucun niveau de diplôme, aucune spécialité, aucun secteur par expérience, aucun permis ; compétences en texte libre. Le déclenchement automatique à l'envoi du CV est à vérifier en début de lot.
- **À faire** :
  1. Extraire en plus : spécialité et niveau du diplôme (normalisé par le référentiel T1, l'intitulé tel qu'écrit est gardé), mention, ville et pays de l'établissement ; pour chaque expérience : métier normalisé, secteur de l'employeur, ville, type (emploi, stage, bénévolat, mission) ; permis ; certifications ; langues avec niveau ; titre du poste visé ; ville ou commune.
  2. Normaliser par le code, pas par l'IA : diplôme → niveau (référentiel), intitulé de poste → métier (synonymes FR/EN), compétence → compétence du référentiel ; ce qui n'est pas reconnu est gardé tel quel et signalé à l'administrateur pour enrichir le référentiel.
  3. Calculer par le code les mois d'expérience (chevauchements comptés une fois, stages et bénévolat hors total, année sans mois = milieu d'année « approximatif »), le total par secteur et par métier.
  4. Écrire dans les tables T2 (`candidat_diplomes`, `candidat_experiences`, `candidat_competences`, `candidat_langues`, `candidat_permis`, `candidat_certifications`) au statut « déclaré ».
  5. #8b : le diagnostic gratuit passe par la route IA gratuite (A1) ; correction 24 : fautes et fond bloquent le niveau 1 (le CV doit être repris par le candidat ou corrigé par le système, sinon la vérification s'arrête).
  6. Ne jamais écraser ce que le candidat a corrigé dans son menu Profil.
- **Skills** : `small-business:hiring-screener` (ce qu'un recruteur attend de la lecture d'un CV), `engineering:system-design`, `superpowers:test-driven-development`, `review-council:correctness-reviewer`.

## A3. Agents #1, #1a, #2, #3, #4, #5, #23 : certification

- **Aujourd'hui** : #23 orchestre #1 à #4 ; vérificateurs IA réels branchés (17/12) ; niveau en attente si l'IA ne peut pas conclure ; #5 (présence de l'employeur) branché après #3 (DT-056).
- **À faire** : les 26 corrections listées le 21/12 (détail dans le fil « Point sur le dépôt Elite Job »), regroupées :
  1. Corrections 1 à 14, cohérence : pièce d'identité ↔ inscription, puis CV ↔ mêmes informations ; téléphone du CV obligatoire et identique à l'inscription (sinon correction proposée), email facultatif mais vérifié s'il figure ; niveau 2 : dates et noms des diplômes ↔ CV, police, cachet, signature pour les modèles connus ; niveau 3 : identité, dates et signature des attestations ↔ CV, expérience prouvée calculée contre l'expérience déclarée ; « la pièce fait foi, l'erreur vient du CV » ; date de naissance et genre gardés sur le CV anonyme.
  2. Correction 15 : correction payante 1 000 F aux niveaux 1 à 3, payée avant la correction ; sinon resoumission ou arrêt.
  3. Correction 16 : libellé « processus de certification » (réponse positive ou négative, « comme un visa »).
  4. Corrections 17 à 19 : dépôt par étapes (niveau 1, puis 2, puis 3, puis 4), pas de saut de niveau, paiement de plusieurs niveaux en une fois possible ; casier judiciaire seulement après l'Or, de moins de 3 mois.
  5. Corrections 20 à 23 : parcours écran du niveau 1 (téléphone, pièce, CV), permis biométrique accepté, prise automatique et contrôle des reflets, QR code pour passer du PC au téléphone.
  6. Correction 24 : fautes et fond du CV bloquent le niveau 1 (avec A2).
  7. Correction 25 : à l'arrêt d'une vérification, l'argent est gardé en avoir (règle du 21/12, remplace « pas d'avoir en cas d'échec »).
  8. Correction 26 : au niveau 2, toutes les pièces citées par le CV (bac, BTS, licence, attestations de formation, de réussite, CAP, BEP…), intitulés équivalents acceptés.
  9. Correction 27 : vérification par SMS activable par l'administrateur (par pays, par candidat, si l'indicatif ≠ pays de résidence) ; WhatsApp reste le canal par défaut (DT-058).
  10. Nouveau lien avec T2 : une pièce validée passe le diplôme ou l'expérience correspondant au statut « prouvé » ; menu Profil : un nouveau diplôme ou une nouvelle attestation relance le niveau concerné, payant.
  11. #5 : se lance à partir du niveau 3, pas après (règle du 21/12).
- **Questions restées ouvertes sur ces corrections** (posées le 21/12) : montant de l'avoir à l'arrêt ; une attestation par expérience du CV au niveau 3 ? ; qui fournit les modèles de diplômes connus ; correction 15 en premier ou à la fin.
- **Skills** : `superpowers:test-driven-development`, `superpowers:systematic-debugging` (en cas d'écart sur les pièces réelles), `review-council:correctness-reviewer`, `review-council:policy-boundary-reviewer` (respect de CLAUDE.md et des DT).

## A4. Agent #24 (sourcing) et formulaire d'offre du recruteur

- **Aujourd'hui** : #24 trie chaque offre par l'IA (`tri-offre`) : un secteur, un type de contrat, pays, date limite, coordonnées retirées ; offre sans date limite gardée sans date. Formulaire recruteur : titre, secteur, contrat, pays, ville, description, date limite ; pas de modification ni de clôture.
- **À faire** :
  1. #24 extrait en plus : plusieurs secteurs, plusieurs lieux, métier, niveau minimum et maximum, spécialités, « ou équivalent », expérience minimum et maximum, secteur d'expérience exigé ou en atout, exigences avec éliminatoire oui/non (certification, permis, langue, genre, âge), compétences requises et souhaitées, date d'ouverture, nombre de postes, mode de candidature.
  2. Contrôles par le code : en cas de contradiction en-tête/texte (26 % de l'échantillon), le texte de l'offre l'emporte et l'offre est marquée « à vérifier » ; date limite absente = publication + 30 jours « estimée » ; deux dates = la plus proche.
  3. Formulaire recruteur (API `espaces.ts`) : mêmes champs, listes tirées des référentiels ; modifier et clore une offre (remarque de Patrick).
- **Champs remplis** : tables T3 (`offres`, `offre_secteurs`, `offre_lieux`, `offre_exigences`, `offre_competences`).
- **Skills** : `engineering:system-design`, `superpowers:test-driven-development`, `review-council:interface-reviewer` (contrat de l'API du formulaire).

## A5. Agents #9 et #10 : score de profil et matching

- **Aujourd'hui** : #9 = complétude + cohérence du profil (0 à 100). #10 = pré-filtre SQL (même secteur obligatoire, contrat, pays, ville si choisis, visible), 50 au plus, score = 70 % compétences retrouvées dans le texte de l'offre + 30 % score de profil ; rien n'est enregistré ; scoreur IA seulement si `ELITEJOB_CLASSEMENT=ia`.
- **À faire** : appliquer le lot T4 : filtres éliminatoires, au moins un secteur commun, 50 au plus, score pondéré par critère avec poids en table, bonus « prouvé », écriture dans `scores_matching` avec le détail ; #9 compte aussi la complétude des nouvelles rubriques (diplôme avec niveau, expériences datées, langues). Le scoreur IA n'est plus utilisé pour noter (l'IA ne fixe pas la note).
- **Skills** : `engineering:architecture`, `supabase:supabase-postgres-best-practices` (index, requête du pré-filtre), `superpowers:test-driven-development`, `review-council:correctness-reviewer`.

## A6. Agents #11 et #12 : recommandations et classement

- **Aujourd'hui** : #11 envoie une recommandation si le score atteint 70 ; aucune mémoire des offres déjà recommandées (point ouvert n° 6). #12 montre les profils anonymes visibles, réactions, révélation.
- **À faire** : lire `scores_matching` au lieu de recalculer ; ne pas recommander deux fois la même offre (mémoire déjà prévue par `recommandations_offres`, à vérifier) ; afficher la bande et le détail par critère au recruteur et au candidat ; côté candidat, offres triées par score puis par date limite, avec secteur, expérience requise, niveau de diplôme et date d'expiration (demande de Patrick du 25/12).
- **Skills** : `superpowers:test-driven-development`, `design:design-critique` (lisibilité du détail par critère), `review-council:interface-reviewer`.

## A7. Agents #17 et #16 : paiement, rapports et notifications

- **Aujourd'hui** : la console nomme le service acheté mais sans quantité ni tranche ; « Mes commandes » du candidat et du recruteur ne nomme pas le service ; le prix multi-CV est affiché en une ligne de texte ; rapports PDF de non-validation non faits (#16).
- **À faire** : chaque ligne d'achat nomme le service, la quantité, la tranche (multi-CV), le pays et le montant, partout (console, Mes commandes, reçu) ; prix multi-CV dans une liste déroulante par tranche ; masquer au candidat les prix des niveaux déjà obtenus (remarque du 25/12) ; prix de la recertification lus dans la grille ; rapport PDF de non-validation qui nomme les pièces manquantes ou fautives.
- **Skills** : `superpowers:test-driven-development`, `design:ux-copy` (libellés), `review-council:correctness-reviewer`.

## A8. Agents #18, #20 et console administrateur

- **Aujourd'hui** : #18 donne des compteurs (candidats par palier, recettes, coût IA) ; la console n'a ni liste des candidats ni liste des recruteurs.
- **À faire** : base des candidats et des recruteurs classée par pays, RCI et SN d'abord (« en tant qu'administrateur je dois voir la base de données des candidats inscrits, pareil pour les recruteurs »), avec niveau, pièces et statut ; écrans des référentiels (T1) avec la file des intitulés non reconnus ; réglage des poids du matching ; activation du SMS (correction 27) ; #20 suit en plus le coût des IA gratuite et payante et alerte si le quota gratuit s'épuise.
- **Skills** : `engineering:system-design`, `design:design-critique`, `design:accessibility-review`, `superpowers:test-driven-development`.

## A9. Agents #13, #14, #26a : services gratuits

- **Aujourd'hui** : aide en ligne et conseils d'entretien gratuits passent par DeepSeek Flash (payant).
- **À faire** : basculer leurs routes vers l'IA gratuite choisie en A1, avec plafond d'usage par candidat et repli (« pas de réponse sûre ») si le quota est atteint ; aucun changement de contenu.
- **Skills** : `superpowers:test-driven-development`, `review-council:security-reviewer`.

## Questions pour Patrick (décision requise)

1. Les 4 questions ouvertes des corrections de certification (A3) restent à trancher avant le lot A3.

Le choix de l'IA gratuite (A1) se fera sur le document de recherche à part que tu as demandé le 25/12 ; il sera rendu avant le lot A1.
