# Fiche de suivi : tableaux de bord, agents, tables et matching

> Mise à jour le 25/12/2026 à 14:10. Tenue à chaque étape terminée, avant la suivante.

## Fait

| Date | Étape | Résultat |
|---|---|---|
| 24/12 | État des lieux des 3 tableaux de bord (console, candidat, recruteur), lecture seule | 3 tableaux branchés, WhatsApp simulé, 14 écarts relevés |
| 25/12 | Aperçu cliquable des tableaux de bord (données fictives) | vu par Patrick ; remarques notées (console par pays, prix des niveaux obtenus, menu Profil et recertification payante, Mes commandes, multi-CV en liste déroulante, offres et matching) |
| 25/12 | Carte du logiciel | espaces, écrans, tables, parcours, agents ; offres et matching sans diplôme ni expérience requise |
| 25/12 | Étude de 50 offres réelles (26 RCI, 24 SN) et des guides de CV | plages de niveaux (55 %), « ou équivalent » (39 %), expérience en minimum (49 %), contradictions en-tête/texte (26 %), offres sans date limite (20 %), diplômes absents de la grille (BT, BFEM, niveau terminale, Bac+1, certificats, grades) |
| 25/12 | Recherche ATS et CVthèques (pour notre compréhension) | consignée dans `recherche-ats-cvtheque.md` du projet |
| 25/12 | Plan 1 : correction des agents de la chaîne | `1-PLAN_CORRECTION_AGENTS.md` |
| 25/12 | Plan 2 : correction des tables candidat, offres, référentiels, puis matching | `2-PLAN_CORRECTION_TABLES_ET_MATCHING.md` |
| 25/12 | Plan 3 : contrôle de l'exécution des deux plans | `3-PLAN_CONTROLE_EXECUTION.md` |
| 25/12 | Règles de Patrick ajoutées : recherche de profils par filtres (T2b), type d'expérience pour tous les métiers, expérience plus riche | Plan 2 et Plan 3 |
| 25/12 | Go de Patrick pour T1 | message au fil |
| 25/12 | **T1 codé** : tables et fonctions (migration 46), contenu des listes (migration 47), onglet « Métiers et listes » de la console | 146 métiers, 28 intitulés de diplômes, 119 compétences ; branche `claude/corrections-audit-2026-12-25` |
| 25/12 | T1 contrôlé : 673 tests sur 673, 18 casses volontaires sur 18 détectées, vrai PostgreSQL 16, navigateur aux 4 largeurs, relecture neuve (0 critique, 6 importants, 6 mineurs, tous corrigés) | `EliteJob_Rapport_Execution_T1.pdf` |

## Reste à faire

| N° | Étape | Attend |
|---|---|---|
| 1 | Relire la liste des métiers et des diplômes (`EliteJob_Listes_A_Valider.pdf`), surtout les marques ★ proposées | Patrick |
| 1b | Accord pour envoyer les migrations 45, 46 et 47 dans Supabase | Patrick |
| 2 | Grille des diplômes corrigée par Patrick le 25/12 (BEP = niveau BAC, CAP = niveau BEPC, BT au niveau BAC, BTS, DUT et DTS à BAC+2) et métiers sur base ESCO : intégrés au Plan 2, plus de question | — |
| 3 | Questions ouvertes des corrections de certification : montant de l'avoir à l'arrêt ; une attestation par expérience ; qui fournit les modèles de diplômes ; correction 15 en premier ou à la fin | Patrick |
| 4 | Document de recherche sur l'IA gratuite pour les services gratuits (avant le lot A1) | à rédiger |
| 5 | Exécution lot par lot : ~~T1~~ (fait) → T2 → T2b (recherche de profils par filtres, ajoutée le 25/12 sur la règle de Patrick) → T3 → T4, avec les agents correspondants (A1 à A9), selon le Plan 3 | OK de Patrick lot par lot |
| 6 | Migrations de chaque lot : relecture par Patrick avant `db push` | Patrick |
