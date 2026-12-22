import { envoyerCampagnesValidees } from '.';

// Envoi des campagnes de relance (#25, DT-036, contrôle des agents du 20/12/2026), lancé par
// le planificateur du serveur toutes les 15 minutes, par exemple :  */15 * * * *
// Seules les campagnes validées par un administrateur partent ; chaque candidat ne reçoit
// qu'un message par campagne et au plus un toutes les deux semaines. N'affiche que des nombres.
// Variables du serveur (définies par le fondateur, jamais dans le code) : SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY, ELITEJOB_SECRET_JETONS, ELITEJOB_URL_PUBLIQUE, et les réglages
// de Brevo et d'Orange pour les emails et les SMS.

envoyerCampagnesValidees()
  .then((b) =>
    console.log(
      `Campagnes : ${b.campagnes} prise(s), ${b.traitees} traitée(s), ${b.terminees} close(s), ` +
        `${b.reussies} réussie(s), ${b.partielles} partielle(s), ${b.enEchec} en échec, ${b.simulees} simulée(s), ` +
        `${b.erreurs} interrompue(s) ; messages : ${b.messagesEnvoyes} livré(s), ${b.messagesEnEchec} en échec, ` +
        `${b.simulations} simulé(s)`
    )
  )
  .catch((e: unknown) => {
    console.error('Envoi des campagnes échoué :', e instanceof Error ? e.name : 'erreur');
    process.exitCode = 1;
  });
