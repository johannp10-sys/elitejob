import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';
import { FONCTIONS_CONSOLE } from '../agents/transversal/agent-21-supabase/console';

// Audit du 19/12/2026, E2 (DT-050) : chaque appel d'une fonction SQL écrit dans le code (Agent #21,
// console, API) vise une fonction qui existe après les migrations, avec des paramètres qu'elle
// connaît. Les appels dont le nom n'est pas écrit en clair sont hors de ce contrôle.

let db: PGlite;
before(async () => { db = await creerBaseDeTest(); });
after(async () => { await db.close(); });

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) return nom === 'test-support' ? [] : fichiers(chemin);
    return nom.endsWith('.ts') && !nom.endsWith('.test.ts') ? [chemin] : [];
  });
}

/** Objet littéral qui suit l'appel (accolades équilibrées), ou null s'il n'y en a pas. */
function objetSuivant(source: string, depuis: number): string | null {
  let i = depuis;
  while (i < source.length && /[\s,]/.test(source[i])) i++;
  if (source[i] !== '{') return null;
  let profondeur = 0;
  for (let j = i; j < source.length; j++) {
    if (source[j] === '{') profondeur++;
    else if (source[j] === '}' && --profondeur === 0) return source.slice(i, j + 1);
  }
  return null;
}

interface Appel { fichier: string; fonction: string; parametres: string[] }

function appelsDuCode(): Appel[] {
  const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
  const motif = /\b(?:appeler|appel|rpc)(?:<[^>()]*(?:<[^>()]*>[^>()]*)*>)?\(\s*'(fn_[a-z0-9_]+)'/g;
  const appels: Appel[] = [];
  for (const fichier of fichiers(racine)) {
    const source = readFileSync(fichier, 'utf8');
    for (const m of source.matchAll(motif)) {
      const objet = objetSuivant(source, (m.index ?? 0) + m[0].length);
      // Clés de premier niveau seulement (p_…), les valeurs peuvent contenir des objets.
      const parametres = objet ? [...objet.matchAll(/(?:^|[{,\s])(p_[a-z0-9_]+)\s*[:,}]/g)].map((x) => x[1]) : [];
      appels.push({ fichier: fichier.slice(racine.length + 1), fonction: m[1], parametres: [...new Set(parametres)] });
    }
  }
  return appels;
}

async function catalogue(): Promise<Map<string, Set<string>[]>> {
  const r = await db.query<{ proname: string; args: string[] | null }>(
    `select p.proname, p.proargnames as args from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'juridique') and p.proname like 'fn\\_%'`);
  const m = new Map<string, Set<string>[]>();
  for (const l of r.rows) {
    const liste = m.get(l.proname) ?? [];
    liste.push(new Set(l.args ?? []));
    m.set(l.proname, liste);
  }
  return m;
}

test('E2 : chaque fonction SQL appelée par le code existe et connaît ses paramètres', async () => {
  const cat = await catalogue();
  const appels = appelsDuCode();
  assert.ok(appels.length > 60, `appels trouvés : ${appels.length}`);
  const ecarts: string[] = [];
  for (const a of appels) {
    const surcharges = cat.get(a.fonction);
    if (!surcharges) {
      ecarts.push(`${a.fichier} : ${a.fonction} n'existe pas`);
      continue;
    }
    if (!surcharges.some((args) => a.parametres.every((p) => args.has(p)))) {
      ecarts.push(`${a.fichier} : ${a.fonction}(${a.parametres.join(', ')}) ne correspond à aucune signature`);
    }
  }
  assert.deepEqual(ecarts, []);
});

test('E2 : la liste autorisée de la console ne nomme que des fonctions qui existent, avec un acteur', async () => {
  const cat = await catalogue();
  const absentes = FONCTIONS_CONSOLE.filter((f) => !cat.has(f));
  assert.deepEqual(absentes, []);
  const sansActeur = FONCTIONS_CONSOLE.filter((f) => !(cat.get(f) ?? []).some((args) => args.has('p_acteur')));
  assert.deepEqual(sansActeur, [], 'chaque fonction de la console vérifie qui l’appelle');
});
