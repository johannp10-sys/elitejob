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
| 11 | Envoi de la migration dans Supabase | À faire, accord du fondateur requis | |
