# Plan 2 : correction des tables (candidat, offres, référentiels), puis du matching

> Statut : **T1 codé et contrôlé le 25/12/2026 (DT-063)**, migrations à relire, rien n'est envoyé à Supabase. T2, T2b, T3 et T4 : en attente de l'OK de Patrick.
> Rédigé le 25/12/2026 sur la base de la branche de la PR #10 (commit `f00d8c5`, 44 migrations en base).
> Sources : carte du logiciel (`carte-logiciel.md`), état des tableaux de bord (`etat-tableaux-de-bord.md`),
> étude de 50 offres et des CV SN/RCI (`contexte-offres-emploi.md`, `contexte-cv.md`), règles métier de Patrick
> (`regles-metier.md`), recherche ATS et CVthèques (`recherche-ats-cvtheque.md`).

## Résultat attendu

Un recruteur ou un candidat voit, pour chaque offre et chaque profil : le secteur, le métier, le niveau de diplôme,
les années d'expérience (et dans quel secteur), les exigences éliminatoires et la date d'expiration ; le matching
range les candidats sur ces points, dans l'ordre d'importance métier, et garde la note et son détail.

## Contraintes globales (valables pour chaque lot)

1. Aucun prix, poids ni barème codé en dur : tout est en table, modifiable depuis la console (règle du fondateur, CLAUDE.md §3 et §8).
2. Accès à la base uniquement par l'Agent #21 (DT-005) ; RLS active sans policy.
3. Pas de nouveau `CHECK` qui code en dur la liste des pays (vision zone francophone).
4. Chaque migration : test d'abord (PGlite qui rejoue les vraies migrations), relue par Patrick avant tout `db push` (CLAUDE.md §8).
5. Anonymat du candidat inchangé : rien de ce plan ne montre l'identité avant révélation.
6. Date de naissance et genre gardés (règle de Patrick du 21/12, « je dis ce que je dis ») : servent uniquement quand l'offre écrit un critère de genre ou d'âge.
7. Les données existantes (`declarations_cv` en JSON, `profils_candidats`, `offres`) restent lisibles : les nouvelles tables sont remplies en plus, puis les anciennes colonnes sont retirées dans un lot ultérieur seulement sur accord.
8. Pays de lancement : Sénégal et Côte d'Ivoire ; référentiels remplis d'abord pour ces deux pays.

## Lot T1 : référentiels (socle des lots suivants)

> **Fait le 25/12/2026.** Écarts avec ce qui était prévu : une table commune `referentiel_termes` (et `referentiel_termes_noms` pour les synonymes) au lieu d'une table par liste ; ESCO non importée (site injoignable depuis l'environnement, fichier envoyé par email), remplacée par 146 métiers rattachés à la CITP-08, socle d'ESCO ; synonymes relevés dans l'étude limités à ceux cités dans ce plan, l'étude elle-même n'étant pas dans le dépôt.

Skills : `superpowers:writing-plans`, `engineering:system-design`, `supabase:supabase-postgres-best-practices`, `superpowers:test-driven-development`.

1. **Niveaux de diplôme** (`referentiel_niveaux_diplome`) : un rang numérique pour comparer, un libellé, un équivalent CITE/ISCED pour l'export.
   Grille de Patrick du 25/12 + ce que l'étude des 50 offres a trouvé :
   - Sans diplôme / niveau primaire ; CEPE (RCI) = CFEE (SN)
   - Niveau BEPC : BEPC (RCI) = BFEM (SN) ; CAP
   - Niveau BAC : BAC (avec série) ; BEP ; BT (brevet de technicien) ; niveau terminale ; « qualification avant bac » des sites d'emploi rattachée au niveau BEPC
   - BAC+1
   - BAC+2 : BTS (brevet de technicien supérieur), DUT, DTS (diplôme de technicien supérieur)
   - BAC+3 : licence, ingénieur des travaux
   - BAC+4 : maîtrise, master I
   - BAC+5 : DESS, DEA, master II, ingénieur de conception
   - Doctorat
   Corrections de Patrick du 25/12 (05:08-05:09) : BEP = niveau BAC ; CAP = niveau BEPC ; BTS, DUT et DTS sont BAC+2. BT au niveau BAC et ESCO en français comme base des métiers : décidés le 25/12.
2. **Intitulés de diplômes** (`referentiel_diplomes`) : intitulé tel qu'écrit (« BTS Gestion commerciale », « DUT », « Licence professionnelle »), pays, niveau rattaché, spécialités ; sert à l'Agent #8a pour normaliser ce qu'il lit et à #2 pour reconnaître les modèles connus.
3. **Certificats et grades** : certificats professionnels (BOSIET, H2S, habilitation électrique, CACES…) dans une table à part ; grades d'organisations (« Grade C », « P-2 ») traités comme une mention de l'offre, pas comme un niveau.
4. **Métiers et synonymes** (`referentiel_metiers`, `referentiel_metiers_synonymes`) : un nom officiel par métier, ses synonymes français et anglais relevés dans l'étude (magasinier = storekeeper = gestionnaire de stock ; électricien = electrician ; conseiller client = chargé de clientèle ; mécanicien automobile = technicien en mécanique automobile ; chef d'atelier = workshop manager…), rattachement à un ou plusieurs des 25 secteurs. Base de départ : ESCO en français, complété des intitulés relevés au Sénégal et en Côte d'Ivoire (décidé le 25/12).
5. **Compétences** (`referentiel_competences` + synonymes) : un nom par compétence, alias et sigles (Excel / MS Excel ; SYSCOHADA ; Sage) ; une seule orthographe, condition pour que le matching fonctionne (constat de la recherche).
   **Cadre d'expérience (règle de Patrick du 25/12)** : le type d'expérience compte pour beaucoup de métiers, c'est la règle générale et non une exception. Un comptable en cabinet, en entreprise ou en ONG, « c'est pas pareil » : la comptabilité d'une ONG diffère de celle d'une entreprise (pas de vente, donc pas de chiffre d'affaires) ; un juriste d'entreprise et un juriste de cabinet, même avec le même diplôme, « c'est pas pareil ». Le cadre est donc relevé pour **toutes** les expériences, quel que soit le métier. Chaque métier du référentiel porte la liste de ses cadres (comptable : cabinet, entreprise, ONG ; juriste : entreprise, cabinet) ; la liste est préparée métier par métier dans ce lot, relue par Patrick, puis modifiable depuis la console.
   **Richesse de l'expérience (règle de Patrick du 25/12)** : un juriste d'entreprise ne voit que la même configuration ; un juriste de cabinet d'avocats, consultant chez les autres, voit toutes sortes de problèmes et a « une expérience plus riche ». De même, un informaticien d'une société informatique est « plus fort » qu'un informaticien de PME, même avec le même diplôme. Dans la liste des cadres de chaque métier, une marque « expérience plus riche » désigne donc les cadres où l'on travaille pour plusieurs clients (juriste : cabinet ; informaticien : société informatique, face à PME). Marque relue par Patrick avec la liste, modifiable depuis la console.
6. **Secteurs** : les 25 secteurs de `referentiel_offres` restent la liste ; ajout d'un lien n-n offre ↔ secteurs (lot T3) et candidat-expérience ↔ secteur (lot T2).
7. **Langues et permis** : liste fermée des langues (français, anglais, wolof, langues locales RCI…) avec niveaux en mots (maternelle, courant, bon niveau, intermédiaire, notions) ; catégories de permis (A, B, C, D, E…).
8. Écran console : lecture et ajout des référentiels par l'administrateur (repris dans le Plan 1, Agent console).

## Lot T2 : candidat et CVthèque structurée

Skills : `engineering:system-design`, `supabase:supabase-postgres-best-practices`, `small-business:hiring-screener` (lecture d'un CV du point de vue du recruteur), `superpowers:test-driven-development`.

1. `candidat_diplomes` : candidat, intitulé tel qu'écrit, diplôme du référentiel, niveau, spécialité, établissement, ville, pays, année, mention, **statut de vérification** (déclaré sur le CV / prouvé par une pièce validée au niveau 2), lien vers la pièce.
2. `candidat_experiences` : candidat, intitulé tel qu'écrit, métier du référentiel, employeur, secteur de l'employeur, cadre (cabinet, entreprise, ONG, administration… ; demandé par la recherche T2b), ville, pays, début et fin (mois), en cours, type (emploi, stage, bénévolat, mission), **statut de vérification** (déclaré / prouvé par attestation au niveau 3), lien vers l'attestation.
3. `candidat_competences` (n-n avec le référentiel, niveau facultatif, années calculées), `candidat_langues` (langue, niveau), `candidat_permis` (catégorie), `candidat_certifications` (certificat, date, expiration).
4. **Années séparées par cadre**, pour tous les métiers : un comptable avec 3 ans en ONG et 1 an en entreprise a 3 ans et 1 an, jamais « 4 ans » sans précision. Cadre introuvable dans le CV = « à préciser » et demandé au candidat, jamais deviné.
   Valeurs calculées par la base, jamais saisies : niveau de diplôme le plus haut (déclaré et prouvé), mois d'expérience total (postes qui se chevauchent comptés une fois ; stages et bénévolat exclus du total ; année sans mois = milieu d'année et marque « approximatif »), mois d'expérience par secteur et par métier. `niveau_seniorite` (3 tranches) devient une conséquence de ce total.
5. Titre du poste visé (ce que les CV SN/RCI mettent sous le nom) et ville ou commune de résidence sur le profil.
6. Reprise de l'existant : les `declarations_cv` déjà enregistrées sont relues pour remplir ces tables (script de reprise testé, sans IA).
7. Lien avec la certification : une pièce validée au niveau 2 ou 3 passe le diplôme ou l'expérience au statut « prouvé » ; un écart CV/pièce suit la règle « la pièce fait foi, l'erreur vient du CV » (corrections 1 à 14).
8. Menu Profil (remarque de Patrick du 25/12) : le candidat voit et met à jour ces informations ; un nouveau diplôme ou une nouvelle attestation déclenche la recertification du niveau concerné, payante (« moi j'encaisse les sous ») ; prix lus dans la grille.

## Lot T2b : recherche de profils par filtres (espace recruteur)

> Règle de Patrick du 25/12 : le recruteur voit des candidats « à partir de la recherche de profil basée sur des filtres, par exemple des profils de comptable avec 2 ans d'expérience », « ou comptable niveau licence, 2 ans d'expérience en cabinet », « ou comptable, 2 ans d'expérience en entreprise, niveau licence minimum, âge maximum 40 ans » ; une entreprise non certifiée ne peut pas publier, peut prendre un abonnement, ne voit que des profils anonymes et ne révèle personne.

**Constat** : cette recherche est prévue (`BACKEND_SPEC.md`, `rechercher-candidats`, #12) et annoncée sur l'accueil (« Recherche par métier, compétences, pays et niveau de certification »), mais n'est pas codée. Le CV est lu avec ses postes et ses dates, mais la base ne garde ni le métier ni les années : ce lot dépend de T1 (métiers et synonymes) et de T2 (mois d'expérience par métier).

1. **Filtres**, tous facultatifs et combinables : métier (synonymes compris : « comptable » trouve aussi « accountant »), années d'expérience minimum **dans ce métier**, **cadre de cette expérience** (« en cabinet », en entreprise, en ONG…), **niveau de diplôme** minimum (grille de T1), **âge maximum** (calculé le jour de la recherche sur la date de naissance de l'inscription, 40 ans révolus compris), compétences, pays, niveau de certification. Les années se comptent sur les postes qui remplissent à la fois le métier et le cadre demandés. Dès que le métier est saisi, l'écran propose les cadres de ce métier, et chaque profil montre ses années cadre par cadre. **Ordre des résultats** : à diplôme et années égaux, le profil dont l'expérience est « plus riche » (T1) passe devant. La marque joue sur l'ordre, jamais sur le filtre : elle n'élimine personne et ne change pas le cadre demandé par le recruteur.
2. **Base** : `fn_rechercher_profils`, par pages, sans offre et sans IA. Profils visibles seulement (Or et Diamant, règle existante).
3. **Résultat anonyme** : référence, métier, années d'expérience et leur cadre, niveau de diplôme, compétences, niveau de certification, score du profil. Jamais le nom, les coordonnées, la date de naissance, l'employeur, l'école ni un texte libre du CV.
4. **Accès** : tout recruteur connecté, certifié ou non. « Révéler » reste refusé par la base sans certification (DT-062) ; l'écran l'explique et mène à la certification.
5. **API et écran** : route `recruteur/rechercher-profils` (#12) ; bloc « Rechercher des profils » dans l'espace recruteur, sur ordinateur et téléphone.

## Lot T3 : offres structurées

Skills : `engineering:system-design`, `supabase:supabase-postgres-best-practices`, `superpowers:test-driven-development`.

1. `offre_secteurs` (n-n) : l'étude montre 2 à 6 secteurs par offre.
2. `offre_lieux` (n-n) : plusieurs villes ou régions pour une offre ; déplacements en mention.
3. Métier de l'offre (référentiel) + intitulé tel qu'écrit.
4. Niveau : **niveau minimum** et **niveau maximum** (55 % des offres donnent une plage), spécialités acceptées (liste), case « ou équivalent ».
5. Expérience : mois **minimum**, mois **maximum** facultatif (8 % des offres), secteur ou contexte exigé et secteur en atout, chemin alternatif (« ou au moins 3 ans comme agent »).
6. `offre_exigences` : type (certification, permis, langue, genre, âge, autre), valeur, **éliminatoire oui/non** (« exigé, impératif, obligatoire » contre « atout, apprécié, souhaité »).
7. `offre_competences` : compétence du référentiel, requise ou souhaitée.
8. Dates : publication, **ouverture** (dépôt à partir du…), **date limite** obligatoire pour une offre publiée sur la plateforme ; pour une offre sourcée sans date (20 % de l'échantillon), date limite = publication + 30 jours, marquée « estimée » (hypothèse, durée réglable dans la console) ; expiration automatique quotidienne.
9. Nombre de postes, contrat (13 types), salaire facultatif, mode de candidature (plateforme, lien externe, email, dépôt).
10. Recruteur (remarque du 25/12) : modifier et clore une offre ; formulaire de publication qui demande ces champs (Plan 1, formulaire API).

## Lot T4 : le matching, conséquence des lots T1 à T3

> Même règle de cadre que la CVthèque (T2b) : quand l'offre demande un comptable d'ONG, seules les années en ONG comptent comme expérience dans ce cadre. Quand l'offre ne précise pas de cadre, l'expérience « plus riche » (T1) rapporte des points : les 20 points de l'expérience se partagent en 15 pour les années et 5 pour la richesse (hypothèse de départ, modifiable depuis la console).

Skills : `engineering:architecture`, `engineering:system-design`, `supabase:supabase-postgres-best-practices`, `superpowers:test-driven-development`.

1. **Filtres éliminatoires en base** (avant tout score, comme tous les ATS étudiés) :
   - exigences marquées éliminatoires (certification, permis, langue obligatoire) ;
   - niveau du candidat ≥ niveau minimum de l'offre (ou spécialité équivalente si « ou équivalent ») ;
   - genre ou âge seulement si l'offre l'écrit ;
   - offre non expirée ; candidat visible (Or ou Diamant) côté recruteur ;
   - pays et lieu si l'offre n'accepte pas la mobilité.
   La règle actuelle « même secteur obligatoire » devient « au moins un secteur en commun » (offre multi-secteurs).
2. **Lot limité** : 50 candidats au plus passent au score (DT-001 / DT-010 inchangées).
3. **Score pondéré**, dans l'ordre métier constaté (étude des 50 offres) :
   1. métier (synonymes compris) ;
   2. diplôme : niveau et spécialité ;
   3. années d'expérience ;
   4. secteur de cette expérience ;
   5. exigences non éliminatoires (atouts) ;
   6. compétences requises puis souhaitées ;
   7. lieu ;
   8. langues ;
   9. genre et âge si l'offre les écrit (sinon le critère ne compte pas).
   Bonus de confiance si le diplôme ou l'expérience est **prouvé** par la certification (spécificité Elite Job).
   Les **poids sont en table** (`matching_poids`), modifiables depuis la console. Valeurs de départ retenues (hypothèse, sur 100) : métier 20, diplôme 20, années d'expérience 20, secteur de l'expérience 10, compétences 15, atouts 5, lieu 5, langues 5. Genre et âge ne sont pas notés : quand l'offre les écrit, ils sont un filtre.
4. **Table des scores** (`scores_matching`) : offre, candidat, score, **détail par critère** (rempli / partiel / non, valeur), version des poids, date de calcul ; recalcul quand l'offre, le profil ou les poids changent, et chaque nuit ; lue par #11 (recommandations aux candidats, seuil 70 à valider) et #12 (classement recruteur).
5. **Affichage** : bande lisible (forte, bonne, partielle, faible) + le détail par critère, plutôt qu'un pourcentage seul (pratique des éditeurs étudiés).
6. **IA** : l'IA (routeur #22) n'intervient que pour lire les textes (CV, offres sourcées) et pour expliquer ; la note est calculée par le code, jamais par l'IA (DT-012 et constat de la recherche).
7. Côté candidat : `fn_offres_pour_candidat` trie par score puis par date limite, au lieu de la seule date de publication.

## Ordre d'exécution et dépendances

1. T1 référentiels → 2. T2 candidat → 3. T2b recherche de profils → 4. T3 offres → 5. T4 matching.
Chaque lot ne démarre qu'après l'OK de Patrick sur le lot (et la relecture de sa migration). Les corrections des agents qui remplissent ces tables (Plan 1) avancent en parallèle du lot de table correspondant.

## Hypothèses retenues (choix secondaires, réglables)

1. Poids de départ du score : voir lot T4, point 3 ; modifiables dans la console.
2. Offre sourcée sans date limite : 30 jours après publication, marquée « estimée ».
3. Anciennes colonnes texte (`profils_candidats.competences`, `offres.secteur`) : gardées en lecture seule après reprise, retirées dans un lot ultérieur seulement sur ton accord.

## Questions pour Patrick

Aucune question ouverte sur ce plan (grille des diplômes et base des métiers tranchées le 25/12).
