> **Note (21/10/2026) : tous les montants de ce document sont donnés à titre indicatif.** Le fondateur peut les modifier à tout moment depuis son espace de super-administrateur ; aucun prix n est codé en dur (tables de grille, historique des modifications). Ce document peut contenir d anciens montants : voir CLAUDE.md §3 et GRILLE_TARIFAIRE_A_VALIDER.md.

# Grille tarifaire — à valider (26/09/2026, version officielle)

> Source : `EliteJob_Grille_Tarifaire_Officielle_2.pdf` (« version confirmée et définitive au 26/09/2026 »), qui remplace toute version antérieure.
> Migration préparée, **NON poussée** : `supabase/migrations/20260926010000_grille_tarifaire_prix.sql`.
> Testée sur Postgres (PGlite) : les triggers de cohérence de la grille valident ces valeurs.
> Devise : XOF partout. Aucun prix codé en dur dans l'application : tout passe par la table `grille_tarifaire`.

## 1. Montants qui entrent dans la migration (produits déjà dans `grille_tarifaire`)

| Produit | Palier 1 (CI, SN) | Palier 2 (ML, BF, NE) |
|---|---:|---:|
| Bronze (N1) | 4 900 F | 2 900 F |
| Argent (N2) | 9 900 F | 5 900 F |
| Or (N3) | 16 900 F | 10 900 F |
| Diamant (N4) | 19 900 F | 13 900 F |
| Certification entreprise (`certif_entreprise`) | 24 900 F | 15 900 F |
| Correction de cohérence CV (`correction_cv`) | 1 000 F | 1 000 F |

Le 15 900 F du palier 2 est désormais confirmé (« version définitive »). Le tarif est figé selon le palier pays du candidat, jamais selon l'IP ou le pays du moyen de paiement.

Règles vérifiées par les triggers : Bronze < Argent < Or < Diamant < certification entreprise dans chaque palier ;
`correction_cv` identique dans les deux paliers.

## 2. Produits à ajouter à la table (montants confirmés, produits absents)

| Produit | Prix | Statut |
|---|---:|---|
| CV personnalisé | 4 900 F | confirmé |
| Lettre de motivation | 3 900 F | confirmé |
| Mail recruteur | 2 900 F | confirmé |
| Pack complet (CV + lettre + mail) | 9 900 F | confirmé ; doit rester < 11 700 F (4 900 + 3 900 + 2 900), écart 1 800 F |
| Simulation d'entretien IA (ex-« Pack RH payant », Agent #26b) | 14 900 F | renommé 26/09/2026, **hors pack complet** |
| **Conseils RH personnalisés** (ex-« Pack RH gratuit ») | **Gratuit** | **nouveau produit**, renommé 26/09/2026, produit d'appel |
| Diagnostic CV | Gratuit | confirmé |
| Révélation de profil hors quota | 5 000 F / profil | identique dans les deux paliers |

L'ancien « Pack RH » est abandonné : un produit gratuit et un produit payant ne partagent plus le même nom.
Règle : un pack coûte toujours strictement moins cher que la somme de ses services pris séparément.

## 3. Abonnements recruteurs (5 niveaux, remplacent l'ancienne grille 48 900 à 399 900 F)

Différenciation exclusive par le quota de révélations de CV sur 30 jours glissants à partir du paiement ; recherche et navigation illimitées à tous les niveaux.

| Niveau | Quota CV / 30 j | Palier 1 (CI, SN) | Palier 2 (ML, BF, NE) |
|---|---:|---:|---:|
| Bronze | 50 | 199 000 F | 119 000 F |
| Argent | 100 | 299 000 F | 179 000 F |
| Or | 150 | 349 000 F | 209 000 F |
| Diamant | 250 | 449 000 F | 269 000 F |
| Platinium | Illimité | 1 900 000 F | 1 900 000 F |

**Décision du fondateur (26/09/2026) : un abonnement par pays.** Un recruteur présent dans plusieurs pays souscrit un abonnement dans chaque pays, car il a un RCCM par pays. L'abonnement est donc lié à un couple entreprise + pays + RCCM ; le quota et le prix (palier du pays) s'appliquent par pays. La portée d'accès est le pays exact de résidence déclaré par le candidat.

## 4. Migration préparée (NON poussée)

`supabase/migrations/20260926020000_grille_tarifaire_v2.sql` : ajoute les produits de la section 2, les 5 packs recruteurs (avec `quota_cv_30j` / `quota_illimite`), supprime `abonnement_bas`/`abonnement_haut`, remplace le type de transaction `pack_rh` par `simulation_entretien`, et étend les triggers de cohérence (pack < somme, gratuits à 0, abonnements croissants). Testée sur PGlite (124 tests verts).

Décisions attendues :
1. Feu vert explicite pour `supabase db push` des deux migrations de prix (rien n'est poussé à ce jour).

## 5. Analyse multi-CV (recruteurs) — ajoutée le 13/10/2026, refaite le 20/12/2026 (DT-051)

Diagnostic de plusieurs CV d'un même profil, ou classement de CV par rapport à une offre sur plusieurs critères (comme un concours). Prix identique dans les deux paliers pays, dégressif par tranches de 50 CV, **calcul progressif : chaque CV paie le prix de sa tranche** (décision du fondateur, 20/12/2026). Le total augmente donc toujours avec le nombre de CV.

| Tranche | Prix par CV |
|---|---:|
| 1–50 CV | 1 200 F |
| 51–100 CV | 900 F |
| 101–150 CV | 800 F |
| 151–200 CV | 750 F |
| 201–250 CV | 700 F |
| 251–300 CV | 650 F |
| 301–350 CV | 600 F |
| 351–400 CV | 575 F |
| 401–450 CV | 550 F |
| 451–500 CV | 500 F |

Exemples : 30 CV = 36 000 F ; 50 CV = 60 000 F ; 51 CV = 60 900 F ; 100 CV = 105 000 F ; 250 CV = 217 500 F ; 500 CV = 361 250 F. Maximum 500 CV par analyse.

~~Ancienne grille (13/10/2026) : 1–5 CV 2 000 F, 6–20 CV 1 500 F, 21–50 CV 1 200 F, 51–100 CV 1 000 F, 101–500 CV 800 F, tarif de la tranche appliqué à tous les CV du lot.~~ Remplacée : le total baissait au passage d'une tranche (constat F1 de l'audit du 19/12/2026).

**Modifiable par l'administrateur à tout moment** : tranches et prix sont des lignes de `grille_analyse_multi_cv` (comme tous les prix de `grille_tarifaire`). Chaque changement est tracé dans `historique_prix` (ancien prix, nouveau prix, date, identifiant admin via `app.admin_id`). La cohérence (tranches sans chevauchement, prix par CV non croissant, pack < somme, paliers ordonnés) est vérifiée au commit, donc plusieurs prix peuvent être changés ensemble.

**Reste à construire** : le rôle administrateur lui-même (authentification, écran ou endpoint de modification, qui pose `app.admin_id`). Aujourd'hui la base n'est accessible que par la clé `service_role` via l'Agent #21 ; aucun concept d'admin n'existe encore.

## 6. Platinium = abonnement premium avec accès API — décidé le 13/10/2026

Il n'y a pas de produit API séparé : **Platinium** devient l'abonnement premium, à **1 900 000 F par mois, prix unique dans les deux paliers pays** (remplace 990 000 F / 599 000 F). Avantages : révélations de CV illimitées, analyses multi-CV illimitées, accès API (intégration dans l'outil du recruteur), **2 utilisateurs inclus**. Bronze à Diamant paient l'analyse multi-CV selon la grille dégressive de la section 5.

Les avantages sont des colonnes de `grille_tarifaire` (`quota_illimite`, `analyse_multi_cv_illimitee`, `acces_api`, `utilisateurs_inclus`) ; la base refuse un troisième compte recruteur sur Platinium.

**Principe SaaS (fondateur)** : aucun prix, quota ni nombre d'utilisateurs n'est codé en dur ; tout est lu dans les tables de grille, modifiable à tout moment par l'administrateur, avec historique dans `historique_prix`.

**À préciser** : nombre d'utilisateurs pour Bronze à Diamant (aucune limite appliquée pour l'instant) ; un abonnement par pays vaut aussi pour Platinium ; conception technique de l'API (clés, authentification).

## 7. Compte administrateur (21/10/2026)

Un seul super-administrateur (le fondateur) crée les comptes de l'équipe et leur affecte des droits (`prix.lire`, `prix.modifier`, `historique.lire`). Les modifications de prix prennent effet immédiatement, tracées dans `historique_prix` avec l'identifiant de l'acteur. Migration `20260926030000_equipe_plateforme.sql` (non poussée). Voir Q-005 dans `QUESTIONS.md`.
