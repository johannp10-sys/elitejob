# Outils de contrôle

Scripts utilisés pour vérifier les corrections de l'audit du 25/12/2026 et le lot T1. Ils ne font pas partie de l'application et ne sont pas exécutés par `npm test`. Ils ne contiennent que des données fictives.

| Dossier | Contenu |
|---|---|
| `audit/` | Reproduction des défauts de l'audit, avant et après correction |
| `concurrence/` | Essais simultanés sur un vrai PostgreSQL 16 (`conc.mjs` : corrections de l'audit ; `t1.mjs` : listes de référence) |
| `listes-t1/` | Sources des listes (`metiers.txt`, `listes.txt`), génération de la migration 47 (`gen.py`) et du document à relire (`doc.py`), sabotages (`sab*.py`), parcours dans le navigateur (`nav*.py`) |
| `documents/` | Sources des PDF : rapport d'audit, annexe Supabase, rapports d'exécution, étude des plateformes IA |

Les chemins d'origine (`/home/claude/...`) sont restés dans les scripts : les adapter avant de les relancer. Ne jamais les lancer sur la base Supabase réelle.
