# Base de démonstration (DT-019)

Les données fictives vivent dans un **projet Supabase séparé**, jamais dans la production
(décision du fondateur, 10/12/2026). La production garde tous ses verrous : rien n'y est effacé.

> ⚠️ Ne jamais lancer `supabase link` vers la démo : le projet lié reste la production.
> Toutes les commandes de démo passent par `--db-url "$env:DEMO_DB_URL"`. Ne jamais lancer
> `db reset` sans `--db-url` : cela viserait la production.

## 1. Créer la base (une seule fois)
1. Sur supabase.com, créer un 2e projet (offre gratuite), nommé par exemple `elitejob-demo`, région eu-west-1.
2. Copier sa chaîne de connexion (Project Settings > Database > Connection string, mode « Session »)
   et la ranger dans une variable Windows utilisateur `DEMO_DB_URL` (elle contient le mot de passe :
   jamais dans le chat, le code ou un fichier du dépôt).
3. Dans PowerShell, depuis `C:\dev\elitejob-claude` :
   ```
   $env:DEMO_DB_URL = [Environment]::GetEnvironmentVariable('DEMO_DB_URL','User')
   npx supabase db push --db-url "$env:DEMO_DB_URL"
   ```

## 2. Charger les données fictives
Dans le projet **elitejob-demo** (bien vérifier le nom en haut de l'écran), SQL Editor :
1. coller et exécuter `supabase/demo/donnees_fictives.sql` ;
2. **ensuite seulement**, créer l'administrateur de la démo :
   `select fn_creer_super_admin('<adresse>', '<nom>');`
   (le script refuse de tourner s'il existe déjà un compte d'administration : c'est ce qui
   l'empêche de tourner sur la production).

3. pour la recette des inscriptions, publier les **CGU fictives** : coller et exécuter
   `supabase/demo/cgu_fictives.sql` (version commune « recette-fictive », texte sans valeur
   juridique ; le script refuse de tourner hors de la base de démonstration).

## 3. Purger (remise à zéro)
```
npx supabase db reset --db-url "$env:DEMO_DB_URL"
```
La base de démo est vidée et les migrations rejouées ; recommencer à l'étape 2.
