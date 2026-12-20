# Elite Job • Vérifications à faire sur la recette (E2, E3)

Ces contrôles demandent l'accès à la base en ligne et aux comptes des prestataires : ils ne peuvent pas être faits depuis le dépôt. Tout ce qui pouvait être vérifié localement l'est par la suite de tests (`npm test`).

## Déjà vérifié par les tests (local)

- Chaque fonction SQL appelée par le code existe après les migrations et connaît ses paramètres ; chaque fonction de la console vérifie qui l'appelle (`src/test-support/appels-sql.test.ts`).
- Console : code e-mail puis code de l'application d'authentification, refus d'un code déjà servi, droits relus à chaque appel (`src/api/console.test.ts`, `src/test-support/console.test.ts`).
- Conditions d'ouverture d'un pays, contrôlées par la base (`fn_admin_pays_prets`, onglet « Pays et paiement » de la console).

## À faire sur la base en ligne, une fois les migrations poussées

1. Migrations : `npx supabase migration list --linked` doit montrer, à gauche et à droite, les mêmes migrations que `supabase/migrations/`, jusqu'à `20261219050000`.
2. Console : se connecter avec le compte fondateur (code e-mail puis application d'authentification) ; ouvrir chaque onglet ; ouvrir « Pays et paiement » et lire, pays par pays, la liste « À faire ».
3. Stockage : le dépôt privé des pièces existe et n'est pas public (réglage Supabase Storage).
4. Tâches planifiées du serveur (toutes à installer) :
   - relance des paiements et retour des avoirs : `npx tsx src/agents/transversal/agent-17-paiement/relancer.ts` toutes les 5 minutes ;
   - purge des CV de l'analyse multi-CV : `npx tsx src/agents/analyse-cv/analyse-multi-cv/purger.ts` une fois par jour ;
   - sourcing des offres (déjà prévu) : `src/agents/sourcing/agent-24-sourcing/lancer.ts` le lundi et le jeudi.

## Conditions d'ouverture d'un pays (lues par la console)

| Condition | Qui la remplit |
| --- | --- |
| CGU candidat et recruteur publiées avec leur texte | L'agent juridique rédige ; publication depuis l'onglet CGU de la console |
| Agrégateur de paiement réel actif dans le pays | Compte marchand du fondateur, puis réglage dans la console |
| Tarifs du palier du pays | Déjà chargés par les migrations |
| Lois chargées et règles validées | Import des lois (`npm run lois:importer`), puis validation des règles |
| Source d'offres active | L'Agent #24 lit le robots.txt et active la source tout seul |
| Réponses de FAQ validées | Validation des réponses proposées |

Les envois réels (Brevo pour les e-mails, Orange pour les SMS) et la livraison des notifications se testent une fois les comptes ouverts et les clés posées sur le serveur.
