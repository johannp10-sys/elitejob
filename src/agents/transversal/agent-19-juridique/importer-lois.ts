import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { importerLois, type LoiDuManifeste } from '.';

// Charge les lois du manifeste dans la base de l'Agent #19 (DT-035), sans IA :
//   npm run lois:importer
// Un pays dont le seul texte en ligne est scanné (ou introuvable) se charge depuis un fichier texte :
//   npm run lois:importer -- --pays CI --fichier loi-2013-450.txt
// Variables à définir sur le poste ou le serveur, jamais dans le code : SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY. Une loi déjà chargée n'est pas ajoutée deux fois.

const { values } = parseArgs({
  options: {
    pays: { type: 'string' },
    fichier: { type: 'string' },
    manifeste: { type: 'string', default: 'juridique/lois/manifeste.json' },
  },
});

if (values.fichier && !values.pays) {
  console.error('Avec --fichier, indiquez le pays : --pays CI');
  process.exit(2);
}

const manifeste = JSON.parse(readFileSync(resolve(values.manifeste), 'utf8')) as { lois: LoiDuManifeste[] };
const pays = values.pays?.toUpperCase();
const lois = pays ? manifeste.lois.filter((l) => l.pays === pays) : manifeste.lois;
if (lois.length === 0) {
  console.error(`Aucune loi pour le pays ${pays ?? ''} dans le manifeste`);
  process.exit(2);
}
const fichiers = values.fichier && pays
  ? { [pays]: { texte: readFileSync(resolve(values.fichier), 'utf8'), nom: basename(values.fichier) } }
  : {};

importerLois(lois, fichiers)
  .then((bilans) => {
    for (const b of bilans) {
      if (b.statut === 'importee') {
        console.log(b.nouveau
          ? `${b.pays} ${b.reference} : chargée, ${b.articles} articles (${b.nonClasses} sans domaine).`
          : `${b.pays} ${b.reference} : déjà chargée, rien d'ajouté.`);
      } else {
        console.log(`${b.pays} ${b.reference} : non chargée, ${b.raison}.`);
      }
    }
    if (bilans.some((b) => b.statut === 'non_importee' && !/fournir un fichier/.test(b.raison))) process.exitCode = 1;
  })
  .catch((e: unknown) => {
    console.error('Chargement échoué :', e instanceof Error ? e.message : 'erreur');
    process.exitCode = 1;
  });
