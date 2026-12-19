import { purgerFichiersAnalyses } from '.';

// Purge planifiée des CV de l'analyse multi-CV (I3, DT-048), lancée par le planificateur du
// serveur une fois par jour, par exemple :  30 3 * * *  (03:30 UTC).
// Supprime les fichiers déjà lus, ceux d'une analyse terminée, et ceux préparés depuis plus
// que la durée de conservation (lus, échoués ou abandonnés). N'affiche que des nombres.
// Variables du serveur (définies par le fondateur, jamais dans le code) : SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY.

purgerFichiersAnalyses()
  .then((b) => console.log(`Purge des CV d'analyse : ${b.supprimes} supprimé(s), ${b.echecs} échec(s)`))
  .catch((e: unknown) => {
    console.error('Purge des CV d’analyse échouée :', e instanceof Error ? e.name : 'erreur');
    process.exitCode = 1;
  });
