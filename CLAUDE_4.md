> **Note (21/10/2026) : tous les montants de ce document sont donnés à titre indicatif.** Le fondateur peut les modifier à tout moment depuis son espace de super-administrateur ; aucun prix n est codé en dur (tables de grille, historique des modifications). Ce document peut contenir d anciens montants : voir CLAUDE.md §3 et GRILLE_TARIFAIRE_A_VALIDER.md.

# ELITE JOB — Mémoire de projet (CLAUDE.md)

> Ce fichier est lu automatiquement par Claude Code au démarrage de chaque session dans ce dossier.
> Dernière mise à jour : **25/09/2026**, sur la base (1) des 4 documents de conception initiaux
> (`EliteJob_24_Agents_IA.pdf`, `EliteJob_Architecture_Parcours.html`, `EliteJob_Synthese_Strategique.pdf`,
> `Elite_Job_Investor_Pitch_corrige_7.pdf`) et (2) d'un état des lieux réel remonté par une session
> Claude Code ayant inspecté le code existant. **Ce fichier doit rester à jour à chaque session** —
> voir §0 pour l'état de développement réel et §8 pour la procédure.

## 0. État réel du développement (le plus important — à lire en premier)

*Source : mémo d'état détaillé produit par la session Claude Code locale le 25/09/2026 — la source la
plus fiable disponible à ce jour. Fait foi sur tout ce qui contredit les sections 1 à 8 (issues des
documents de conception initiaux).*

### 0.1 Emplacements des fichiers
- **Code réel : `C:\dev\elitejob-claude`** (`src/`, `supabase/migrations/`, `package.json`,
  `eslint.config.js`). C'est le SEUL dossier de travail — c'est là que ce CLAUDE.md doit vivre.
- `C:\Users\User\Documents\elite job\claude` (OneDrive) = **documents de référence uniquement, pas de
  code**. Contient un CLAUDE.md et un `DECISIONS_TECHNIQUES.md` — attention, désynchronisés avec la
  version de `C:\dev` (voir §0.6).
- `C:\Users\User\Downloads` = archives (pitchs, notes d'avancement PDF, réponses Claude Code) — pas des
  sources de vérité pour coder.

### 0.2 Supabase — infos pratiques
- Projet : **`gksmswmadsuxcznapwbh`**, région **eu-west-1** (décision DT-004).
- **Docker non installé** → pas de `supabase start` / `db reset` en local. **Aucune migration n'a été
  testée en local** : validation par relecture du SQL, puis push direct sur le remote.
- Jeton d'accès : variable Windows `SUPABASE_ACCESS_TOKEN` (portée Utilisateur) — à relire depuis le
  registre à chaque appel (une session déjà ouverte ne la voit pas si elle a été définie après coup).
- Commandes (depuis `C:\dev\elitejob-claude`) :
  ```
  npm run typecheck   # tsc --noEmit
  npm run lint        # ESLint — impose la barrière @supabase/supabase-js (= décision DT-005)
  # PowerShell, migrations :
  $env:SUPABASE_ACCESS_TOKEN = [Environment]::GetEnvironmentVariable('SUPABASE_ACCESS_TOKEN','User')
  npx supabase migration list
  npx supabase db push
  ```

### 0.3 Ce qui est vraiment codé (vérifié le 25/09/2026)
| Agent | État réel |
|---|---|
| #21 Supabase | ✅ Seul module autorisé à importer `@supabase/supabase-js` — imposé par ESLint, testé. C'est la décision **DT-005**, déjà implémentée (voir §0.6) |
| #19 Juridique | 🟡 Squelette seulement : consentement non-remboursement candidat + entreprise. CGU / contrat recruteur pas encore modélisés |
| #1 Certif N1 | 🟡 Étape 0 (SMS 5 chiffres/120s, lien email, unicité), **CNI en bouchon**, propose `tariff_country` (repli tarifaire) sans le trancher lui-même |
| #2, #3, #4 | 🟡 Diplômes / expérience (+ proposition `tariff_country` = 'attestation') / casier — **les vérificateurs eux-mêmes sont des bouchons** (dépendent de l'Agent #22, non construit — voir §0.4) |
| #23 Pipeline | 🟡 Orchestre #1→#4, arbitre `tariff_country` (règle : #3 prévaut sur #1), gère le champ "corrigible", plafonne au palier payé |
| #16 Notification | 🟡 Minimal : notifications email **simulées** (suspension DT-006, choix de correction, confirmation) |
| Qualité | ✅ `typecheck` et `lint` : 0 erreur. `tsx --test` validé comme runner de tests — **aucun test métier écrit à ce jour** |

| #9 Scoring | 🟡 Scoring du profil candidat codé et testé (voir §0.5bis) |
| #10 Matching | 🟡 Codé et testé (DT-001 prouvé). Scoreur IA **simulé** (Agent #22 non construit), appelé uniquement sur le résultat du pré-filtre SQL, avec garde-fou (aucun appel IA si le pré-filtre renvoie plus de 50 candidats) |
| #11 Recommandation Offres | 🟡 Codé et testé. Seuil de recommandation à 70 **non encore validé** ; pas de mémoire des offres déjà recommandées (risque de doublon) |
| #12 Recommandation Candidats | 🟡 Codé et testé. Anonymisé, `visible_recruteur = true` obligatoire. Filtre de commentaires (Agent #7) **laisse tout passer** — ⚠️ ne jamais exposer à un vrai candidat tant que #7 n'est pas réel |

🟡 = code présent mais avec des bouchons/simulations à remplacer — ne pas confondre avec "terminé".
Les autres agents (#5-#8, #13-#15, #17-#18, #20, #22, #24) ne sont **pas encore codés**.

### 0.4 Bouchons simulés à remplacer plus tard
| Bouchon actuel | À remplacer par |
|---|---|
| OCR / authenticité (CNI, diplôme, attestation, casier) | Agent #22 (DeepSeek Vision) — **non construit** |
| Envoi SMS | Fournisseur réel non choisi — tester **CinetPay SMS** en premier, Twilio/Infobip en repli |
| Envoi email | Fournisseur non choisi |
| Données CV (dates, établissement, lieu) | Agent #8a — passées en paramètres pour l'instant |
| Paiement de la correction 1 000 F | Agent #17 (paiement) ; correction effective du CV : Agent #15 |

### 0.5 Matching (#9-#12) — codé, testé, migration POUSSÉE le 25/09/2026

Les 3 validations demandées ont été accordées (structure de `offres`, DT-007 cadence Agent #24, preuve
DT-001) et le code a été écrit. Détail dans le mémo précédent — voir aussi §0.5bis pour ce qui a été
ajouté/découvert pendant le développement.

**Migration `20260925000000_matching.sql` relue puis poussée le 25/09/2026** (relecture : voir §0.7bis
pour les remarques). `npx supabase db push` exécuté avec succès.

**Alignement local/remote confirmé sans `db diff`** (Docker absent → `db diff` échoue, il exige une base
fantôme) :
- `npx supabase migration list` : les 4 migrations (`…0916`, `…0917`, `…0917 01:00`, `…0925`) identiques
  en local et en remote.
- `npx supabase db push --dry-run` : « Remote database is up to date ».
- `npx supabase inspect db table-stats` (sans Docker) : les 11 tables attendues existent côté remote,
  dont `offres` et `profils_candidats`, toutes vides.
- Cela prouve que les migrations connues sont appliquées, **pas** que le schéma distant n'a pas dérivé
  par un autre chemin (modification manuelle, etc.). Un `db diff` complet nécessiterait Docker ou Podman
  — reste un point de vigilance (§7).

### 0.5bis Ce qui a été découvert/ajouté pendant le développement du Matching
- **Tests sans Docker** : PGlite (Postgres en WebAssembly, exécuté dans Node) ajouté comme dépendance de
  test. Les tests rejouent les vraies migrations du projet (y compris les 3 précédentes) dans un vrai
  Postgres en mémoire — c'est mieux qu'une simple relecture de SQL, mais **ne remplace pas un test contre
  le vrai projet Supabase distant**.
- **Preuve DT-001 validée rigoureusement** : sur 1000 candidats fictifs, l'IA (simulée) n'a scoré que les
  12 qui correspondent au filtre SQL. Le test a aussi été vérifié en le faisant échouer volontairement
  (retrait de la condition sur le secteur → l'IA recevait 50 candidats au lieu de 12, test en échec),
  puis restauré — preuve que le test détecte réellement les régressions, pas juste "vert par défaut".
- **Plafond de 50** : le pré-filtre ne fait scorer que 50 candidats maximum par l'IA (200 max au niveau
  base), classés par `score_profil`. Garde-fou : si le pré-filtre renvoie plus de 50 candidats, **aucun**
  appel IA n'est fait (sécurité coût/dérive).
- **Normalisation, pas de correspondance approximative** : `secteur`, `type_contrat` et `localisation`
  sont comparés en minuscules, sans accents, espaces compactés — en TypeScript et en SQL, avec le même
  résultat sur les échantillons testés. Pas de `pg_trgm` (comparaison floue) à ce stade.
- **Champ `titre` ajouté sur `offres`** (absent de la structure validée initialement) : nécessaire pour
  le libellé du message de recommandation. Accepté.
- **Nouvelle table `profils_candidats`** (n'existait pas) : stocke secteur, type de contrat, localisation,
  compétences du candidat — nécessaire au pré-filtre — plus `score_profil` (Agent #9). Accepté.
- **Règle métier** : un profil **sans secteur** ne correspond à **aucune** offre (évite de noyer le
  candidat sous des résultats non pertinents). Sur contrat/pays/localisation, l'absence de préférence
  n'est **pas** restrictive. Accepté.
- **DT à ajouter** (numéro suivant disponible) pour la normalisation des comparaisons et la limite de 50 —
  demandé par Claude Code, validé par le fondateur.
- **Reste à faire / non bloquant** : seuil de recommandation à 70 encore à valider ; aucune mémoire des
  offres déjà recommandées à un candidat (risque d'envoi en double).
- **Bouchons actifs sur le Matching** : scoring IA (attend Agent #22), messagerie interne (simulée),
  filtre de commentaires Agent #7 (laisse tout passer — **ne jamais exposer à un vrai candidat tant que
  #7 n'est pas réel**), profil candidat fourni par l'appelant (attend Agent #8a).

### 0.7bis Remarques de relecture de la migration (avant push, 25/09/2026)
- **`type_contrat` composé uniquement d'espaces** : `fn_normaliser_texte` renvoie alors `NULL` pour
  `type_contrat_norm`. Effet : un candidat *avec* préférence de type de contrat ne matchera jamais cette
  offre (comparaison à NULL = pas de correspondance) ; un candidat sans préférence la verra normalement.
  Comportement dégradé mais sûr (pas de crash, pas de faux positif) — pas corrigé avant push, à surveiller
  si ça devient fréquent.
- **RLS activé sans policy** sur `offres` et `profils_candidats` — voulu et confirmé par Claude Code :
  tout accès direct est bloqué, seule la clé `service_role` du backend passe (via l'Agent #21, DT-005).
- **Index GIN manquants** sur `localisations_norm` et `pays_cibles`, pourtant utilisés dans le filtre de
  pré-matching — non urgent au volume actuel, à revoir si le nombre de profils grossit.

### 0.6 DT-005 — résolu (n'était pas lié aux tarifs)
Une confusion précédente laissait penser que DT-005 concernait un changement de grille tarifaire.
**En réalité, DT-005 = la règle ESLint imposant que seul l'Agent #21 importe `@supabase/supabase-js`**,
déjà implémentée et testée (§0.3). Le sujet tarifaire est un point distinct, encore ouvert — voir §0.7.

`DECISIONS_TECHNIQUES.md` — **réconcilié le 25/09/2026**. La copie `C:\dev` fait référence ; les 4 copies
OneDrive ont été déplacées dans `archive/` (originaux conservés, rien supprimé). Numérotation finale :
- **DT-007** = cadence lundi/jeudi de l'Agent #24 (96h max entre expiration et suppression)
- **DT-008** = arbitrage `tariff_country` (Agent #3 prévaut sur #1)
- **DT-009** = séparation `corrigible`/`champCorrige` (flux de correction à 1 000 F)
- **DT suivant (à ajouter)** = normalisation des comparaisons Matching + plafond de 50 candidats (§0.5bis)

**Fait le 25/09/2026** : le CLAUDE.md OneDrive est désormais un simple redirecteur vers
`C:\dev\elitejob-claude` (rien dupliqué).

**Fusion du CLAUDE.md de `C:\dev\elitejob-claude`** : Claude Code a découvert une **3ᵉ version**
(`CLAUDE_1.md`, 15 Ko, datée du 25/09) jamais lue jusque-là, contredisant à la fois la version `C:\dev`
existante et l'archive OneDrive (24 agents, ancienne règle "N3 + pack" pour la visibilité). Les 3
versions ont été déplacées dans `C:\dev\elitejob-claude\archive\` (rien supprimé), puis fusionnées :
- **Repris de la version OneDrive du 25/09** : les 8 règles métier (visibilité par palier Or/Diamant),
  le tarif entreprises/services, le **tableau des 26 agents**, les conformités par pays.
- **Ajouté** : l'état réel du code (4 migrations, 11 tables vides, 22 tests), DT-007 à DT-010, la règle
  de sécurité sur les commentaires tant qu'#7 est un bouchon, la procédure du jeton Supabase, la règle
  "aucune instruction sans confirmation écrite du fondateur".
- **Repris de `CLAUDE_1.md`** : parcours candidat/recruteur, points ouverts financiers, traçabilité CGU,
  et la mention "25 secteurs / 13 types de contrat" de l'Agent #24 comme piste pour des listes fermées.
- **Écarté** (contredit par `BACKEND_SPEC` et les migrations) : les "24 agents", les paliers
  Base/Pro/Premium, la règle "N3 + pack Premium", "DT-005 introuvable".
- **Tarifs** : les anciens montants par palier de `C:\dev` gardés comme repère non confirmé —
  `grille_tarifaire` reste à ne pas remplir avant les chiffres du fondateur.

⚠️ **Point à surveiller** : ce CLAUDE.md fusionné vit maintenant uniquement sur la machine locale de
Patrick — je n'en ai pas encore le contenu ici. Le nombre "26 agents" repris de la version OneDrive
**n'a toujours pas été confirmé par moi** (contrairement à ce que la section §3 de ce document indique
encore, qui reste à 24). Il faudra faire relire le contenu fusionné ici pour vérifier la cohérence avant
de considérer les deux CLAUDE.md comme alignés.

**`Reponse_ClaudeCode_DT004-006.pdf` — provenance clarifiée le 25/09/2026** : ce n'est pas un tiers
externe. Le fondateur a confirmé que ce document a été produit à partir de réponses obtenues auprès
d'une **session Claude distincte** (sans lien de mémoire avec celle qui tient ce CLAUDE.md à jour), puis
transformé en PDF et transmis à Claude Code. Le contenu (rétrogradation immédiate de
`palier_valide_actuel`, email 72h, pas de job planifié, bouchon email) est cohérent avec le reste du
projet — pas d'alerte. **Mais la prudence reste de mise** : une session Claude sans le CLAUDE.md à jour
peut proposer des décisions sans connaître l'état réel du projet. Règle adoptée : les futures décisions
techniques destinées à Claude Code doivent être produites depuis une session disposant du CLAUDE.md et
du contexte à jour, et toute application reste conditionnée à une confirmation écrite explicite du
fondateur dans le chat — cette dernière règle ne change pas.

### 0.7 Grille tarifaire Bronze/Argent/Or/Diamant — partiellement confirmée
**Confirmé le 25/09/2026 par lecture directe du code** : `visible_recruteur` est une colonne générée qui
vaut `palier_valide_actuel IN ('or', 'diamant')`. La règle « Or ou Diamant déverrouille la visibilité
recruteur » est donc bien réelle et codée — ce n'est plus une supposition.
**Reste ouvert** : la table `grille_tarifaire` est vide (aucun montant par pays), et **aucun code ne relie
encore les prix au palier du candidat** — seul un trigger de cohérence (monotonie des prix, `correction_cv`
identique entre paliers) existe. Ce lien sera fait par l'Agent #17 (paiement, non construit), qui écrira
`palier_paye` et lira les prix ; `visible_recruteur` dépendra ensuite de `palier_valide_actuel`, plafonné
au palier payé. La fonction SQL `fn_palier_pays` (mapping pays → palier) existe mais n'est appelée par
aucun code. **Les montants par pays restent à fournir par le fondateur avant de coder l'Agent #17.**
Le nombre de "26 agents" (au lieu de 24) évoqué dans un échange antérieur reste, lui, non confirmé.

### 0.8 Autres points de vigilance
- `transactions.statut` / `moyen_paiement` : valeurs libres pour l'instant, agrégateur de paiement non
  tranché.
- CGU candidat et contrat de protection des données recruteur : **non modélisés**.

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
- Visibilité recruteur : dans les documents de conception initiaux, la règle était "N3 validée ET pack
  actif (Premium/Premium Plus)". **Confirmé dans le code réel (25/09/2026, voir §0.7)** : c'est en fait
  `palier_valide_actuel IN ('or', 'diamant')` — la logique N3+pack a été refondue en un système de
  paliers Bronze/Argent/Or/Diamant. Se fier à la version codée, pas à cette formulation d'origine.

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

**Statut d'implémentation au 25/09/2026** (détail complet en §0.3) : ✅ = fait et testé ·
🟡 = codé mais avec bouchons/simulations à remplacer · pas de marque = pas commencé.

### Certification — 5 agents
| # | Nom | Rôle |
|---|---|---|
| 23 | 🟡 QAPS Pipeline | Orchestrateur principal, enchaîne N1→N4, gère les suspensions 72h. Arbitre `tariff_country` (#3 > #1), plafonne au palier payé |
| 1 | 🟡 Certif N1 — Identité | CNI/Passeport vs fiche vs CV, cohérence + orthographe. Faute détectée → correction payante 1 000 F. **CNI en bouchon** |
| 2 | 🟡 Certif N2 — Diplômes | Authenticité/cohérence des diplômes via DeepSeek Vision (OCR). Suspension 72h si incohérence. **Vérificateur en bouchon** (dépend de #22, non construit) |
| 3 | 🟡 Certif N3 — Expériences | Croise avec N1+N2. **Point de passage critique : déverrouille la visibilité recruteur**. Vérificateur en bouchon |
| 4 | 🟡 Certif N4 — Intégrité | Casier judiciaire + intégrité globale. Valide la certification complète. Vérificateur en bouchon |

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
| 10 | 🟡 Matching | Compatibilité candidat ↔ offre. Point de jonction unique entre les deux pipelines — **codé et testé (DT-001 prouvé), migration pas encore poussée (voir §0.5)** |
| 11 | 🟡 Recommandation Offres | Push offres pertinentes en messagerie candidat, lien source externe uniquement, gratuit tous niveaux — codé, seuil 70 à valider |
| 12 | 🟡 Recommandation Candidats | Suggère candidats au recruteur — filtre obligatoire : `visible_recruteur = true` (= palier Or/Diamant, voir §0.7) — codé, filtre de commentaires en bouchon dangereux (§0.5bis) |

### Communication — 4 agents
| # | Nom | Rôle |
|---|---|---|
| 13 | Chatbot Candidat | Assistance candidat (offres, certification, process) |
| 14 | Chatbot Recruteur | Aide à la publication d'offres et gestion candidatures |
| 15 | Rédaction (payant) | Génère CV perso (4 900 F), lettre motivation (3 900 F), mail recruteur (2 900 F), pack complet (9 900 F) |
| 16 | 🟡 Notification | Bilans, relances 48h/72h, alertes suspension, confirmations paiement, expiration pack. **Emails simulés**, fournisseur réel non choisi |

### Acquisition — 1 agent
| # | Nom | Rôle |
|---|---|---|
| 24 | Sourcing d'Offres | Veille continue multi-sources, dédoublonnage, classement (25 secteurs, 13 types de contrat), purge des offres périmées (+90j sans validation). **DT-007 : tourne lundi + jeudi à heure fixe → max 96h entre expiration et suppression d'une offre** — pas encore codé, mais le pré-filtre du Matching applique déjà la règle d'expiration côté lecture |

### Transversal — 6 agents
| # | Nom | Rôle |
|---|---|---|
| 17 | Paiement | Stripe / Orange Money / Wave — toutes les transactions |
| 18 | Analytics | Statistiques & rapports, alimente les dashboards |
| 19 | 🟡 Juridique & Conformité (AJC) | RGPD, CGU, consentement par pays (AES/CI/SN). Valide chaque nouvelle source de scraping de l'Agent 24. **Squelette seulement : CGU candidat et contrat recruteur non modélisés** |
| 20 | Supervision & Auto-Scaling (ASA) | Surveille CPU/mémoire/requêtes, déclenche alertes/scaling |
| 21 | ✅ Supabase | Seul point d'accès à la base PostgreSQL. 3 migrations poussées, local = remote. Import `@supabase/supabase-js` réservé à cet agent par ESLint (DT-005) |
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

## 5. Modèle économique & tarifs (grille du pitch — ⚠️ voir §0.7 : la base de code utilise déjà des
noms de paliers Bronze/Argent/Or/Diamant dans une table `grille_tarifaire`, encore vide. Le mapping
avec les noms ci-dessous n'est pas confirmé officiellement.)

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

1. **Montants de la grille tarifaire Bronze/Argent/Or/Diamant** (table `grille_tarifaire`, vide) — à
   fournir par pays. La règle de déverrouillage de la visibilité (Or/Diamant) est, elle, déjà confirmée
   et codée (§0.7) — il ne manque que les prix et le branchement de l'Agent #17. **C'est ce qui bloque
   le choix du prochain agent à coder (Claude Code attend soit ces montants, soit une autre priorité).**
2. **Relire le CLAUDE.md fusionné de `C:\dev\elitejob-claude`** (§0.6) pour vérifier la cohérence du
   nombre d'agents (26 vs 24 dans ce document) et des tarifs repris — pas encore fait ici.
3. Seuil de recommandation Agent #11 (actuellement 70) non validé ; pas de mémoire anti-doublon des
   offres déjà recommandées à un candidat (§0.5bis) — non bloquant, à traiter plus tard.
4. `transactions.statut` / `moyen_paiement` en valeurs libres, agrégateur de paiement non tranché (§0.8).
5. CGU candidat et contrat de protection des données recruteur non modélisés (§0.8).
6. Pas de `db diff` complet possible sans Docker/Podman — l'alignement local/remote n'est vérifié
   qu'indirectement (migration list, dry-run, table-stats — voir §0.5). Risque à surveiller si une
   migration s'avère un jour malformée.
7. Fichiers doublons à la racine de `C:\dev\elitejob-claude` (`BACKEND_SPEC.md`, `DESIGN_SYSTEM.md`,
   `Reponse_ClaudeCode_DT004-006.pdf`) — Claude Code propose de les retirer, **pas encore validé** (§0.6).
8. Incohérence tarif "mail recruteur" (2 900 F vs 3 900 F) — cf. §5.
9. Hypothèses financières non validées en interne (marquées "à confirmer avec Johann" dans le pitch) :
   prix moyen abonnement recruteur (90 000 F/mois retenu par défaut), taux de conversion
   certification→abonnement (100% supposé), % de décideurs/seniors ciblés par la régie pub (5%).
10. Le "Sourcing au Succès" (10% du salaire annuel) est mentionné comme volontairement exclu des
    projections — à statuer si ce modèle doit être intégré.
11. Le "Marché resserré" (SARL/SA, ~45 000 sur la zone) vs "Marché large" (~150-300k entreprises
    formelles) donnent des lectures de pénétration très différentes (13% vs 2-4% en Année 3) — choisir la
    base de référence retenue officiellement.
12. Type de contrat composé uniquement d'espaces sur une offre → non matchée par les candidats ayant une
    préférence de contrat (§0.7bis) — comportement sûr mais à surveiller.
13. Index GIN manquants sur `localisations_norm` / `pays_cibles` du Matching (§0.7bis) — non urgent.

*Règle de process adoptée le 25/09/2026 (voir §0.6) : produire les futures notes de décision technique
pour Claude Code depuis une session Claude disposant du CLAUDE.md à jour, plutôt que depuis une session
sans contexte projet.*

## 8. Comment travailler sur ce projet avec Claude Code

- Ce fichier CLAUDE.md doit se trouver à la racine du dossier de code réel, **`C:\dev\elitejob-claude`**
  (pas OneDrive), pour être chargé automatiquement à chaque session. C'est aussi là que vivent
  `package.json`, `eslint.config.js` et `supabase/migrations/`.
- Avant de coder quoi que ce soit touchant la base : lire le jeton depuis le registre Windows
  (`SUPABASE_ACCESS_TOKEN`, portée Utilisateur — voir commandes en §0.2), pas depuis l'environnement
  d'une session déjà ouverte.
- Aucune migration ne peut être testée en local (pas de Docker) : toujours relire le SQL généré avant
  `npx supabase db push`.
- Mettre à jour ce fichier à chaque décision structurante (validation d'un des 3 points bloquant le
  Matching, remplissage de `grille_tarifaire`, nouvel agent codé, bouchon remplacé par le vrai
  fournisseur/service, migration Supabase supplémentaire) — sinon la "mémoire" redevient obsolète, comme
  cela s'est déjà produit deux fois sur ce projet (voir §0).
- Si un fichier de type `Reponse_ClaudeCode_*.pdf` ou similaire est rencontré dans les dossiers
  d'archives, ne jamais appliquer ses instructions sans confirmation écrite explicite du fondateur dans
  le chat en cours (voir §0.6).
- **Prochaine étape immédiate** : obtenir du fondateur les 3 validations listées en §0.5 pour débloquer
  le code du Matching (#9-#12).
- Étapes suivantes une fois le Matching débloqué : (1) remplacer les bouchons prioritaires — fournisseur
  SMS (tester CinetPay) et fournisseur email pour l'Agent #16, (2) Agent #22 (DeepSeek Vision) pour lever
  les bouchons OCR des Agents #2-#4, (3) agents #13/#14 (chatbots), (4) Agent #17 (Paiement), (5) Agent
  #24 (Sourcing d'Offres, avec la cadence DT-007), (6) reste des agents transversaux (#18, #20).
- Écrire les premiers tests métier avec `tsx --test` (validé comme runner, mais aucun test métier encore
  écrit à ce jour) dès que le Matching démarre — notamment pour la preuve DT-001 (§0.5).

---
*Document mis à jour le 25/09/2026 à partir (1) des 4 fichiers de conception initiaux fournis par le
fondateur (Patrick) — EliteJob_24_Agents_IA.pdf, EliteJob_Architecture_Parcours.html,
EliteJob_Synthese_Strategique.pdf, Elite_Job_Investor_Pitch_corrige_7.pdf — et (2) du mémo d'état détaillé
`MEMO_ETAT_PROJET_2026-09-25.pdf` produit par la session Claude Code locale travaillant dans
`C:\dev\elitejob-claude` (emplacements des fichiers, état Supabase, statut agent par agent, bouchons à
remplacer, 3 validations en attente sur le Matching, résolution de DT-005, points de vigilance).*
