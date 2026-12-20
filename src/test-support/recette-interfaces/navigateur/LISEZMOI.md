# Recette des interfaces en navigateur

Mesures de la recette du 20/12/2026 (audit du 19/12/2026, interfaces 01 à 07). Données fictives uniquement.

1. Démarrer le serveur de recette (poste local, port 8123) :
   `npx tsx src/test-support/recette-interfaces/serveur.ts`
2. Dans un dossier à part, installer le pilote du navigateur sans toucher au projet :
   `npm i playwright-core` (Chrome ou Chromium déjà installé ; chemin dans la variable `CHROME` si besoin).
3. Copier ces scripts dans ce dossier, puis lancer :
   - `node controle.mjs` : 68 pages aux quatre tailles (débordement, texte « null », contraste, ancres sous l'en-tête) → `resultats.json` et `captures/` ;
   - `node interactions.mjs` : erreurs de saisie (03), clavier et écran étroit de la console (06, 07) ;
   - `node interactions2.mjs` : reprise du service après connexion (04), fiches multi-CV et bulle d'aide (06), dépôt mobile (07) ;
   - `node a11y.mjs` : étiquettes, images, cibles tactiles, titres et repères ;
   - `node premiere-vue.mjs` : première vue des espaces selon l'état du compte (05).

Résultats du 20/12/2026 : `docs/audits/2026-12-19-503bfd4e/RECETTE_INTERFACES_2026-12-20.md`.
