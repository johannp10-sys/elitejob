# QUESTIONS — boîte aux lettres Claude Code → conseiller (Claude Cowork)

> Protocole : Claude Code écrit ici ses questions ouvertes, puis s'arrête et attend.
> Le conseiller lit ce fichier et répond dans `REPONSES.md`. Claude Code relit `REPONSES.md`, applique, puis vide/archive la question traitée.
> Le fondateur tranche seul : grille de prix, questions juridiques, clés API (jamais dans ce fichier).

## Format d'une question

### Q-001 — titre court
- **Contexte** : où en est-on, quel fichier / agent / DT est concerné
- **Options** : A) … B) … (avantages / inconvénients)
- **Recommandation de Claude Code** : …
- **Bloquant ?** oui / non
- **Décision fondateur requise ?** oui / non

---

## Questions en attente

### Q-001 — Pousser la migration du CV au niveau 1 (`20260926000000_corrections_cv_niveau1.sql`)
- **Contexte** : `corrections_cv` doit accepter le niveau 1 et les champs nom, contact, date_naissance, qualite. Testée sur PGlite, non poussée.
- **Options** : A) pousser maintenant ; B) attendre l'extracteur PDF/Word.
- **Recommandation de Claude Code** : A (aucune donnée modifiée, contraintes seulement élargies).
- **Bloquant ?** non — **Décision fondateur requise ?** oui (go explicite avant `db push`)

### Q-002 — Pousser la grille de prix (`20260926010000_grille_tarifaire_prix.sql`) — **DÉPASSÉE le 13/10/2026** : 15 900 F confirmé ; les deux migrations de prix partent ensemble, voir Q-005
- **Contexte** : 12 lignes (paliers, certif entreprise, correction_cv), triggers de cohérence validés. Voir `GRILLE_TARIFAIRE_A_VALIDER.md`.
- **Point à confirmer** : certification entreprise palier 2 = 15 900 F exactement (sources : « ~15 900 »).
- **Recommandation de Claude Code** : pousser après confirmation du montant.
- **Bloquant ?** oui pour Agent #17 — **Décision fondateur requise ?** oui

### Q-003 — Produits hors table et abonnements — **DÉPASSÉE le 13/10/2026** : traitée par `20260926020000_grille_tarifaire_v2.sql`
- **Contexte** : `grille_tarifaire` ne contient pas CV 4 900, lettre 3 900, mail 2 900, pack 9 900, simulation 14 900, révélation 5 000 ; abonnements = seulement bas/haut alors que la source parle de 4 paliers (48 900 à 399 900 F/mois).
- **Options** : A) migration ajoutant ces produits (avec règle pack < somme des composants) ; B) table séparée pour les services.
- **Recommandation de Claude Code** : A. Fournir les 4 montants d'abonnement et leur correspondance.
- **Bloquant ?** oui pour Agent #17 — **Décision fondateur requise ?** oui

### Q-004 — Bibliothèques d'extraction PDF et Word (lecture du CV)
- **Contexte** : sans elles, le niveau 1 reste `en_attente` ; interface `ExtracteurTexteCv` prête.
- **Recommandation de Claude Code** : proposer deux dépendances (PDF, Word) avec leurs avantages avant installation.
- **Bloquant ?** oui pour la confirmation du CV — **Décision fondateur requise ?** oui (ajout de dépendances)

### Q-005 — Hypothèses techniques à confirmer
- WhatsApp identique au téléphone déjà vérifié : pas de nouveau code.
- Résolution minimale de capture 1280 × 720 ; confiance OCR minimale 0,85.
- **Bloquant ?** non — **Décision fondateur requise ?** oui (valeurs par défaut de Claude Code)

### Q-006 — Interface de capture et stockage des images
- **Options** : A) web mobile ; B) application native. Stockage : Supabase Storage proposé.
- **Bloquant ?** oui pour le niveau 1 réel — **Décision fondateur requise ?** oui

### Q-007 — Agrégateur de paiement (Wave, Orange Money, Stripe) et valeurs de `transactions.statut` / `moyen_paiement`
- **Bloquant ?** oui pour Agent #17 — **Décision fondateur requise ?** oui

### Q-008 — Nettoyage et sauvegarde
- Archiver CLAUDE_2 à CLAUDE_8 et les doublons (rien supprimé sans accord) ; GitHub oui/non (sauvegarde locale déjà faite).
- **Bloquant ?** non — **Décision fondateur requise ?** oui

### Q-009 — Prochain chantier
- **Options** : A) extracteur PDF/Word ; B) Agent #17 puis #15 ; C) Agent #19 (traçabilité CGU, débloque les appels IA) ; D) email de rejet définitif du casier.
- **Recommandation de Claude Code** : C puis A, en parallèle de la clarification des prix.
- **Bloquant ?** non — **Décision fondateur requise ?** oui


### Q-005 — Compte administrateur : modification des prix à tout moment
- **Contexte** : les prix (grille_tarifaire, grille_analyse_multi_cv), quotas et nombre d'utilisateurs sont des lignes de tables, tracées dans `historique_prix` (identifiant admin via `app.admin_id`). Il n'existe aucun rôle administrateur : la base n'est accessible que par la clé service_role via l'Agent #21. Le fondateur veut garder la main pour changer les prix à tout moment (principe SaaS : rien en dur).
- **Proposition (à valider)** :
  1. Table `administrateurs` (id, email, rôle `super_admin` / `admin_prix`, actif, créé le) ; le fondateur est le premier `super_admin`.
  2. Authentification : Supabase Auth (email + mot de passe + **double authentification obligatoire**), séparée des comptes candidats/recruteurs.
  3. Fonctions Agent #21 réservées aux admins : lire la grille, modifier un prix / un quota / un nombre d'utilisateurs, ajouter ou retirer une tranche ; chacune pose `app.admin_id` puis écrit en une transaction (la cohérence est vérifiée au commit).
  4. Garde-fous : un prix modifié ne s'applique qu'aux **paiements futurs** (jamais aux transactions passées ni au montant dû déjà calculé) ; bornes de bon sens (refuser un prix à 0 hors produits gratuits, ou variation > X %) avec confirmation explicite ; historique consultable avec possibilité de revenir à l'ancienne valeur ; notification email au fondateur à chaque changement.
  5. Écran d'administration : hors périmètre backend pour l'instant (la couche de fonctions suffit ; l'interface viendra avec le front).
- **Questions au fondateur** : (a) un seul admin (vous) ou plusieurs, avec des droits distincts ? (b) double authentification obligatoire : oui ? (c) un prix modifié s'applique-t-il aux abonnements déjà en cours jusqu'à leur renouvellement, ou immédiatement ? (d) seuil de variation demandant une confirmation renforcée ?
- **Recommandation de Claude Code** : proposition ci-dessus ; (c) prix inchangé jusqu'au renouvellement pour les abonnements en cours.
- **Bloquant ?** non — **Décision fondateur requise ?** oui (sécurité et architecture)
- **Complément (fondateur, 21/10/2026) : un administrateur peut créer des comptes utilisateur et leur affecter des droits.** Modèle proposé, qui remplace le point 1 :
  - `utilisateurs_plateforme` (id, email, nom, actif, créé par, créé le) : comptes de l'équipe, créés uniquement par un administrateur habilité ; pas d'inscription libre.
  - `roles` (ex. `super_admin`, `admin_prix`, `support`, `lecture_seule`) et `droits` (liste fermée de permissions : `prix.lire`, `prix.modifier`, `utilisateurs.creer`, `utilisateurs.modifier_droits`, `utilisateurs.desactiver`, `historique.lire`…), reliés par `roles_droits` ; un utilisateur a un ou plusieurs rôles (`utilisateurs_roles`).
  - Règles de sécurité : seul un détenteur de `utilisateurs.modifier_droits` peut accorder des droits, **et jamais plus que les siens** ; on désactive un compte au lieu de le supprimer (traçabilité) ; il reste toujours au moins un `super_admin` actif ; chaque création, changement de droits ou désactivation est journalisé (qui, quoi, quand) ; double authentification obligatoire pour tous les comptes de l'équipe.
  - Droits vérifiés côté backend (Agent #21) à chaque action, jamais seulement dans l'écran.
- **Question supplémentaire** : « comptes utilisateur » désigne-t-il les membres de l'équipe de la plateforme, ou aussi les 2 utilisateurs inclus dans l'abonnement Platinium d'un recruteur (créés par le recruteur lui-même, ou par vous à sa demande) ? Je propose : équipe plateforme gérée par les admins ; utilisateurs d'un recruteur gérés par son compte principal, dans la limite de `utilisateurs_inclus`.
- **Précision (fondateur, 21/10/2026)** : pour l'instant, « utilisateurs » = **membres de l'équipe de la plateforme** uniquement. Les utilisateurs d'un recruteur (2 inclus dans Platinium) sont hors périmètre de cette question ; leur gestion viendra plus tard.
- **Décisions du fondateur (21/10/2026) — Q-005 tranchée en grande partie** : un seul administrateur (le fondateur, super_admin) qui crée les comptes de l'équipe et leur affecte les droits ; les modifications de prix prennent effet immédiatement. Codé : migration `20260926030000_equipe_plateforme.sql` (non poussée), module `equipe-plateforme.ts` de l'Agent #21, 7 tests. **Reste ouvert** : double authentification (Supabase Auth, branchée sur `utilisateurs_plateforme.auth_user_id`) ; seuil de variation de prix demandant une confirmation renforcée (non codé) ; écran d'administration.
- **Domaines d'administration à prévoir (fondateur, 21/10/2026)** : journaux consultables (droit `journaux.lire`, lecture seule, durée de conservation à fixer) ; flux financier (`finance.lire`) avec état des paiements par service × pays × type d'utilisateur (candidat / recruteur) × statut ; **rapprochement** entre les transactions de la plateforme et les relevés de l'agrégateur (`finance.rapprocher`). **Tous les paiements passent par un agrégateur** (pas de paiement direct) : deux sources à comparer (plateforme, agrégateur) plus les versements de l'agrégateur au fondateur. Schéma à prévoir sur `transactions` : référence de paiement unique, pays figé, produit exact, statuts `en_attente` / `reussi` / `echoue` / `expire`, événements de statut non destructifs. **Ouvert** : choix de l'agrégateur (CinetPay / LigdiCash), qui supporte les frais (brut vs net), taxes affichées ou non, format des relevés (CSV ou API).
- **Flux financier — codé (21/10/2026)** : migration `20260926040000_flux_financier.sql` (non poussée) + 7 tests. Transactions : référence de paiement, pays, produit, 4 statuts, jamais supprimées, statut définitif et historisé. « Pas de paiement confirmé, pas de service » imposé par la base ; **service offert possible, super-administrateur seul, motif obligatoire, compté à part** (décision du fondateur). Relevés et versements de l'agrégateur, écarts (`absent_agregateur`, `absent_plateforme`, `montant_different`, `statut_different`) traités avec motif, contrôle d'un versement, état des paiements par service × pays × type d'utilisateur × statut. **À faire ensuite** : comptabilité interne (demande du fondateur) ; wrappers TypeScript de l'Agent #21 pour ces fonctions.
- **Relecture SQL — corrections appliquées (21/10/2026)** : migration `20260926050000_durcissement.sql` (non poussée) + 12 tests. Vues protégées (security_invoker), accès réservé au backend (service_role), pays sans liste codée en dur, agrégateur et référence cohérents, « réussi » exige une preuve, une fourniture par transaction, journaux et relevés en ajout seul, super-administrateur protégé, index, quotas tracés, search_path fixé. **Restent à votre décision** : un paiement « expiré » ou « échoué » peut-il passer à « réussi » une fois (confirmation tardive du mobile money) ? Montants : indicatifs (CLAUDE.md §3). **Restent à faire** : revue de sécurité, table des pays / agrégateurs / barème de frais / devises (lot 2).
- **Seconde relecture SQL (21/10/2026)** : aucun bloquant. Un correctif obligatoire appliqué (verrou `for no key update` dans `fn_check_utilisateurs_abonnement`, risque d'interblocage). Verdict de l'agent : poussable. **À faire après le `db push`** : contrôler les privilèges des rôles anon / authenticated / service_role sur la vraie base (non testable sous PGlite) ; créer le super-administrateur juste après le push. À prévoir pour l'Agent #17 : les révélations de profil faites au titre du quota d'abonnement ne peuvent pas s'enregistrer dans `fournitures_service` (contrainte « payée ou offerte »). Dans toute migration future qui redéfinit une `fn_*`, remettre `set search_path = public, pg_temp`.
- **Migrations poussées dans Supabase (06/11/2026)** : les 6 migrations (20260926000000 à 20260926050000) sont en base (simulation `--dry-run` conforme, puis envoi). Contrôle en lecture seule : 11 migrations, 22 tables, anon et authenticated sans accès aux transactions, vues ni fonctions d'administration. **À faire** : créer le super-administrateur (e-mail et nom à confirmer par le fondateur) ; supprimer le jeton d'accès Supabase après usage ; lot 2 Finance.
- **Super-administrateur créé (06/11/2026)** : Johann MOUTOME, fondateur et promoteur de la plateforme, `manager@elitejob.online`, en base de production (journal : `super_admin_cree`). Reste : authentification AWS (jeton vérifié, double authentification) reliée à `utilisateurs_plateforme.auth_user_id` ; champ « fonction » non modélisé (non demandé) ; remplacer l'adresse fictive `elitejob.example` par `elitejob.online` (variable d'environnement).
- **DT-017 (06/11/2026)** : toutes les clauses juridiques (dont le non-remboursement) sont dans les CGU, gérées par l'Agent #19 ; consentement séparé à remplacer par la traçabilité des CGU (version, variante pays, acceptation). Rien de codé. **À décider** : traiter dans le lot 2 Finance ou à part ; confirmer des CGU recruteurs distinctes des CGU candidats.
- **DT-017, précision du fondateur (06/11/2026)** : l'acceptation des CGU conditionne l'inscription ; aucun garde de paiement. Le déclencheur de consentement avant paiement et les colonnes `consentement_non_remboursement` seront supprimés par la migration CGU. **À décider** : quand les CGU changent de version, les utilisateurs existants doivent-ils les accepter de nouveau pour continuer à utiliser la plateforme ?
- **DT-017, mise à jour des CGU (fondateur, 06/11/2026)** : clause de réserve du droit de modifier les CGU ; notification par e-mail aux candidats et recruteurs ; ne pas se désabonner vaut acceptation (acceptation tacite). Répond à la question de la réacceptation : pas de blocage à la connexion. **À décider** : durée du préavis avant entrée en vigueur (à valider avec le conseil juridique local) ; ce que « se désabonner » signifie exactement (fermer le compte ? résilier l'abonnement ?).
- **DT-017, précisions (fondateur, 06/11/2026)** : « se désabonner » = résilier son compte ; le préavis est mentionné dans la notification et fixé au cas par cas pour chaque mise à jour (donc propre à chaque version des CGU). Les deux points ouverts sont tranchés. **Reste** : validation du préavis minimal par le conseil juridique local de chaque pays ; décider de l'ordre de construction (chantier CGU avant l'Agent #17).
- **Calendrier juridique (fondateur, 06/11/2026)** : le chantier CGU (DT-017) et la validation juridique par pays sont traités sans urgence et mis en place **juste avant la mise en ligne**. Priorité actuelle : les aspects techniques (lot 2 Finance, Agent #17, authentification). Le consentement séparé actuel reste en place d'ici là.
- **DT-018 (06/11/2026)** : agrégateur du MVP = **Chariot** (accepte les structures non formalisées) ; bascule vers CinetPay ou LigdiCash à la formalisation ; liberté de changer garantie par une interface d'agrégateur et des adaptateurs. **À fournir par le fondateur** : site et documentation officielle de Chariot (API, webhooks, frais, pays et moyens de paiement couverts, devises) pour concevoir l'adaptateur sans rien supposer.
- **DT-018, correction (06/11/2026)** : l'agrégateur du MVP s'appelle **Chariow** (avec un « w »), pour une démonstration, avant formalisation puis bascule vers CinetPay ou LigdiCash. Recherche faite : Chariow est une plateforme de vente de produits numériques avec API REST et webhooks ; plusieurs points restent à confirmer (prix variable par l'API, abonnements, signature des webhooks, sandbox, frais, conditions de compte). Le fondateur ouvre lui-même le compte Chariow ; les clés d'API vont dans le coffre de secrets, jamais dans le chat ni le code.
- **DT-018, compte de démonstration (06/11/2026)** : le fondateur peut fournir un **numéro IFU du Burkina Faso** et sa pièce d'identité pour ouvrir un compte individuel chez l'agrégateur de la démonstration (Chariow). À confirmer auprès du support : accès à l'API et aux webhooks pour ce type de compte, plafonds, frais, environnement de test, pays des clients acceptés. Le numéro IFU et les pièces ne sont jamais écrits dans le dépôt ni dans le chat.
- **Lot 2 Finance, phases 1 à 4 (07/11/2026)** : codées et testées (185 tests), migrations `20261107010000` à `20261107040000` écrites, **non poussées**. Décisions du fondateur appliquées : delta de palier dans l'Agent #17 ; contraintes de pays remplacées par la table des pays ; transactions simulées exclues des revenus réels ; jeu de données fictives. Droits `pays.*`, `agregateurs.*`, `frais.gerer` : affectables, détenus de fait par le super-administrateur. **Reste** : phase 5 (Agent #17, interface d'agrégateur, adaptateur démo, fonction de confirmation), phase 6 (jeu de données fictives, DT-019), relecture SQL, puis envoi avec accord explicite.
- **Lot 2 Finance, phase 5 (08/12/2026)** : codée et testée (201 tests), migration `20261208010000_commandes_paiement.sql` écrite, **non poussée** (DT-020). Décisions du fondateur appliquées : seul un client inscrit paie ; la plateforme ne voit que ce que l'agrégateur confirme (une commande reste en attente, n'expire jamais) ; révélations du quota dans une table à part ; console (tableau de bord, fil d'activité) d'après la maquette validée. **Reste** : relecture SQL, envoi avec accord explicite, adaptateur de l'agrégateur réel (non choisi ; Chariow abandonné le 10/12/2026), écran de la console après l'authentification.
- **Lot 2 Finance, phase 6 (10/12/2026)** : script de données fictives `supabase/demo/donnees_fictives.sql` (pas une migration, DT-019), 207 tests. Ajout à la migration non poussée `20261208010000` : indicateur `paiements_simules_en_attente` de la console. **Décidé (10/12/2026)** : base de démonstration séparée (procédure `supabase/demo/LISEZMOI.md`). **Reste** : relecture SQL du lot 2, puis envoi avec accord explicite.

### Q-010 — Certifier une entreprise sans vérifier son IFU en ligne ?
- **Contexte** : Agent #6 (DT-027). Les documents (RCCM, IFU) sont lus et contrôlés, mais aucun service en ligne ne permet encore de vérifier l'IFU par programme. Sans cette vérification, l'entreprise reste « en attente ».
- **Options** : A) certifier sur documents conformes, puis revérifier chaque mois ; B) attendre une confirmation par un administrateur (vous) dans la console ; C) attendre un vérificateur en ligne par pays.
- **Recommandation de Claude Code** : B au lancement (peu d'entreprises au début, aucun faux certifié), A plus tard si le volume grossit.
- **Bloquant ?** non (le reste est codé)
- **Décision fondateur requise ?** oui

### Q-011 — Vérifier en ligne l'existence des employeurs (Agent #5) : quelle source, et avec quel effet ?
- **Contexte** : #5 est codé (DT-033). Il reconnaît déjà gratuitement les employeurs certifiés sur EliteJob. Pour les autres, il faut une source de recherche web (API de moteur de recherche), qui demande un compte et peut être payante au-delà d'un quota gratuit.
- **Options (source)** : A) pas de source pour l'instant (« non vérifiée » sauf employeur certifié EliteJob) ; B) ouvrir un compte chez un fournisseur de recherche web (compte et coût à votre charge) ; C) vérification manuelle par l'équipe dans la console.
- **Options (effet)** : 1) indicateur seulement, montré au recruteur ; 2) un employeur introuvable bloque N3.
- **Recommandation de Claude Code** : A + 1 au lancement (aucun compte à ouvrir, aucun candidat bloqué à tort), B plus tard si les recruteurs le demandent.
- **Bloquant ?** non
- **Décision fondateur requise ?** oui

### Q-012 — Recherche d'offres (Agent #24) : quels sites ou flux d'offres utiliser ?
- **Contexte** : #24 est codé (DT-034). Il ne lit que des flux RSS/Atom déclarés en base, et une source ne peut être activée qu'après vérification de ses conditions d'utilisation. Aucune source n'est réglée.
- **Options** : A) n'utiliser que des sites dont les conditions autorisent la reprise des annonces (ou qui l'accordent par écrit), à choisir par vous ; B) attendre et n'avoir que les offres publiées par les recruteurs inscrits ; C) passer des accords avec quelques cabinets ou sites de la zone pour recevoir leur flux.
- **Recommandation de Claude Code** : A pour 2 ou 3 sites que vous connaissez, puis C quand la plateforme aura des recruteurs. Rien n'est activé sans votre accord.
- **Bloquant ?** non
- **Décision fondateur requise ?** oui

### Q-013 — Relances des candidats (Agent #25) : comment recueillir leur accord, et à quel rythme ?
- **Contexte** : #25 est codé (DT-036). Il n'écrit qu'aux candidats qui ont donné leur accord, au plus une fois tous les 14 jours, avec un lien pour se désabonner. Il faut décider comment l'accord est demandé.
- **Options** : A) case séparée, non cochée par défaut, à l'inscription (le candidat choisit) ; B) case cochée par défaut ; C) accord inclus dans les CGU.
- **Recommandation de Claude Code** : A, et garder 14 jours entre deux messages. B et C sont fragiles au regard des 5 lois sur les données personnelles (accord libre et explicite) ; à confirmer par le juriste.
- **Bloquant ?** non (aucun message ne part sans accord)
- **Décision fondateur requise ?** oui
