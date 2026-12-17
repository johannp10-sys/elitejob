import { executerSessionSourcing } from '.';

// Point d'entrée du service #24 sur OCI (DT-003, DT-007), lancé par le planificateur du serveur
// le lundi et le jeudi à la même heure, par exemple :  0 2 * * 1,4  (02:00 UTC).
// Variables du serveur (définies par le fondateur, jamais dans le code) : SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY, DEEPSEEK_API_KEY. N'affiche que des nombres.

executerSessionSourcing()
  .then((b) => {
    console.log(
      `Session ${b.statut} : ${b.offresLues} lues, ${b.ajoutees} ajoutées, ${b.doublons} doublons, ` +
        `${b.rejetees} rejetées, ${b.enAttente} en attente, ${b.purgees} purgées, ` +
        `${b.sourcesEnErreur.length} source(s) en erreur`
    );
  })
  .catch((e: unknown) => {
    console.error('Session de sourcing échouée :', e instanceof Error ? e.name : 'erreur');
    process.exitCode = 1;
  });
