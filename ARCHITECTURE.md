# Elite Job — Carte de la plateforme et architecture logicielle

> Mise à jour : 06/11/2026. Document vivant : à actualiser à chaque agent codé, migration ou décision (voir CLAUDE.md §8).
> Légende : ✅ codé et testé · 🟡 partiel ou bouchon · ⬜ à construire · 🔒 décision du fondateur.
> Les schémas utilisent Mermaid : GitHub les affiche directement.
> Détails complémentaires : `BACKEND_SPEC.md` (schéma, formules, endpoints), `DECISIONS_TECHNIQUES.md` (DT-001 à DT-016), `GRILLE_TARIFAIRE_A_VALIDER.md` (prix indicatifs), `SECURITE_A_TRAITER_EN_FIN_DE_PROJET.md`.

## 1. Vue d'ensemble

```mermaid
flowchart TB
  subgraph Utilisateurs
    CAND["Candidats"]
    REC["Recruteurs"]
    ADM["Super-administrateur et équipe"]
  end

  subgraph Front["Interfaces (🟡 pages web/ codées, non hébergées)"]
    WEB["Site web candidat et recruteur"]
    CONSOLE["Console du super-administrateur"]
    API["API recruteur (Platinium)"]
  end

  subgraph AWS["AWS af-south-1 — Lambda (DT-003)"]
    GW["Passerelle et authentification<br/>(⬜ double authentification, jeton vérifié, acteur jamais fourni par le client)"]
    CORE["Monolithe modulaire — agents (DT-002)"]
    A21["Agent 21 — seul accès à la base (DT-005)"]
    A22["Agent 22 — seul accès à l'IA (DT-012)"]
    SEC["Coffre de secrets<br/>(clés jamais dans le code)"]
  end

  OCI["OCI Ampere — Agent 24 sourcing d'offres (⬜ DT-003, DT-007)"]
  DB[("Supabase eu-west-1<br/>Postgres, RLS sans policy (DT-004)")]
  IA["DeepSeek texte et Vision"]
  PAY["Agrégateur(s) de paiement<br/>(PayDunya, DT-044 ; un par pays possible)"]
  COM["E-mail (Brevo), code du téléphone par WhatsApp (Meta, à brancher ; SMS Orange en option), messagerie interne (table messages_internes, A5, migration non poussée)"]

  CAND --> WEB
  REC --> WEB
  REC --> API
  ADM --> CONSOLE
  WEB --> GW
  API --> GW
  CONSOLE --> GW
  GW --> CORE
  CORE --> A21
  CORE --> A22
  A21 --> DB
  A22 --> IA
  CORE --> COM
  CORE <--> PAY
  OCI --> A21
  SEC -.-> A21
  SEC -.-> A22
  SEC -.-> PAY
```

**Principes non négociables**
- Un seul accès à la base : l'Agent #21, avec la clé `service_role` (RLS activé, aucune policy). Un seul accès à l'IA : l'Agent #22. Imposé par des barrières ESLint.
- La sécurité des accès se gère côté serveur AWS (décision du fondateur, 21/10/2026). La base garde ses protections comme seconde barrière.
- Jamais de mot de passe, clé ou jeton en clair dans le code ; les clés vivent dans un coffre de secrets.
- Aucun prix codé en dur : tout est lu dans les tables de grille, modifiable à tout moment par le super-administrateur, effet immédiat, historique conservé.
- Anonymat des candidats jusqu'à la révélation ; non-remboursement universel avec consentement avant tout paiement ; pas de paiement confirmé, pas de service.
- Devise XOF aujourd'hui ; extension à toute l'Afrique prévue (pays, devises et agrégateurs gérés par l'administrateur, lot 2).

## 2. Les agents (monolithe modulaire, `src/agents/<groupe>/agent-N-nom/`)

```mermaid
flowchart LR
  subgraph CERT["Certification"]
    A1["1 Identité ✅"]
    A1a["1a Capture d'identité 🟡"]
    A2["2 Diplômes ✅"]
    A3["3 Expériences ✅"]
    A4["4 Intégrité ✅"]
    A23["23 Orchestrateur ✅"]
  end
  subgraph MATCH["Matching"]
    A9["9 Scoring ✅"]
    A10["10 Matching ✅"]
    A11["11 Reco offres ✅"]
    A12["12 Reco candidats ✅"]
  end
  subgraph TRANS["Transversal"]
    A19["19 Consentements 🟡"]
    A21["21 Supabase ✅"]
    A22["22 DeepSeek 🟡"]
  end
  A16["16 Notification 🟡"]
  A23 --> A1
  A23 --> A2
  A23 --> A3
  A23 --> A4
  A1 --> A1a
  A10 --> A9
  A11 --> A10
  A12 --> A10
  A1 --> A22
  A2 --> A22
  A3 --> A22
  A4 --> A22
  A1 --> A21
  A10 --> A21
  A23 --> A16
```

| Domaine | Agents | État |
|---|---|---|
| Certification (niveaux 1 à 4) | #1, #1a, #2, #3, #4, orchestrés par #23 | ✅ codés ; vérificateurs IA réels branchés par le routeur le 17/12/2026 (niveau en attente tant que l'IA ne peut pas conclure) |
| Matching | #9 scoring, #10 matching (≤ 50 candidats scorés, DT-001/010), #11, #12 ; #11 lancé par une tâche planifiée qui recommande chaque nouvelle offre une fois (DT-056) | ✅ ; scoreur IA réel prêt (passe par le routeur), non branché dans #10 |
| Transversal | #21 accès base et stockage privé des pièces (liens temporaires de 10 minutes, 17/12/2026), #19 consentement non-remboursement, #22 DeepSeek (routeur IA par tâche et orchestration en parallèle codés le 16/12/2026 ; verrou levé seulement par une acceptation des CGU avec clause IA, DT-011/012/017/022) | ✅ / 🟡 |
| Anti-fraude | #7 filtre des commentaires des recruteurs : le code bloque les contacts, l'IA confirme, le doute va à une relecture humaine ; branché dans #12 (DT-026). Falsifications de documents : à faire | 🟡 codé, route IA en base le 17/12/2026 |
| Analyse de CV | #8 superviseur, #8a extraction (secteurs, compétences, expériences, diplômes, séniorité), #8b diagnostic gratuit ; une lecture IA « analyse-cv » sans identité (DT-025) | ✅ codé, route IA en base le 17/12/2026 |
| Écran candidat | `web/depot-pieces.html` : photo guidée de la pièce d'identité, CV et autres pièces, envoi direct dans l'espace privé ; API `src/api/` (préparer, soumettre) sur une URL de fonction Lambda (DT-024) | ✅ |
| Site public et application | `web/index.html` (accueil pour ordinateur : recherche d'offres, certification, services, avis, aide) et `web/app/` (application téléphone installable, PWA : onglets en bas, hors connexion, à emballer pour Android et iOS) ; offres et listes publiques par `connexion/referentiel` et `connexion/offres` (DT-045) | ✅ codés le 18/12/2026, à héberger |
| Espaces candidat et recruteur | `web/connexion.html` (code de 6 chiffres reçu par email), `inscription-candidat.html`, `inscription-recruteur.html` (une case : CGU du pays), `espace-candidat.html` (palier, niveaux, statistiques #18, commentaires filtrés, offres #11, services et commandes), `espace-recruteur.html` (entreprise, abonnement, offres, candidats anonymisés #12, réactions et commentaires #7, révélations, services et commandes) ; API `src/api/espaces.ts` sur la même fonction Lambda (DT-040) | ✅ codés le 18/12/2026, à héberger |
| Communication | #16 notifications : e-mails par Brevo, code du téléphone par WhatsApp (Meta, DT-058 : point d'entrée seulement, simulé sans réglage ; SMS Orange gardé en option, non branché par défaut, DT-023) ; messagerie interne réelle (table `messages_internes`, section « Mes messages » de l'espace candidat), une simulation n'est jamais comptée comme un envoi (DT-055, migration `20261220060000` non poussée) | 🟡 |
| Paiement | #17 : facture calculée par la base (grille, palier en delta), page de paiement de l'agrégateur, notification signée, activation des services ; adaptateur de démonstration et adaptateur PayDunya codés (DT-018, DT-020, DT-044) | 🟡 codé, migration en base |
| Certification des recruteurs | #6 : depuis le 21/12/2026 (DT-059), entreprise = attestation IFU seule, lue par l'IA puis vérifiée en ligne sur le site officiel du pays déclaré (DT-037), plus de RCCM ; ONG ou association = agrément (ou procès-verbal) + statuts lus par l'IA (route `analyse-structure`), certifiée sur documents ; Mali : portail NIF de la DGI, Niger : numéro RCCM demandé au recruteur (DT-065) ; DT-066 : numéro et nom sur un site officiel suffisent (impôts, puis registre : IDU en Côte d'Ivoire, fichier RCCM au Burkina Faso, OHADA au Niger), seule une fin d'activité affichée bloque, statut affiché visible dans la console (onglet « Entreprises ») ; responsable du compte vérifié avant toute demande (pièce d'identité par #1a avec la capture guidée, code WhatsApp, email), exigé par la base ; ancien chemin RCCM + IFU gardé pour les anciennes demandes (DT-027) | 🟡 codé ; migration `20261222062011` appliquée le 22/12/2026 |
| Rédaction payante | #15 : CV, lettre, mail rédigés contre un paiement, à partir du CV seul, sans rien inventer ; table `redactions` proposée (DT-028) | 🟡 codé, migration en base |
| Aide en ligne | #13 candidats, #14 recruteurs : réponses tirées des seules fiches validées par le fondateur, prix lus dans la grille, doute = pas de réponse et question notée (DT-029) | 🟡 codé, fiches à valider |
| Pack RH | #26a conseils d'entretien gratuits ; #26b simulation d'entretien payante (questions, réponses, évaluation), une session par paiement (DT-030) | 🟡 codé, migration en base |
| Statistiques | #18 : compteurs du candidat, tableau de bord du fondateur, historique IFU ; agrégés par la base, aucune identité (DT-031) | 🟡 codé, migration en base |
| Supervision | #20 : santé des appels IA, plafond de dépense du jour, priorités et admission des tâches (DT-032) | 🟡 codé, branché dans le routeur IA |
| Présence des employeurs | #5 : employeur certifié sur EliteJob, sinon recherche web publique + jugement IA ; recherche par Tavily ; indicateur sans effet sur N3 (DT-033, DT-039) ; appelé par #23 après chaque niveau 3 validé, résultat dans `presences_employeurs`, jamais de recherche web pour une entreprise au nom du candidat (DT-056) | 🟡 codé, clé de recherche facultative ; affichage au recruteur à faire |
| Recherche d'offres | #24 : base de sites d'offres par pays, découverte par recherche web, robots.txt respecté, flux RSS/Atom ou pages lues par l'IA (DT-038), offres connues écartées avant l'IA, tri IA contrôlé par le code (25 secteurs, 13 types de contrat), purge à chaque session (DT-034) | 🟡 codé, migration en base |
| Juridique | #19 : base `juridique` séparée (lois découpées en articles, règles validées par le fondateur, brouillons de CGU et de confidentialité, journal des questions), réponses aux agents et brouillons toujours fondés sur des articles cités (DT-035) | 🟡 codé, lois à importer, CGU à valider par le fondateur |
| Activation | #25 : relances internes des candidats par segment, prévues par les CGU acceptées à l'inscription, 1 message / 14 jours au plus, campagne validée par un administrateur, lien de désabonnement (DT-036) ; campagnes validées envoyées par une tâche planifiée (DT-056) | 🟡 codé, migration en base |

⚠️ Tant que le filtre de commentaires (#7) est un bouchon qui laisse tout passer, aucun commentaire de recruteur ne doit atteindre un vrai candidat.

## 3. Carte de la base (Supabase : 22 tables en production, 26 avec le lot 2 non poussé ; 3 vues)

```mermaid
flowchart TB
  subgraph ID["Candidats et certification"]
    candidats
    certifications_niveaux
    corrections_cv
    verifications_contact
    profils_candidats
  end
  subgraph RECR["Recruteurs et matching"]
    entreprises
    comptes_recruteurs
    reactions_profil
    offres
  end
  subgraph TARIF["Tarification (modifiable par l'admin)"]
    grille_tarifaire
    grille_analyse_multi_cv
    historique_prix
  end
  subgraph FIN["Finance"]
    commandes
    commandes_evenements
    abonnements_recruteurs
    revelations_profil
    transactions
    transactions_evenements
    fournitures_service
    releves_agregateur
    versements_agregateur
    ecarts_traitement
  end
  subgraph EQ["Équipe de la plateforme"]
    utilisateurs_plateforme
    droits_plateforme
    utilisateurs_droits
    journal_admin
  end
  candidats --> certifications_niveaux
  candidats --> corrections_cv
  candidats --> profils_candidats
  entreprises --> comptes_recruteurs
  comptes_recruteurs --> reactions_profil
  candidats --> reactions_profil
  candidats --> commandes
  entreprises --> commandes
  commandes --> transactions
  commandes --> commandes_evenements
  transactions --> abonnements_recruteurs
  abonnements_recruteurs --> revelations_profil
  candidats --> transactions
  entreprises --> transactions
  transactions --> transactions_evenements
  transactions --> fournitures_service
  transactions -. rapprochement .-> releves_agregateur
  releves_agregateur -. contrôle .-> versements_agregateur
  utilisateurs_plateforme --> utilisateurs_droits
  utilisateurs_droits --> droits_plateforme
  utilisateurs_plateforme --> journal_admin
  grille_tarifaire --> historique_prix
  grille_analyse_multi_cv --> historique_prix
```

**Lot 2 Finance (migrations écrites le 07/11/2026, poussées le 17/12/2026)** : `pays` (devise, palier, état en préparation / ouvert / fermé, remplace toutes les listes de pays codées en dur), `agregateurs` (dont « demo », simulé et inactif par défaut), `agregateurs_pays`, `baremes_frais` (versionné par date, vide au départ). Devise, quantité et indicateur « simulée » sur les transactions ; états : revenus par service (brut, frais réels ou estimés, net attendu), synthèse des versements.

**Phase 5 (migration `20261208010000`, écrite le 08/12/2026, poussée le 17/12/2026)** : `commandes` (un panier = un paiement chez l'agrégateur, une transaction par ligne), `commandes_evenements`, `abonnements_recruteurs` (30 jours, quota figé à la souscription), `revelations_profil` (au titre du quota OU payée). Statuts d'une commande : en attente ou réussie, jamais expirée ; seule la confirmation de l'agrégateur la change (`fn_confirmer_paiement`, idempotente, montant et devise contrôlés, DT-020) ; activation des services à la confirmation ; console : `fn_admin_tableau_de_bord`, `fn_admin_fil_activite` (droit `console.lire`).

Vues financières (droits de l'appelant) : `v_ecarts_rapprochement`, `v_paiements_sans_service`, `v_services_sans_paiement_valide`.

**Garde-fous en base** : transactions non supprimables, champs financiers figés, statut définitif ; journaux, historiques et relevés en ajout seul ; super-administrateur unique, jamais supprimé ni désactivé ; une fourniture par transaction ; cohérence de la grille vérifiée à la fin de la transaction ; accès réservé au `service_role`.

## 4. Flux principaux

### Paiement et fourniture de service (DT-020)
```mermaid
sequenceDiagram
  participant C as Client inscrit
  participant B as Backend (Agent 17)
  participant P as Agrégateur
  participant D as Base
  C->>B: choisit ses services (panier)
  B->>D: fn_creer_commande : prix lus dans la grille, palier en delta, commande en_attente
  D-->>C: facture (lignes et total)
  C->>B: valide le panier
  B->>P: ouvre le paiement (référence de la commande, montant)
  C->>P: choisit le moyen (Orange, Moov, Wave...), numéro, code OTP
  P-->>B: notification signée (client, montant, statut)
  B->>B: vérifie la signature (adaptateur)
  B->>D: fn_confirmer_paiement : montant et devise contrôlés, statut reussi
  D->>D: active chaque ligne (fourniture, palier payé, abonnement, révélation)
  D-->>C: services activés
  P-->>D: plus tard : relevés et versement groupé (3 jours à 1 semaine)
  D->>D: rapprochement par commande, écarts, contrôle du versement
```
Services offerts : possibles uniquement par le super-administrateur, motif obligatoire, comptés à part.

### Certification d'un candidat
Inscription et consentement → Agent #1 (identité, CV) → #2 diplômes → #3 expériences (tarif figé par `tariff_country`, DT-008) → #4 casier (identité d'abord, mention = rejet définitif, DT-013/014) → #23 arbitre, plafonne au palier payé → #16 notifie. La visibilité recruteur exige le niveau Or ou Diamant.

### Matching
Offre → pré-filtrage SQL (normalisé, DT-001) → ≤ 50 candidats scorés par l'IA (#22) → recommandations anonymisées (#12) ; les candidats reçoivent des offres gratuites (#11).

## 5. Console du super-administrateur (couche serveur et écran codés le 18/12/2026, DT-043)

Écran `web/console.html`, API `src/api/console.ts` (`/api/console/...` sur la même fonction Lambda). Connexion : code email puis code d'une application d'authentification (double vérification), session de 2 heures ; onglets selon les droits du membre, dont « Métiers et listes » (listes de référence, DT-063, 25/12/2026).

| Module | Contenu | Droit | État |
|---|---|---|---|
| Équipe | créer des comptes, affecter des droits, désactiver | super-administrateur seul | ✅ |
| Prix | prix, quotas, tranches, utilisateurs inclus ; historique | `prix.modifier`, `prix.lire`, `historique.lire` | ✅ |
| Finance | état des paiements ; **ce que chaque service rapporte (brut, frais, net attendu, versé, écart)** ; liste des paiements filtrable ; services offerts ; écarts ; contrôle des versements ; transactions simulées à part | `finance.lire`, `finance.rapprocher` | ✅ |
| Pays, agrégateurs, barème de frais, devises | ajouter un pays (ouverture contrôlée), plusieurs agrégateurs, frais saisis plus tard, devises | `pays.gerer`, `agregateurs.gerer`, `frais.gerer` | ✅ couche serveur (en base) |
| Tableau de bord et fil d'activité | inscriptions, paiements (confirmés, en attente de confirmation), abonnements actifs ou qui expirent ; fil des événements depuis le dernier reçu (temps réel par interrogation ; Supabase Realtime à l'arrivée de l'écran) | `console.lire` | ✅ couche serveur (en base) ; maquette validée le 08/12/2026 |
| Journaux | journal d'administration (qui, quoi, quand), en lecture seule | `historique.lire` | ✅ |
| IA | routes par tâche, modèles, coûts des dernières 24 h ; changer le modèle d'une tâche | `ia.journal.lire`, `ia.routes.modifier` | ✅ |
| Avis (DT-042) | relire, publier ou retirer les avis | super-administrateur seul | ✅ |
| CGU | versions publiées ; publier une version validée (empreinte du texte) | `cgu.publier` | ✅ |
| Entreprises, candidats, réglages des autres agents | voir QUESTIONS.md Q-005 | à définir | ⬜ |

## 6. Hébergement et environnements

| Élément | Où | État |
|---|---|---|
| Backend (agents) | AWS Lambda, af-south-1, limite 15 min | ⬜ non déployé |
| Agent #24 sourcing | OCI Ampere (sessions de 3 h 30 au plus), lundi et jeudi à heure fixe ; point d'entrée `lancer.ts` | 🟡 codé, à déployer |
| Tâches planifiées (AWS) | relance des paiements toutes les 5 min (`agent-17-paiement/relancer.ts`) ; purge des CV de l'analyse multi-CV chaque jour (`analyse-multi-cv/purger.ts`) ; recommandation des nouvelles offres toutes les 15 min (`agent-11-recommandation-offres/lancer.ts`, DT-056) ; envoi des campagnes validées toutes les 15 min (`agent-25-activation/lancer.ts`, DT-056) | ⬜ à installer par le fondateur ou son prestataire |
| Base | Supabase eu-west-1, projet « Elite Job » (plan gratuit, restauré le 06/11/2026 après mise en pause) | ✅ 44 migrations en base le 22/12/2026 (les 3 dernières, `20261222061224`, `20261222062011`, `20261222062019`, appliquées le 22/12/2026) ; détail ancien : 29 migrations (11 le 06/11/2026, 8 puis 9 le 17/12/2026 : `20261217010000` à `20261217090000`, 1 le 18/12/2026 : `20261218010000_espaces_connexion.sql` (espaces DT-040, analyse multi-CV DT-041, avis DT-042, console DT-043) ; droits des rôles vérifiés le 06/11/2026 |
| Code | GitHub, dépôt privé `johannp10-sys/elitejob`, branche `main` | ✅ à jour |
| Tests | `npm test` : 287 tests sur Postgres en mémoire (PGlite) qui rejoue toutes les migrations ; `tsc` et `eslint` propres | ✅ |
| IA | DeepSeek via le routeur de l'Agent #22 uniquement ; clause CGU requise (DT-011) | 🟡 branchée sur la certification (17/12/2026), clé `DEEPSEEK_API_KEY` à définir par le fondateur |

### Migrations
| Fichier | Contenu | En base |
|---|---|---|
| 20260916000000 à 20260925010000 (5) | schéma initial, certification, corrections CV, matching, identité | ✅ poussées |
| 20260926000000 | correction CV niveau 1 | ✅ poussée le 06/11/2026 |
| 20260926010000 | prix de base | ✅ poussée le 06/11/2026 |
| 20260926020000 | grille complète, analyse multi-CV, historique | ✅ poussée le 06/11/2026 |
| 20260926030000 | équipe de la plateforme | ✅ poussée le 06/11/2026 |
| 20260926040000 | flux financier | ✅ poussée le 06/11/2026 |
| 20260926050000 | durcissement (accès, journaux, index) | ✅ poussée le 06/11/2026 |
| 20261107010000 | lot 2 : pays gérés par l'administrateur | ✅ poussée le 17/12/2026 |
| 20261107020000 | lot 2 : agrégateurs et barème de frais | ✅ poussée le 17/12/2026 |
| 20261107030000 | lot 2 : devise, quantité, transactions simulées | ✅ poussée le 17/12/2026 |
| 20261107040000 | lot 2 : états financiers | ✅ poussée le 17/12/2026 |
| 20261208010000 | lot 2 phase 5 : commandes, confirmation par l'agrégateur, abonnements, révélations, console | ✅ poussée le 17/12/2026 |
| 20261210010000 | lot 2 : corrections de la relecture SQL (anonymat à la confirmation, anomalies de paiement, droits d'exécution, frais, index) | ✅ poussée le 17/12/2026 |
| 20261211010000 | avoirs (DT-021) : émission automatique sur anomalie, 12 mois, déduits d'office à la facture, complément chez l'agrégateur, console et états financiers | ✅ poussée le 17/12/2026 |
| 20261216010000 | étape 1 (DT-017, DT-022) : versions et acceptations des CGU, création de compte candidat liée aux CGU en vigueur, autorisation d'analyse IA, modèles et routes IA (historique), journal des appels IA sans contenu | ✅ poussée le 17/12/2026 |
| 20261220060000 | contrôle des agents du 20/12/2026 (DT-055) : CV déposés et leur état (`cv_certification`), écriture groupée de l'analyse du CV, messagerie interne (`messages_internes`), issue des sollicitations (`sollicitations_issues`) | ✅ appliquée le 20/12/2026 à 20:20 (canal, sur accord du fondateur) |
| 20261220070000 | déclenchements automatiques (DT-056) : présence de l'employeur (`presences_employeurs`), offres à recommander (`recommandations_offres`), campagnes à envoyer | ✅ appliquée le 20/12/2026 à 20:20 (canal, sur accord du fondateur) |
| 20261222061224 | contre-audit de la PR n° 10 (DT-057) : version de chaque dépôt de CV et analyse dépassée refusée, reprise des destinataires en échec (`sollicitations_essais`) et résultat des campagnes, boîte de messages par pages | ✅ appliquée le 22/12/2026 (fichier ex-20261220080000) |
| 20261222062011 | vérification des recruteurs (DT-059) : type de structure, demande sans RCCM (IFU, ou agrément + statuts), cases email / WhatsApp / pièce du responsable remises à faux au changement, code WhatsApp du responsable, demande refusée tant que le responsable n'est pas vérifié, route IA `analyse-structure` | ✅ appliquée le 22/12/2026 (fichier ex-20261221010000) |
| 20261222062019 | sites de vérification des entreprises (DT-060) : Mali, portail NIF de la DGI (`dgi.gouv.ml/nif`, ancien domaine faux désactivé) ; Niger, recherche par nom au portail RCCM de l'OHADA (nouveau type `registre_entreprises`) ; route IA `verification-registre` | ✅ appliquée le 22/12/2026 (fichier ex-20261221020000) |
| 20261225010000 | corrections de l'audit du 25/12/2026 (DT-062) : refus de repayer un service, une page de paiement par commande, double paiement tracé, 5 essais à la console, révélation réservée aux entreprises certifiées, IFU unique par compte certifié ; DT-064 : un seul paiement par service entre deux commandes, identité et demandes de certification versionnées, seconde lecture des conseils #26a ; DT-065 : service non livré si l'avoir a déjà servi, un RCCM certifié = un compte | ⏳ à relire par le fondateur, non envoyée |
| 20261225020000 | listes de référence (DT-063) : `referentiel_niveaux_diplome`, `referentiel_termes`, `referentiel_termes_noms`, `referentiel_metiers_secteurs`, `referentiel_metiers_cadres`, fonctions de reconnaissance et de console ; DT-064 : statut de chaque diplôme lu, seul « obtenu » compte ; **non envoyée en base** |
| 20261225030000 | contenu des listes de référence (DT-063) ; **non envoyée en base** |
| 20261225040000 | sites officiels par numéro (DT-066) : impôts du Niger, annuaire IDU, fichier national RCCM du Burkina Faso, page de recherche du Sénégal ; statut affiché par le site gardé sur la demande (`statut_site`), lu par `fn_admin_statuts_entreprises` ; **non envoyée en base** |

Contrôle fait le 06/11/2026 sur la vraie base : anon et authenticated ne lisent ni les transactions ni les vues et ne peuvent pas appeler les fonctions d administration ; seul service_role y accède. **Super-administrateur créé le 06/11/2026** (`fn_creer_super_admin`) : Johann MOUTOME, fondateur et promoteur, manager@elitejob.online. Aucune connexion branchée pour l instant.

## 7. Prochaines briques (ordre proposé, mis à jour le 15/12/2026 — détail : `PLAN_RELANCE.md`)
1. ✅ Envoi des 6 migrations dans Supabase et création du super-administrateur (faits le 06/11/2026).
2. Lot 2 Finance : ✅ phases 1 à 6, relecture SQL et avoirs (migrations `20261107…` à `20261211010000`) ; ✅ envoyées en base le 17/12/2026.
3. ~~Adaptateur de l'agrégateur réel~~ : PayDunya codé le 18/12/2026 (DT-044) ; InTouch en attente de réponse pour le Burkina et le Mali.
4. ✅ **Codé le 16/12/2026, migration en base le 17/12/2026** (branche `claude/etape1-routeur-cgu`). **Routeur de modèles IA dans l'Agent #22** (DT-022, orchestration maison choisie le 16/12/2026) : routage selon la difficulté de la tâche (Flash, escalade vers Pro si la réponse est insuffisante), deepseek-flash par défaut, deepseek-v4-pro pour la rédaction et le juridique, Kimi K3 en secours, bascule automatique, journal des coûts, routes modifiables depuis la console. **Avec l'enregistrement de l'acceptation des CGU à l'inscription** (versions + `acceptations_cgu`, DT-017), que #22 lit pour lever son verrou.
5. **Certification réelle des candidats** (N1 à N4 : ✅ vérificateurs IA de #1 à #4 branchés sur le routeur le 17/12/2026 ; ✅ stockage privé des pièces, liens temporaires et lecture des CV PDF/Word le 17/12/2026 ; ✅ envoi SMS (Orange) et email (Brevo) le 17/12/2026 ; ✅ écran d'envoi des pièces le 17/12/2026, DT-024 ; reste : mise en ligne), puis ✅ **#8** analyse de CV (#8a, #8b, 17/12/2026, DT-025 ; route IA en base le 17/12/2026), puis ✅ **#7** filtre des commentaires (17/12/2026, DT-026), puis ✅ **#6** certification des recruteurs (17/12/2026, DT-027 ; IFU vérifié en ligne par pays, DT-037), ✅ #15 rédaction payante (17/12/2026, DT-028), ✅ #13/#14 aide en ligne (17/12/2026, DT-029), ✅ #26 Pack RH (17/12/2026, DT-030), ✅ #18 statistiques (17/12/2026, DT-031), ✅ #20 supervision (17/12/2026, DT-032), ✅ #5 présence des employeurs (17/12/2026, DT-033), ✅ #24 recherche d'offres (17/12/2026, DT-034).
6. ✅ **Agent #19 Juridique** avec sa base dédiée (schéma `juridique`), codé le 17/12/2026 (DT-035) ; à finir avant la mise en ligne (DT-017) : CGU par pays d'après les 5 lois, versions et mises à jour, engagements des recruteurs sur les données des candidats (dans leurs CGU, pas de contrat séparé), veille juridique ; validation par le fondateur (pas d'avocat).
7. 🟡 Console : ✅ authentification à double vérification (code email + application d'authentification), acteur pris dans la session, et écran codés le 18/12/2026 (DT-043) ; reste l'hébergement (même fonction Lambda que les espaces).
8. ✅ **Espaces candidat et recruteur** (18/12/2026, DT-040) : connexion par code email, inscription, tableaux de bord ; migration `20261218010000` en base le 18/12/2026 (elle contient aussi l'analyse multi-CV, les avis et la console) ; ✅ écrans du diagnostic CV, des conseils RH, de la simulation d'entretien, de l'analyse multi-CV, des avis et de l'aide en ligne, design aligné sur elitejob.online ; reste l'écran des documents de l'entreprise (#6) et l'hébergement.
9. ✅ **#25 Marketing** (relances internes, 17/12/2026, DT-036) ; réseaux sociaux confiés à l'agence IA du fondateur.
10. Revue de sécurité complète en fin de projet (décision du fondateur).

## 8. Points ouverts
Voir `QUESTIONS.md` : agrégateur réel à choisir (Chariow abandonné, DT-018) ; devise du Nigeria, paiement « expiré » devenant « réussi », double authentification, durée de conservation des journaux, utilisateurs inclus de Bronze à Diamant, conception de l'API Platinium.
