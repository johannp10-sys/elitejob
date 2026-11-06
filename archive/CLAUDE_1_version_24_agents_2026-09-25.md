# ELITE JOB — Mémoire de projet (CLAUDE.md)

> Ce fichier est lu automatiquement par Claude Code au démarrage de chaque session dans ce dossier.
> Dernière mise à jour : **25/09/2026**, sur la base (1) des 4 documents de conception initiaux
> (`EliteJob_24_Agents_IA.pdf`, `EliteJob_Architecture_Parcours.html`, `EliteJob_Synthese_Strategique.pdf`,
> `Elite_Job_Investor_Pitch_corrige_7.pdf`) et (2) d'un état des lieux réel remonté par une session
> Claude Code ayant inspecté le code existant. **Ce fichier doit rester à jour à chaque session** —
> voir §0 pour l'état de développement réel et §8 pour la procédure.

## 0. État réel du développement (le plus important — à lire en premier)

- **Emplacement réel du code : `C:\dev\elitejob-claude`** — PAS le dossier OneDrive (l'écriture par
  shell y était bloquée, ce qui avait fait croire à une session précédente que rien n'existait).
- **Agents déjà implémentés** : #21 (Supabase), #19 (Juridique & Conformité), #1 à #4 (Certification
  N1-N4), #16 (Notification), #23 (Pipeline QAPS). ESLint configuré + tests de typage en place.
- **Base de données** : 3 migrations Supabase poussées, `local` = `remote` (aucun écart de schéma).
- **Avancement fonctionnel actuel** : préparation du module **Matching (Agents #9 à #12)** — en attente
  des 3 validations ci-dessous avant de démarrer le code.
- **3 validations en attente du fondateur avant de coder le Matching :**
  1. Structure de la table `offres` (champs `entreprise_id`, `nom_entreprise_externe`,
     `secteur`/`type_contrat` en texte libre).
  2. Ajout de la décision **DT-007** : l'Agent #24 tourne le lundi et le jeudi à heure fixe identique →
     garantit un délai max de 96h entre l'expiration d'une offre et sa suppression.
  3. Approche de test de la décision **DT-001** : un faux scoreur IA qui compte ses appels (sans appeler
     DeepSeek), testé sur ~1000 candidats fictifs dont une douzaine seulement correspond au filtre SQL.
- **Non résolu : le document `DT-005`** — référencé dans un échange antérieur (changements de
  tarification en paliers Bronze/Argent/Or/Diamant par pays, visibilité recruteur déverrouillée par
  Or/Diamant, passage à 26 agents au lieu de 24) mais jamais localisé ni confirmé. **Tant que son
  contenu n'est pas vérifié, les sections 3 et 5 ci-dessous (24 agents, paliers Base/Pro/Premium) restent
  la référence officielle.** Ne pas coder sur la base des paliers Bronze/Argent/Or/Diamant sans
  confirmation.

## 1. Vision & positionnement

EliteJob est une agence RH digitale et automatisée, positionnée comme **tiers de confiance** pour le
recrutement et la certification des talents en Afrique de l'Ouest : Sénégal, Côte d'Ivoire, et pays de
l'Alliance des États du Sahel (AES — Mali, Burkina Faso, Niger).

Problème adressé : forte présence de multinationales (BTP, Mines, Télécoms, Énergie) qui peinent à
trouver des cadres locaux certifiés → taux d'expatriation élevé (~12% en moyenne, 80%+ des
multinationales concernées). EliteJob se positionne comme solution de validation/audit/qualification
rapide des compétences locales.

Marché adressable total estimé : ~43,2M de personnes actives (CI ~13,1M, Sénégal ~6,2M, AES ~23,9M),
avec un objectif de pénétration progressif de 0,8% (an 1) à 7,5% (an 3).

## 2. Architecture QAPS (Qualification Agentic Pipeline System)

### 2.1 Principe général
24 agents IA, chacun exposé comme un **outil d'un serveur MCP**, orchestrés par un agent pipeline
central (#23). Deux pipelines (candidat / recruteur) qui ne se touchent qu'à deux endroits :
- la table de matching (Agent #10)
- la colonne `visible_recruteur` (déverrouillée par : N3 validé + pack actif)

### 2.2 Règle d'or (à ne jamais casser dans l'implémentation)
- Un candidat ne contacte **jamais** un recruteur en premier — c'est toujours le recruteur qui initie.
- Un recruteur ne voit **jamais** l'identité d'un candidat sans abonnement actif + révélation de profil
  (gratuite dans le quota, sinon 5 000 FCFA/profil).
- Les résultats de recherche recruteur affichent uniquement compétences + score — jamais nom/tél/email
  avant révélation.
- Visibilité recruteur = certification **N3 validée** ET pack candidat actif (Premium/Premium Plus).

### 2.3 Infrastructure cible (évolution actée)
- **Phase initiale** : AWS Lambda (Free Tier, région af-south-1 / Le Cap) — coût nul, ~1M req/mois
  offertes, Function URL (pas d'API Gateway), EventBridge pour le cron de sourcing (6h), déploiement
  via GitHub Actions.
- **Migration cible** : Oracle Cloud Infrastructure (OCI Free Tier), instances ARM Ampere "Always Free"
  (jusqu'à 4 cœurs / 24 Go RAM), conteneurs Docker — **pour s'affranchir de la limite de 15 min des
  fonctions Lambda**, bloquante pour le scraping continu de l'Agent #24.
- Services externes gratuits/managés : **Supabase** (PostgreSQL + Auth + Storage, 500 Mo), **DeepSeek
  API** (texte + Vision/OCR), paiements via **Wave / Orange Money / Stripe**, notifications par **Resend**
  (email) + push web.
- Aucun agent n'accède directement à la base : tout passe par l'Agent #21 (Supabase).

## 3. Les 24 agents IA (référence complète — ⚠️ voir §0 : un document non vérifié, DT-005, évoquerait
26 agents. Cette table à 24 reste la référence tant que DT-005 n'est pas localisé/confirmé.)

**Statut d'implémentation au 25/09/2026** (voir §0) : ✅ = codé dans `C:\dev\elitejob-claude`.

### Certification — 5 agents
| # | Nom | Rôle |
|---|---|---|
| 23 | ✅ QAPS Pipeline | Orchestrateur principal, enchaîne N1→N4, gère les suspensions 72h |
| 1 | ✅ Certif N1 — Identité | CNI/Passeport vs fiche vs CV, cohérence + orthographe. Faute détectée → correction payante 1 000 F |
| 2 | ✅ Certif N2 — Diplômes | Authenticité/cohérence des diplômes via DeepSeek Vision (OCR). Suspension 72h si incohérence |
| 3 | ✅ Certif N3 — Expériences | Croise avec N1+N2. **Point de passage critique : déverrouille la visibilité recruteur** |
| 4 | ✅ Certif N4 — Intégrité | Casier judiciaire + intégrité globale. Valide la certification complète |

### Vérification externe — 3 agents
| # | Nom | Rôle |
|---|---|---|
| 5 | Social Media | Vérifie entreprises déclarées (LinkedIn, FB, GMB, Twitter, Instagram). Appelé par N3 |
| 6 | Certif Recruteur | Vérifie RCCM/IFU par pays. Sert aussi à certifier les comptes recruteurs |
| 7 | Anti-Fraude | Détecte falsifications (cachets, signatures). Contrôle aléatoire 10% + sur suspicion. Peut escalader à un humain |

### Analyse — 2 agents
| # | Nom | Rôle |
|---|---|---|
| 8 | Analyse CV | Extraction structurée (compétences, expériences, diplômes, langues) |
| 9 | Scoring | Note 0–100, recalculée à chaque mise à jour du profil |

### Matching — 3 agents
| # | Nom | Rôle |
|---|---|---|
| 10 | 🔜 Matching | Compatibilité candidat ↔ offre. Point de jonction unique entre les deux pipelines — **en cours de préparation, bloqué sur 3 validations (voir §0)** |
| 11 | 🔜 Recommandation Offres | Push offres pertinentes en messagerie candidat, lien source externe uniquement, gratuit tous niveaux |
| 12 | 🔜 Recommandation Candidats | Suggère candidats au recruteur — filtre obligatoire : N3+ avec `visible_recruteur = true` |

### Communication — 4 agents
| # | Nom | Rôle |
|---|---|---|
| 13 | Chatbot Candidat | Assistance candidat (offres, certification, process) |
| 14 | Chatbot Recruteur | Aide à la publication d'offres et gestion candidatures |
| 15 | Rédaction (payant) | Génère CV perso (4 900 F), lettre motivation (3 900 F), mail recruteur (2 900 F), pack complet (9 900 F) |
| 16 | ✅ Notification | Bilans, relances 48h/72h, alertes suspension, confirmations paiement, expiration pack |

### Acquisition — 1 agent
| # | Nom | Rôle |
|---|---|---|
| 24 | Sourcing d'Offres | Veille continue multi-sources, dédoublonnage, classement (25 secteurs, 13 types de contrat), purge des offres périmées (+90j sans validation). **DT-007 : tourne lundi + jeudi à heure fixe → max 96h entre expiration et suppression d'une offre** |

### Transversal — 6 agents
| # | Nom | Rôle |
|---|---|---|
| 17 | Paiement | Stripe / Orange Money / Wave — toutes les transactions |
| 18 | Analytics | Statistiques & rapports, alimente les dashboards |
| 19 | ✅ Juridique & Conformité (AJC) | RGPD, CGU, consentement par pays (AES/CI/SN). Valide chaque nouvelle source de scraping de l'Agent 24 |
| 20 | Supervision & Auto-Scaling (ASA) | Surveille CPU/mémoire/requêtes, déclenche alertes/scaling |
| 21 | ✅ Supabase | Seul point d'accès à la base PostgreSQL. 3 migrations poussées, local = remote |
| 22 | DeepSeek Orchestrateur | Prompts versionnés, gestion tokens, bascule texte/Vision, files d'attente |

## 4. Parcours utilisateurs (cas concrets de référence)

### Parcours candidat (X)
J0 inscription (consentement pays) → J0 analyse CV (Agent 8+9) → J1 pipeline QAPS N1→N4 (upload CNI,
diplômes, attestations) → J2 matching entrant automatique gratuit dès profil compatible détecté → J2
déclenchement monétisation (3 chemins : rester gratuit N0-N2 / acheter Premium pour devenir visible /
commander des documents Agent 15) → J+30 relances si inactivité, disparition immédiate si pack expiré.

### Parcours recruteur (Y)
J0 inscription + certification entreprise (RCCM/IFU, anti-fraude) → J0 abonnement (4 paliers, quota de
profils révélables) → J1 recherche dashboard (résultats anonymes : compétences + score uniquement) →
J1 révélation profil (gratuite si quota dispo, sinon 5 000 F) → J1 prise de contact (Y initie, X peut
répondre) → J+30 renouvellement + rapport d'activité.

## 5. Modèle économique & tarifs (grille confirmée dans le pitch)

### Côté candidats
- Certification : Base 4 900 F, Pro 9 900 F, **Premium 16 900 F**, **Premium Plus 19 900 F**
  → seuls Premium et Premium Plus débloquent la visibilité recruteur.
- Correction faute N1 : 1 000 F
- CV personnalisé : 4 900 F · Lettre de motivation : 3 900 F · Mail recruteur : 3 900 F*
- Pack complet (CV+lettre+mail) : 9 900 F (au lieu de 11 700 F à l'unité)
- Simulation d'entretien IA : 14 900 F (produit de confirmation post-sélection, hors calcul minimaliste)

*⚠️ incohérence relevée entre documents : le mail recruteur est à 2 900 F dans la page HTML Architecture
et à 3 900 F dans le pitch investisseur — à trancher avant tout développement.*

### Côté recruteurs & entreprises
- Abonnements : 48 900 à 399 900 FCFA/mois selon palier (quota de profils révélables inclus)
- Révélation hors quota : 5 000 F/profil
- Certification entreprise : 24 900 F (tarif de lancement)
- Analyse Multi-CV (IA) : 9 900 F / lot jusqu'à 50 CV (tarif indicatif, à valider)
- Régie publicitaire (dès Année 2) : pop-up grands comptes ciblant décideurs identifiés, bannières
  grand public — tarifs positionnés ~50% sous les benchmarks LinkedIn Ads

### Projections financières (simulation, PAS un engagement — voir §6)
| Source | Année 1 | Année 2 | Année 3 | Total 3 ans |
|---|---|---|---|---|
| Certification candidats | 1,28 Md | 5,75 Md | 17,97 Md | 25,00 Md |
| Packs candidats | 1,08 Md | 4,04 Md | 10,11 Md | 15,23 Md |
| Certification entreprises | 0,003 Md | 0,02 Md | 0,07 Md | 0,09 Md |
| Abonnements recruteurs | 0,12 Md | 0,87 Md | 2,92 Md | 3,91 Md |
| Régie publicitaire | 0 | 0,29 Md | 0,86 Md | 1,15 Md |
| **TOTAL** | **~2,48 Md** | **~10,98 Md** | **~31,93 Md** | **~45,38 Md FCFA** |

(Toutes les hypothèses sous-jacentes — taux de conversion, % décideurs, prix moyens — sont marquées
« à confirmer avec Johann » dans le pitch source : **ce ne sont pas des chiffres validés**, à traiter comme
des hypothèses de travail tant qu'elles n'ont pas été revalidées.)

## 6. Volet juridique / conformité

- Traçabilité stricte en base (Supabase) : ID utilisateur, IP, horodatage UTC, version exacte des CGU
  acceptées, gestion des mises à jour incrémentales des CGU.
- Consentement séparé et explicite pour les données sensibles (pièce d'identité, casier judiciaire),
  autorisant l'analyse IA (DeepSeek Vision), conforme ARTCI (Côte d'Ivoire), CDP (Sénégal), et
  réglementations AES.
- Positionnement : EliteJob = tiers de confiance technique / prestataire d'aide à la certification.
  Ne garantit **pas** l'embauche. Le recruteur reste seul décisionnaire. Pas de remboursement en cas de
  fausse déclaration avérée détectée par l'Agent Anti-Fraude (#7).

## 7. Ce qui reste ouvert / à trancher

1. **DT-005 introuvable** (voir §0) : contiendrait un passage à des paliers Bronze/Argent/Or/Diamant
   par pays et à 26 agents. Tant qu'il n'est pas localisé et son contenu confirmé par le fondateur, la
   grille Base/Pro/Premium/Premium Plus (§5) et les 24 agents (§3) restent la référence.
2. **3 validations bloquant le développement du Matching (#9-#12)** — voir détail en §0 : structure de
   la table `offres`, décision DT-007 (cadence Agent #24), approche de test DT-001 (faux scoreur IA).
3. Incohérence tarif "mail recruteur" (2 900 F vs 3 900 F) — cf. §5.
4. Hypothèses financières non validées en interne (marquées "à confirmer avec Johann" dans le pitch) :
   prix moyen abonnement recruteur (90 000 F/mois retenu par défaut), taux de conversion
   certification→abonnement (100% supposé), % de décideurs/seniors ciblés par la régie pub (5%).
5. Le "Sourcing au Succès" (10% du salaire annuel) est mentionné comme volontairement exclu des
   projections — à statuer si ce modèle doit être intégré.
6. Le "Marché resserré" (SARL/SA, ~45 000 sur la zone) vs "Marché large" (~150-300k entreprises
   formelles) donnent des lectures de pénétration très différentes (13% vs 2-4% en Année 3) — choisir la
   base de référence retenue officiellement.

## 8. Comment travailler sur ce projet avec Claude Code

- Ce fichier CLAUDE.md doit se trouver à la racine du dossier de code réel, **`C:\dev\elitejob-claude`**
  (pas OneDrive), pour être chargé automatiquement à chaque session.
- Mettre à jour ce fichier à chaque décision structurante (validation d'un des 3 points en attente,
  localisation/contenu de DT-005, nouvel agent codé, migration Supabase supplémentaire) — sinon la
  "mémoire" redevient obsolète, comme cela s'est déjà produit une fois (voir §0).
- **Prochaine étape immédiate** : obtenir du fondateur les 3 validations listées en §0/§7 pour débloquer
  le code du Matching (#9-#12).
- Étapes suivantes une fois le Matching débloqué : (1) agents #13/#14 (chatbots), (2) agent #17
  (Paiement), (3) agent #24 (Sourcing d'Offres, avec la cadence DT-007), (4) reste des agents
  transversaux (#18, #20, #22).

---
*Document mis à jour le 25/09/2026 à partir (1) des 4 fichiers de conception initiaux fournis par le
fondateur (Patrick) — EliteJob_24_Agents_IA.pdf, EliteJob_Architecture_Parcours.html,
EliteJob_Synthese_Strategique.pdf, Elite_Job_Investor_Pitch_corrige_7.pdf — et (2) d'un état des lieux
réel du code remonté par une session Claude Code locale (emplacement `C:\dev\elitejob-claude`, agents
implémentés, migrations Supabase, 3 validations en attente sur le Matching).*
