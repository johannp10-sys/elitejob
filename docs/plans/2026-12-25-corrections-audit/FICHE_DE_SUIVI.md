# Fiche de suivi : corrections de l'audit du 25/12/2026

Mise à jour à chaque étape terminée, avant de commencer la suivante.

| N° | Étape | État | Preuve |
|---|---|---|---|
| 1 | Audit du code, rapport PDF | Fait le 25/12/2026 | `docs/audits/2026-12-25-ea29f173/EliteJob_Audit_ea29f173.pdf` |
| 2 | Vérification de Supabase, annexe PDF | Fait le 25/12/2026 | `EliteJob_Audit_Annexe_Supabase_ea29f173.pdf`, même dossier |
| 3 | Règles du fondateur notées (IFU, second paiement, pays) | Fait le 25/12/2026 | `PLAN_ET_CONTROLE.md` §1 |
| 4 | Plan d'exécution et plan de contrôle | Fait, go du fondateur le 25/12/2026 | `PLAN_ET_CONTROLE.md` |
| 5 | Lot 1 : paiement déjà réglé refusé | Fait le 25/12/2026 : C1 à C7 passés, 629 tests verts. En plus : les refus venus de la base gardent leur motif (ils devenaient « service indisponible ») | `src/test-support/corrections-audit-2026-12-25.test.ts` |
| 6 | Lot 2 : 5 essais à la console | Fait le 25/12/2026 : C8 passé, y compris 50 essais simultanés | même fichier de tests |
| 7 | Lot 3 : révélation aux entreprises certifiées | Fait le 25/12/2026 : C9 et C10 passés. Données fictives de 5 tests et du script de démonstration mises en règle | même fichier de tests |
| 8 | Lot 4 : un IFU = un compte | Fait le 25/12/2026 : C11 passé, y compris trois demandes simultanées. 642 tests verts | même fichier de tests |
| 9 | Lot 5 : clôture, contrôle et rapport d'exécution | Fait le 25/12/2026 : C12 à C14 passés, 643 tests verts, 8 protections sabotées toutes détectées, simultanéité vérifiée sur PostgreSQL 16 | `EliteJob_Rapport_Execution_Corrections.pdf`, DT-062 |
| 10 | Règle précisée : entreprise non certifiée = abonnement permis, aucune révélation, profils anonymes seulement | Notée le 25/12/2026. Abonnement et révélation : déjà conformes (C9). Profils anonymes par recherche à filtres : à coder, lot T2b du Plan 2 du 25/12 | `DECISIONS_TECHNIQUES.md` DT-062 |
| 11 | Envoi des migrations 45, 46 et 47 dans Supabase | **À faire, accord du fondateur requis.** Relues, essayées sur une copie, retour arrière essayé. À envoyer en même temps que la mise en ligne du code | `docs/outils-controle/retour-arriere-45-47.sql` |

## Suite : corrections 34 à 37 et Agent #26a (DT-064)

Go du fondateur le 25/12/2026 à 20 h 12 UTC. Branche `claude/project-thread-dzlvyb`.

| N° | Étape | État | Preuve |
|---|---|---|---|
| 12 | Point 34 : double paiement entre deux commandes | Fait le 25/12/2026 : une seule page par service ; si deux paiements passent quand même, un service, une anomalie, un avoir de l'argent reçu | `src/test-support/corrections-audit-2026-12-25.test.ts`, `docs/outils-controle/concurrence/conc.mjs` |
| 13 | Point 35 : pas de certification sans preuve officielle | Fait le 25/12/2026. **Décision du fondateur : « sans preuve officielle l'entreprise reste en attente »** | `certif-recruteur.test.ts` |
| 14 | Point 36 : identité et demandes du recruteur versionnées | Fait le 25/12/2026 : une réponse dépassée ne valide plus rien | `corrections-audit-2026-12-25.test.ts` |
| 15 | Point 37 : seuls les diplômes obtenus comptent | Fait le 25/12/2026 | `src/test-support/referentiels.test.ts` |
| 16 | Agent #26a : conseils vides, creux ou répétés refusés | Fait le 25/12/2026 | `src/agents/pack-rh/pack-rh.test.ts` |
| 17 | Relectures et contrôles | Fait le 25/12/2026 : relectures SQL, TypeScript et du code, remarques corrigées (une écartée : seconde commande d'une même analyse multi-CV, déjà refusée). 720 tests verts, 97 % des lignes TypeScript modifiées couvertes. L'agent de sécurité ECC n'a pas pu démarrer : relecture de sécurité limitée aux lignes modifiées ; la revue complète reste prévue en fin de projet | DT-064 |
| 18 | Pull request vers `claude/corrections-audit-2026-12-25` | Fusionnée le 25/12/2026, décision du fondateur (« Fusionner seulement » : migrations non envoyées) | [PR 11](https://github.com/johannp10-sys/elitejob/pull/11) |
| 19 | Essai réel des sites officiels des cinq pays depuis le serveur | À faire : jamais essayés. Un site qui n'affiche pas l'activité laisserait ses entreprises en attente | `A_VOIR_PLUS_TARD.md` |
| 20 | Menu de la console pour les sites officiels de vérification | À faire juste après ces corrections (choix du fondateur), plan à valider avant de coder | `A_VOIR_PLUS_TARD.md` |
| 21 | Relecture de sécurité des changements de la PR 11 | Faite le 25/12/2026 avec l'outil intégré à Claude Code : aucun défaut grave ou moyen apporté par la PR 11 | |
| 22 | Défaut plus ancien : un avoir réservé, puis dépensé par une autre commande, restait au client alors que l'ancienne page donnait quand même le service | **Corrigé le 25/12/2026** (accord du fondateur : « Corriger les deux ») : service non livré, argent reçu rendu en avoir, client prévenu | DT-065, `corrections-audit-2026-12-25.test.ts` |
| 23 | Défaut plus ancien : le lien imprimé sur l'attestation était accepté sur tout site gouvernemental du pays | **Corrigé le 25/12/2026** : pages de vérification connues seulement | DT-065, `certif-recruteur.test.ts` |
| 24 | Niger : le site de l'OHADA doit confirmer le numéro RCCM (décision du fondateur) | **Codé le 25/12/2026** : numéro RCCM demandé au recruteur, cherché à l'OHADA, sinon en attente. Les quatre autres pays exigeaient déjà le numéro | DT-065 |
| 25 | Exception : une ONG ou association est certifiée sur ses documents, sans numéro (DT-059) | Choix du fondateur, à revoir s'il le souhaite | |
| 26 | Relectures et contrôles des lignes 22 à 24 | Fait le 25/12/2026 : relectures SQL, TypeScript et du code, remarques corrigées ; 733 tests verts ; simultanéité, copie 44 vers 47 et retour arrière vérifiés sur PostgreSQL 16 | `docs/outils-controle/` |
| 27 | Essai réel de la recherche par numéro RCCM sur le site de l'OHADA | À faire avant l'ouverture au Niger, avec la ligne 19 | `AVANT_PRODUCTION.md`, point 38 |
| 28 | Pull request des lignes 22 à 24 | Fusionnée le 25/12/2026, décision du fondateur (« Fusionner seulement » : migrations non envoyées) | [PR 12](https://github.com/johannp10-sys/elitejob/pull/12) |
