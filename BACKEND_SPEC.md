# Elite Job — Spécification Backend

Complément à `CLAUDE.md`. Ce document traduit les 26 agents en structure de code : modules backend, schéma de données, endpoints, logique métier. À donner à Claude Code pour démarrer l'implémentation.

---

## 1. Principe d'architecture backend

Chaque agent = un module de service backend, pas forcément une fonction Lambda séparée au démarrage (trop de complexité opérationnelle pour un MVP). Recommandation : commencer par un **monolithe modulaire** (un seul service Node.js/Python, modules séparés par dossier = 1 agent ou 1 groupe d'agents), migrable vers des Lambdas séparées plus tard si la charge le justifie. Seul l'Agent #24 (sourcing) doit tourner à part dès le départ, puisqu'il vit sur OCI et pas sur Lambda.

```
/src
  /agents
    /certification      → #1, #2, #3, #4, #23 (orchestrateur)
    /verification        → #5, #6, #7
    /analyse-cv           → #8 (superviseur), #8a, #8b
    /matching             → #9, #10, #11, #12
    /communication        → #13, #14, #15, #16
    /marketing            → #25
    /pack-rh              → #26a, #26b
    /transversal          → #17 (paiement), #18 (analytics), #19 (AJC), #20 (ASA), #21 (accès DB), #22 (orchestrateur IA)
  /sourcing               → #24, service séparé (OCI, sessions programmées)
```

## 2. Schéma de données (Supabase / PostgreSQL)

### Table `candidats`
| Champ | Type | Note |
|---|---|---|
| id | uuid | PK |
| telephone | text | format E.164 obligatoire, unique |
| email | text | unique |
| telephone_verifie | boolean | Étape 0 |
| email_verifie | boolean | Étape 0 |
| pays_residence_declare | text | ISO code (CI, SN, ML, BF, NE) |
| **tariff_country** | text | figé après vérification N3 ou repli N1, jamais recalculé |
| tariff_source | text | `attestation` \| `n1_fallback` |
| palier_paye | text | `bronze` \| `argent` \| `or` \| `diamant` — ce que le candidat a payé |
| palier_valide_actuel | text | ce qui est réellement validé — peut être < palier_paye |
| niveau_seniorite | text | `junior` \| `confirme` \| `senior`, calculé par 8a |
| visible_recruteur | boolean | true seulement si palier_valide_actuel >= or |
| consentement_non_remboursement | boolean + timestamp | capturé avant tout paiement |
| created_at | timestamp | |

### Table `certifications_niveaux`
| Champ | Type | Note |
|---|---|---|
| candidat_id | uuid | FK |
| niveau | int | 1-4 |
| statut | text | `valide` \| `suspendu` \| `rejete` \| `en_attente` |
| document_url | text | pièce jointe (Supabase Storage) |
| motif_blocage | text | rempli si suspendu, base du rapport PDF #16 |
| verifie_le | timestamp | |

### Table `entreprises`
| Champ | Type | Note |
|---|---|---|
| id | uuid | PK |
| nom | text | |
| rccm | text | |
| ifu | text | |
| ifu_statut | text | `actif` \| `desactive`, revérifié périodiquement par #6 |
| ifu_derniere_verif | timestamp | |
| type_structure | text | `sarl_sa` \| `individuelle` |
| nom_signataire_extrait | text | extrait des statuts ou du RCCM |
| tariff_country | text | figé au siège social vérifié |
| certifiee | boolean | |
| created_at | timestamp | |

### Table `comptes_recruteurs`
| Champ | Type | Note |
|---|---|---|
| id | uuid | PK |
| entreprise_id | uuid | FK |
| cnib_verifiee | boolean | croisée avec nom_signataire_extrait |
| contrat_protection_donnees_signe | boolean + timestamp | |
| abonnement_palier | text | |

### Table `transactions`
| Champ | Type | Note |
|---|---|---|
| id | uuid | PK |
| candidat_id / entreprise_id | uuid | l'un ou l'autre |
| type | text | `certification` \| `abonnement` \| `pack` \| `revelation_profil` \| `pack_rh` \| `correction` |
| montant_du | numeric | **toujours calculé en delta**, voir §3 |
| palier_avant / palier_apres | text | pour traçabilité du delta |
| moyen_paiement | text | |
| statut | text | |

### Table `grille_tarifaire`
| Champ | Type | Note |
|---|---|---|
| produit | text | `bronze`, `argent`, `or`, `diamant`, `certif_entreprise`, `abonnement_bas`, `abonnement_haut` |
| palier_pays | text | `palier_1` \| `palier_2` |
| prix | numeric | |

⚠️ Ne jamais coder les prix en dur dans la logique métier — toujours lire cette table, pour permettre l'ajustement sans redéploiement.

### Table `reactions_profil`
| Champ | Type | Note |
|---|---|---|
| candidat_id | uuid | |
| recruteur_id | uuid | |
| type | text | `vue` \| `like` \| `favori` \| `commentaire` |
| commentaire_texte | text | nullable |
| commentaire_filtre_statut | text | `ok` \| `bloque` \| `en_attente_validation` — rempli par #7 |
| anonymise | boolean | true tant que le profil n'est pas révélé |

## 3. Logique métier critique (à implémenter en priorité, pas en approximation)

### 3.1 Calcul du montant dû (Agent #17)
```
montant_du = prix(palier_visé, tariff_country) − prix(palier_déjà_payé_le_plus_haut, tariff_country)
```
Ne jamais facturer le prix plein d'un palier si un palier inférieur a déjà été payé. Vérifier `grille_tarifaire`, jamais une valeur codée en dur.

### 3.2 Certification plafonnée (Agent #23)
Après vérification de tous les niveaux soumis :
```
palier_valide_actuel = plus_haut_niveau_valide, plafonné à palier_paye
```
Si `palier_valide_actuel < palier_paye` → déclencher le rapport PDF (#16) avec la liste des pièces manquantes, **sans remboursement**, et permettre la resoumission sans nouveau paiement.

### 3.3 Détermination de tariff_country
Priorité 1 : pays de l'employeur sur l'attestation de travail validée (N3).
Priorité 2 (fallback, primo-demandeurs) : pays de résidence déclaré à l'inscription, croisé avec l'indicatif téléphonique (Agent #1).
**Ne jamais** utiliser l'IP de connexion ni le pays du moyen de paiement pour déterminer ou recalculer ce champ.

### 3.4 Visibilité recruteur
```
visible_recruteur = (palier_valide_actuel IN ('or', 'diamant'))
```
Un candidat N3 techniquement validé mais resté au palier Bronze/Argent payé n'est PAS visible.

### 3.5 Contrainte de cohérence tarifaire (à valider à chaque écriture dans `grille_tarifaire`)
```
prix(diamant, palier) < prix(certif_entreprise, palier)   → doit toujours être vrai
```
Rejeter toute mise à jour de grille qui violerait cette contrainte.

## 4. Endpoints prioritaires pour le MVP

| Endpoint | Agent(s) | Description |
|---|---|---|
| `POST /candidats/inscription` | #1, #19 | crée le compte, déclenche Étape 0 |
| `POST /candidats/verifier-telephone` | #1 | code SMS 5 chiffres, expiration 120s |
| `POST /candidats/verifier-email` | #1 | lien de confirmation |
| `POST /candidats/upload-documents` | #1-4, #8a | upload groupé, déclenche #23 |
| `GET /candidats/:id/diagnostic-cv` | #8b | gratuit |
| `POST /candidats/:id/paiement` | #17 | calcule le delta, déclenche transaction |
| `GET /candidats/:id/offres` | #10, #11 | matching gratuit |
| `POST /entreprises/inscription` | #6, #1, #19 | vérif RCCM/IFU + identité recruteur |
| `POST /recruteurs/:id/rechercher-candidats` | #12 | profils anonymisés uniquement |
| `POST /recruteurs/:id/reveler-profil/:candidat_id` | #17, #12 | décrémente quota ou facture 5 000 F |
| `POST /recruteurs/:id/commenter/:candidat_id` | #7 | passe par le filtre avant stockage |
| `POST /candidats/:id/pack-rh/simulation` | #26b | paiement requis avant activation |

## 5. Ce qui peut attendre après le MVP

Agents #25 (marketing), #26a (modules gratuits Pack RH), #18 (analytics avancé), #20 (auto-scaling — pertinent seulement à partir d'un vrai trafic). Le cœur indispensable pour un premier lancement : inscription + Étape 0, pipeline de certification (#1-4, #23), paiement en delta (#17), matching de base (#10, #11), et la conformité (#19) pour rester légal dès le premier candidat réel.
