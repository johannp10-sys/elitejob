# Elite Job — Journal des Décisions Techniques

Document vivant. Chaque décision technique prise en dehors du code (dimensionnement, choix d'algorithme, arbitrage d'architecture) doit être consignée ici, avec la date et le raisonnement. Claude Code doit consulter ce fichier avant d'implémenter toute fonctionnalité qui y est référencée, et proposer d'y ajouter une entrée après toute décision structurante prise en cours de session.

Complète `CLAUDE.md` (contexte général) et `BACKEND_SPEC.md` (schéma et endpoints).

---

## DT-001 — Matching candidat/offre : pré-filtrage SQL obligatoire avant tout appel IA

**Statut : OBLIGATOIRE, non négociable dès la première version**

**Constat** : le calcul de compatibilité candidat↔offre n'évolue pas linéairement avec le nombre d'utilisateurs, mais avec le **produit** candidats × offres actives. Estimation sur les projections du pitch (10 offres actives/entreprise abonnée, hypothèse de travail) :

| Année | Candidats actifs | Offres actives (estimation) | Paires à évaluer si calcul naïf |
|---|---|---|---|
| Année 1 | 138 240 | ~1 120 | ~155 millions |
| Année 2 | 518 400 | ~8 100 | ~4,2 milliards |
| Année 3 | 1 296 000 | ~27 000 | ~35 milliards |

Un appel API DeepSeek par paire candidat×offre est **infaisable dès l'Année 1** (coût et limites de débit), pas seulement à grande échelle.

**Décision** : l'Agent #10 (Matching) DOIT implémenter le calcul en 2 étapes strictement séparées :
1. **Pré-filtrage structuré (requête SQL classique)** — élimine par secteur, localisation, type de contrat, pays, avant tout appel IA. Doit réduire chaque offre à quelques dizaines de candidats candidats maximum.
2. **Scoring IA (DeepSeek, via Agent #22)** — appelé uniquement sur le résultat du pré-filtrage, jamais sur la base complète.

**Ce que Claude Code doit vérifier avant de considérer le Matching comme terminé** : le code ne doit contenir aucun chemin où un appel à l'API DeepSeek est déclenché en boucle sur l'ensemble des candidats sans filtre SQL préalable. Si un tel chemin existe, c'est un bug bloquant, pas une optimisation à faire "plus tard".

---

## DT-002 — Architecture backend : monolithe modulaire au démarrage

**Statut : décision de départ, réversible**

**Décision** : démarrer en monolithe modulaire (un seul service, un dossier par agent/groupe d'agents sous `/src/agents/`), pas en microservices/Lambdas séparées dès le premier jour. Exception : l'Agent #24 (sourcing d'offres) reste un service séparé dès le départ, hébergé sur OCI (limite de 15 min des fonctions serverless incompatible avec ses sessions de plusieurs heures).

**Raisonnement** : à ce stade (pré-lancement, équipe réduite), la simplicité de débogage et de déploiement d'un seul programme l'emporte sur les bénéfices d'isolation des microservices. Avec le pré-filtrage de DT-001 en place, un monolithe bien conçu tient au-delà de l'Année 3 sur les volumes projetés — le déclencheur probable d'un futur découpage sera opérationnel (isoler un agent pour le faire évoluer indépendamment), pas une saturation technique mesurée.

**Ce qui ferait revenir sur cette décision** : latence anormale mesurée sur un agent précis malgré le pré-filtrage en place, ou besoin de faire évoluer un agent à une fréquence de déploiement très différente du reste (ex. le Matching itéré quotidiennement pendant que le reste change une fois par mois).

---

## DT-003 — Hébergement : distinction stricte Lambda / OCI

**Statut : contrainte fixée, ne pas dévier sans revalider l'ensemble de l'Agent #20**

**Décision** : tous les agents sauf #24 tournent sur AWS Lambda (serverless, auto-scalable, limite 15 min). L'Agent #24 tourne sur une instance Oracle Cloud OCI Ampere (capacité fixe 4 cœurs/24 Go, non auto-extensible), en sessions programmées de 3-4h, 2-3 fois par semaine — pas en continu.

**Ce que Claude Code doit vérifier** : aucun traitement de plus de 15 minutes ne doit être écrit comme une fonction Lambda. Si un futur agent nécessite un traitement long, la question de son hébergement (Lambda vs OCI) doit être posée explicitement avant l'implémentation, pas découverte après un timeout en production.

---

## DT-004 — Supabase en Irlande (eu-west-1), pas en Afrique du Sud

**Statut : contrainte acceptée, pas de correction prévue**

**Constat** : Supabase ne propose pas la région af-south-1 (Cape Town) parmi ses régions disponibles. Elle a été proposée brièvement en version alpha il y a plusieurs années, puis retirée par l'équipe Supabase — cette région demande une gestion technique particulière qui alourdit leur infrastructure. Elle n'a pas été réintroduite depuis, malgré des demandes répétées d'utilisateurs africains.

**Décision** : conserver le projet Supabase créé en `eu-west-1` (Irlande), malgré la latence supplémentaire par rapport aux Lambdas AWS hébergées en `af-south-1` (Le Cap). Ne pas chercher à recréer le projet pour ce motif.

**Raisonnement** : parmi les régions réellement disponibles chez Supabase, l'Europe (Irlande/Francfort) reste l'une des options les plus proches de la zone CI/SN/AES. La différence de latence entre les options européennes disponibles est marginale ; ce n'est pas un problème qui justifie une action corrective immédiate.

**Ce qui ferait revenir sur cette décision** : latence mesurée en production jugée réellement pénalisante pour l'expérience utilisateur, ou apparition future d'une région Supabase plus proche de l'Afrique de l'Ouest.

---

## DT-005 — Accès Supabase exclusivement via Agent #21, verrouillé par ESLint

**Statut : implémenté et vérifié**

**Constat** : la règle "Agent #21 seul point de passage vers la base" (CLAUDE.md) n'était au départ qu'une convention de nommage/organisation des imports — rien n'empêchait techniquement un autre module d'importer `@supabase/supabase-js` directement.

**Décision** : une règle ESLint interdit l'import de `@supabase/supabase-js` en dehors de `src/agents/transversal/agent-21-supabase/client.ts`. Testée par un fichier de violation volontaire (`_violation_test.ts`), rejeté avec un message explicite, puis supprimé.

**Raisonnement** : même philosophie que les triggers SQL de la migration (DT constatées à l'Étape 1) — transformer une règle "on fait attention" en contrainte que l'outil bloque de lui-même, pour qu'un oubli ou une session future de développement ne puisse pas la violer silencieusement.

**Ce qui ferait revenir sur cette décision** : un besoin légitime d'accès direct à Supabase depuis un autre module (à ce jour, aucun cas identifié — DT-002 impose une seule source de vérité, Agent #21).

**TODO ouvert, non traité** : les CGU candidat et le contrat de protection des données recruteur (définis dans CLAUDE.md) ne sont pas encore modélisés en base de données. Agent #19 ne couvre pour l'instant que le consentement de non-remboursement. À traiter dans une prochaine étape, pas oublié.

---

## DT-006 — Suspension pour incohérence : rétrogradation immédiate, pas de minuteur système

**Statut : implémenté et vérifié**

**Constat** : la suspension de 72h en cas d'incohérence (mentionnée dans les échanges de conception, absente des 3 fichiers de référence à l'origine) posait la question de ce qui se passe automatiquement à l'expiration du délai — nécessitant potentiellement un job planifié pour la détecter.

**Décision** : dès qu'une incohérence est détectée à un niveau de certification, rétrograder **immédiatement** `palier_valide_actuel` au dernier niveau réellement validé (même mécanisme que la règle 3.2 de BACKEND_SPEC.md, déjà utilisée pour "palier payé non atteint"), et notifier le candidat par email avec le motif et les options de résolution. Le candidat peut resoumettre à tout moment, sans délai couperet automatique.

**Raisonnement** : élimine le besoin d'un job planifié pour surveiller l'écoulement d'un délai. Les "72h" deviennent une indication donnée au candidat dans l'email (délai habituel pour une réponse ou une correction), pas une règle que le système doit compter et agir dessus automatiquement. Réutilise un mécanisme déjà spécifié plutôt que d'en créer un nouveau.

**Ce qui ferait revenir sur cette décision** : besoin futur d'un vrai comportement temporisé (ex. rejet automatique après un délai) une fois qu'Agent #7 (Anti-Fraude) existera et qu'on aura une vraie logique d'escalade humaine à synchroniser avec un délai.

**Implémentation** : notification par email ajoutée dans un mini Agent #16 (`src/agents/communication/agent-16-notification/`), bouchon simulé (log console) faute de fournisseur email choisi — même logique que le SMS d'Agent #1. La rétrogradation immédiate de `palier_valide_actuel` ne nécessitait pas de code séparé : le calcul du "plus haut niveau contigu validé" dans Agent #23 traite déjà un niveau suspendu comme non validé, donc `palier_valide_actuel` redescend automatiquement au prochain recalcul.

---

## DT-007 — Agent #24 : purge des offres expirées, lundi et jeudi à heure fixe

**Statut : décision prise (validée par le fondateur) ; Agent #24 pas encore construit**

**Constat** : les offres expirées doivent être physiquement supprimées de la base, avec un écart maximal garanti entre l'expiration et la suppression.

**Décision** : Agent #24 tourne les **lundi et jeudi, à la même heure fixe** les deux jours. Écart maximal expiration → suppression physique : **96 h** (jeudi → lundi suivant = 4 × 24 h ; lundi → jeudi = 72 h). La garantie tient à condition que l'heure de démarrage du lundi ne soit pas plus tardive que celle du jeudi ; l'heure identique est donc imposée. Ce délai ne concerne que le nettoyage physique : le pré-filtrage SQL du Matching (#10) exclut une offre dès que `date_limite_soumission < current_date`, indépendamment de la purge. Une offre sans `date_limite_soumission` (NULL) n'expire jamais par ce champ : seul un changement de `statut` la retire.

**Raisonnement** : cadence fixe et prévisible, compatible avec les sessions de 3-4 h sur OCI (DT-003), sans scraping continu.

**Ce qui ferait revenir sur cette décision** : besoin d'un délai de purge inférieur à 96 h, ou session en retard/échec répété (à surveiller via Agent #20).

---

## DT-008 — tariff_country : Agents #1 et #3 proposent, Agent #23 arbitre et écrit une seule fois

**Statut : implémenté et vérifié (typecheck/lint)**

**Constat** : `tariff_country` est verrouillé en base dès sa première écriture (trigger `fn_lock_tariff_country`). Si Agent #1 (repli résidence + indicatif) écrivait directement, une attestation de travail validée ensuite par Agent #3 ne pourrait plus corriger la valeur.

**Décision** : Agent #1 renvoie une `propositionTariffCountry` (source `n1_fallback`), Agent #3 une proposition de source `attestation`. Aucun des deux n'écrit. Agent #23 retient `proposition #3 ?? proposition #1` et écrit une seule fois, seulement si le champ est encore vide. Aucun fichier d'Agent #1 n'a été modifié pour cela.

**Raisonnement** : respecte la priorité de BACKEND_SPEC §3.3 (attestation avant repli) sans jamais déclencher le verrou trop tôt.

**Ce qui ferait revenir sur cette décision** : apparition d'une troisième source de tarification, ou assouplissement du verrou en base.

---

## DT-009 — Incohérences : `corrigible` pilote le flux, `champCorrige` est purement descriptif

**Statut : implémenté et vérifié (typecheck/lint)**

**Constat** : au lieu d'un type d'incohérence figé (`date_cv` | `autre`), deux notions distinctes sont nécessaires.

**Décision** : `corrigible: boolean` pilote le flux. `true` (Agents #2/#3 uniquement) → rapport avec 2 options (correction gratuite par le candidat, ou correction par la plateforme à 1 000 F via Agent #15, reprise automatique après paiement confirmé par Agent #17), suivi dans la table `corrections_cv`. `false` → DT-006 seul. `champCorrige` (`date` | `nom_etablissement` | `periode` | `lieu_travail` | `autre`) précise uniquement le texte du rapport/email, sans effet sur la mécanique. Corrigibles : incohérence de date (diplôme/CV, attestation/CV), orthographe du nom d'établissement ou d'entreprise, période de stage/travail, lieu de travail ou agence/filiale. Non corrigibles : document manquant, non authentique/falsifié, incohérence d'identité. Le prix `correction_cv` doit être identique dans les deux paliers pays (trigger de cohérence de `grille_tarifaire`).

**Raisonnement** : généraliser plutôt qu'empiler un cas par type d'erreur ; un nouveau type de champ n'exige aucun changement de logique.

**Ce qui ferait revenir sur cette décision** : un type d'erreur dont le traitement diffère réellement (ex. escalade humaine via Agent #7).

---

## DT-010 — Matching : comparaisons normalisées et plafond de 50 candidats scorés par l'IA

**Statut : implémenté et testé (migration `20260925000000_matching.sql` écrite, pas encore poussée)**

**Constat** : secteur, type de contrat et localisation proviennent de sources externes hétérogènes (offres sourcées par Agent #24, saisies de candidats) ; une égalité stricte ferait rater des correspondances valides ("Génie civil", "GÉNIE CIVIL", " génie   civil"). Par ailleurs DT-001 exige que l'IA ne reçoive que « quelques dizaines de candidats maximum » par offre.

**Décision** :
1. **Normalisation** : ces trois champs sont comparés en minuscules, sans accents, espaces trimés et compactés (fonction SQL `fn_normaliser_texte`, colonnes générées `*_norm` sur `offres`, tableaux `*_norm` sur `profils_candidats` calculés par trigger, miroir TypeScript `normaliserTexte`, parité vérifiée par test). **Pas de comparaison approximative** (`pg_trgm` non utilisé) : une correspondance de sens ("BTP" / "génie civil") n'est pas couverte.
2. **Plafond** : le pré-filtre SQL `prefiltrer_candidats_pour_offre` renvoie au plus 50 candidats par défaut (plafond dur 200 côté base), classés par score de profil. Agent #10 exige ≤ 50 (`LIMITE_MAX_CANDIDATS_IA`) et **refuse tout appel IA au-delà** (garde-fou : erreur avant tout scoring).
3. Règles de pré-filtrage associées : un profil sans secteur ne correspond à aucune offre ; un profil sans préférence de contrat, pays ou localisation n'est pas contraint sur ce critère ; une offre expirée (`date_limite_soumission < current_date`) ou non active renvoie 0 candidat dès le jour même, indépendamment de la purge physique (DT-007) ; date limite NULL = jamais expirée par ce champ.

**Raisonnement** : la normalisation évite les faux négatifs sans dépendre d'une extension ; le plafond borne le coût IA et rend DT-001 vérifiable mécaniquement (test sur 1000 candidats, PGlite, avec échec vérifié en cassant volontairement le filtre).

**Ce qui ferait revenir sur cette décision** : constat de correspondances manquées à cause de synonymes ou de fautes de frappe (envisager `pg_trgm` ou une taxonomie de secteurs) ; ou un plafond de 50 jugé trop bas pour les offres très demandées (le classement par score de profil décide alors qui est perdu).

---

## DT-011 — Questions juridiques réglées au niveau des CGU (Agent #19), avec revue humaine obligatoire

**Statut : décision prise (validée par le fondateur le 25/09/2026) ; table de traçabilité des CGU et texte des CGU à produire**

**Constat** : l'analyse IA de documents sensibles (Agent #22 / DeepSeek), le transfert transfrontalier des données vers DeepSeek et les futures obligations propres à chaque pays pourraient donner lieu à des mécanismes de consentement dispersés dans chaque agent.

**Décision** :
1. **Un seul niveau** : toute question juridique se règle dans les **CGU** acceptées à l'inscription, jamais par un consentement propre à un agent. Le consentement à l'analyse IA est une **clause des CGU**, vérifiée via une **table de traçabilité des CGU** (version + variante pays) — à modéliser ; aucune table de consentement séparée.
2. **Rôle d'Agent #19** : proposer lui-même le texte des CGU de chaque pays (pas au fondateur de le rédiger), **fondé sur le texte réel** des 5 lois (ARTCI, CDP, APDP, CIL, HAPDP), pas sur une génération générique. Objectif : « avoir le droit de notre côté ». Sa base de connaissance est organisée par pays et par domaine, avec sources tracées (URL ou document fourni, date de récupération) ; les textes sont ingérés par recherche web et/ou documents fournis.
3. **Validation finale par le fondateur** des CGU et documents rédigés par l'Agent #19 avant toute publication (décision du fondateur, 17/12/2026 : pas de relecture par un avocat ou un conseil juridique extérieur).
4. **Vision long terme** : les 5 pays actuels sont une phase pilote ; le projet vise toute la zone francophone d'Afrique. Prévoir un futur **Agent #27** (veille légale + expansion pays) — non conçu, non urgent. **Ne pas rigidifier davantage** les contraintes SQL qui codent en dur la liste des pays (les `CHECK` existants restent, sans en ajouter de nouveaux de ce type).

**Raisonnement** : une clause unique, versionnée et traçable est vérifiable et auditable ; des consentements éparpillés ne le sont pas.

**Ce qui ferait revenir sur cette décision** : une loi d'un pays (lue par l'Agent #19) exigeant un consentement distinct pour certains traitements (ex. données sensibles ou transfert transfrontalier).

---

## DT-012 — Agent #22 : point de passage unique de l'IA, refus par défaut, clé jamais exposée

**Statut : implémenté et vérifié (typecheck, lint, tests) ; non branché en production**

**Décision** : `src/agents/transversal/agent-22-deepseek/` est le seul module qui appelle l'API DeepSeek et lit `DEEPSEEK_API_KEY` (règle ESLint, testée par un fichier fautif, comme DT-005). Il applique : (1) **refus par défaut** — l'interface `VerificateurConsentementAnalyseIA` (clause CGU, DT-011) existe mais son implémentation par défaut refuse ; aucune donnée de candidat ne part vers DeepSeek tant qu'elle n'est pas branchée sur la table de traçabilité des CGU ; (2) prompts versionnés et journal d'usage (identifiant/version du prompt, modèle, tokens, durée) **sans donnée personnelle ni contenu de document** ; (3) échec explicite si l'API est indisponible ou répond de façon inexploitable — une panne ne suspend jamais un candidat ; (4) au plus 2 nouvelles tentatives (429/5xx/réseau). Les vérificateurs réels des niveaux 1 à 4 (`certification/verificateurs-ia.ts`) et le scoreur de compatibilité (`matching/agent-10-matching/scoreur-deepseek.ts`) existent mais **ne sont pas branchés par défaut** : les bouchons simulés restent actifs. Le scoreur n'envoie à l'IA que des données non identifiantes. Modèles configurables (`DEEPSEEK_MODEL_TEXTE`, `DEEPSEEK_MODEL_VISION`) ; noms par défaut tirés de la documentation DeepSeek. **Vérifié le 25/09/2026 dans la documentation officielle (guide « Vision »)** : le modèle `deepseek-flash` accepte les images (JPEG, PNG, GIF, WebP ; 32 Mio par image en base64/URL, 8192 px par côté maximum) ; la documentation ne dit **rien** sur la précision de l'OCR ni sur la conservation ou la confidentialité des images envoyées. À tester sur des cartes d'identité d'exemple avant tout usage réel.

**Raisonnement** : rend les garanties vérifiables (tests + lint) avant tout usage réel, et évite qu'un branchement accidentel envoie des pièces d'identité à un tiers.

**Ce qui ferait revenir sur cette décision** : besoin d'un second fournisseur d'IA (le module deviendrait un routeur), ou avis juridique interdisant l'usage de DeepSeek sur certaines pièces.

---

## DT-013 — Casier judiciaire (N4) : vierge ou invalidé, résultat binaire

**Statut : décision prise (validée par le fondateur le 25/09/2026) ; implémentée dans le vérificateur IA (prompt v2)**

**Décision** : le casier judiciaire doit être **vierge** pour valider le niveau 4. **Toute mention** — contravention, délit ou crime, sans distinction de gravité — invalide automatiquement le niveau 4. Aucun seuil, aucune catégorie exclue, **aucun examen humain au cas par cas** : vierge = validé, toute mention = invalidé.

**Raisonnement** : règle simple, uniforme et auditable, sans appréciation subjective.

**Point ouvert** : ~~statut suspendu ou rejeté~~ — tranché par DT-014 (une mention avérée = `rejete`, définitif).

**Ce qui ferait revenir sur cette décision** : texte de loi d'un pays (Agent #19) limitant l'usage du casier.

---

## DT-014 — Casier judiciaire (N4) : identité d'abord, une seule fenêtre de resoumission

**Statut : décision prise (validée par le fondateur le 25/09/2026) ; implémentée et testée (Agent #4, Agent #23, vérificateur IA)**

**Décision** : ordre imposé en deux étapes.
1. **Identité, avant tout examen du contenu** : nom, prénoms, **date et lieu de naissance** du casier sont croisés avec la CNI validée par Agent #1. Si l'identité ne correspond pas → `suspendu` : **c'est le seul moment où une resoumission est autorisée** (le candidat renvoie le bon document). Si elle correspond, la question de la resoumission est **définitivement tranchée** : il n'y en aura plus.
2. **Contenu, seulement si l'identité est confirmée** : casier vierge → niveau 4 `valide` ; toute mention (DT-013) → `rejete`, **définitif, aucune resoumission possible**, quel que soit le contenu.

**Implémentation** :
- Deux lectures séparées (`lireIdentite`, puis `lireContenu`), avec deux prompts distincts côté Agent #22 : le contenu n'est **jamais lu** si l'identité ne correspond pas (un casier d'un tiers n'est pas traité). Test à l'appui (espion : seule la lecture d'identité a lieu).
- La comparaison d'identité ignore la casse, les accents et les tirets/apostrophes (l'ordre des prénoms est indifférent ; celui des mots du lieu de naissance compte) ; un champ absent du casier compte comme non confirmé. Les 4 champs doivent tous correspondre.
- « Jamais après » : Agent #23 ne réexamine plus jamais un niveau 4 déjà `rejete` (aucun appel IA, statut non réécrit). Garanti côté applicatif uniquement, pas par une contrainte SQL.
- Conséquence sur le palier : un N4 rejeté arrête la chaîne de niveaux validés à N3 → `palier_valide_actuel` redescend au plus à Or (calcul existant).
- Sans identité de référence : N4 reste `en_attente`, rien n'est lu. L'identité de référence est fournie aujourd'hui par l'appelant d'Agent #23 (`identiteCni`) ; **DT-015 prévoit de la remplacer par l'identité déclarée à l'inscription, lue en base** (une fois la migration validée et poussée).

**Choix faits par Claude Code, à confirmer** : document illisible ou suspect de falsification à l'étape 1 → traité comme l'identité non confirmée (resoumission possible) ; contenu illisible après identité confirmée → `en_attente` (échec technique, relance sur le même document), jamais `rejete` ni `suspendu` ; aucune notification n'est encore envoyée pour un `rejete`.

**Ce qui ferait revenir sur cette décision** : texte de loi d'un pays (Agent #19) sur l'usage du casier ou sur le rejet définitif.

---

## DT-015 — Identité déclarée à l'inscription, confirmée au niveau 1 (CNI ou passeport)

**Statut : décision prise (fondateur, 25/09/2026) ; migration `20260925010000_identite_candidats.sql` écrite et testée, PAS ENCORE POUSSÉE ; adaptation d'Agent #1 et d'Agent #23 en attente de validation**

**Décision** :
- **À l'inscription**, le candidat fournit : nom, prénoms, date de naissance, lieu de naissance, nationalité, pays de résidence, numéro de téléphone, numéro WhatsApp (peut être identique au téléphone) et email. **L'inscription est validée par la confirmation de l'email.**
- **Le niveau 1 confirme** le numéro de téléphone (code SMS) et l'identité (nom, prénoms, date et lieu de naissance, nationalité) **à partir de la CNI ou du passeport**. La CNI n'est donc pas la source de l'identité : c'est l'élément qui confirme l'identité déclarée.
- **Conséquence pour DT-014** : l'identité de référence du croisement du casier est l'identité déclarée à l'inscription, valable seulement si le niveau 1 est validé (donc confirmée). Le paramètre `identiteCni` fourni par l'appelant d'Agent #23 est appelé à disparaître au profit d'une lecture en base. Le casier est croisé sur 4 champs (nom, prénoms, date et lieu de naissance) ; la nationalité ne sert qu'à la confirmation CNI/passeport du niveau 1.

**Civilité, noms et âge (fondateur, 25/09/2026 — remplace `genre` et `nom_epouse`)** :
- **Âge minimum : 18 ans révolus** à l'inscription (contrainte CHECK SQL, réévaluée à chaque INSERT et UPDATE).
- **Civilité** à l'inscription : Mr / Mlle / Mme. Le `genre` est une colonne **générée** (Mr = masculin ; Mlle et Mme = féminin). Mr/Mlle : nom et prénoms séparés. **Mme** : nom complet tel qu'écrit sur la pièce (« xx epse yyy »), que le système décompose et que la candidate confirme : `nom` = nom de jeune fille (celui du casier), `nom_epoux`, `prenoms`. Contrainte SQL : le nom complet doit contenir « epse » ou « epouse » (casse et accents ignorés) et `nom_epoux` est obligatoire ; ces deux champs sont interdits pour Mr/Mlle.
- **La pièce fait foi** : « Mme » n'est pas écrit sur la pièce. Femme + « epse »/« epouse » = Mme ; femme sans = Mlle par défaut ; homme = Mr. Au niveau 1, civilité, nom complet et nom de l'époux sont **alignés automatiquement** sur la pièce (email d'information par Agent #16 (Notification)) : ce n'est **jamais une incohérence**. Le nom de jeune fille avant « epse » est seul comparé au nom d'inscription ; le nom du mari, s'il figure sur la pièce, prouve le mariage et n'est pas comparé.
- **Statut matrimonial** (célibataire / marié / veuf / divorcé) : information **déclarée**, jamais vérifiée ni recoupée ; le logiciel ne cherche pas à confirmer le statut matrimonial.
- Verrou d'identité après niveau 1 étendu à civilité, nom complet et nom de l'époux.

**Règle du nom sur le CV (fondateur, 25/09/2026)** : la forme (« épouse », « née », « Mme », ordre des mots) ne compte pas ; seuls comptent les noms, comparés sans tenir compte de la casse, des accents ni des tirets. « Safiatou Ouedraogo épouse Kabore » et « Mme Kabore née Safiatou Ouedraogo » désignent la même personne ; dès qu'un nom diffère, même d'une lettre (« Kabre » ≠ « Kabore »), c'est une autre personne, donc une incohérence. Un CV avec un seul prénom, ou l'ordre inversé, est accepté si le premier prénom figure dans l'identité. Pas de comparaison approximative. Incohérence CV/identité : **corrigible** (correction gratuite par le candidat, ou par la plateforme pour 1 000 F, avec email de rapport — flux DT-009).

**Confirmation du CV par le niveau 1 (Agent #1 (Certif N1 Identité)) — règles décidées par le fondateur le 25/09/2026, implémentées le 26/09/2026 (voir plus bas)** :
1. Le CV est croisé avec l'identité (nom, prénoms, contact) ; la **date de naissance n'est vérifiée que si le CV la mentionne** (son absence n'est pas un problème).
2. **Contact** : le contact de l'inscription et celui du CV doivent correspondre ; l'email aussi, s'il figure sur le CV. Un CV avec un contact ou un email **différent** (information non compatible) ou **sans aucun contact** (information insuffisante) donne un **avis de correction** avec l'email de rapport.
3. **Incohérence CV/identité = corrigible** : correction gratuite par le candidat, ou correction par la plateforme pour 1 000 F.
4. **Qualité du CV** : orthographe, grammaire, style professionnel, au fond et sur la forme. Un rapport est établi s'il y a des fautes, avec proposition d'amélioration pour 1 000 F. **Les fautes ne bloquent pas la validation du niveau 1** (réponse du fondateur à la question 1).
5. **Un seul rapport, général et complet**, qui regroupe toutes les anomalies trouvées : contact (email, téléphone), nom, date de naissance si mentionnée, fautes d'orthographe et de grammaire, style. **Un seul produit à 1 000 F** (`correction_cv`, déjà en grille) couvre l'ensemble du rapport. Si le candidat valide la correction par le système et paie, **le système remplace le numéro de téléphone et l'email du CV par ceux qu'il a vérifiés** (ceux de l'inscription confirmés au niveau 1). **De même pour le nom : par défaut, la correction par le système met le nom mentionné sur la CNI ou le passeport** (précision du fondateur, 25/09/2026).
Le lien avec le diagnostic gratuit de l'Agent #8b (Diagnostic CV) est réglé par DT-016. Effets de schéma prévus : `corrections_cv` doit accepter le niveau 1 et de nouveaux libellés de champ.

**Confirmation du CV au niveau 1 — implémentée (26/09/2026, réponses du fondateur)** : le CV arrive en **PDF ou Word par upload** (`documentCv`) ; il est lu **après** une pièce conforme (si la pièce pose problème, elle prime et le CV n'est pas envoyé à l'IA). Agent #1 (Certif N1 Identité) : `verifierNiveau1` (pièce puis CV) et `verifierNiveau1CvSeul` (resoumission du seul CV corrigé, possible quand une correction de niveau 1 est ouverte). Le texte est extrait par un `ExtracteurTexteCv` **pas encore branché** (aucune bibliothèque PDF/Word choisie : niveau 1 `en_attente` tant que ce n'est pas fait), puis lu par DeepSeek via l'Agent #22 (prompt `analyse-cv-niveau1` v1) ; à remplacer par l'Agent #8a le moment venu. Comparaison sans approximation : nom (la forme ne compte pas ; nom de naissance, ou nom de l'époux pour une Mme, et premier prénom ; aucun nom inconnu), date de naissance seulement si mentionnée, contact (au moins un ; email ; téléphone ou WhatsApp). Incohérence = niveau 1 `suspendu` **corrigible** (flux DT-009, `corrections_cv` niveau 1) ; fautes seules = niveau 1 validé, jamais bloquant ; **un seul rapport** (Agent #16 (Notification), `notifierRapportCv`) regroupe écarts et fautes. Migration `20260926000000_corrections_cv_niveau1.sql` (niveau 1 ; champs nom, contact, date_naissance, qualite). **Reste à faire** : correction automatique par Agent #15 (Rédaction) après paiement (remplacement du nom, de l'email et du téléphone du CV), paiement par Agent #17, ouverture d'une correction payante quand le niveau 1 est validé avec des fautes, extracteur PDF/Word. Sans CV, le niveau 1 reste `en_attente` (« CV requis »).

**Capture de la pièce d'identité (précisions du fondateur, 25/09/2026, à implémenter)** : la CNI et le passeport ne sont **pas téléversés en JPG ou PDF**. Un processus de **capture guidée** se déclenche sur le téléphone : il ouvre l'appareil photo et demande de positionner la pièce, **recto et verso pour la CNI**, en l'alignant correctement sur les codes (MRZ). Une **résolution minimale** est imposée. C'est ce qui fonde la validation de l'identité : une identité validée l'est à partir des informations lues sur la CNI ou le passeport, ce qui justifie le verrou d'identité (B3). Vocabulaire : KYC / vérification d'identité à distance, capture guidée de document, MRZ, détection du vivant. **Décisions** : **pas de selfie ni de détection du vivant pour l'instant** (cela compliquerait les CGU ; on y reviendra plus tard) ; **développement interne** de la capture (pas de fournisseur KYC), parce que toutes les informations d'identité restent au niveau d'Elite Job. Une étude de faisabilité (y compris la nécessité d'un agent dédié) est en cours. **Structure et chaîne de lecture (fondateur, 25/09/2026)** : la capture est confiée à un **sous-agent #1a (Capture d'identité) de l'Agent #1 (Certif N1 Identité)**, sur le modèle de #8a/#8b (proposition de Claude Code acceptée dans son principe ; numérotation à confirmer). Chaîne : (1) la **MRZ** donne les champs fiables (nom, prénoms, date de naissance, nationalité, numéro et validité, sexe), avec contrôle de ses chiffres de vérification ; (2) l'**OCR** de la zone visuelle récupère le **lieu de naissance** et les informations que la MRZ ne porte pas ; (3) l'identité est **reconstituée à partir des deux sources**, puis **comparée à celle fournie à l'inscription**. Pistes de conception à valider : MRZ et OCR sont recoupés sur les champs communs (nom, date) et un désaccord déclenche une nouvelle capture plutôt qu'une acceptation ; un OCR peu fiable (score de confiance bas) déclenche aussi une nouvelle capture, au lieu d'une comparaison approximative des noms.
**OCR : DeepSeek Vision via l'Agent #22 (DeepSeek Orchestrateur)** (fondateur, 25/09/2026 : la clause CGU est acceptée à l'inscription). Les images sont donc envoyées à DeepSeek, y compris la MRZ (l'OCR transcrit les lignes, le calcul des chiffres de contrôle est local). Le verrou de l'Agent #22 reste actif tant que l'acceptation des CGU n'est pas lisible en base (table de traçabilité non modélisée). **Implémenté (sous-agent #1a, `agent-1a-capture-identite/`, non branché sur l'Agent #1 ni sur l'Agent #23)** : contrôle des images (capture guidée déclarée, résolution minimale 1280 × 720 — valeur par défaut de Claude Code —, format, taille, recto ≠ verso), analyseur de MRZ TD1/TD3 avec chiffres de contrôle ICAO (validé sur les exemples officiels), lecture recto/verso puis fusion (contradiction = non fiable), reconstitution MRZ + OCR (le lieu de naissance vient de l'OCR), conversion ICAO alpha-3 → alpha-2, comparaison avec l'identité de l'inscription (nom, prénoms, date et lieu de naissance, nationalité, genre ; civilité déduite de la pièce, voir ci-dessus). Résultat : `conforme` / `recapture` (images ou lecture inexploitables, MRZ invalide, MRZ et OCR divergents, confiance < 0,85, pièce expirée) / `incoherente` (écart avec l'inscription ou indices de falsification).
**Branché (accord du fondateur, 25/09/2026)** : Agent #1 (Certif N1 Identité) expose `verifierIdentiteParCapture` ; Agent #23 (QAPS Pipeline) reçoit `dossierPieceIdentite` (capture guidée) à la place de l'ancien `documentCni`, lit l'identité déclarée en base et la fournit à l'Agent #4 (Certif N4 Intégrité) seulement une fois le niveau 1 validé (l'ancien paramètre `identiteCni` disparaît). États : `conforme` → niveau 1 validé (+ repli `tariff_country`) ; `recapture` → `en_attente` + email de nouvelle capture, gratuit, sans suspension ; `incoherente` → `suspendu` non corrigible (resoumission possible, l'identité d'inscription restant modifiable avant validation) ; lecture IA indisponible (CGU non vérifiables) → `en_attente`, sans pénalité. **Le niveau 1 ne confirme encore que le téléphone et la pièce : la confirmation du CV (DT-015, points 1 à 5) reste à coder.** **B3 (fondateur : oui)** : une erreur d'identité après validation du niveau 1 ne se corrige pas en modifiant un champ ; la procédure d'exception passe par une **nouvelle capture d'une pièce à jour** (non codée : elle demandera de lever le verrou d'identité de façon contrôlée).
Points ouverts : résolution minimale et seuil de confiance (0,85) à confirmer après essais réels sur des cartes d'exemple ; les CNI des 5 pays n'ont pas toutes une MRZ (à vérifier) ; précision de l'OCR sur ces cartes inconnue ; l'origine des images (capture guidée) ne peut pas être prouvée côté serveur ; emplacement de stockage des images (Supabase Storage proposé) ; interface de capture (navigateur mobile ou application) ; branchement sur l'Agent #1 et l'Agent #23 (accord attendu).

**Schéma** (migration en base le 17/12/2026) : colonnes `nom`, `prenoms`, `date_naissance`, `lieu_naissance`, `nationalite`, `numero_whatsapp` sur `candidats`, toutes `NOT NULL` (table vide) ; **`genre`** (`feminin` | `masculin`) et **`statut_matrimonial`** (`celibataire` | `marie` | `veuf` | `divorce`, valeurs neutres, l'affichage s'accorde avec le genre) `NOT NULL`, en listes de choix fermées ; **`nom_epouse`** optionnel, accepté seulement si le genre est féminin et le statut non célibataire (confirmé par le fondateur le 25/09/2026 : un nom d'épouse est impossible pour une célibataire) ; contraintes : champs d'identité non vides, date de naissance ≥ 1900, téléphone et WhatsApp au format E.164 (BACKEND_SPEC §2 l'exigeait pour le téléphone sans le contrôler) ; pas de liste de pays sur la nationalité (DT-011). **Verrou d'identité** (trigger, même principe que `tariff_country`) : dès que le niveau 1 est validé, nom, prénoms, date et lieu de naissance, nationalité, genre et nom d'épouse ne sont plus modifiables (le statut matrimonial reste modifiable : il peut changer dans la vie) — sans cela, une identité pourrait être changée pour coïncider avec le casier d'un tiers.

**Nationalité (fondateur, 25/09/2026)** : **code pays** (ISO 3166-1 alpha-2, ex. `CI`, `SN`, `BF`), choisi dans une liste à l'inscription ; la migration ne contrôle que le format (deux lettres majuscules), sans liste de pays en dur (DT-011).

**Points ouverts** : (1) ~~format de la nationalité~~ — tranché (code pays) ; (2) ~~verrouillage du téléphone~~ — tranché : **le téléphone et l'email ne sont PAS figés**, ils restent modifiables mais tout changement les remet « à vérifier » (`telephone_verifie` / `email_verifie` repassent à faux, trigger `fn_reverifier_contact_candidat`), la re-vérification étant **gratuite** ; les codes/liens actifs envoyés à l'ancien contact sont invalidés (fondateur, 25/09/2026) ; reste à préciser l'effet d'un contact non re-vérifié sur le niveau 1 et le compte ; (3) corriger une faute de frappe d'identité après validation du niveau 1 n'est plus possible (procédure d'exception à définir) ; (4) l'Agent #1 réel doit encore comparer la CNI/le passeport à l'identité déclarée (aujourd'hui, bouchon) ; (5) `BACKEND_SPEC.md` (§2, table `candidats`) ne liste pas ces champs — l'original est à mettre à jour côté fondateur.

**Ce qui ferait revenir sur cette décision** : texte de loi d'un pays (Agent #19) sur la conservation de ces données.

---

## DT-016 — Diagnostic CV gratuit (Agent #8b) : le CV seul, sans niveau 1

**Statut : décision prise (fondateur, 25/09/2026) ; Agent #8b (Diagnostic CV) codé le 17/12/2026 (DT-025)**

**Décision** : le diagnostic gratuit peut être utilisé pour diagnostiquer son CV **sans passer le niveau 1**, mais **une inscription est nécessaire**. Il **ne diagnostique que le CV** : il **ne vérifie pas les informations personnelles** (identité, contact, croisement avec la CNI — cela reste le rôle du niveau 1, DT-015). Il vérifie : le **professionnalisme** du CV, les **incohérences de dates** (dates des diplômes et des expériences de travail), la **présentation** et les **fautes de grammaire et d'orthographe**.

**Distinction avec le rapport du niveau 1 (DT-015)** : le rapport du niveau 1 est plus large (il ajoute la cohérence de l'identité et du contact avec la CNI et l'inscription). Le diagnostic gratuit est le sous-ensemble « qualité du CV » ; la **correction** reste payante (`correction_cv`, 1 000 F).

**Points à surveiller** : l'analyse de qualité (fautes, style, dates) sera partagée entre l'Agent #8b (Diagnostic CV) et le niveau 1 (Agent #1 (Certif N1 Identité)) pour éviter deux moteurs différents ; tout appel IA sur un CV reste soumis au consentement CGU (DT-011, DT-012). L'inscription requise pour le diagnostic suppose la confirmation de l'email (DT-015).

**Ce qui ferait revenir sur cette décision** : constat que le diagnostic gratuit cannibalise la correction payante.

---

## DT-017 — Toutes les clauses juridiques sont dans les CGU, gérées par l'Agent #19 (06/11/2026)

**Décision du fondateur.** Le consentement de non-remboursement n'est pas un consentement isolé : c'est une clause des CGU. Plus généralement, **toutes les clauses juridiques de la plateforme se trouvent dans les CGU** (non-remboursement, analyse IA et transfert vers DeepSeek, protection des données candidats par le recruteur, règles de révélation et d'abonnement, etc.), acceptées à l'inscription. **L'Agent #19 (Juridique et Conformité) gère l'ensemble** : rédaction par pays d'après les lois réelles (DT-011), versions, variantes pays, suivi des acceptations ; revue par un conseil juridique local avant production.

**Conséquences à construire (non codées à ce jour)**
- Table de traçabilité des CGU : version, variante par pays, texte ou référence, date d'entrée en vigueur ; table des acceptations : utilisateur (candidat ou entreprise), version acceptée, date UTC, adresse IP.
- **L'acceptation des CGU est la condition de l'inscription** (précision du fondateur, 06/11/2026) : sans acceptation, pas de compte. Il n'y a donc **aucun garde au moment du paiement** : le déclencheur `fn_check_consentement_avant_paiement` et les colonnes `consentement_non_remboursement` disparaissent. La base garantit qu'un candidat ou une entreprise ne peut pas exister sans l'enregistrement de son acceptation de la version en vigueur (même transaction que la création du compte).
- Les CGU recruteurs sont distinctes des CGU candidats ; le « contrat de protection des données » du recruteur est une clause de ses CGU, pas un contrat séparé.
- L'Agent #19 est recentré sur les CGU ; suppression du déclencheur de paiement et des colonnes de consentement par une migration, et adaptation des tests.

**Mise à jour des CGU : clause de réserve et acceptation tacite (fondateur, 06/11/2026).** Les CGU contiennent une clause par laquelle la plateforme **se réserve le droit de les mettre à jour**. Chaque mise à jour fait l'objet d'une **notification par e-mail** à tous les candidats et à tous les recruteurs (envoi par l'Agent #16, rédaction et version par l'Agent #19). **Le fait de ne pas se désabonner (ne pas quitter la plateforme) après la notification vaut acceptation de la nouvelle version.** Conséquences : pas d'écran de réacceptation obligatoire ; trois types d'acceptation tracés : *expresse* (inscription), *tacite* (après notification sans désabonnement). À conserver comme preuve : version notifiée, date et adresse d'envoi, résultat de l'envoi, date d'entrée en vigueur, et l'absence de désabonnement à cette date. **Points juridiques à vérifier par l'Agent #19 dans la loi de chaque pays, puis à valider par le fondateur avant production** : validité de l'acceptation tacite (notamment pour les consommateurs), durée du préavis, contenu minimal de la notification, droit de résilier sans frais. Les adresses e-mail doivent être vérifiées (déjà exigé à l'inscription).

**Précisions du fondateur (06/11/2026).** « Se désabonner » signifie **résilier son compte** (le fait de rester inscrit après l'entrée en vigueur vaut acceptation). **Le préavis n'est pas fixe** : il est indiqué dans la notification de chaque mise à jour et **fixé au cas par cas** selon la mise à jour concernée. Conséquence de modèle : chaque version des CGU porte sa propre date de notification et sa propre date d'entrée en vigueur (ou sa durée de préavis), et l'acceptation tacite est constatée à cette date propre. Le préavis minimal acceptable par pays reste à valider par le conseil juridique local.

**Calendrier (fondateur, 06/11/2026).** Les aspects juridiques ne sont pas urgents : ils sont traités sans hâte et **mis en place juste avant la mise en ligne**. D'ici là, on traite d'abord les aspects techniques. Le consentement séparé actuel (case et déclencheur avant paiement) reste donc en place pendant le développement, ce qui permet de coder l'Agent #17 et les tests sans attendre ; il sera remplacé par le chantier CGU avant l'ouverture au public.

**État** : décision prise, rien de codé. Le consentement séparé actuel reste en place jusqu'à la migration. Lié à DT-011 et au TODO de la ligne 79 (CGU non modélisées).

## DT-018 — Agrégateur de paiement : Chariow pour le MVP (abandonné le 10/12/2026), changement possible ensuite (06/11/2026)

> **Mise à jour du 10/12/2026 — Chariow abandonné (décision du fondateur).** La documentation officielle montre que Chariow vend des produits à prix fixe, un seul produit par paiement, sans montant libre : incompatible avec le panier et le palier en delta. L'agrégateur réel **n'est pas encore choisi** ; la plateforme reste neutre (interface unique, un adaptateur par agrégateur). Condition pour le futur agrégateur : accepter un montant fixé par la plateforme. L'adaptateur Chariow (coquille vide) est archivé dans `archive/`. Le texte ci-dessous est conservé pour l'historique.

**Décision du fondateur (nom corrigé : Chariow, avec un « w »).** Le MVP, qui sert à **faire une démonstration** puis à formaliser la structure avant la production, utilise **Chariow**, qui accepte les structures non formalisées (la structure juridique d'EliteJob n'est pas encore formalisée). **Dès la formalisation, bascule vers un autre agrégateur** : CinetPay ou LigdiCash (déjà cités). La plateforme doit **garder la liberté de changer d'agrégateur**, voire d'en utiliser plusieurs (par pays), sans refonte.

**Conséquences d'architecture (à respecter dans l'Agent #17)**
- **Interface d'agrégateur unique** : l'Agent #17 ne parle qu'à une interface générique (créer un paiement, vérifier la signature d'une notification, lire un statut, importer un relevé). Chaque agrégateur est un **adaptateur** séparé (`chariot`, plus tard `cinetpay`, `ligdipay`). Changer d'agrégateur = écrire un adaptateur et changer un réglage, sans toucher au reste.
- **Choix de l'agrégateur par réglage** (géré par le super-administrateur : agrégateur actif, éventuellement par pays), jamais en dur dans le code.
- Chaque transaction, relevé et versement porte déjà le **nom de l'agrégateur** (colonne `agregateur`, en minuscules) : les anciennes transactions restent rattachées à Chariow après la bascule.
- **Barème de frais par agrégateur** (modifiable, saisi plus tard par le fondateur), et format d'import des relevés générique (référence, date, brut, frais, net, statut).
- Les clés de l'agrégateur vivent dans le coffre de secrets AWS, jamais dans le code.
- Pendant le MVP : un seul agrégateur actif (Chariow), mais la structure en accepte plusieurs.

**Ce que la documentation officielle (chariow.dev, help.chariow.com) confirme au 06/11/2026** : plateforme de vente de produits numériques avec boutique et paiements (Mobile Money, Orange Money, Wave, MTN, cartes) ; API REST `https://api.chariow.com/v1` ; limite de 100 requêtes par minute et par clé ; point d'entrée `POST /v1/checkout` ; webhooks (vente réussie, abonnement annulé, paiement échoué) ; prix fixe, libre ou gratuit ; clés secrètes jamais en clair ni partagées. **Non confirmé (à lire ou à demander au support)** : montant variable défini par l'API (prix du delta de palier, volume de l'analyse multi-CV), abonnements récurrents, signature des webhooks, environnement de test, frais, pays couverts, conditions d'ouverture de compte pour une structure non formalisée, export des relevés et versements.

**À vérifier avant de coder l'adaptateur Chariow (documentation officielle, rien n'est supposé)** : pays et moyens de paiement couverts, devises, mécanisme de notification (webhook) et signature, environnement de test, frais, format des relevés et des versements, conditions de bascule vers un autre agrégateur (migration des clients, historique).

**État** : décision prise ; rien de codé (Agent #17 non construit). Lié à DT-005 (accès base) et au lot 2 Finance.

## DT-019 — Jeu de données fictives pour la démonstration (10/12/2026)

**Décision du fondateur (10/12/2026)** : un jeu de données fictives sert aux démonstrations (agrégateur qui visite la plateforme avant de signer, console qui « vit »). C'est un **script séparé** (`supabase/demo/donnees_fictives.sql`), **jamais une migration**.

- 30 candidats (5 pays, 4 paliers), 10 entreprises, une cinquantaine de commandes, abonnements, révélations (quota et payées). Tout passe par les vraies fonctions : facture calculée par la base (prix de la grille, palier en delta), confirmation par l'agrégateur « demo ». Aucun montant dans le script.
- Tout est marqué simulé par la base : exclu des revenus réels ; la console montre les paiements simulés à part (`paiements_simules_reussis`, `paiements_simules_en_attente`).
- Garde-fous : refus si la base contient un vrai client, une transaction réelle, un agrégateur réel actif ou un compte d'administration (la production a son super-administrateur) ; refus s'il est déjà chargé ; un seul bloc (tout ou rien). Adresses `@elitejob.example`, entreprises « (démo) », noms inventés.
- L'agrégateur « demo » reste actif sur la base de démonstration, avec la priorité la plus basse.
- **Où et comment purger — décision du fondateur (10/12/2026) : base de démonstration séparée** (2e projet Supabase). La production ne reçoit jamais de données fictives et garde tous ses verrous. Purge = remise à zéro de la base de démo (`supabase db reset --db-url`), procédure dans `supabase/demo/LISEZMOI.md`. Le projet lié par la CLI reste la production : les commandes de démo passent toujours par `--db-url`.

## DT-020 — Commandes, confirmation par l'agrégateur et activation des services (08/12/2026)

**Statut :** obligatoire (décisions du fondateur dans la conversation du 08/12/2026).

**Constat :** la plateforme n'encaisse jamais. Le client inscrit (candidat ou recruteur) choisit un ou plusieurs services ; l'agrégateur ouvre sa page de paiement (moyen de paiement, numéro, code OTP), débite le client, puis confirme à la plateforme le paiement de ce client pour ces services et ce montant. Il verse l'argent plus tard, par lots (tous les 3 jours à une semaine, virement ou mobile money).

**Décision :**
- Un panier = une **commande** = une référence et un paiement chez l'agrégateur ; chaque ligne reste une transaction (un produit, un montant, une fourniture). Le rapprochement se fait par commande ; les frais réels sont répartis entre les lignes au prorata.
- La facture est calculée **par la base** (`fn_creer_commande`) : prix lus dans `grille_tarifaire` du palier du pays de facturation (`tariff_country`, sinon pays de résidence déclaré), palier en delta, un seul palier et un seul abonnement par commande, produits gratuits refusés.
- **La plateforme ne voit que ce que l'agrégateur confirme** (précision du fondateur, 08/12/2026) : une commande n'a que deux statuts, « en attente » et « réussie ». Elle n'expire jamais côté plateforme ; seule la confirmation d'un paiement réussi (`fn_confirmer_paiement`, appelée après vérification de la signature, montant et devise contrôlés, idempotente) la fait passer à « réussie ». Toute autre notification est ignorée. Un paiement réussi le reste.
- **Anomalies de paiement** (relecture SQL, 10/12/2026) : un paiement confirmé par l'agrégateur n'est jamais refusé, l'argent étant pris. Quand l'activation n'a plus de sens (palier déjà dépassé par une autre commande, révélation déjà faite, profil devenu invisible, quota disparu de la grille), elle est consignée dans `anomalies_paiement` et comptée dans la console. Anonymat : la visibilité du profil est revérifiée à la confirmation ; un profil devenu invisible n'est jamais révélé. Traitement des anomalies : avoir automatique (DT-021, 11/12/2026).
- **Notification sans statut** (constat sur la documentation CinetPay, 08/12/2026) : certains agrégateurs ne mettent pas le statut dans leur notification. L'adaptateur renvoie alors un simple avis authentifié ; l'Agent #17 interroge l'agrégateur (`lireStatut`) et ne retient que sa réponse. Une référence inconnue de l'agrégateur ne confirme rien et la notification est rejetée ; si l'agrégateur ne répond pas, l'erreur est temporaire (il renverra sa notification).
- Les services ne s'activent qu'à cette confirmation : fourniture enregistrée, `palier_paye` relevé (jamais abaissé), abonnement de 30 jours avec quota figé, révélation payée.
- Les révélations du quota d'abonnement sont tracées dans `revelations_profil`, à part des fournitures payées.
- Console : tableau de bord et fil d'activité en lecture seule (droit `console.lire`), sans données personnelles ; temps réel par interrogation du fil depuis le dernier événement, Supabase Realtime quand l'écran sera construit.

**Raisonnement :** une ligne par produit garde les états par service exacts ; une référence par commande correspond à ce que l'agrégateur voit ; la base reste la seule source des prix et des règles.

**Ce qui ferait revenir sur cette décision :** un agrégateur qui ne sait pas notifier un montant variable par commande, ou qui impose une référence par produit.

## DT-021 — Avoirs : paiement d'un service déjà acquis ou impossible à rendre (11/12/2026)

**Statut :** obligatoire (décisions du fondateur dans la conversation du 11/12/2026). Migration `20261211010000`, en base le 17/12/2026.

**Constat :** un paiement confirmé par l'agrégateur n'est jamais refusé (l'argent est pris). Quand le service n'a plus de sens (anomalies de paiement, relecture SQL du 10/12/2026), le client avait payé pour rien.

**Décision :**
- Une certification n'est **jamais remboursable** et ne donne **jamais droit à un avoir** en cas d'échec ou de rejet : le client paie un processus de demande de certification, dont le résultat peut être positif ou négatif.
- L'avoir naît quand un client paie un service déjà acquis ou impossible à rendre, par exemple déjà certifié il paie encore la même certification par erreur : on encaisse, le montant devient un avoir. Cas couverts : `palier_deja_depasse` (montant payé), `delta_perime` (trop-perçu seul), `revelation_deja_faite`, `profil_non_visible`, `quota_introuvable` sans quota repris (montant payé).
- Émission **automatique**, sans intervention humaine (projet piloté par l'IA). Un geste commercial manuel reste possible (droit `avoirs.emettre`, motif obligatoire).
- Validité **12 mois**. Nominatif, jamais converti en argent. Utilisable sur **n'importe quel service** ; déduit d'office à la facture (le plus proche de l'échéance d'abord). S'il couvre tout, la commande est réglée sans l'agrégateur et les services s'activent tout de suite ; sinon le client paie le complément chez l'agrégateur.
- Un avoir né d'un paiement simulé (agrégateur de démonstration) ne paie jamais un service réel.
- Tables `avoirs` et `avoirs_mouvements` en ajout seul (numéro `AV-AAAA-NNNNNN`, échéance posée par la base) ; solde calculé, jamais négatif ; `fn_expirer_avoirs` éteint les soldes échus (tâche quotidienne à planifier).
- Comptabilité : l'avoir est une dette envers le client jusqu'à utilisation ou échéance. Le chiffre d'affaires reste l'argent réellement encaissé (`fn_transactions_financieres` : brut = part encaissée) ; le rapprochement ignore les commandes réglées entièrement par avoir. Console : avoirs émis, utilisés, expirés, en cours (`fn_admin_tableau_de_bord`), liste (`fn_admin_avoirs`).

**Raisonnement :** respecte le non-remboursement universel tout en ne gardant pas l'argent d'un service non rendu ; tout reste en base (règles et montants), sans prix en dur.

**Ce qui ferait revenir sur cette décision :** une exigence légale locale de remboursement en argent (relevée par l'Agent #19 dans la loi d'un pays), ou un traitement comptable différent demandé par le comptable (facture d'avoir, TVA).

## DT-022 — Routeur de modèles IA dans l'Agent #22 (proposée le 15/12/2026)

**Statut :** orchestration maison **choisie par le fondateur le 16/12/2026** (« essayons orchestrateur maison ») ; le reste du routeur suit le plan §2 et §7.

**Constat :** le fondateur veut utiliser plusieurs modèles (« deepseek 4 FLASH, 1 pro, kimi k3 et deepseek harness pour orchestrer tous les agents »). #22 n'a aujourd'hui que deux réglages fixes, tous deux sur `deepseek-flash`.

**Décision :** #22 devient un routeur : chaque agent demande une tâche, une table des routes en base (modifiable depuis la console) choisit le modèle principal et le secours ; bascule automatique, jamais de validation par défaut en cas d'échec ; journal des coûts. `deepseek-flash` par défaut, `deepseek-v4-pro` pour la rédaction (#15, #26b, #19) et les cas douteux de #7, Kimi K3 en secours. L'orchestration des agents reste dans le code (#23). DeepSeek Harness n'est pas utilisé en production. **Routage selon la difficulté** (demande du fondateur, 16/12/2026) : chaque tâche a un niveau (simple, moyen, difficile) qui fixe le modèle de départ ; une réponse incomplète, invalide ou peu sûre de Flash remonte une fois vers Pro (escalade), et un document image reste sur Flash (Pro ne lit pas les images). Pas de version gratuite de DeepSeek pour les données des candidats : l'API officielle n'en a pas, et les offres gratuites d'intermédiaires ne garantissent ni la disponibilité ni le sort des données. Détail : `PLAN_RELANCE.md` §2 et §7.

**Raisonnement :** un seul point de passage garde le verrou CGU (DT-011) et la règle des clés (DT-012) ; changer de modèle devient un réglage, pas du code ; le secours évite qu'une panne d'un fournisseur bloque la plateforme. Harness est un outil de bureau en préversion sans audit : inadapté aux pièces d'identité et casiers. Vérifié le 15/12/2026 : Harness se pilote aussi par programme (SDK TypeScript) avec des sous-agents, mais il est en alpha, sans compatibilité garantie entre versions, et ses sous-agents ont un terminal et l'accès aux fichiers du serveur ; il passerait à côté de #22. L'orchestration maison reprend ses bonnes idées (parallèle plafonné, profondeur limitée, réponses JSON vérifiées) sans ces accès. Harness pourra être testé plus tard sur #24 (OCI, sans pièces sensibles).

**Ce qui ferait revenir sur cette décision :** un fournisseur qui ne lit pas les images ou change de prix fortement ; Kimi impossible à payer sans WeChat/Alipay ; un audit de sécurité publié pour Harness.

## DT-023 — Fournisseurs SMS et email : Orange et Brevo (17/12/2026)

**Statut :** obligatoire (choix du fondateur le 17/12/2026 : « ok codons », après comparaison).

**Constat :** l'étape 0 (#1) et les notifications (#16) envoyaient leurs SMS et emails en simulation. Twilio coûte environ 150 F (BF) à 290 F (CI) le SMS ; les prix SMS de Brevo et de CinetPay ne sont pas publics.

**Décision :** SMS par l'API SMS d'Orange (developer.orange.com : 7 à 35 F le SMS, forfait payé en crédit de communication ou Orange Money, un forfait par pays, nom d'expéditeur à faire valider) ; emails par l'API transactionnelle de Brevo (gratuite jusqu'à 300 emails par jour). Code dans `agent-16-notification/fournisseurs/`, seul endroit qui connaît leurs adresses et le nom de leurs secrets (barrière ESLint). Les pays ouverts aux SMS sont une variable du serveur (`ORANGE_SMS_INDICATIFS`), jamais une liste dans le code. Sans réglage : simulation en développement, refus en production (un code ne passe jamais pour envoyé). Le canal WhatsApp reçoit son code par SMS en attendant un fournisseur WhatsApp.

**Raisonnement :** payable sans carte bancaire (exigence du fondateur), tarif local bas, société européenne pour les emails ; les adaptateurs sont petits, un autre fournisseur s'ajoute sans toucher à la logique métier.

**Ce qui ferait revenir sur cette décision :** Orange ne livre pas les autres réseaux (liste blanche refusée) ou pas le Niger ; volume d'emails au-delà de l'offre gratuite ; délivrabilité mauvaise en pratique.

## DT-024 — Écran d'envoi des pièces : envoi direct vers l'espace privé, lien personnel signé (17/12/2026)

- **Contexte** : le candidat doit envoyer sa pièce d'identité (photo guidée, DT-015), son CV et ses autres pièces. Une fonction Lambda refuse les requêtes de plus de 6 Mo et l'API Gateway coupe à 30 secondes, alors qu'une pièce fait jusqu'à 10 Mo et que l'analyse IA peut durer plusieurs minutes. Aucun système de compte candidat n'existe encore.
- **Décision** :
  1. Le navigateur envoie chaque fichier **directement** dans l'espace privé `pieces-candidats`, par un lien d'envoi signé à usage unique (`createSignedUploadUrl`, 2 heures, jamais d'écrasement). Le serveur ne fait que préparer les liens puis **relire et contrôler** chaque fichier (propriétaire, type, format réel sur les octets, 10 Mo au plus, dimensions des photos, empreinte) avant d'appeler #23.
  2. Le candidat est reconnu par un **lien personnel signé** (HMAC-SHA256, usage `depot-pieces`, 7 jours), envoyé par email (#16) une fois l'email vérifié. Le jeton est placé après `#` dans l'adresse de la page : il n'est jamais transmis au serveur qui sert la page ni écrit dans ses journaux ; la page l'envoie dans l'en-tête `Authorization`. Secret `ELITEJOB_SECRET_JETONS` (32 caractères au moins), défini par le fondateur ; obligatoire en production, aléatoire par processus en développement.
  3. Routes `POST /api/depot-pieces/preparer` et `POST /api/depot-pieces/soumettre` (`src/api/depot-pieces.ts`), servies par une **URL de fonction Lambda** (`src/api/lambda.ts`, pas de limite de 30 s), CORS limité à `ELITEJOB_URL_PUBLIQUE`. Erreurs neutres côté candidat, aucun nom ni contenu de fichier dans les journaux.
  4. Écran `web/depot-pieces.html` (HTML, CSS et JavaScript sans bibliothèque ni service tiers) : photo guidée de la CNI (recto et verso) ou du passeport par l'appareil photo arrière, cadre au format de la pièce, résolution minimale 1280 × 720 refusée sinon, alerte de flou (netteté mesurée sur la photo) ; la pièce d'identité exige l'appareil photo (sur ordinateur : « ouvrez ce lien sur votre téléphone ») ; CV PDF ou Word ; diplôme, attestation et casier par photo guidée ou photo de l'appareil. Envoi partiel possible.
- **Hypothèses retenues (à revoir)** : le lien personnel tient lieu de connexion jusqu'à l'écran d'inscription et de compte ; le traitement reste synchrone (le candidat attend la réponse, page ouverte) ; seuil de netteté à ajuster sur de vrais téléphones.
- **Aucune migration.**

## DT-025 — Analyse de CV : une lecture pour #8a et #8b, séniorité calculée par le code (17/12/2026)

- **Décision** : les Agents #8a (extraction structurée) et #8b (diagnostic gratuit, DT-016) partagent **une seule lecture IA** du CV (tâche `analyse-cv`, Flash puis Pro une fois, texte seul, prompt `analyse-cv` v1). Cette lecture ne demande **aucune donnée d'identité ni de contact** ; le niveau 1 garde sa propre lecture (`analyse-cv-niveau1`), seule à lire le nom et les contacts pour les croiser avec la pièce d'identité.
- **#8a** rend secteurs, compétences (30 au plus), langues, expériences (poste, entreprise, début et fin au mois), diplômes (intitulé, établissement, année). **#8b** rend le professionnalisme, les remarques de présentation, les fautes et les **incohérences de dates calculées par le code** (fin avant début, dates futures ou manquantes, plus de deux postes « en cours »).
- **#8 (superviseur)** : `analyserCv` enregistre le profil et son score (#9), et la séniorité dans `candidats.niveau_seniorite` ; les préférences déjà déclarées (types de contrat, lieux, pays visés) sont gardées. `diagnosticCvGratuit` n'enregistre rien. Clause IA non acceptée, panne ou réponse peu sûre : `en_attente`, rien n'est écrit.
- **Hypothèse retenue (à valider par le fondateur)** : séniorité = mois d'expérience cumulés, chevauchements comptés une fois, poste en cours compté jusqu'à aujourd'hui ; moins de 3 ans **junior**, de 3 à moins de 8 ans **confirmé**, 8 ans et plus **senior** (constantes `MOIS_CONFIRME`, `MOIS_SENIOR`).
- **Migration** `20261217010000_routes_ia_cv_commentaires.sql` (partagée avec DT-026) : une ligne dans `routes_ia` pour cette tâche, aucune table ni colonne. À relire puis pousser par le fondateur ; d'ici là la route est absente et l'analyse reste `en_attente`.

## DT-026 — Filtre des commentaires des recruteurs (Agent #7) : le code bloque, l'IA confirme, le doute va à un humain (17/12/2026)

- **Contexte** : règle métier n° 8 (100 % des commentaires filtrés) et anonymat : un commentaire ne doit jamais porter un moyen de contact. Le bouchon de #12 laissait tout passer.
- **Décision** : `verification/agent-7-anti-fraude`, branché par défaut dans #12 (`enregistrerReaction`). Deux passages ; un commentaire n'est `ok` que s'il réussit les deux :
  1. **le code** (`detecteur-contact.ts`) bloque téléphone (8 chiffres ou plus, séparés ou écrits en lettres, années exclues), email (y compris « arobase », « (at) », « point com »), lien ou nom de domaine, réseau social ou messagerie (y compris lettres espacées), invitation à se contacter ou à sortir de la plateforme ; plus de 1 000 caractères = bloqué. Les mots courants (« signal », « zoom ») sont laissés à l'IA pour ne pas bloquer à tort ;
  2. **l'IA** (tâche `filtre-commentaire`, texte du recruteur seul, aucune donnée de candidat, donc pas de clause CGU candidat à vérifier) : contact déguisé, propos insultants, discriminatoires, sexuels ou menaçants, demande d'argent = `bloque` ; confiance sous 0,8 = `en_attente_validation`.
- IA indisponible, route absente, réponse inexploitable : `en_attente_validation` (relecture humaine), **jamais `ok` par défaut**.
- **Reste** : console de relecture des commentaires en attente ; livraison au candidat des seuls commentaires `ok` ; détection des falsifications de documents (autre volet de #7).
- **Migration** : route `filtre-commentaire` dans `20261217010000_routes_ia_cv_commentaires.sql` (en base le 17/12/2026 ; d'ici là tout commentaire part en relecture humaine).

## DT-027 — Certification des recruteurs (Agent #6) : documents lus par l'IA, contrôlés par le code, IFU vérifié en ligne avant certification (17/12/2026)

- **Contexte** : un recruteur ne voit des candidats qu'une fois son entreprise certifiée (RCCM, IFU, signataire). Le pays du registre fixe aussi le palier tarifaire de l'entreprise (règle n° 4).
- **Décision** : `verification/agent-6-certif-recruteur`. `certifierEntreprise` lit la photo de l'extrait RCCM puis celle de l'attestation IFU (tâches `analyse-rccm`, `analyse-ifu`, Flash seul car ce sont des images ; documents d'entreprise, aucune donnée de candidat), puis le code contrôle :
  - numéro RCCM au format OHADA (`BF-OUA-2019-B-123`), pays du registre parmi les 5 pays, forme déduite de la lettre (A = entreprise individuelle) ;
  - même dénomination sur les deux documents et à l'inscription (forme juridique et accents ignorés) ;
  - IFU présent et non radié ; indices de falsification signalés par la lecture ;
  - recruteur (nom exact et premier prénom, lus sur sa pièce par #1a) parmi les dirigeants inscrits au RCCM : c'est le signataire extrait.
- **Statuts** : écart = `a_corriger` avec tous les motifs (le recruteur corrige et renvoie, comme pour les candidats) ; document conforme = `en_attente` de la vérification de l'IFU en ligne ; IFU `actif` en ligne = `certifiee` ; `desactive` = `a_corriger`. Panne IA ou route absente = `en_attente`. **Rien n'est certifié par défaut.**
- `certifierEtEnregistrerEntreprise` écrit RCCM, IFU, forme, signataire, statut IFU et `certifiee` sur la fiche `entreprises` (colonnes existantes, aucune migration de schéma) ; le pays (`tariff_country`) n'est écrit qu'une fois l'entreprise certifiée, une seule fois (trigger de verrouillage).
- **Hypothèses** : le vérificateur d'IFU en ligne est branchable par pays ; aucun n'est écrit (pas de service public d'API connu à ce jour), donc sans lui une entreprise reste `en_attente` (question au fondateur, `QUESTIONS.md` Q-010). L'identité du recruteur est fournie par l'appelant (pas de colonnes d'identité dans `comptes_recruteurs`). **Remplacé par DT-037 (17/12/2026).**
- **Migration** : routes `analyse-rccm` et `analyse-ifu` ajoutées à `20261217010000_routes_ia_cv_commentaires.sql` (en base le 17/12/2026, 4 lignes de route au total).

## DT-028 — Rédaction payante (Agent #15) : un document par paiement, à partir du CV seul, sans rien inventer (17/12/2026)

- **Contexte** : produits payants `cv_personnalise`, `lettre_motivation`, `mail_recruteur` et `pack_complet` (les trois), déjà dans la grille et activés par #17 sous forme de fourniture de service (`fournitures_service`). Rien ne les rédigeait.
- **Décision** : `communication/agent-15-redaction`, `redigerDocument` :
  - **droit** : une fourniture du produit (ou du pack) pas encore utilisée pour ce document ; sinon `non_paye` et rien n'est lu ni envoyé à l'IA ;
  - **source unique** : le texte du CV déposé (et l'offre visée) ; tâches `redaction-cv`, `redaction-lettre` (Pro, déjà en base) et `redaction-mail` (Flash puis Pro, nouvelle) ; clause IA des CGU vérifiée par le routeur ;
  - **rien d'inventé** : consigne au modèle, et contrôle par le code : un employeur ou un établissement absent du CV rend la rédaction `en_attente` (rien n'est consommé) ;
  - **identité** : le modèle n'écrit ni nom ni contact ; le code ajoute l'en-tête du CV et la signature depuis la fiche du candidat ;
  - **anonymat** : pas de lettre ni de mail pour une offre publiée sur la plateforme (le recruteur contacte le premier) ; possibles pour une offre externe (#24) ou une candidature spontanée ;
  - **livraison** : texte enregistré dans `redactions`, une ligne par fourniture et par document ; jamais modifié, supprimable (purge des données, CGU 2 ans).
- **Hypothèses** : texte brut livré (mise en page PDF/Word plus tard) ; une seule rédaction par paiement, sans retouche gratuite (à confirmer par le fondateur si une retouche doit être offerte).
- **Migration (proposition de schéma, en base le 17/12/2026)** : `20261217020000_redactions.sql` (table `redactions`, trigger de contrôle du droit, route `redaction-mail`).
- **Reste** : correction de cohérence à 1 000 F (flux `corrections_cv`), export PDF/Word, écran candidat.

## DT-029 — Aide en ligne (Agents #13 et #14) : réponses tirées des seules fiches validées par le fondateur (17/12/2026)

- **Contexte** : un assistant qui répond aux candidats et aux recruteurs engage la plateforme (prix, remboursement, délais). Il ne doit rien promettre que le fondateur n'a pas écrit.
- **Décision** : moteur commun `communication/aide-en-ligne` (`repondreQuestion`), appelé par #13 (`repondreCandidat`) et #14 (`repondreRecruteur`) :
  1. fiches d'aide en base (`faq_entrees`), publiées seulement au statut `valide`, avec qui a validé et quand ;
  2. question très proche d'une fiche (80 % de ses mots retrouvés, nettement devant la suivante) : la fiche est rendue telle quelle, **sans IA** (c'est le cache prévu pour #22 : gratuit, instantané, stable) ;
  3. sinon : l'IA (tâche `reponse-faq`, Flash, déjà en base) reformule à partir des 5 fiches les plus proches ; réponse écartée si elle cite un montant, une fiche inconnue ou si sa confiance est sous 0,7 ;
  4. sinon, ou IA indisponible : « pas encore de réponse sûre », et la question est notée dans `faq_questions_ouvertes`, coordonnées masquées et sans identifiant de personne, pour compléter l'aide.
- **Prix** : jamais écrits dans une fiche ; le repère `{{prix:<produit>}}` affiche le prix de la grille du palier du visiteur s'il est connu, sinon les deux paliers, sinon « le prix affiché au moment du paiement ».
- L'assistant ne lit ni ne modifie aucun compte et ne dit rien d'un candidat (aucune donnée de candidat envoyée à l'IA, donc pas de clause CGU à vérifier ; coordonnées masquées avant envoi).
- **Contenu** : 14 fiches en brouillon dans `docs/FAQ_A_VALIDER.md`, à corriger et valider par le fondateur (promesses aux clients).
- **Migration (proposition de schéma, en base le 17/12/2026)** : `20261217030000_faq_chatbots.sql`.
- **Reste** : écran de l'assistant, console (valider les fiches, lire les questions ouvertes).

## DT-030 — Pack RH (Agents #26a et #26b) : conseils gratuits sans conservation, simulation payante une session par paiement (17/12/2026)

- **#26a, conseils d'entretien gratuits** (`pack-rh/agent-26a-conseils`) : pour un poste (offre connue ou intitulé saisi), 5 conseils, 5 questions probables, 3 points à préparer. Entrée : secteurs et compétences du profil seulement (ni CV ni identité) ; tâche `conseils-entretien` (Flash, nouvelle) ; clause IA des CGU vérifiée ; rien n'est conservé.
- **#26b, simulation d'entretien payante** (`pack-rh/agent-26b-simulation`) :
  - démarrage seulement contre une fourniture `simulation_entretien` non encore utilisée ; 6 questions générées d'après le poste et le CV (tâche `simulation-entretien`, Pro, déjà en base) ; la session est alors créée ; panne ou réponse peu sûre : rien n'est créé ni consommé ;
  - réponses une à une, ajoutées en base de façon atomique (`fn_ajouter_reponse_simulation` : propriétaire, session en cours, pas plus de réponses que de questions) ;
  - à la dernière réponse : note de chaque réponse sur 10, points forts, à améliorer, réponse conseillée, note globale sur 100, synthèse et 3 priorités ; évaluation incomplète ou IA indisponible : la session reste en cours et s'évalue plus tard ; une session terminée n'est plus modifiable (supprimable pour la purge).
  - **repli manuel** : sans offre connue (lien illisible, offre hors plateforme), le candidat saisit l'intitulé et la description du poste.
- **Hypothèses** : 6 questions par session ; pas de limite d'usage de #26a codée (à poser à l'exposition de l'écran).
- **Migration (proposition de schéma, en base le 17/12/2026)** : `20261217040000_pack_rh.sql` (table `simulations_entretien`, contrôle du droit, fonction d'ajout de réponse, route `conseils-entretien`).
- **Reste** : lecture d'un lien d'offre externe (capacité de #24), écrans, limite d'usage des conseils gratuits.

## DT-031 — Statistiques (Agent #18) : agrégées par la base, sans identité ni IA (17/12/2026)

- **Candidat** : `fn_statistiques_candidat(candidat, depuis)` compte vues, likes, favoris, commentaires livrables (statut `ok` seulement) et le nombre de recruteurs distincts. Jamais l'identité d'un recruteur (règle d'anonymat dans les deux sens). Périodes : jour, semaine, 30 jours, tout.
- **Fondateur** : `fn_tableau_de_bord(début, fin)` rend un objet : candidats (total, nouveaux, visibles, par palier validé), entreprises (certifiées, IFU désactivé), recettes réussies par type, appels IA (échecs, coût estimé par tâche), désactivations et réactivations IFU, réactions. Stocks lus à l'instant, flux sur la période.
- **Historique IFU** : table `historique_ifu` remplie par un trigger sur `entreprises.ifu_statut` (ajout seul ; supprimée avec l'entreprise lors d'une purge).
- **Pas d'IA** (PLAN_RELANCE §7) : #18 ne lit que des nombres.
- **Hypothèse** : la satisfaction n'est pas mesurée tant qu'aucune note n'existe.
- **Migration (proposition, en base le 17/12/2026)** : `20261217050000_statistiques.sql`.

## DT-032 — Supervision (Agent #20) : santé IA, plafond du jour et priorités (17/12/2026)

- **Santé** : `fn_sante_ia(depuis)` (migration `20261217050000`) agrège le journal des appels IA par tâche (appels, échecs, durée moyenne, coût). #20 lit la dernière heure et le jour en cours (UTC).
- **États** : `normal` ; `degrade` si une tâche dépasse 30 % d'échecs sur au moins 5 appels ; `surcharge` si plus de 50 % des appels échouent (au moins 10) ou si le plafond de dépense du jour est atteint. Seuils = hypothèses, à revoir avec le trafic.
- **Plafond** : variable du serveur `ELITEJOB_PLAFOND_IA_JOUR_USD`, fixée par le fondateur ; absente = pas de plafond.
- **Priorités** : haute (certification #1-#4, #23, #6, #7, #16, #17, #19, #21, #22), moyenne (#8, #9-#15, #24, #26b), basse (#5, #18, #25, #26a). Admission : en état dégradé, les tâches basses attendent ; en surcharge, seules les hautes passent. Une tâche refusée reste « en attente », jamais perdue.
- **Hébergement** : Lambda partout, OCI pour #24 seulement (DT-003).
- **Branchement** : le routeur IA (#22) consulte l'admission avant chaque appel ; l'état est gardé 5 minutes ; si la supervision ne peut pas lire le journal (fonction absente, base injoignable), la plateforme reste ouverte.
- **Reste** : alerte au fondateur.

## DT-033 — Agent #5 : présence des employeurs, indicateur sans effet sur N3 (17/12/2026)

- **Rôle** : dire si l'employeur inscrit sur une attestation (N3) existe réellement. Renommé « présence des employeurs » : aucun réseau social n'est lu directement (conditions d'utilisation, comptes requis).
- **Étapes** : 1) entreprise certifiée sur EliteJob portant ce nom, dans ce pays (`fn_entreprise_certifiee_nommee`, gratuit) ; 2) sinon, si une source de recherche web est réglée, recherche du nom et du pays, puis lecture IA « presence-entreprise » (Flash) : seules les adresses https des résultats peuvent être retenues comme sources ; doute = « non vérifiée ».
- **Données** : seul le nom de l'entreprise et le pays partent ; jamais une donnée du candidat (pas de contrôle de consentement nécessaire).
- **Hypothèse (Q-011)** : indicateur seulement ; un employeur introuvable n'invalide pas N3 (beaucoup de petites entreprises de la zone n'ont aucune présence en ligne). **Confirmé par le fondateur (DT-039).**
- **Source de recherche** : non choisie (compte et coût éventuel à décider par le fondateur, Q-011) ; sans source, le résultat est « non vérifiée ». **Remplacé par DT-039 : Tavily.**
- **Migration** : fonction et route ajoutées à `20261217050000_statistiques.sql` (en base le 17/12/2026).

## DT-034 — Agent #24 : sourcing d'offres par flux autorisés, rangées par l'IA, purge à chaque session (17/12/2026)

- **Rôle** : alimenter la base d'offres (recommandations #11, simulation #26b) avec des offres publiées ailleurs, deux fois par semaine (lundi et jeudi, DT-007), sur un serveur OCI (`sourcing/agent-24-sourcing/lancer.ts`).
- **Sources** : uniquement des flux RSS/Atom en https déclarés dans `sources_offres`. Une source ne peut être activée qu'après vérification de ses conditions d'utilisation (date notée, contrainte en base). Aucune source fournie : le fondateur les choisit (Q-012). Pas de lecture de pages web « à la volée » ni de site qui l'interdit. **Remplacé par DT-038 (17/12/2026).**
- **Tri** : une offre déjà connue (même lien) est écartée avant tout appel IA. Sinon lecture IA « tri-offre » (Flash, escalade Pro) : est-ce une offre, secteur et type de contrat parmi les listes, pays, ville, date limite, employeur, résumé. Le code contrôle tout : valeur hors liste = « Autre », pays hors zone = rejet, date limite passée = rejet, date invalide ou à plus d'un an = aucune date, courriels et téléphones retirés du texte. Doute = l'offre attend la session suivante.
- **Référentiel** : 25 secteurs et 13 types de contrat dans `referentiel_offres` (liste proposée, `docs/CATEGORIES_OFFRES_A_VALIDER.md`), modifiables sans code.
- **Purge** : `fn_purger_offres` supprime physiquement, à chaque session, les offres dont la date limite est passée, celles marquées expirées ou purgées, et les offres collectées sans date publiées il y a plus de 90 jours (hypothèse). Les rédactions (#15) et simulations (#26b) qui citaient une offre gardent leur contenu ; seul le lien vers l'offre est effacé (`on delete set null`, seul changement permis sur ces tables en ajout seul).
- **Durée** : une session s'arrête proprement après 3 h 30 (« interrompue ») ; une source en panne n'arrête pas les autres ; le journal `sessions_sourcing` ne garde que des nombres.
- **Migration** : `20261217060000_sourcing.sql` (en base le 17/12/2026) ; `20261217020000` et `20261217040000` ajustées (`on delete set null`), elles aussi en base le 17/12/2026s.

## DT-035 — Agent #19 : base juridique séparée, réponses et brouillons fondés sur des articles cités (17/12/2026)

- **Base** : schéma `juridique` (demande du fondateur, 15/12/2026), non exposé par l'API ; accès par les seules fonctions `fn_juridique_*` (clé serveur, DT-005). Tables : `sources` (texte officiel versionné, empreinte SHA-256, adresse https ou fichier d'origine ; ajout seul), `articles` (découpés article par article, domaines, recherche plein texte en français sans accents ; seuls les domaines se reclassent), `regles` (proposées, puis validées par le fondateur ; une règle validée ne change plus), `modeles_documents` (CGU candidats, CGU recruteurs, politique de confidentialité, par pays : brouillon → relu → publié → retiré ; texte figé après validation par le fondateur ; une seule version publiée par type et pays), `verifications` (questions des agents ; ajout seul). Pays lus dans `pays`.
- **Import** : le code découpe le texte en articles (« Article 12 », « Art. 12 bis », « Article premier »), sans IA ; même texte déjà importé = rien d'ajouté ; texte modifié = version suivante, l'ancienne gardée. L'IA (Flash, « classement-articles ») range les articles dans 12 domaines fixes ; un lot non classé reste sans domaine. Outil : `agent-19-juridique/importer.ts`.
- **Réponses aux agents** (`repondreQuestionJuridique`) : articles les plus proches de la question (dernière version de chaque texte) et règles validées, lecture IA « analyse-juridique » (Pro) ; une réponse sans article cité parmi ceux fournis est refusée (« sans réponse ») ; doute = en attente ; la réponse reste « à valider par le fondateur » tant qu'aucune règle validée ne la fonde. Courriels et téléphones retirés de la question.
- **Brouillons** (`redigerBrouillonDocument`) : lecture IA « redaction-juridique » (Pro) avec les articles, les règles validées et les exigences de la plateforme (CGU acceptées à l'inscription, analyse IA hors du pays, non-remboursement et avoirs, aucun prix écrit, pas de garantie d'embauche, CV gardé 2 ans, anonymat, engagements des recruteurs) ; chaque section indique ses fondements ; montant écrit par l'IA remplacé par un renvoi à la grille ; aucune section fondée = rien d'enregistré. Tout document reste un brouillon jusqu'à sa validation par le fondateur (DT-011, décision du 17/12/2026 : pas d'avocat).
- **Pas encore** : recherches web de nouvelles versions des lois (source à choisir, comme Q-011) ; passage d'un document publié vers `versions_cgu` (étape 1) depuis la console. Source : Tavily (DT-039).
- **Migration** : `20261217070000_juridique.sql` (en base le 17/12/2026) ; routes `classement-articles` (Flash → Pro) et `redaction-juridique` (Pro).

## DT-036 — Agent #25 : relances des candidats avec leur accord, campagnes validées, désabonnement (17/12/2026)

- **Périmètre** : relances internes des candidats inscrits (ciblage interne, CLAUDE.md §4). Les réseaux sociaux sont confiés à l'agence IA du fondateur ; #25 ne publie rien en ligne.
- **Accord** : décision du fondateur (17/12/2026) : les questions juridiques se règlent par les CGU acceptées à l'inscription, **pas d'accord séparé**. Les CGU candidats prévoient ces messages (au plus un toutes les deux semaines) ; un candidat qui a accepté les CGU les reçoit, sauf s'il les refuse par le lien de désabonnement ou depuis son espace (`consentements_marketing` ne note que ces retraits, ajout seul, le dernier fait foi). Les messages liés au compte (vérification, paiement, certification) ne sont pas concernés. Question Q-013 retirée.
- **Segments** : profil incomplet (score < 50), inscrit depuis plus de 7 jours sans palier, certification payée mais non achevée, certifié Bronze ou Argent (pas encore visible). Ciblage par la base (`fn_cibles_activation`) : accord, adresse ou numéro vérifié, aucun message depuis 14 jours (cadence de CLAUDE.md §4, à valider), 500 au plus par campagne.
- **Campagne** : brouillon rédigé par l'IA (Flash, « message-activation »), contrôlé par le code (ni montant, ni lien, ni courriel, ni téléphone, ni promesse d'embauche ; 160 caractères pour un SMS) ; texte refusé = rien d'enregistré. Envoi seulement après validation par un administrateur actif ; le texte est figé dès la validation ; une campagne envoyée ne change plus.
- **Envoi** : par #16 (email Brevo, SMS Orange, message interne). Chaque envoi est noté avant de partir, sous verrou du candidat (`fn_noter_sollicitation`) : accord retiré ou message récent = ignoré ; une seule fois par campagne. Chaque message porte un lien de désabonnement signé (90 jours, usage `desabonnement-marketing`).
- **Désabonnement** : page `web/desabonnement.html` ; le lien seul ne désabonne pas (des messageries ouvrent les liens toutes seules) : le candidat appuie sur un bouton qui appelle `POST /api/desabonnement` (même fonction Lambda que l'envoi des pièces).
- **Pas encore** : console (rédaction, relecture et validation des campagnes), envoi programmé.
- **Migration** : `20261217080000_activation.sql` (en base le 17/12/2026) ; route `message-activation` (Flash → Pro).

## DT-037 — Agent #6 : vérification de l'IFU en ligne sur le site officiel de chaque pays (17/12/2026)

- **Décision du fondateur (17/12/2026, réponse à Q-010)** : la vérification du numéro IFU existe en ligne dans l'espace francophone ; elle doit être automatique, pays par pays. Exemple donné par le fondateur pour le Burkina : la page « Vérification de Numéro IFU » du site de la DGI (`dgi.bf/verification/verification-ifu`).
- **Base** : table `services_officiels` (pays, type `verification_ifu` / `fiscal` / `registre`, domaine officiel, adresse de la page de vérification, découverte manuelle ou automatique, actif). Pages de départ : DGI du Burkina, e-impots de Côte d'Ivoire (vérification NCC), e-ninea du Sénégal ; domaines fiscaux du Burkina, de Côte d'Ivoire, du Sénégal et du Mali. Pays lus dans `pays` (aucun nouveau `CHECK` de pays, DT-011).
- **Ordre** : 1) lien de vérification imprimé sur l'attestation IFU (lu par l'IA, gardé seulement s'il mène à un domaine officiel connu ou gouvernemental) ; 2) page de vérification du pays en base ; 3) sinon recherche web d'une page officielle (domaine `.gouv.xx` ou `.gov.xx` portant un formulaire), notée en base comme découverte automatique.
- **Contrôle** : le code remplit le formulaire de la page avec le numéro (GET ou POST, cookies gardés, aucune sortie des domaines officiels) ; une page avec test anti-robot n'est pas forcée. L'IA (Flash, route `verification-ifu`) lit la page de résultat ; le code exige que les chiffres de l'IFU figurent dans la page et compare la dénomination.
- **Effets** : IFU trouvé, actif et même dénomination = certifiée ; introuvable, radié ou autre dénomination = `a_corriger` ; aucun service en ligne pour le pays = certifiée sur documents contrôlés, avec nouvelle vérification chaque mois ; site injoignable ou réponse douteuse = `en_attente` (jamais certifiée par défaut).
- **Limite connue** : les sites officiels n'ont pas pu être ouverts depuis l'environnement de développement ; si une page exige JavaScript, il faudra un adaptateur pour ce pays (`A_VOIR_PLUS_TARD.md`).
- **Migration** : `20261217090000_verification_ifu.sql` (en base le 17/12/2026).

## DT-038 — Agent #24 : base de sites d'offres par pays, découverte par l'orchestrateur, robots.txt respecté (17/12/2026)

- **Décision du fondateur (17/12/2026, réponse à Q-012)** : une petite base de sites d'offres d'emploi par pays, alimentée au fil du temps ; l'orchestrateur trouve lui-même des sites pour chaque pays. Premiers sites donnés par le fondateur pour le Burkina : `www.emploiburkina.com` et `emploisburkina.bf`.
- **Base** : `sources_offres` redéfinie : adresse https unique, type `rss` ou `page`, pays par défaut, statut (`a_verifier`, `active`, `refusee_robots`, `retiree`), découverte manuelle ou automatique, date de vérification du robots.txt (obligatoire pour une source active), plafond d'offres par session.
- **Découverte** : à chaque session, pour un pays qui a moins de 5 sources, recherche web (3 requêtes), réseaux sociaux exclus, domaines déjà connus écartés ; l'IA (Flash, `decouverte-sources-offres`) choisit parmi les résultats numérotés ; les sites retenus entrent « à vérifier ».
- **Robots.txt** : lu avant toute lecture ; un site qui l'interdit passe `refusee_robots` et n'est jamais lu ; robots.txt absent (4xx) = autorisé ; panne = on réessaie à la session suivante.
- **Lecture** : flux RSS/Atom s'il existe (déclaré ou annoncé par la page) ; sinon liens de la page d'accueil (même site, https, 300 au plus), l'IA (`extraction-offres-page`) désigne les liens d'offres par leur numéro, puis chaque page d'offre est lue et passe par le tri habituel (`tri-offre`, DT-034).
- **Migration** : `20261217060000_sourcing.sql` (en base le 17/12/2026), mise à jour.

## DT-039 — Recherche web : Tavily, partagée par #5 et #24 (17/12/2026)

- **Décision du fondateur (17/12/2026, réponse à Q-011)** : « une simple recherche sur Google suffit » pour vérifier qu'un employeur existe. Indicateur seulement : un employeur introuvable n'invalide pas N3 (DT-033).
- **Source** : Tavily (API de recherche pour agents, quota gratuit sans carte bancaire), module commun `transversal/recherche-web`. Clé `TAVILY_API_KEY` facultative, définie par le fondateur sur le serveur ; sans clé, la recherche est sautée (« non vérifiée » pour #5, pas de découverte pour #24). Barrière ESLint : adresse de l'API et nom du secret uniquement dans ce module.
- **Données** : seuls le nom de l'entreprise et le pays (#5), ou le pays (#24, #6) partent dans une requête ; jamais une donnée de candidat ; aucun réseau social lu ; seuls les résultats https sont gardés.

## DT-040 — Espaces candidat et recruteur : connexion par code reçu par email (18/12/2026)

- **Demande du fondateur (18/12/2026)** : « il reste les interfaces des candidats et des recruteurs, les dashboards ».
- **Connexion** : pas de mot de passe. L'utilisateur donne son email, reçoit un code de 6 chiffres (Brevo, #16), valable 10 minutes, 5 essais, 5 codes par heure au plus. La base ne garde que l'empreinte HMAC du code (`empreinteCode`, secret `ELITEJOB_SECRET_JETONS`). Même réponse que le compte existe ou non. Session : jeton signé de 12 heures, propre à l'espace (`session-candidat`, `session-recruteur`), gardé dans l'onglet du navigateur seulement.
- **Inscription** : une seule case, l'acceptation des CGU en vigueur pour le pays (lien `/cgu/<public>-<pays|commun>-<version>.html`, publié par #19). Adresse IP lue par AWS (`requestContext.http.sourceIp`), jamais par un en-tête envoyé par le navigateur.
- **Recruteur** : `comptes_recruteurs` reçoit email, nom, prénoms, téléphone, fonction ; l'entreprise est créée non certifiée (pays du registre = palier tarifaire, DT-027). Publication d'offres seulement une fois l'entreprise certifiée.
- **Prix** : tous lus dans `grille_tarifaire` selon le pays du compte (`fn_tarifs_espace`) ; aucun montant dans les pages ni dans le code.
- **Paiement** : chaque compte ne peut payer que ses propres commandes (`fn_commande_du_compte`). Sans agrégateur branché, la commande est gardée et la page le dit (503).
- **DT-017 appliqué au garde des paiements** : le trigger `fn_check_consentement_avant_paiement` (init) exigeait l'ancienne case `consentement_non_remboursement`, ce qui aurait bloqué tout paiement des nouveaux comptes. Il accepte désormais aussi une acceptation des CGU (candidat, ou un recruteur de l'entreprise). Rien n'est supprimé ; l'ancienne colonne reste lisible.
- **Anonymat** : le recruteur voit compétences, séniorité et scores ; l'identité n'arrive qu'après révélation (quota de l'abonnement, sinon facture `revelation_profil`). Commentaires filtrés par #7 avant enregistrement ; le candidat ne voit que les commentaires `ok`.
- **Migration** : `20261218010000_espaces_connexion.sql`, proposée, à relire et pousser par le fondateur.

## DT-041 — Analyse multi-CV des recruteurs dans leur espace (18/12/2026)

- **Demande du fondateur** : « il manque des services au niveau des recruteurs : l'analyse multi-CV ».
- Le recruteur envoie de 1 à 500 CV (PDF ou Word) pour une offre ou un poste saisi, avec des critères facultatifs ; mode classement ou tri. Prix par CV lu dans `grille_analyse_multi_cv` (tranches dégressives), compris dans l'abonnement qui l'inclut (`analyse_multi_cv_illimitee`). Facture par #17 avant toute lecture ; fichiers envoyés directement dans l'espace privé par lots de 10, lus par #8a, classés par le routeur IA. Résultats : rang, score, points forts et faibles.

## DT-042 — Avis sur Elite Job, publiés après relecture (18/12/2026)

- **Demande du fondateur** : « un espace avis et commentaires ».
- Un avis par compte (note de 1 à 5 et texte), filtré par l'Agent #7 avant enregistrement (un avis « bloque » n'est jamais publié), puis publié ou retiré par le super-administrateur depuis la console. L'avis publié montre la note, le texte, le type de compte et le pays, jamais le nom ni l'entreprise. Un avis modifié repasse en relecture.

## DT-043 — Console de l'équipe : double vérification et écran (18/12/2026)

- **Demande du fondateur** : « n'oublie pas de coder l'interface super-administrateur ». Plan : `ARCHITECTURE.md` §5 et §7 point 7.
- **Connexion** : code email (même mécanisme que DT-040, espace `console`, comptes actifs de l'équipe seulement), puis code à 6 chiffres d'une application d'authentification (TOTP, RFC 6238, codé avec `node:crypto`, sans bibliothèque). À la première connexion, la clé est montrée une seule fois pour l'ajouter à l'application ; elle est gardée chiffrée (AES-256-GCM, clé dérivée de `ELITEJOB_SECRET_JETONS`). Un code ne sert qu'une fois (dernier pas gardé en base). Session `session-console` de 2 heures.
- **Droits** : l'acteur vient toujours de la session, jamais du navigateur ; chaque action appelle une fonction `fn_admin_*` d'une liste fermée (`agent-21-supabase/console.ts`) qui vérifie le droit en base. Le membre est relu à chaque requête (compte désactivé = console fermée aussitôt). Un membre qui perd son téléphone : le super-administrateur efface sa clé (`fn_admin_reinitialiser_totp`), il en ajoute une nouvelle après le code email.
- **Écran** (`web/console.html`) : onglets selon les droits : tableau de bord et fil, prix et historique, finance, anomalies et avoirs, équipe, pays et agrégateurs, IA (routes, modèles, coûts), avis, CGU (publication d'une version validée : la base garde l'empreinte SHA-256 du texte), journal.
- **Pourquoi pas Supabase Auth** : la plateforme n'utilise Supabase que par la clé `service_role` (DT-005) ; ajouter Supabase Auth ouvrirait un second chemin d'accès. Les deux facteurs restent tenus par le serveur.
- **Migration** : section 9 de `20261218010000_espaces_connexion.sql` (non poussée).

## DT-044 — Agrégateur de paiement : PayDunya (18/12/2026)

- **Décision du fondateur** (18/12/2026) : « essayons paydunya ». InTouch, seul agrégateur agréé par la BCEAO au Burkina avec KERRY Payments, n'a pas encore répondu à son inscription.
- **Faits vérifiés** : liste BCEAO des établissements de paiement au 31/08/2026 : Dunya Digital Payment (PayDunya) agréé en Côte d'Ivoire (EP.CI.008/2025) et au Sénégal (EP.SN.001/2025) ; chaque agrément vaut pour un pays. La documentation SOFTPAY de PayDunya montre Orange Money et Moov au Burkina et au Mali ; le Niger n'y figure pas. Le fondateur a noté une couverture du Burkina par partenariat bancaire : à confirmer par PayDunya à l'ouverture du compte.
- **Code** : `agent-17-paiement/adaptateur-paydunya.ts`. Facture PayDunya (« checkout invoice ») avec la référence de la plateforme dans `custom_data` ; retour du client sur son espace (`?paiement=retour` ou `annule`). La notification n'est jamais crue : son `hash` (SHA-512 de la clé principale) prouve seulement qu'elle vient de PayDunya, puis la plateforme relit le statut par l'API (`confirm/<jeton>`), contrôle la référence, et la base contrôle montant et devise. Route `POST /api/paiement/notification/<code>` (`src/api/paiement.ts`).
- **Réglages du serveur** (définis par le fondateur, jamais dans le chat) : `PAYDUNYA_MASTER_KEY`, `PAYDUNYA_PRIVATE_KEY`, `PAYDUNYA_TOKEN`, `PAYDUNYA_MODE` (`test` par défaut, `live` obligatoire en production), `ELITEJOB_URL_API` (adresse de la fonction, où PayDunya envoie ses notifications). Sans eux, le paiement répond « pas encore ouvert ». Barrière ESLint : adresse de l'API et noms des clés seulement dans l'adaptateur.
- **Console** : onglet Pays : ajouter l'agrégateur `paydunya`, le relier à chaque pays, l'activer. Aucune migration.
- **Ce qui ferait revenir sur cette décision** : PayDunya refuse une société enregistrée au Burkina, ou la BCEAO exige un agrément local ; InTouch reste prévu pour le Burkina et le Mali (un agrégateur par pays est déjà possible).

## DT-045 — Deux versions du site : ordinateur et application téléphone (PWA) (18/12/2026)

**Contexte.** Le fondateur a envoyé trois maquettes (« version définitive », « 2e version », version DeepSeek) en précisant qu'elles ne sont pas l'aspect définitif et qu'il faut deux versions : une pour ordinateur et une PWA qui pourra devenir une application Android et iOS.

**Décision.**
- **Site pour ordinateur** : `web/index.html` + `web/accueil.js` (recherche d'offres, niveaux de certification, services, choix du profil, avis publiés, aide en ligne). Palette et mise en page reprises de « version définitive » (fond `#f5f0eb`, bleu nuit, or), slogan de la version DeepSeek.
- **Application téléphone** : `web/app/` (onglets en bas : Offres, Services, Certification, Compte, Aide), installable depuis le navigateur (`manifest.webmanifest`, icônes, `sw.js` qui garde les fichiers de l'application pour l'ouvrir sans réseau ; l'API n'est jamais mise en cache, seules les dernières offres publiques sont gardées sur le téléphone). Passage en application Android et iOS prévu plus tard en l'emballant (Capacitor), sans réécrire les écrans.
- **Code commun** : `web/offres-publiques.js` ; aide en ligne intégrée à la page (`chatIntegre`) ou en bulle (`installerChat`).
- **API publique sans connexion** (aucune migration) : `POST /api/connexion/referentiel` (pays, secteurs, contrats lus en base) et `POST /api/connexion/offres` (offres actives non échues, filtres contrôlés, 50 au plus) ; #21 `lireOffresPubliques`.
- **Non repris des maquettes** : faux témoignages et faux chiffres (seuls les avis relus et des compteurs lus en base sont affichés), détection du pays par l'adresse IP (ipapi.co : donnée envoyée à un tiers, et le tarif ne se déduit jamais de l'IP), listes de pays et de villes écrites en dur, prix en dur (« 4 990 FCFA »), candidature directe à un recruteur (anonymat : une offre de la plateforme n'affiche ni entreprise ni lien, le candidat passe par son compte ; seule une offre relayée par #24 renvoie vers sa page d'origine, en https seulement), boutons de notifications factices, polices Google (bloquées par la politique de sécurité des pages).

**Conséquences.** Les deux versions partagent l'API et le style ; l'aspect reste modifiable sans toucher au code de la plateforme. À héberger avec le reste (même site que les pages `web/`).

**Refonte du design (18/12/2026, même jour).** Premier jet jugé insuffisant par le fondateur (« ça va effrayer mes clients »). Design refait sur le modèle d'elitejob.online : en-tête blanc et logo carré « E », grand titre Inter très gras « Des talents révélés. Des recrutements simplifiés. » sur fond bleu nuit `#0A192C`, boutons or, sections alternées blanc et sable, photos de professionnels reprises du site du fondateur (`web/images/`), police Inter servie par le site (`web/polices/`, licence OFL, aucune police externe). Accueil : `web/accueil.css` ; base commune `web/style.css` (pages de connexion, d'inscription et espaces héritent du nouveau style). Application : écrans refaits (en-tête bleu nuit, recherche en carte, raccourcis, liste de services, parcours de certification, onglets du bas clairs), cache `elitejob-app-v2`. Rendu vérifié en captures d'un vrai Chromium (ordinateur 1440 px, téléphone 390 px).

## DT-046 — Corrections de l'audit du 19/12/2026, lot 1 « Candidat »

**Statut :** obligatoire. Migration `20261219010000_audit_lot1_candidat.sql`, **à relire et à pousser par le fondateur**.

**Constat :** audit indépendant de la version 503bfd4e (`docs/audits/2026-12-19-503bfd4e/`). Un candidat pouvait payer Or après la validation de ses pièces et rester invisible (V1) ; le profil exploitable par la recherche n'était jamais créé par le parcours public (V2) ; le numéro de téléphone ne pouvait pas être confirmé depuis l'espace, bloquant le niveau 1 (C1) ; les niveaux 2 et 3 validaient une pièce sans aucune déclaration du CV (C2) ; aucun texte de CGU n'était servi, le lien d'inscription menait à une page absente (E1).

**Décision :**
- **V1** : une seule règle du palier validé, dans la base (`fn_recalculer_palier_valide`) : plus haut niveau validé sans trou, plafonné au palier payé, rien sans palier payé. Appliquée par déclencheurs à chaque niveau écrit ou retiré et à chaque changement du palier payé (paiement confirmé), dans la même transaction. L'Agent #23 n'a plus de calcul propre (`recalculerPalierValide`). Une confirmation répétée ne crée toujours qu'une fourniture.
- **V2 et C2** : un CV envoyé par l'écran des pièces est lu par l'Agent #8 (`analyserCv`) : profil et score (#9) pour la recherche des recruteurs, et études et expériences déclarées, rangées par version de CV (`declarations_cv`). Les niveaux 2 et 3 comparent la pièce à ces déclarations (`certification/declarations.ts`) : CV non lu = en attente (indéterminé), pièce absente du CV ou dates différentes = suspendu et corrigible, correspondance = validé. Établissements et employeurs comparés souplement (sigles, mots en commun), dates au mois près (à l'année pour un diplôme). Une pièce envoyée avant le CV est relue quand le CV arrive. Le diagnostic gratuit (#8b) n'enregistre toujours rien.
- **C1** : un code de connexion valable prouve l'adresse email (`email_verifie`) ; le téléphone n'est confirmé que par le code SMS, demandé et saisi dans l'espace candidat (routes `candidat/telephone-code` et `candidat/telephone-confirmer`), une minute au moins entre deux envois, cinq essais par code.
- **E1** : la console publie la version des CGU avec son texte (`fn_admin_publier_cgu_avec_texte`) ; la base recalcule et contrôle l'empreinte, le texte n'est jamais modifié (`textes_cgu`, ajout seul). Page publique `web/cgu.html` (une version précise, ou la version en vigueur par public et pays) ; sans version publiée, inscription bloquée avec un motif clair. Base de démonstration : `supabase/demo/cgu_fictives.sql` (texte annoncé sans valeur juridique).
- **Écran candidat** : bloc « prochaine étape » en tête (confirmer le numéro, corriger la pièce signalée avec lien direct vers elle, commencer, attendre, choisir un palier, profil visible) ; statistiques montrées quand elles ont un sens ; défilement sous l'en-tête fixe ; noms des niveaux en bleu nuit.

**Raisonnement :** la règle du palier et la comparaison CV/pièces vivent chacune à un seul endroit ; l'ordre des événements ne peut plus produire deux résultats différents. Une donnée absente n'est jamais prise pour une correspondance.

**Ce qui ferait revenir sur cette décision :** des suspensions injustifiées en recette sur des noms d'établissements ou d'employeurs (affiner `nomsProches`), ou une règle de visibilité différente décidée par le fondateur.

## DT-047 — Corrections de l'audit du 19/12/2026, lot 2 « Recruteur »

**Statut :** obligatoire. Migration `20261219020000_audit_lot2_recruteur.sql`, **à relire et à pousser par le fondateur**.

**Constat :** une entreprise nouvelle ne pouvait pas envoyer son RCCM et son IFU depuis son espace, ni être certifiée par l'Agent #6 (R1) ; l'espace ne montrait que 50 profils révélés et comptait la liste affichée (R2) ; le bouton public « Postuler avec mon compte » perdait l'offre et promettait une candidature que l'anonymat interdit (R3, S3) ; le moteur de classement et la signification des deux scores n'étaient pas visibles (V3).

**Décision :**
- **R1** : photos du RCCM et de l'IFU envoyées depuis l'espace recruteur dans l'espace privé (rangées sous l'identifiant de l'entreprise), contrôlées puis lues par l'Agent #6 (`certifierEtEnregistrerEntreprise`). Chaque demande est gardée (`demandes_certification_entreprise` : en cours, certifiée, à corriger, en attente, motifs, responsable) et montrée au recruteur. Le pays de facturation vient toujours du registre vérifié. Publication refusée avant certification (inchangé). **Le moment où la certification est facturée reste à décider par le fondateur** : aujourd'hui, la certification ne dépend que des documents.
- **R2** : `fn_historique_recruteur` (révélations, offres, commandes, analyses) : total indépendant de la page, pages, recherche (caractères spéciaux pris à la lettre). L'espace renvoie des totaux. Un profil déjà acquis se rouvre sans nouvelle consommation (inchangé, vérifié à 101 révélations sur 150).
- **R3 et S3** : le bouton d'une offre Elite Job devient « Être repéré pour cette offre » ; l'offre et le service choisis avant la connexion sont gardés dans l'onglet (même après une création de compte) et rappelés dans l'espace. Le candidat ne contacte toujours jamais le recruteur. La promesse commerciale (recherche dans tout le vivier, API) reste à décider par le fondateur.
- **V3** : le moteur qui a donné chaque score est tracé (`moteur` : formule ou IA ; `repli` si l'IA demandée n'a pas pu noter un profil). La formule (compétences retrouvées dans l'offre 70 %, score du profil 30 %) reste le défaut ; `ELITEJOB_CLASSEMENT=ia` branche le scoreur IA, avec repli par profil. Les deux scores sont expliqués au recruteur. Protocole de comparaison avant tout changement de défaut : 20 profils fictifs annotés par le fondateur (pertinent ou non) pour 3 offres, classement par la formule puis par l'IA, comparaison des 5 premiers ; on bascule si l'IA fait mieux sans coût excessif.
- **Écran recruteur** : forfait lisible (« Abonnement Or », révélations restantes à part), actions fréquentes en tête (publier, analyser), explications repliées ; profils anonymes numérotés avec l'effet de la révélation sur le forfait ou le prix affiché avant le clic ; commentaire gardé en cas d'erreur, erreur sous le champ, « Réessayer ».

**Raisonnement :** le recruteur voit à chaque étape qui traite sa demande et ce qui manque ; aucun historique ne disparaît au-delà d'une page.

**Ce qui ferait revenir sur cette décision :** la décision du fondateur sur le moment de facturation de la certification et sur la promesse de recherche.

## DT-048 — Corrections de l'audit du 19/12/2026, lot 3 « Analyse multi-CV »

**Statut :** obligatoire. Migration `20261219030000_audit_lot3_multi_cv.sql`, **à relire et à pousser par le fondateur**.

**Constat :** une analyse pouvait être créée sans commande payable (pays tarifaire manquant) et rester bloquée (M1) ; la reprise renumérotait les fichiers selon l'ordre choisi (M2) ; un même numéro envoyé deux fois était lu deux fois par l'IA (M3) ; une ancienne commande confirmée après remplacement pouvait livrer en double ou se perdre (M4) ; une tâche IA dépassant son délai continuait en arrière-plan (I2) ; les CV de personnes extérieures pouvaient rester stockés sans suppression tracée, coordonnées comprises dans l'envoi à l'IA (I3).

**Décision :**
- **M1** : analyse refusée à la création si l'entreprise n'est pas facturable (`fn_exiger_facturable_entreprise`) ; une analyse « à régler » se règle depuis l'espace (route `analyse-payer`), jamais avec une seconde commande en attente.
- **M4** : toutes les commandes d'une analyse sont gardées (`commandes_analyses_multi_cv`) ; une commande en attente n'en remplace pas une autre ; à la confirmation, l'analyse s'ouvre une seule fois, une confirmation tardive d'une analyse déjà réglée crée une anomalie `analyse_deja_reglee` pour le rapprochement.
- **M2, M3** : chaque fichier est rattaché à son numéro et au nom du fichier dès sa préparation (`fichiers_analyse_multi_cv`) ; le numéro est réservé avant l'appel IA (`fn_reserver_position_analyse`, refus si déjà lu, en cours ou fichier d'un autre numéro), libéré si la lecture n'aboutit pas ; doublons d'un lot écartés ; état et CV manquants lus en base ; la reprise rattache les fichiers par nom.
- **I2** : une tâche qui dépasse son délai est annulée (signal d'annulation) et garde sa place jusqu'à sa vraie fin.
- **I3** : courriels, téléphones et liens masqués avant l'envoi à l'IA (dates gardées) ; chaque suppression tracée ; purge quotidienne (`analyse-multi-cv/purger.ts`) des fichiers lus, d'une analyse terminée, ou préparés depuis plus de 7 jours. **Ce délai de 7 jours est provisoire : la durée de conservation est à décider par le fondateur.**

**Raisonnement :** chaque CV payé est lu une fois et une seule, la reprise ne dépend plus de l'ordre des fichiers, et aucun CV extérieur ne reste stocké sans trace.

**Ce qui ferait revenir sur cette décision :** la décision du fondateur sur le délai de conservation ; le stockage du jeton de paiement (lot 4, F2) permettra de rouvrir la commande en attente au lieu de demander d'attendre.

## DT-049 — Corrections de l'audit du 19/12/2026, lot 4 « Services payés et récupération »

**Statut :** obligatoire. Migration `20261219040000_audit_lot4_services.sql`, **à relire et à pousser par le fondateur**.

**Constat :** la relance d'un paiement PayDunya n'avait que la référence et ne relisait rien (F2) ; un avoir était bloqué dès la facture, sans retour sur panier abandonné (F3) ; CV personnalisé, lettre, mail et pack se vendaient sans écran pour les obtenir, la correction payante sans livraison du tout (S1) ; un entretien commencé n'était retrouvé que dans l'onglet (S2) ; les commentaires recruteurs « à relire » n'avaient ni file ni responsable (S4).

**Décision :**
- **F2** : le jeton de l'agrégateur est gardé dès l'ouverture (`ouvertures_paiement`), avant d'envoyer le client payer ; la relance relit chaque jeton gardé ; au retour de la page de paiement, l'espace relit le statut (`paiement-verifier`) ; tâche planifiée toutes les 5 minutes (`agent-17-paiement/relancer.ts`), espacée à 1 h après la première heure, arrêtée à 7 jours. La base reste seule juge (confirmation idempotente).
- **F3** : un avoir est **réservé** par la commande en attente et **consommé** à sa confirmation. Une nouvelle commande du client rend la réservation de l'ancienne ; une réservation de plus de **24 heures (délai provisoire, à décider par le fondateur)** est rendue. Reprendre un paiement reprend l'avoir s'il est libre, sinon refus clair (« refaites votre commande »). Paiement tardif d'une commande dont l'avoir a servi ailleurs : service livré, anomalie `avoir_deja_utilise` pour le rapprochement ; l'avoir garde une seule destination.
- **S1** : la correction de CV par la plateforme n'est plus proposée, ni commandable (refus de la base), et les deux courriels qui l'annonçaient avec un prix écrit dans le code ne la proposent plus ; la correction gratuite reste. CV personnalisé, lettre et mail (et pack) se rédigent depuis « Mes documents » à partir du dernier CV lu, sont retrouvés à chaque connexion (ouvrir, copier, télécharger), avec les droits restants. Toujours pas de lettre ni de mail pour une offre Elite Job (anonymat).
- **S2** : l'espace renvoie les entretiens en cours et terminés ; reprise sur un autre appareil sans rachat ; évaluations passées consultables.
- **S4** : file « Commentaires de recruteurs à relire » dans la console (droit `commentaires.moderer`) : responsable qui s'en occupe, transmission ou refus avec motif, décision gardée au journal.

**Raisonnement :** chaque achat se retrouve depuis le compte, un paiement perdu se rattrape sans intervention, et un avoir n'a jamais deux destinations.

**Ce qui ferait revenir sur cette décision :** la durée de réservation des avoirs fixée par le fondateur ; la décision de livrer la correction payante (il faudra alors la rouvrir dans la base et l'écran) ; le prestataire de paiement finalement retenu (même test de notification perdue à rejouer).

## DT-050 — Corrections de l'audit du 19/12/2026, lot 5 « Avant le pilote »

**Statut :** obligatoire. Migration `20261219050000_audit_lot5_exploitation.sql`, **à relire et à pousser par le fondateur**.

**Constat :** quand la supervision ne pouvait pas lire la dépense IA, tout restait permis, marketing compris (I1) ; rien ne comparait automatiquement les appels SQL du code aux fonctions de la base (E2) ; rien ne disait quels pays étaient réellement prêts à ouvrir (E3).

**Décision :**
- **I1** : le plafond IA du jour reste une **priorité**, pas une limite stricte : plafond atteint, seules les tâches haute priorité partent (certification, paiement, filtre, notifications, lois) ; les services payés attendent sans rien consommer. Supervision illisible : état « dégradé » par prudence (marketing, statistiques, conseils gratuits et revérification attendent), relu au bout d'une minute. Règles affichées dans l'onglet IA de la console. **Un plafond strict (budget réservé avant chaque appel) reste une décision du fondateur.**
- **E2** : test automatique : chaque fonction SQL appelée par le code existe et connaît ses paramètres ; chaque fonction de la console exige un acteur. Liste des contrôles à faire sur la recette : `docs/audits/2026-12-19-503bfd4e/VERIFICATION_RECETTE.md`.
- **E3** : `fn_admin_pays_prets` (droit `pays.lire`) : par pays, CGU publiées avec leur texte pour chaque public, agrégateur réel actif, tarifs, lois chargées et règles validées, source d'offres active, FAQ validées ; ce qui manque est nommé dans l'onglet « Pays et paiement ».

**Raisonnement :** une dépense inconnue ne doit pas laisser partir les dépenses facultatives ; une ouverture de pays se décide sur des conditions vérifiées par la base, pas de mémoire.

**Ce qui ferait revenir sur cette décision :** le choix d'un plafond strict par le fondateur ; une condition d'ouverture qu'il juge facultative.

## DT-051 — Analyse multi-CV : prix progressif par tranches de 50 CV (F1, audit du 19/12/2026)

**Statut :** obligatoire (décision du fondateur, 20/12/2026).

**Constat :** le prix de la tranche du volume total s'appliquait à tous les CV du lot ; le total baissait en passant de 5 à 6, 20 à 21, 50 à 51 et 100 à 101 CV (100 000 F pour 100 CV, 80 800 F pour 101 CV).

**Décision :**
- Tranches de 50 CV, de 1 à 500 (plafond inchangé), prix par CV dégressif.
- Calcul **progressif** : chaque CV paie le prix de sa tranche (`fn_prix_analyse_multi_cv` = somme des CV de chaque tranche × son prix) ; même calcul affiché dans l'espace recruteur (`prixAnalyseMultiCv`).
- Montants de départ validés par le fondateur (modifiables depuis la console, avec historique) : 1-50 : 1 200 F · 51-100 : 900 F · 101-150 : 800 F · 151-200 : 750 F · 201-250 : 700 F · 251-300 : 650 F · 301-350 : 600 F · 351-400 : 575 F · 401-450 : 550 F · 451-500 : 500 F. Totaux : 50 CV = 60 000 F ; 100 = 105 000 F ; 250 = 217 500 F ; 500 = 361 250 F.
- La base refuse une grille dont les tranches ne se suivent pas sans trou à partir de 1 CV (le calcul progressif sauterait des CV), en plus des règles existantes (pas de chevauchement, prix par CV non croissant).
- Migration `20261220010000_prix_multi_cv_progressif.sql` (35e), à relire et pousser par le fondateur.

**Raisonnement :** le total doit toujours augmenter avec le nombre de CV ; seul le calcul progressif le garantit, quelles que soient les tranches. Les montants gardent des totaux proches de l'ancienne grille à 50, 100 et 500 CV ; les petits lots coûtent moins cher (1 200 F par CV au lieu de 2 000 ou 1 500 F).

**Ce qui ferait revenir sur cette décision :** une recette des petits lots jugée trop faible (monter la première tranche), ou un besoin d'analyses de plus de 500 CV (ajouter des tranches).

## DT-052 — Console : avoirs réservés comptés à part ; démonstration de bout en bout (audit du 19/12/2026)

**Statut :** obligatoire.

**Constat :** le tableau de bord comptait comme « utilisé » un avoir seulement réservé par une commande en attente (limite notée au lot 4, F3 / interface 01). La démonstration de bout en bout demandée par le plan de correction n'existait pas.

**Décision :**
- `fn_admin_tableau_de_bord` (migration `20261220020000_console_avoirs_reserves.sql`, 36e) : `avoirs_utilises` = déduits d'une commande payée, datés à la **confirmation** (et non plus à la création du mouvement : les chiffres d'une période déjà consultée peuvent changer) ; `avoirs_reserves` (nouveau, à date) = retenus par une commande en attente, ni payée ni libérée, avoir non expiré ; `avoirs_en_cours` exclut les réservés (libellé « Avoirs disponibles (dette client, hors réservés) » : dette totale = disponibles + réservés).
- Démonstration : `src/test-support/demonstration-parcours.test.ts` rejoue les vraies routes de l'API sur la vraie base locale (double du client Supabase `src/test-support/client-pglite.ts`, branché par `remplacerClientSupabasePourTests`, refusé en production). Certification de l'entreprise rendue injectable (`creerCertificationEntreprise`), comportement par défaut inchangé.

**Raisonnement :** une réservation n'est pas une dépense ; une démonstration doit passer par les routes et la base réelles, seuls les prestataires externes étant simulés.

**Ce qui ferait revenir sur cette décision :** un indicateur comptable attendu sur la date de création des mouvements ; la recette en ligne, qui remplacera la démonstration locale.

## DT-053 — Décisions du fondateur sur les arbitrages de l'audit du 19/12/2026 (20/12/2026)

**Statut :** obligatoire.

**Décision :**
- **C3 — Diamant :** concept 100 % IA, aucun réexamen humain. Un casier avec mention reste `rejete` définitif (DT-014 inchangé).
- **R1 — Certification d'entreprise payée avant la vérification**, au tarif du pays déclaré à l'inscription : « on certifie ce qui est déclaré, et on paie le processus de certification », jamais son résultat (aucun remboursement ; nouveaux envois des pièces sans nouveau paiement). `fn_creer_compte_recruteur` fige `entreprises.tariff_country` au pays déclaré ; `fn_ouvrir_demande_certification` refuse une vérification non payée (`fn_certification_entreprise_payee`, réponse 402 dans l'espace) ; l'Agent #6 met « à corriger » un RCCM d'un autre pays que celui déclaré. Remplace la règle de DT-027 « tarif figé seulement une fois certifiée ».
- **R3 — Accès d'un abonnement** : les candidats qui résident dans le pays de l'abonnement (pays de résidence déclaré, décision du 26/09/2026), pendant la période de la formule ; illimité = sans quota dans ce périmètre. `fn_reveler_profil_quota` l'impose ; hors pays, révélation payante à l'unité.
- **F2 — Paiement** : PayDunya (agrément BCEAO Sénégal et Côte d'Ivoire), dans un système multi-agrégateur (un agrégateur par pays, réglé dans la console).
- **F3 — Réservation d'un avoir** par une commande non payée : 2 mois (`RESERVATION_AVOIR_HEURES` = 61 jours).
- **I1, I3** : plafond IA par priorités (en place) ; CV d'analyse multi-CV conservés 7 jours.
- Migration `20261220030000_decisions_fondateur.sql` (37e), à pousser après `20261220020000`.

**Ce qui ferait revenir sur cette décision :** une entreprise qui s'est trompée de pays à l'inscription (le pays tarifaire est figé : nouveau compte pour l'autre pays).

## DT-054 — Modification du profil (décision du fondateur, 20/12/2026)

**Statut :** obligatoire.

**Décision :**
- **Candidat** : l'identité vérifiée sur la pièce d'identité (nom, prénoms, date et lieu de naissance) ne change pas (verrou DT-015 inchangé). Téléphone, WhatsApp et email modifiables, appliqués seulement après confirmation du NOUVEAU contact (code SMS, ou lien vers `web/verifier-email.html` qui ne confirme qu'au clic). Routes `candidat/contact-changer`, `candidat/contact-confirmer`, `connexion/verifier-email`. Une demande par minute et par canal, 10 par jour, contrôlées avant tout test d'unicité.
- **Recruteur** : email (code envoyé au nouvel email ; il sert ensuite à se connecter ; une demande par minute, 5 par heure, 5 essais), téléphone, fonction et nom du responsable toujours modifiables (`recruteur/profil`, `recruteur/email-code`, `recruteur/email-confirmer`). Nom de l'entreprise modifiable tant qu'elle n'est pas certifiée ; pays modifiable tant que la certification n'est ni payée (elle l'est au tarif du pays déclaré, DT-053) ni obtenue ; RCCM et IFU jamais modifiés à la main. Une autre entreprise ou un autre pays = un autre compte. Verrou aussi en base (`trg_entreprises_verrou_certifiee`). Chaque changement tracé (`historique_profils_recruteurs`).
- Migration `20261220040000_profil_modifiable.sql` (38e), à pousser après `20261220030000`.

**Non fait (à connaître) :** l'ancien email n'est pas prévenu d'un changement d'email ; le téléphone actuel du recruteur n'est pas affiché dans le formulaire (non renvoyé par l'espace) ; si une revérification IFU retire la certification, le nom redevient modifiable (le pays reste figé, certification payée).

## DT-055 — Corrections du contrôle des agents du 20/12/2026 (A1 à A6, PR #9)

**Statut :** obligatoire. Migration `20261220060000_controle_agents_a1_a6.sql`, **à relire et à pousser par le fondateur** (relecture `ecc:database-reviewer` à faire sur son PC avant le push).

**Constat :** contrôle des agents du 20/12/2026 (`docs/audits/2026-12-20-47e3e1f3/`), six écarts reproduits en local : le CV partait à l'IA avant une pièce d'identité conforme (A1) ; les niveaux 2 et 3 se validaient contre un ancien CV quand le nouveau était illisible (A2) ; une réponse IA « lisible » mais incomplète effaçait le profil (A3) ; un score IA de 140 devenait 100/100 (A4) ; une simulation de message interne comptait comme un envoi et bloquait les relances 14 jours, et #11 répétait la même offre (A5) ; l'écran de dépôt ne disait pas si le CV avait été analysé (A6).

**Décision :**
- **A1** : dans un dossier de certification, aucune lecture IA du CV (niveau 1 ou Agent #8) tant que la pièce n'est pas conforme (dans l'envoi, niveau 1 validé, ou niveau 1 qui attend le CV après une pièce conforme) ; un CV reçu plus tôt est repris quand la pièce devient conforme, sauf s'il a été jugé illisible. Coordonnées masquées avant l'extraction #8a (`shared/masquage.ts`, formats de numéros de la zone). Le reste du texte du CV (nom, adresse s'ils y figurent) part toujours à l'IA (nom et adresse masqués depuis DT-056).
- **A2** : chaque CV envoyé est noté (`cv_certification`, état : reçu, en attente de la pièce, en attente de l'analyse, analysé, illisible) ; le plus récent est le CV courant ; les niveaux 2 et 3 ne se comparent qu'à ses déclarations, sinon en attente, relus quand il devient lisible.
- **A3** : la lecture « analyse-cv » exige les listes du parcours et refuse une confiance trop basse ou non numérique (escalade, sinon attente) ; profil, score, séniorité et déclarations s'écrivent en une transaction (`fn_enregistrer_analyse_cv`) ; la séniorité suit toujours le CV lu.
- **A4** : un score IA hors de 0 à 100 est refusé (seconde lecture si prévue, sinon formule avec le motif « réponse IA invalide »), plus jamais ramené à 100 ou 0.
- **A5** : messagerie interne réelle (`messages_internes`, routes `candidat/messages` et `candidat/message-lu`) ; une offre recommandée une seule fois par candidat ; #25 compte à part livrés, simulés et échecs ; seule une sollicitation livrée (ou en cours) écarte des relances 14 jours (`sollicitations_issues`). `fn_cloturer_campagne` à 3 paramètres gardée (rien n'est supprimé sans accord), le code appelle la version à 4.
- **A6** : l'état du CV est renvoyé par l'API de dépôt et affiché, avec l'action attendue.

**Raisonnement :** chaque contrôle repose sur la bonne version du CV et sur une réponse IA complète ; une simulation n'est jamais présentée comme un service rendu.

**Ce qui ferait revenir sur cette décision :** une recette en ligne (vrais appels DeepSeek, comptes fictifs annotés) qui montrerait des attentes trop fréquentes (règle de suffisance trop stricte) ou un format de numéro encore non masqué.

## DT-056 — Déclenchements automatiques de #5, #11 et #25 ; nom et adresse masqués avant l'IA (20/12/2026)

**Statut :** obligatoire. Migration `20261220070000_declenchements_agents.sql`, **à relire et à pousser par le fondateur, après `20261220060000`** (relecture `ecc:database-reviewer` à faire sur son PC avant le push).

**Constat :** contrôle des agents du 20/12/2026, point hors périmètre : aucun appel automatique de #5 (après #3), #11 et #25 ; seuls les tests les appelaient. Relecture de DT-055 : le nom et l'adresse écrits dans le CV partaient encore à l'IA (#8a).

**Décision :**
- **#5** : appelé par #23 juste après un niveau 3 validé, avec l'employeur lu sur l'attestation ; résultat gardé dans `presences_employeurs` (une ligne par attestation). Indicateur seulement : une panne (recherche, IA, base) est notée au journal et le niveau 3 reste tel quel (DT-033). Une entreprise dont le nom contient le nom du candidat (« Ets Koné Moussa ») n'est pas cherchée sur le web : seule la base est consultée, statut `non_verifiee`, raison `nom_personnel`.
- **#11** : tâche planifiée (`agent-11-recommandation-offres/lancer.ts`, toutes les 15 minutes proposé) ; chaque offre active et non expirée, publiée par un recruteur ou collectée par #24, est recommandée une fois (`recommandations_offres`) ; une offre en échec est reprise, 3 essais au total au plus. Un même candidat ne reçoit jamais deux fois la même offre (DT-055).
- **#25** : tâche planifiée (`agent-25-activation/lancer.ts`, toutes les 15 minutes proposé) ; envoie les campagnes au statut `validee`, les plus anciennes d'abord ; un brouillon ne part jamais ; une campagne en échec reste `validee` et repasse, sans double message (verrou par candidat, DT-036).
- **Masquage (#8a)** : avant l'IA, le nom du candidat (nom, prénoms, nom complet, nom d'épouse) et les adresses avec intitulé (« Adresse : », « Domicile - », « Résidant à », boîtes postales) sont masqués. Une particule (« de », « da », « le ») ou un nom de 2 lettres n'est masqué qu'à côté d'un autre mot du nom. Le nom masqué est remis dans les employeurs et écoles rendus par l'IA (« Établissements Traoré »), pour que la comparaison avec les attestations reste juste.

**Hypothèses retenues (à confirmer par le fondateur) :** cadence de 15 minutes pour les deux tâches ; 3 essais au plus par offre.

**Limites connues :** une adresse sans intitulé, la date et le lieu de naissance, la nationalité et les noms des personnes citées en référence partent encore à l'IA ; l'indicateur de #5 n'est pas encore affiché au recruteur (avant la révélation, n'afficher que le statut : le nom d'un petit employeur peut identifier le candidat) ; une campagne qui échoue toujours n'est jamais abandonnée, et ses compteurs ne gardent que le dernier passage ; #5 s'exécute pendant la requête de dépôt (recherche web jusqu'à 30 s).

**Ce qui ferait revenir sur cette décision :** un volume d'offres ou de candidats qui rendrait la tâche de 15 minutes trop longue (passer à une file) ; des noms de candidats qui masqueraient trop de mots du CV.

## DT-057 — Corrections du contre-audit de la PR n° 10 (20/12/2026)

**Statut :** obligatoire. Migration `20261222061224_contre_audit_pr10.sql` (ex-`20261220080000`, renommée le 22/12/2026 à la version enregistrée par Supabase), **appliquée en base le 22/12/2026** ; elle se joue après `20261220060000` et `20261220070000`, déjà en base, sans les modifier.

**Constat :** contre-audit de la PR n° 10 (`docs/audits/2026-12-20-f9b0f1c/CONTRE_AUDIT_PR10_f9b0f1c.md`, branche de la PR n° 9) : le résultat d'un ancien CV pouvait remplacer le profil du CV courant (haut) ; une campagne dont tous les envois échouaient était annoncée envoyée et jamais reprise (haut) ; le premier clic sur « Lire » refermait le message (moyen) ; au-delà de 50 messages, les plus anciens étaient inaccessibles (moyen).

**Décision :**
- **CV** : chaque dépôt reçoit une version (compteur par candidat, recalculé pour les CV déjà en base) ; dépôts et écritures passent l'un après l'autre (verrou de transaction par candidat). Le résultat d'une analyse, le statut du CV et le niveau 1 jugé avec ce CV ne sont écrits que si sa version est encore la dernière ; sinon « analyse dépassée » et rien n'est écrit. Les anciennes fonctions gardent leur signature et refusent aussi un CV qui n'est plus le courant.
- **Campagnes (#25)** : un destinataire en échec est repris aux passages suivants, 3 essais au plus (`sollicitations_essais`, ajout seul), sans renvoi à ceux qui ont reçu le message. La campagne reste ouverte si le passage a laissé un échec reprenable, si sa page de 500 cibles était pleine (la suite part au passage suivant), ou si un envoi a commencé il y a moins d'une heure ; sinon elle est close avec son résultat (`reussie`, `partielle`, `echec`, `simulee`, `aucune_cible`) et ses compteurs recalculés depuis les sollicitations. Un destinataire en échec devenu injoignable (désabonné, sorti du segment) ou un envoi resté sans issue compte comme un échec définitif. Le délai de 14 jours part du dernier essai. Le bilan de la tâche planifiée compte campagnes traitées, closes, réussies, partielles, en échec, simulées, interrompues, et messages livrés, en échec et simulés.
- **Messagerie** : « Lire » met à jour la ligne et le compteur sur place (le serveur rend le nombre de non-lus après la lecture) ; « Charger les messages précédents » avec un curseur (date de dépôt, identifiant) côté base (`fn_messages_candidat_page`), API (`avant`, format ISO strict) et écran (`web/boite-messages.js`).

**Hypothèses retenues (à confirmer par le fondateur) :** 3 essais par destinataire ; un envoi sans issue depuis plus d'une heure compte en échec.

**Limites connues :** un échec ambigu chez Brevo ou Orange (délai dépassé alors que le message est peut-être parti) est repris comme un échec net, donc un doublon reste possible dans ce cas ; deux passages planifiés qui se chevauchent sur la même campagne ne sont pas exclus par un verrou (la base empêche le double envoi à un même destinataire) ; l'ancienne `fn_enregistrer_analyse_cv` ne signale pas qu'elle n'a rien écrit.

**Ce qui ferait revenir sur cette décision :** une recette en ligne qui montrerait des campagnes trop longues pour 15 minutes (passer à une file) ou des reprises trop fréquentes.

## DT-058 — Code du téléphone par WhatsApp (Meta) au lieu du SMS (21/12/2026)

- **Décision du fondateur (21/12/2026)** : « on ne peut pas garder Orange, ce serait obliger les candidats à fournir un numéro Orange » ; « essayons une vérification via WhatsApp, ici tout le monde a WhatsApp » ; « on va utiliser Meta au lieu des SMS » ; « on peut garder SMS en option, plus tard » ; « on va mettre ça sur la console administrateur avec la possibilité d'activer la vérification pour tel ou tel pays ».
- **Constat** : l'API SMS d'Orange (DT-023) ne joint que les abonnés Orange. Pays de lancement : Sénégal (+221) et Côte d'Ivoire (+225).
- **Décision** : le code de vérification du téléphone (niveau 1 et changement de numéro) part par **WhatsApp**, fournisseur prévu : API Cloud de Meta, modèle de message « authentification ». Aucun compte ni clé Meta pour l'instant : seul le point d'entrée existe (`agent-16-notification/fournisseurs/whatsapp.ts`, `envoyeurCodeTelephoneParDefaut`), simulé en développement, refusé en production. Le **SMS (Orange) reste dans le code comme option, non branché par défaut** pour ce code (DT-023 garde l'adaptateur ; les campagnes SMS de #25 restent inchangées). Activation du SMS **pays par pays depuis la console administrateur**, et **pour un candidat précis** dont l'équipe doute (« un candidat dont on n'est pas très sûr, on peut le faire passer la vérification par SMS »), et quand l'indicatif du numéro ne correspond pas au pays de résidence déclaré (« si le pays de résidence est différent du numéro fourni, on peut activer la vérification par SMS »), **sous réserve que l'administrateur ait activé la vérification par SMS dans sa console** (« c'est une parenthèse, à voir plus tard, mais retenons que la vérification passera par WhatsApp par défaut ») : prévue, non codée (point 27 du plan du 21/12/2026).
- **Recruteurs (règles du fondateur, 21/12/2026) — codé le 21/12/2026, voir DT-059** : (1) entreprise : le **numéro IFU vérifié sur le site officiel suffit** à prouver qu'elle existe ; **le RCCM n'est plus demandé** (« je pense même que le RCCM n'est pas nécessaire ») ; (2) ONG et associations : agrément (ou procès-verbal d'ouverture) et statuts, numéro IFU non exigé ; les statuts ne servent pas à identifier le responsable (pas toujours mis à jour) ; (3) **non négociable** : identité de la personne qui ouvre le compte (« si tu ouvres le compte en tant que recruteur, il faut qu'on sache qui c'est ») : pièce d'identité valide (CNI, passeport ou permis de conduire biométrique) vérifiée comme pour le candidat, téléphone vérifié par WhatsApp, email vérifié, les trois obligatoires, plus le papier de la structure ; aucun email d'entreprise demandé. Changement par rapport au code : #6 lit et contrôle aujourd'hui le RCCM (pays du registre = palier tarifaire, même dénomination, recruteur parmi les dirigeants) ; sans RCCM, le pays et la dénomination viendront de l'IFU et du site officiel, et le contrôle « parmi les dirigeants » est remplacé par la vérification d'identité du responsable. Le nom du numéro fiscal au Sénégal et en Côte d'Ivoire reste à confirmer par le fondateur.
- **Reste** : vérification d'entreprise Meta (Moujopa Consulting), numéro WhatsApp dédié, modèle d'authentification validé, adaptateur Meta, réglage par pays dans la console.
- **Ce qui ferait revenir sur cette décision** : refus ou coût de Meta, candidats sans WhatsApp sur un marché.
- **Aucune migration.**

## DT-059 — Vérification des recruteurs : IFU seul, ONG sur agrément et statuts, responsable vérifié (21/12/2026)

- **Décision du fondateur (21/12/2026)** : « pour les recruteurs, on va faire simple » ; « je pense même que le RCCM n'est pas nécessaire », le numéro IFU vérifié sur les sites officiels « identifie directement l'entreprise » ; ONG et associations : agréments (ou procès-verbal d'ouverture) et statuts ; « le plus important, c'est d'identifier la personne qui ouvre le compte, là-bas c'est pas négociable » : pièce d'identité, téléphone (WhatsApp) et email vérifiés, « plus le papier de la structure » ; « on ne va pas demander l'adresse email de l'entreprise » ; « on ne va pas se compliquer pour les entreprises ». Go du fondateur à 16:47 pour le code.
- **Décision (codée)** :
  1. **Entreprise** : attestation IFU seule, lue par l'IA (`analyse-ifu`, qui lit aussi NINEA, NCC ou NIF), contrôlée par le code (numéro présent, non radié, même nom que l'inscription), puis **vérifiée sur le site officiel du pays déclaré** (DT-037). Plus de RCCM ni de contrôle « parmi les dirigeants ». Pays tarifaire = pays déclaré (DT-053).
  2. **ONG ou association** : agrément (ou récépissé, ou procès-verbal d'ouverture) et statuts, lus par l'IA (nouvelle route `analyse-structure`), contrôlés par le code (bon type de document, même nom sur les deux et à l'inscription, sans les mots « association »/« ONG », aucun indice de falsification) ; **certifiée sur documents** (aucun service officiel en ligne connu).
  3. **Responsable du compte**, trois cases exigées **par la base** avant toute demande de certification : email vérifié (code de connexion ; un changement d'email confirmé par son code reste vérifié), numéro WhatsApp vérifié (code de 5 chiffres, empreinte seule en base, 5 essais, 1 envoi par minute, 10 par jour, lié au numéro du compte), pièce d'identité vérifiée (CNI recto/verso ou passeport, **même appareil photo guidé et même lecture #1a que le candidat**, comparée au nom et aux prénoms du compte ; nom d'épouse accepté). Changer d'email, de téléphone, de nom ou de prénoms remet la case correspondante à faux.
  4. Aucun email d'entreprise demandé.
- **Hypothèses retenues (bon sens)** : les SARL, SA et entreprises individuelles passent toutes par l'IFU ; l'ancienne fonction `fn_ouvrir_demande_certification` (RCCM + IFU) reste en base pour les anciennes demandes, le code ne l'appelle plus ; le permis de conduire biométrique viendra avec le point 21 (pièce non encore lue par #1a, ni pour le candidat ni pour le recruteur).
- **Migration** : `20261222062011_verification_recruteurs.sql` (ex-`20261221010000`, **appliquée en base le 22/12/2026**) : `entreprises.type_organisation`, pièces de la demande (RCCM facultatif, agrément, statuts), cases du responsable et déclencheur de remise à zéro, `verifications_telephone_recruteur`, fonctions `fn_demander_code_telephone_recruteur`, `fn_confirmer_code_telephone_recruteur`, `fn_enregistrer_identite_recruteur`, `fn_responsable_verifie`, `fn_ouvrir_demande_certification_structure`, nouvelles versions de `fn_verifier_code_connexion`, `fn_confirmer_changement_email_recruteur` et `fn_espace_recruteur` (état des vérifications), route IA `analyse-structure`. Aucune donnée supprimée.
- **Code** : #21 `certification-entreprise.ts`, `pieces.ts` (types agrément, statuts, pièce du responsable) ; #1a `verifierPieceResponsable` ; #6 `certifierStructure`, `responsable.ts` ; #22 `PROMPT_STRUCTURE` ; API `src/api/espaces.ts` (routes `responsable-telephone-code`, `responsable-telephone-confirmer`, `responsable-identite-depot`, `responsable-identite-soumettre`, `certification-depot` et `certification-soumettre` selon le type de structure) ; écran `web/espace-recruteur.js` et `web/capture-guidee.js`.
- **Reste** : compte Meta (envoi réel du code WhatsApp), test des sites officiels depuis le serveur, nom du numéro fiscal au Sénégal (NINEA) et en Côte d'Ivoire (compte contribuable) à confirmer pour les textes affichés, permis biométrique (point 21).
- **Ce qui ferait revenir sur cette décision** : IFU introuvables en ligne dans un pays de lancement, ONG qui ont un IFU (le type « entreprise » leur reste ouvert).

## DT-060 — Sites de vérification des entreprises au Mali et au Niger (21/12/2026)

- **Demande du fondateur (21/12/2026)** : « donc faut corriger ton code », après avoir montré le portail de vérification du NIF de la DGI du Mali et le portail RCCM de l'OHADA. Rappel : on travaille pour l'instant avec le Sénégal et la Côte d'Ivoire ; leur parcours ne change pas.
- **Décision (codée)** :
  1. **Mali** : page de vérification du NIF de la DGI (« Portail de vérification des contribuables actifs », gratuit, sans compte) : `https://www.dgi.gouv.ml/nif`. Le domaine noté le 17/12/2026 (`dgi.gov.ml`) était faux : la DGI du Mali est sur `dgi.gouv.ml` ; l'ancienne ligne est désactivée, pas supprimée.
  2. **Niger** : aucune page fiscale publique connue ; le **portail RCCM de l'OHADA** (`rccm.ohada.org`, Fichier régional tenu par la CCJA, 17 États) sert de source : l'entreprise y est cherchée par son nom (sans compte). Nouveau type de site `registre_entreprises`. Le code contrôle ce que l'IA lit (tâche `verification-registre`) : même nom que l'inscription, numéro RCCM du pays (préfixe « NE- »), présents sur la page. Trouvée et immatriculée = certifiée (numéro fiscal contrôlé sur l'attestation seulement) ; introuvable sous ce nom = à corriger ; radiée = à corriger ; page illisible = en attente.
  3. Le portail de l'OHADA, en `.org`, est **accepté explicitement** comme site officiel (`DOMAINES_OFFICIELS_REGIONAUX`), en plus des domaines `.gouv`/`.gov` du pays.
  4. **Écarté** : le site « Valider le TIN », privé (non officiel).
- **Non vérifié** : les deux sites n'ont pas été ouverts depuis notre serveur (accès réseau fermé ici) ; la page du Mali semble remplir sa liste par du JavaScript, que notre lecture sans navigateur ne fait pas tourner : dans ce cas la vérification reste « en attente ». À tester depuis le serveur avant d'ouvrir ces pays.
- **Migration** : `20261222062019_sites_verification_mali_niger.sql` (ex-`20261221020000`, **appliquée en base le 22/12/2026**).
- **Ce qui ferait revenir sur cette décision** : une page fiscale officielle trouvée au Niger ; un compte exigé par le portail de l'OHADA.

## DT-061 — Branchement de DeepSeek Flash (22/12/2026)

- **Demande du fondateur (22/12/2026)** : « on va brancher deepseek flash », puis « remplis les informations ».
- **Faits lus sur la documentation officielle** (api-docs.deepseek.com, pages « Models & Pricing », « Thinking Mode », « Vision ») : identifiant du modèle `deepseek-flash` (DeepSeek-V4.1-Flash ; l'ancien nom `deepseek-v4-flash` est encore accepté) ; adresse au format OpenAI `https://api.deepseek.com` ; contexte 1M jetons ; lit les images (JPEG, PNG, GIF, WebP ; lien https accepté, 8 192 caractères au plus, téléchargé en 60 s au plus) ; `deepseek-v4-pro` ne lit pas les images ; prix hors pointe 0,15 $ (entrée) et 0,60 $ (sortie) par million de jetons pour Flash, 0,66 $ et 1,98 $ pour Pro, doublés aux heures de pointe ; **mode « réflexion » activé par défaut** sur Flash.
- **Constat dans le code** : il utilisait déjà ces valeurs : modèle `deepseek-flash` sur toutes les routes Flash (table `routes_ia`), `deepseek-v4-pro` en escalade, adresse `https://api.deepseek.com` (`agent-22-deepseek/client.ts`), prix hors pointe dans `modeles_ia`, Pro marqué « ne lit pas les images ». Clé lue dans la variable d'environnement `DEEPSEEK_API_KEY` du serveur (seul `client.ts` la lit).
- **Décision (codée)** : chaque appel désactive le mode réflexion (`thinking: {type: "disabled"}`) : nos tâches attendent une réponse JSON courte sous un plafond de jetons ; le raisonnement ajouté coûterait plus et pourrait couper la réponse. Aucune migration.
- **Clé** : à créer par le fondateur sur la plateforme DeepSeek, jamais dans le chat ni dans le dépôt ; à déclarer comme variable d'environnement `DEEPSEEK_API_KEY` du serveur qui exécute le code (fonction AWS Lambda ; serveur OCI de #24 ; poste local pour `npm run lois:importer`). Pas dans les secrets de Supabase : le code ne s'exécute pas dans Supabase.
- **À voir plus tard** : le coût estimé du journal IA utilise le prix hors pointe ; aux heures de pointe (1 h-4 h et 6 h-10 h UTC en semaine, d'après la page lue le 22/12/2026), le coût réel est double.
- **Ce qui ferait revenir sur cette décision** : une tâche qui gagnerait à raisonner (rédaction longue) : activer la réflexion pour sa seule route, avec un plafond de jetons relevé.

## DT-062 — Corrections de l'audit du 25/12/2026 : paiement, console, révélation, IFU

- **Décisions du fondateur (25/12/2026)** : « un même numéro [IFU] ne peut pas servir plusieurs comptes » ; « un second paiement de la même commande devrait être refusé, par exemple un candidat gold ne doit pas être capable de payer la certification bronze ou argent ou même gold » ; Mali, Burkina Faso et Niger : ne rien changer.
- **Constat** : audit du 25/12/2026 (`docs/audits/2026-12-25-ea29f173/`), points 1 à 4.
- **Décision (codée)** :
  1. **Paiement** : avant toute page, la base refuse une commande dont le service est déjà payé ou obtenu, ou dont le montant date d'avant un autre paiement (`fn_refus_paiement_commande`). Une seule page par commande : la page en attente est reprise, y compris pour deux clics simultanés. Agrégateur injoignable : aucune seconde page.
  2. **Second encaissement malgré le refus** (page déjà ouverte chez l'agrégateur) : l'argent est déjà pris ; anomalie `double_paiement` et avoir automatique (DT-021), une seule fois.
  3. **Console** : 5 essais au plus du code de l'application, comptés avant la vérification ; seule une nouvelle connexion par email débloque.
  4. **Révélation** : entreprise certifiée et IFU non désactivé, par abonnement comme à l'unité ; revérifié à la confirmation du paiement (anomalie `entreprise_non_certifiee`, avoir). Les profils déjà révélés restent visibles. **Précision du fondateur (25/12/2026)** : une entreprise non certifiée « peut prendre des abonnements mais ne peut pas révéler un candidat, elle ne voit que des profils anonymes » ; l'achat d'un abonnement n'est donc pas bloqué. Les profils se trouvent par une **recherche à filtres** (métier, années d'expérience…), pas par une offre publiée : à coder, lot T2b du Plan 2 du 25/12/2026.
  5. **IFU** : pays + numéro normalisé, unique parmi les comptes certifiés (`entreprises.ifu_certifie`), gardé si la certification est retirée. Un numéro envoyé mais non certifié ne bloque personne.
- **Défaut trouvé en chemin et corrigé** : `paiements.ts` et `cgu-ia.ts` relançaient l'objet d'erreur brut de Supabase ; les motifs de refus devenaient « service indisponible », et la révélation payante hors quota échouait.
- **Migration** : `20261225010000_corrections_audit_20261225.sql` (45e), **à relire par le fondateur, non envoyée en base**.
- **Tests** : `src/test-support/corrections-audit-2026-12-25.test.ts` ; contrôle de simultanéité sur un vrai PostgreSQL 16.
- **Ce qui ferait revenir sur cette décision** : agrégateur dont le statut d'une page en attente ne se lit pas ; plusieurs recruteurs voulus pour une même entreprise (il faudrait alors plusieurs utilisateurs sur un compte, pas plusieurs comptes).

## DT-063 — Listes de référence : métiers, types d'expérience, diplômes, compétences (lot T1)

- **Décisions du fondateur (25/12/2026)** : la CVthèque a des filtres (métier, années, type d'expérience, diplôme minimum, âge maximum…). Le type d'expérience compte pour tous les métiers : comptable en cabinet, en entreprise ou en ONG, « c'est pas pareil ». À diplôme égal, l'expérience est « plus riche » là où l'on travaille pour plusieurs clients : juriste de cabinet, informaticien de société informatique.
- **Décision (codée)** :
  1. **Une table de termes** (`referentiel_termes`) pour toutes les listes, **une table de noms** (`referentiel_termes_noms`) où un nom ne désigne qu'un seul terme, plus les secteurs et les types d'expérience de chaque métier. Le plan prévoyait une table par liste : regroupées, elles partagent les mêmes règles et la même fiche de console.
  2. **Grille des diplômes** du fondateur, un rang par niveau. L'intitulé connu le plus long l'emporte (« Brevet de technicien supérieur » = BTS, pas BT).
  3. **Rien n'est deviné** : un texte non reconnu rend « rien ». « Ingénieur » seul reste « à faire préciser » (travaux = BAC+3, conception = BAC+5).
     Ce qui ressemble à un diplôme sans en être un ne compte pas : « maîtrise d'Excel », « Scrum Master », « licence de cariste », « BAC + 2 ans d'expérience », « Master en cours ». Plusieurs diplômes dans un texte : le plus élevé compte.
  4. **Console**, onglet « Métiers et listes » : droits `referentiels.lire` et `referentiels.modifier`, chaque modification au journal. Une fiche se désactive, elle ne se supprime pas ; un ancien nom reste reconnu ; une fiche modifiée par quelqu'un d'autre entre-temps n'est pas écrasée.
- **ESCO** : base décidée le 25/12, **non importée** : le site de la Commission européenne n'est pas joignable depuis l'environnement de travail et le fichier se demande par email. Liste de départ de 146 métiers préparée pour le Sénégal et la Côte d'Ivoire, chacun rattaché à son groupe CITP-08 (socle d'ESCO) pour permettre l'import plus tard.
- **Hypothèses à valider par le fondateur** : marque « plus riche » de tous les métiers autres que juriste et informaticien ; « Master » seul = BAC+5 ; liste complète dans `docs/REFERENTIELS_A_VALIDER.md`.
- **Migrations** : `20261225020000_referentiels.sql` (46e) et `20261225030000_referentiels_contenu.sql` (47e), **à relire par le fondateur, non envoyées en base**.
- **Tests** : `src/test-support/referentiels.test.ts`, `src/api/console.test.ts`.
- **Ce qui ferait revenir sur cette décision** : trop de CV dont le métier n'est pas reconnu (importer ESCO), ou une liste qui demande des champs propres trop nombreux.

## DT-064 — Corrections 34 à 37 et Agent #26a (contre-audit du 25/12/2026)

- **Décisions du fondateur (25/12/2026)** : liste des cinq corrections et accord pour les coder (« go », 20 h 12 UTC). « Sans preuve officielle l'entreprise reste en attente. » Niger : la preuve est le registre du site officiel de l'OHADA.
- **Décision (codée)** :
  1. **Point 34, double paiement** : deux commandes du même client pour le même service unique (certification, abonnement, palier, révélation) partagent la page de paiement déjà ouverte. Si cette page est à un montant plus élevé, le client en est averti et rien d'autre ne s'ouvre. Si les deux sont encaissées quand même : un seul service, une anomalie `double_paiement`, un avoir (DT-021), limité à l'argent reçu : un avoir déjà utilisé ailleurs n'est jamais rendu une seconde fois, pour toutes les anomalies. Un renouvellement commandé après la livraison du premier paiement reste un achat normal. Les confirmations d'un même client passent l'une après l'autre.
  2. **Point 35, preuve officielle** : « actif » exige le numéro et le nom lus sur la page du site officiel, concordants, et une activité affirmée. Sinon, ou sans site officiel, l'entreprise reste `en_attente`. `niveauPreuve` distingue administration fiscale, registre du commerce et documents seulement. Une ONG reste certifiée sur ses documents (DT-059), avec cette mention. Ceci remplace la certification sur documents des pays sans site (DT-037).
  3. **Point 36, réponses dépassées** : l'identité du responsable porte une version, qui change à chaque pièce envoyée et à chaque changement de nom. Le résultat d'une certification n'est écrit que pour la dernière demande, si le nom, le pays et le responsable vérifié n'ont pas changé.
  4. **Point 37, diplômes** : chaque diplôme lu a un statut (obtenu, en cours, prévu, interrompu, abandonné, non obtenu, incertain) ; seul « obtenu » compte. Une année de fin à venir vaut « prévu » ; « Niveau Master » vaut « incertain ». `fn_diplomes_lus` rend tous les statuts pour demander une précision.
  5. **Agent #26a** : éléments vides, creux ou répétés retirés ; une liste dont la moitié ou plus est sans contenu est relue une fois par le modèle fort, puis laissée en attente.
- **Migrations** : `20261225010000` (45e) et `20261225020000` (46e) modifiées avant envoi, **non envoyées en base** ; l'accord du fondateur reste à donner. Les 44 premières et la 47e sont inchangées.
- **Tests** : `corrections-audit-2026-12-25.test.ts`, `certif-recruteur.test.ts`, `referentiels.test.ts`, `pack-rh.test.ts` ; simultanéité sur PostgreSQL 16 : `docs/outils-controle/concurrence/conc.mjs`.
- **Envoi** : migrations et code ensemble (l'ancien code appelle une fonction remplacée). Retour arrière essayé sur une copie : `docs/outils-controle/retour-arriere-45-47.sql`.
- **Limites** : les sites officiels n'ont jamais été essayés depuis le serveur ; si l'un d'eux n'affiche jamais l'activité, ses entreprises resteront toutes en attente. Une entreprise en attente relance elle-même la vérification : aucune reprise automatique n'est codée.
- **Ce qui ferait revenir sur cette décision** : un site officiel qui n'affiche jamais l'activité (réglage à ajouter par site, avec le menu de la console).

## DT-065 — Avoir déjà utilisé, lien imprimé et numéro RCCM au Niger (25/12/2026)

- **Décisions du fondateur (25/12/2026)** : « Corriger les deux » (avoir déjà utilisé : service non livré, l'argent reçu devient un avoir ; lien d'attestation : sites de vérification connus seulement). « le site de l ohada doit confirmer le numero rccm », « sinon cest pas la peine », « les entreprises ce sont les numero qu on regarde ».
- **Lecture retenue** : une entreprise n'est certifiée que si un site officiel confirme son **numéro**. Le nom est un contrôle en plus, il ne certifie jamais seul. Demander le numéro RCCM au Niger, en plus de l'attestation, est un choix technique tiré de ces messages, facile à changer.
- **Décision (codée)** :
  1. **Avoir déjà utilisé** : si l'avoir prévu a été dépensé par une autre commande payée ou a expiré, les lignes qu'il payait ne sont pas livrées ; l'argent reçu devient un avoir (anomalie `avoir_deja_utilise`). Un avoir seulement réservé par une commande non payée revient à la première commande payée. Le client est prévenu au retour du paiement et dans sa liste de commandes.
  2. **Lien imprimé sur l'attestation** : lu seulement s'il mène à la page de vérification connue du pays, ou à une page rangée dessous ; l'adresse d'arrivée après redirection est contrôlée aussi.
  3. **Niger** : le recruteur saisit le numéro RCCM (débuts `NE` et `NI` acceptés). Le registre de l'OHADA est interrogé par ce numéro ; numéro exact, nom et immatriculation en cours doivent y figurer, sinon l'entreprise reste en attente.
  4. **Un numéro RCCM certifié = un seul compte**, comme l'IFU. Un numéro jamais confirmé n'est réservé à personne.
- **Autres pays** : Burkina Faso, Côte d'Ivoire, Sénégal et Mali exigeaient déjà le numéro sur la page officielle. **Exception** : une ONG ou association est certifiée sur ses documents, sans numéro (DT-059).
- **Modifie** DT-060 (Niger : recherche par numéro, plus par nom) et DT-064 (point 35, Niger).
- **Migration** : `20261225010000` (45e) modifiée avant envoi, **non envoyée en base**.
- **Tests** : `corrections-audit-2026-12-25.test.ts`, `certif-recruteur.test.ts`, `audit-lot3-multi-cv.test.ts`, `audit-lot4-services.test.ts` ; simultanéité : `docs/outils-controle/concurrence/conc.mjs`.
- **Limites** : la recherche par numéro sur le site de l'OHADA n'a pas été essayée en vrai (le champ « N° RCCM » y existe, vu à la lecture de la page) ; s'il n'est pas reconnu, les entreprises du Niger restent en attente. Numéro et nom sont publics : une fausse attestation au nom d'une vraie entreprise pas encore inscrite reste possible ; l'identité du responsable est vérifiée, pas son lien avec l'entreprise. Une entreprise pourrait se déclarer ONG pour éviter le numéro. Le même numéro écrit avec `NE` ou `NI` compte pour deux.
- **Ce qui ferait revenir sur cette décision** : l'essai réel du site de l'OHADA qui échoue, ou une fraude par le parcours ONG.

## DT-066 — Un numéro et un nom sur un site officiel suffisent (25/12/2026)

- **Décisions du fondateur (25/12/2026)** : « le principe cest de prendre tous les sites offciels qui affiche le nom de l entreprise en saisissant le rccm ou le ifu ». Sur le statut : « svt il disent ca pout mettre la pression en cas d impaye fiscal », « inactif ne veut pas dire que cest fermé », « sinon ils aurait dis fermer , dissous ou en liquidation ».
- **Décision (codée)** :
  1. **Preuve** : numéro trouvé sur un site officiel et nom de l'entreprise correspondant. L'activité n'est plus exigée.
  2. **Statut affiché** : le mot décide, pas le site. Fin d'activité claire (radiée, dissoute, en liquidation, fermée, en cessation et variantes) : non certifiée. « Inactif » : sans effet. Terme inconnu (« suspendu », « désactivé », « en sommeil ») : sans effet, signalé à l'administrateur. Négations comprises (« non radiée »). Même règle pour l'attestation envoyée. Listes à compléter : `agent-6-certif-recruteur/statut-affiche.ts`.
  3. **Statut visible dans la console seulement** (onglet « Entreprises », droit `console.lire`) : jamais montré au recruteur ni aux candidats.
  4. **Numéro non trouvé, nom différent, site en panne ou test anti-robot** : en attente. Un test anti-robot n'est jamais contourné.
  5. **Sites** : impôts d'abord ; s'ils ne répondent pas, registre du pays. Si les impôts disent que le numéro n'est pas à cette entreprise, le registre n'est pas interrogé. S'ils confirment, le numéro du registre donné est contrôlé aussi : confirmé, il est gardé (un seul compte par entreprise) ; non confirmé, il n'est pas gardé et ne bloque pas ; fin d'activité affichée, elle bloque.
  6. **La page et l'IA se contredisent** sur une fin d'activité : en attente, sans chercher ailleurs.

| Pays | D'abord | Ensuite | Numéro demandé en plus de l'attestation |
|---|---|---|---|
| Côte d'Ivoire | e-impots (test anti-robot : passé) | annuaire IDU | IDU, obligatoire |
| Sénégal | e-ninea, page de recherche | | aucun |
| Burkina Faso | dgi.bf | fichier national RCCM | RCCM, facultatif |
| Mali | dgi.gouv.ml/nif | | aucun |
| Niger | impots.ne, par NIF | OHADA | RCCM, obligatoire (inchangé) |

- **Choix techniques, faciles à changer** : le numéro IDU est gardé dans la colonne `rccm` ; le RCCM reste obligatoire au Niger ; le site du tribunal de commerce d'Abidjan n'est pas ajouté (recherche par numéro non confirmée).
- **Remplace** le point 35 de DT-064 et, dans DT-065, l'immatriculation « en cours » exigée au Niger. **ONG et associations : inchangé** (DT-059), le fondateur se renseigne.
- **Migration** : `20261225040000_sites_officiels_numero.sql` (48e), **à relire par le fondateur, non envoyée en base** ; à envoyer avec le code. Retour arrière : `docs/outils-controle/retour-arriere-48.sql`.
- **Tests** : `certif-recruteur.test.ts`, `corrections-audit-2026-12-25.test.ts`, `espaces.test.ts`.
- **Limites** : aucun site essayé depuis le serveur. Par un lecteur web, l'annuaire IDU, le fichier du Burkina et les impôts du Niger ont répondu à un vrai numéro ; pas l'OHADA. Numéro et nom sont publics : ils prouvent que l'entreprise existe, pas que le recruteur en fait partie.
  Un numéro de registre donné pendant une panne du registre n'est pas gardé : le contrôle « un seul compte » repose alors sur le seul numéro fiscal.
- **Ce qui ferait revenir sur cette décision** : des entreprises fermées certifiées parce qu'un site n'affiche pas leur statut.

## DT-067 — Même fiche, diplômes visés, conseils creux (contre-audit du 26/12/2026)

- **Origine** : contre-audit de la version 39ca6adb. Points 34 et 36 confirmés ; 35, 37 et 26a encore partiels. Plans validés par le fondateur le 26/12/2026 : `docs/plans/2026-12-26-contre-audit/`.
- **Point 35 (codé)** : le numéro exact et le nom complet doivent être sur la même fiche du site officiel. Le code le vérifie seul, sans l'IA (`agent-6-certif-recruteur/fiche-officielle.ts`), pour les impôts comme pour les registres : même ligne d'un tableau, même objet de données, ou textes voisins sans autre entreprise entre eux. Un numéro plus long, un nom plus long (« Bits Genius Distribution ») ou une présentation ambiguë laisse l'entreprise en attente. Une radiation ne refuse l'entreprise que si elle est sur sa fiche ; si l'IA ou le texte voisin en parle sans fiche claire, l'entreprise reste en attente et l'autre site ne rattrape pas. Les lignes des autres entreprises sont sans effet. La règle de DT-066 (numéro et nom suffisent, « inactif » ne bloque pas) ne change pas.
- **Point 37 (codé)** : un diplôme en projet, demandé, visé ou souhaité a le statut « prévu » et n'est pas compté. « Gestion de projet », « chef de projet » et « projet de fin d'études » sont sans effet. Dans le doute, le diplôme n'est pas compté.
- **Agent #26a (codé)** : « Aucune information disponible », « Réponse à venir », « Conseil numéro un » et phrases du même genre sont refusées ; un conseil court mais utile reste accepté.
- **Migration** : 46e (`20261225020000_referentiels.sql`) modifiée sur place, **non envoyée en base** comme les 45e, 47e et 48e (vérifié le 26/12/2026 : 44 en base).
- **Tests** : `certif-recruteur.test.ts`, `referentiels.test.ts`, `pack-rh.test.ts`.
- **Limites** : les pages réelles des sites officiels n'ont pas été lues depuis le serveur. Une présentation que le code ne reconnaît pas laissera de vraies entreprises en attente : à régler lors de l'essai de chaque site avant l'ouverture.
- **Ce qui ferait revenir sur cette décision** : trop d'entreprises réelles en attente sur un site dont la page est claire pour un humain.

## Modèle d'entrée pour les futures décisions

```
## DT-00X — [titre court]

**Statut :** [obligatoire / recommandé / à l'essai / abandonné]

**Constat :** [le problème ou l'observation qui motive la décision]

**Décision :** [ce qui doit être fait, formulé sans ambiguïté]

**Raisonnement :** [pourquoi ce choix plutôt qu'un autre]

**Ce qui ferait revenir sur cette décision :** [signal concret à surveiller]
```
