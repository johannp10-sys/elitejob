import { recommanderOffresNouvelles } from '.';

// Recommandation des nouvelles offres (#11, contrôle des agents du 20/12/2026), lancée par le
// planificateur du serveur toutes les 15 minutes, par exemple :  */15 * * * *
// Chaque offre active pas encore traitée (publiée par un recruteur ou collectée par #24) est
// proposée une fois aux candidats compatibles, dans leur messagerie interne. N'affiche que
// des nombres. Variables du serveur (définies par le fondateur, jamais dans le code) :
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DEEPSEEK_API_KEY.

recommanderOffresNouvelles()
  .then((b) =>
    console.log(
      `Recommandations : ${b.offres} offre(s), ${b.reussies} traitée(s), ${b.echecs} en échec, ${b.messagesDeposes} message(s) déposé(s)`
    )
  )
  .catch((e: unknown) => {
    console.error('Recommandation des offres échouée :', e instanceof Error ? e.name : 'erreur');
    process.exitCode = 1;
  });
