# ELITE JOB — Mémoire de projet (CLAUDE.md)

> Lu automatiquement au démarrage de chaque session. Mis à jour le 25/09/2026 après inventaire réel du dossier.
> Fichiers de référence dans ce dossier : `BACKEND_SPEC.md` (schéma/endpoints), `DECISIONS_TECHNIQUES.md`
> (journal DT-001 à DT-006), `DESIGN_SYSTEM.md`, `EliteJob_Agents_IA_v2_Consolide.pdf` (26 agents),
> `supabase/migrations/20260916000000_init_schema.sql`.
> Sources historiques (anciennes, 24 agents / anciens tarifs — **obsolètes sur ces points**) :
> `../prototype/EliteJob_24_Agents_IA.pdf`, `EliteJob_Architecture_Parcours.html`, `EliteJob_Synthese_Strategique.pdf`,
> `Elite_Job_Investor_Pitch_corrige_7.pdf`.

## 0. État réel du code (vérifié le 25/09/2026)

- **Existe** : une migration SQL Supabase (7 tables, triggers, RLS) + des documents de spec/décisions.
- **N'existe pas dans ce dossier** : aucun `src/`, aucun code d'agent, aucune config ESLint, aucun package.json.
  DT-005 dit « implémenté et vérifié » (règle ESLint sur `@supabase/supabase-js`) mais ce code est introuvable ici.
- **Non vérifiable** : que la migration soit appliquée sur le projet Supabase (eu-west-1, cf. DT-004).
- Le journal de décisions existe en 4 exemplaires dans ce dossier ; `DECISIONS_TECHNIQUES.md` et
  `DECISIONS_TECHNIQUES miise a jour.md` sont identiques (DT-001→006) et font foi.

## 1. Vision & positionnement

Agence RH digitale automatisée, **tiers de confiance** pour recruter et certifier des talents en Afrique de
l'Ouest : Côte d'Ivoire, Sénégal, et AES (Mali, Burkina Faso, Niger). Cible : multinationales (BTP, Mines,
Télécoms, Énergie) qui peinent à trouver des cadres locaux certifiés. Marché actifs ~43,2M (CI ~13,1M, SN ~6,2M, AES ~23,9M).

## 2. Architecture QAPS

- **26 agents** (24 initiaux, restructurés + #25, #26a, #26b), exposés comme outils MCP, orchestrés par #23.
- **Monolithe modulaire** (DT-002) ; seul #24 (sourcing) est un service séparé sur OCI.
- **Hébergement** (DT-003) : tout sur AWS Lambda (af-south-1, limite 15 min) sauf #24 sur OCI Ampere (sessions 3-4h, 2-3×/semaine).
- **Supabase** eu-west-1 (DT-004). **DeepSeek** (texte + Vision) via #22. Paiements Wave/Orange Money/Stripe (agrégateur encore ouvert).
- **Accès DB uniquement via Agent #21** (DT-005). RLS activé sans policy : accès par clé service_role côté backend.
- **Matching** (DT-001) : pré-filtrage SQL obligatoire avant tout appel IA ; jamais de boucle DeepSeek sur toute la base.
- **Suspension** (DT-006) : incohérence → rétrogradation immédiate de `palier_valide_actuel` + email ; pas de minuteur 72h.

### Règles métier non négociables
1. **Anonymat** : le recruteur ne voit jamais l'identité avant révélation (quota d'abonnement, sinon 5 000 F/profil). Résultats = compétences + score.
2. **Non-remboursement universel** (candidats ET entreprises) : consentement explicite (#19) obligatoire avant tout paiement — imposé par trigger SQL.
3. **Palier candidat < tarif entreprise**, toujours, dans chaque palier pays (trigger SQL sur `grille_tarifaire`).
4. **Tarif figé au profil** (`tariff_country`) sur document officiel (attestation N3, sinon résidence + indicatif tél. en repli N1). Jamais l'IP ni le pays du moyen de paiement.
5. **Montant dû = delta** : prix(palier visé) − prix(palier déjà payé le plus haut), dans `tariff_country`. Jamais de prix en dur : tout via `grille_tarifaire`.
6. **Certification plafonnée** : `palier_valide_actuel` = plus haut niveau validé, plafonné à `palier_paye`. Si inférieur : rapport PDF (#16), sans remboursement, resoumission sans repaiement.
7. Un candidat ne contacte jamais un recruteur en premier.

## 3. Tarification (modèle actuel)

### Candidats — 4 paliers de certification : Bronze < Argent < Or < Diamant
- Prix **par palier pays** : `palier_1` = CI + SN ; `palier_2` = ML + BF + NE (AES). Stockés dans `grille_tarifaire`.
- ⚠️ **Montants Bronze/Argent/Or/Diamant : absents de tous les fichiers du dossier** → à confirmer avec le fondateur, à saisir dans `grille_tarifaire` (la table est vide dans la migration).
- **Visibilité recruteur = `palier_valide_actuel` ∈ {Or, Diamant}** (colonne générée `visible_recruteur`). Un candidat N3 validé mais resté Bronze/Argent n'est PAS visible.
  *(Remplace l'ancienne règle « N3 validé + pack Premium/Premium Plus ».)*
- Services : correction cohérence CV/diplôme/attestation 1 000 F · CV perso 4 900 F · Simulation d'entretien IA (#26b) 14 900 F.
- Lettre de motivation / mail recruteur / pack complet : montants de l'ancienne grille (3 900 F / 2 900 ou 3 900 F ⚠️ incohérent / 9 900 F) **non re-confirmés** dans la version 26 agents.

### Entreprises / recruteurs
- Certification entreprise : **24 900 F** (palier_1) / **~15 900 F** (palier_2).
- Abonnements recruteurs : `abonnement_bas` / `abonnement_haut` par palier pays (montants non trouvés ; l'ancien pitch donnait 48 900 à 399 900 F/mois en 4 paliers — à réconcilier).
- Révélation hors quota : 5 000 F/profil.
- Contrat de Protection des Données Candidats signé par le recruteur vérifié (#19) ; CNIB du créateur croisée avec le signataire extrait par #6.
- Les projections financières du pitch (~45 Md FCFA sur 3 ans) reposent sur l'**ancienne grille** et des hypothèses « à confirmer avec Johann » : ne pas les réutiliser telles quelles.

## 4. Schéma Supabase (migration 20260916000000)

Tables : `grille_tarifaire`, `candidats`, `certifications_niveaux`, `entreprises`, `comptes_recruteurs`, `transactions`, `reactions_profil`.
Garde-fous en base : `chk_palier_plafonne`, `visible_recruteur` généré, verrou `tariff_country`, cohérence de grille, consentement avant paiement, une seule partie par transaction.
Non modélisé (TODO DT-005) : CGU candidat versionnées, contrat de protection des données recruteur détaillé, offres, matching, statuts de `transactions` (valeurs libres).

## 5. Les 26 agents

### Certification
| # | Agent | Rôle |
|---|---|---|
| 23 | QAPS Pipeline | Orchestrateur ; certifie le palier le plus haut réellement validé, plafonné au palier payé |
| 1 | Certif N1 — Identité | **Étape 0** (SMS 5 chiffres/120s + lien email, unicité) ; CNI vs fiche vs CV ; repli tarifaire résidence+indicatif ; CNIB du recruteur |
| 2 | Certif N2 — Diplômes | OCR DeepSeek Vision ; croise date du diplôme et CV (8a) |
| 3 | Certif N3 — Expériences | Upload groupé ; croise N1+N2 ; attestation → `tariff_country` |
| 4 | Certif N4 — Intégrité | Casier judiciaire, intégrité globale |

### Vérification
| 5 | Social Media | Vérifie les entreprises déclarées (appelé par N3) |
| 6 | Certif Recruteur | RCCM/IFU par pays, statut IFU en ligne, revérification mensuelle, extrait le signataire |
| 7 | Anti-Fraude | Falsifications ; **filtre 100 % des commentaires recruteurs** (anti-contournement d'anonymat) |

### Analyse
| 8 | Superviseur Analyse CV | Orchestre 8a et 8b |
| 8a | Extraction structurée (interne) | Alimente Scoring/Matching ; calcule `niveau_seniorite` |
| 8b | Diagnostic candidat (gratuit) | Produit d'appel |
| 9 | Scoring | Note 0–100, recalculée à chaque mise à jour |

### Matching
| 10 | Matching | Jonction candidat ↔ offre (DT-001) |
| 11 | Recommandation Offres | Push d'offres, lien source externe, gratuit |
| 12 | Recommandation Candidats | Filtre `visible_recruteur` ; capte vues/likes/favoris |

### Communication
| 13 | Chatbot Candidat | |
| 14 | Chatbot Recruteur | |
| 15 | Rédaction (payant) | CV, lettre, mail, pack, correction de cohérence 1 000 F |
| 16 | Notification | Rapports PDF de non-validation, confirmations de palier, exécute les campagnes de #25 |

### Acquisition
| 24 | Sourcing d'Offres | Service séparé OCI ; capacité d'extraction web réutilisée par 26b |

### Transversal
| 17 | Paiement | Delta, consentement, grille à 2 paliers pays |
| 18 | Analytics | Compteurs vues/likes/favoris, satisfaction, log désactivations IFU |
| 19 | Juridique & Conformité (AJC) | Consentements, témoignages, contrat de protection des données |
| 20 | Supervision & Auto-Scaling | #25 et 26a priorité Basse, 26b Moyenne |
| 21 | Supabase | Seul accès DB |
| 22 | DeepSeek Orchestrateur | Prompts versionnés, tokens, files |

### Nouveaux par rapport à la version à 24 agents
| 25 | **Marketing & Activation Candidat** | Décide qui/quand cibler ; délègue l'envoi à #16 ; max 1 sollicitation / 2 semaines / candidat |
| 26a | **Pack RH — Modules gratuits** | Conseils d'entretien personnalisés, produit d'appel |
| 26b | **Pack RH — Simulation d'entretien IA** | Payant 14 900 F, actif après paiement confirmé (#17), repli manuel si le lien d'offre échoue |

(Compte à 26 : les 24 d'origine avec #8 scindé en 8/8a/8b, plus #25, #26a, #26b.)

## 6. Points ouverts

1. Montants Bronze/Argent/Or/Diamant et abonnements recruteurs (grille vide).
2. Prix « mail recruteur » (2 900 vs 3 900 F) et devenir de lettre/pack complet.
3. Seuil de compatibilité du nudge post-matching (70 % proposé), cooldown marketing (2 semaines), signataires multiples (à valider avec Johann).
4. Agrégateur de paiement, valeurs de `transactions.statut` / `moyen_paiement`.
5. Localiser le code `src/` d'Agent #21 + ESLint (DT-005), ou le recréer.
6. Modélisation des CGU et du contrat de protection des données.
7. Si `visible_recruteur` doit bien exclure N3 validé sans palier Or — confirmé par BACKEND_SPEC §3.4.

## 7. Prochaines étapes

Agent #17 (paiement en delta) et pipeline #23 + N1 (#1), après résolution du point 1 (grille de prix) et du point 5.
