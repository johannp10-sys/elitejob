import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { importerTexteDeLoi } from '.';

// Import d'un texte officiel dans la base juridique (Agent #19, DT-035), depuis un fichier texte
// copié du Journal officiel ou du site de l'autorité :
//   npx tsx src/agents/transversal/agent-19-juridique/importer.ts --pays SN --autorite CDP \
//     --titre "Loi sur la protection des données à caractère personnel" --reference "Loi n°2008-12" \
//     --publiee 2008-01-25 --origine https://adresse-officielle-du-texte loi-2008-12.txt
// Sans adresse : --origine fichier:loi-2008-12.txt. Variables du serveur : SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY, DEEPSEEK_API_KEY (classement des articles), jamais dans le code.

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    pays: { type: 'string' },
    autorite: { type: 'string' },
    titre: { type: 'string' },
    reference: { type: 'string' },
    publiee: { type: 'string' },
    origine: { type: 'string' },
  },
});

const fichier = positionals[0];
if (!fichier || !values.pays || !values.autorite || !values.titre || !values.reference || !values.origine) {
  console.error('Usage : importer.ts --pays XX --autorite … --titre … --reference … [--publiee AAAA-MM-JJ] --origine … fichier.txt');
  process.exit(2);
}

importerTexteDeLoi({
  pays: values.pays.toUpperCase(),
  autorite: values.autorite,
  titre: values.titre,
  reference: values.reference,
  datePublication: values.publiee ?? null,
  origine: values.origine,
  texte: readFileSync(fichier, 'utf8'),
})
  .then((b) => {
    console.log(b.nouveau
      ? `Version ${b.version} importée : ${b.articles} articles, ${b.nonClasses} sans domaine (à reclasser).`
      : `Texte déjà présent (version ${b.version}) : rien d'ajouté.`);
  })
  .catch((e: unknown) => {
    console.error('Import échoué :', e instanceof Error ? e.message : 'erreur');
    process.exitCode = 1;
  });
