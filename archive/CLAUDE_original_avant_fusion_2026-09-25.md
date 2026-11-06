# Elite Job — Contexte projet pour Claude Code

Plateforme RH digitale et automatisée (Espace AES, Côte d'Ivoire, Sénégal) — architecture agentique QAPS (Qualification Agentic Pipeline System). Ce fichier résume les décisions déjà prises pour que tu n'aies pas à redemander le contexte à chaque session.

## Stack technique

- **Hébergement** : AWS Lambda (région af-south-1, Le Cap) en free tier pour tous les agents serverless ; Oracle Cloud Infrastructure (OCI Free Tier, instance ARM Ampere 4 cœurs/24 Go) dédiée à l'Agent #24 (sourcing d'offres), seul traitement long/continu.
- **Base de données** : Supabase (PostgreSQL, Auth, Storage) — accès exclusivement via l'Agent #21, aucun autre agent ne requête la base directement.
- **IA** : DeepSeek (texte + Vision/OCR), orchestré exclusivement via l'Agent #22 (point de passage unique de tout appel API, gère aussi un cache FAQ pour les Agents #13/#14).
- **Paiement** : à trancher entre intégration directe par pays (Wave Business, Orange Money — contrats et clés API séparés par pays) ou agrégateur unique couvrant toute la zone (CinetPay ou LigdiCash, qui couvrent les 5 pays cibles en une seule intégration). Recommandation : commencer par un agrégateur pour limiter la complexité initiale.
- **Devise** : franc CFA (XOF) partout — CI, Sénégal, Mali, Burkina Faso, Niger sont tous en zone UEMOA, aucune conversion de change nécessaire.

## Règles métier fondamentales (ne jamais dévier sans validation explicite)

1. **Tarification en processus, pas en palier** : `montant_dû = prix(palier_visé, tariff_country) − prix(palier_déjà_validé, tariff_country)`. Un candidat ne repaie jamais une vérification déjà validée.
2. **Non-remboursement universel** : aucune somme encaissée n'est remboursée, quel que soit le résultat (logique "frais de visa"). Consentement explicite obligatoire avant paiement. Compensation uniquement par un rapport explicatif, jamais financière.
3. **Palier candidat < tarif entreprise, toujours** : contrainte de cohérence à vérifier à chaque configuration de prix, dans chaque palier pays.
4. **Tarif figé au profil, jamais à la session** : déterminé une fois sur un document officiel (attestation de travail, statuts, RCCM), jamais recalculé sur l'IP de connexion ou le pays du moyen de paiement.
5. **Anonymat total avant révélation** : un candidat ne contacte jamais un recruteur ; l'inverse est toujours vrai. Vues/likes/favoris/commentaires actifs dès l'anonymisation, mais tout commentaire passe par un filtre à 100% (Agent #7) avant livraison, pour bloquer toute fuite de contact.
6. **Certification = le plus haut niveau réellement validé, plafonné au palier payé** : si un candidat paie Or mais que seul N2 est validé, il est certifié Argent temporairement, avec rapport détaillé des pièces manquantes pour compléter.

## Grille tarifaire

**Certification candidat** (4 paliers renommés Bronze/Argent/Or/Diamant = N1/N2/N3/N4) :

| Palier | Palier 1 (CI + Sénégal) | Palier 2 (AES : Mali, Burkina, Niger) |
|---|---|---|
| Bronze (N1) | 4 900 F | ~2 900 F |
| Argent (N2) | 9 900 F | ~5 900 F |
| Or (N3 — débloque visibilité recruteur) | 16 900 F | ~10 900 F |
| Diamant (N4) | 19 900 F | ~13 900 F |

**Entreprises** (niveau unique) : Certification 24 900 F (Palier 1) / ~15 900 F (Palier 2). Abonnement recruteur 48 900–399 900 F/mois (Palier 1) / ~22 000–180 000 F/mois (Palier 2).

**Services à la carte candidats** : CV Personnalisé 4 900 F, Lettre de Motivation 3 900 F, Mail Recruteur 2 900 F, Pack Complet 9 900 F. Correction de cohérence CV/diplôme 1 000 F. Diagnostic CV gratuit et illimité (produit d'appel). Pack RH — Simulation d'Entretien IA 14 900 F (module découverte gratuit).

## Les 26 agents (architecture QAPS)

Voir `EliteJob_Agents_IA_v2_Consolide.pdf` (document interne, non versionné dans le repo public) pour le détail complet rôle + prompt système de chaque agent. Résumé des groupes fonctionnels :

- **Certification (N1-N4)** : #1 Identité (+ Étape 0 vérif. téléphone/email, + identité recruteur), #2 Diplômes (+ cohérence dates CV), #3 Expérience (+ détermination tariff_country), #4 Intégrité. Orchestrés par #23 (QAPS Pipeline).
- **Vérification externe** : #5 Réseaux sociaux entreprise, #6 RCCM/IFU (+ vérif. IFU en ligne périodique, + extraction signataire/promoteur), #7 Anti-Fraude (+ filtrage commentaires recruteurs à 100%).
- **Analyse CV** : #8 Superviseur → #8a Extraction (interne, calcule aussi `niveau_seniorite`) + #8b Diagnostic (gratuit, candidat).
- **Scoring & Matching** : #9 Scoring, #10 Matching, #11 Recommandation Offres (gratuit tous niveaux), #12 Recommandation Candidats (+ capture vues/likes/favoris).
- **Communication** : #13/#14 Chatbots, #15 Rédaction (documents payants), #16 Notification (+ rapports PDF non-validation, confirmations palier, exécution campagnes #25).
- **Acquisition** : #24 Sourcing d'offres (sessions programmées 2-3x/semaine, 4h max — pas de scraping continu).
- **Transversal** : #17 Paiement (delta de palier, consentement non-remboursement), #18 Analytics, #19 Juridique & Conformité (CGU, contrat protection données recruteur, consentements), #20 Supervision & Auto-Scaling (distingue Lambda auto-scalable vs OCI capacité fixe), #21 Supabase, #22 DeepSeek Orchestrateur (+ cache FAQ).
- **Nouveaux (session la plus récente)** : #25 Marketing & Activation Candidat (ciblage interne, jamais l'envoi lui-même), #26a/#26b Pack RH (modules gratuits / simulation payante).

## Conformité multi-pays

| Pays | Autorité | Texte |
|---|---|---|
| Côte d'Ivoire | ARTCI | Loi protection des données à caractère personnel |
| Sénégal | CDP | Loi n°2008-12 |
| Mali | APDP | Loi n°2013-015 (modifiée 2023) |
| Burkina Faso | CIL | Loi n°001-2021/AN |
| Niger | HAPDP | Loi n°2022-59 |

## Ordre de construction suggéré (à valider avec l'utilisateur avant de commencer)

1. Schéma Supabase (tables candidats, entreprises, certifications, tariff_country, transactions, profils normalisés)
2. Agent #21 (accès base) + Agent #19 squelette (consentements, CGU)
3. Pipeline de certification core : #1 → #2 → #3 → #4 orchestrés par #23
4. Agent #17 (paiement, logique de delta de palier)
5. Agent #8 (superviseur + 8a/8b)
6. Matching : #9, #10, #11, #12
7. Reste des agents transversaux et nouveaux services (#24, #25, #26)

## Documents de référence (non inclus dans ce repo, à consulter séparément)

- `EliteJob_Agents_IA_v2_Consolide.pdf` — rôles et prompts détaillés des 26 agents (confidentiel)
- `EliteJob_Pitch_Complet_v2.pptx/pdf` — pitch investisseur (ne pas utiliser comme source technique, volontairement superficiel sur l'architecture)
