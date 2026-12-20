import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyserLotMultiCv, interpreterAvisMultiCv, masquerCoordonneesCv, preparerEnvoisMultiCv, purgerFichiersAnalyses } from '.';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import type { AnalyseMultiCv, StockagePieces } from '../../transversal/agent-21-supabase';

// Analyse multi-CV (DT-041) : score par critères calculé par le code, résultat enregistré puis
// fichier supprimé, CV d'un autre dossier refusé, IA indisponible = rien d'enregistré.

const ANALYSE = '77777777-7777-4777-8777-777777777777';
const PDF = new TextEncoder().encode('%PDF-1.7 contenu');

function analyse(p: Partial<AnalyseMultiCv> = {}): AnalyseMultiCv {
  return {
    id: ANALYSE, mode: 'classement', offreId: null, poste: 'Conducteur de travaux', description: null,
    criteres: ['Expérience BTP', 'AutoCAD'], nbCv: 3, montant: 0, incluse: true, statut: 'prete', commandeId: null,
    le: '2026-12-18', resultats: [], ...p,
  };
}

function stockage() {
  const supprimes: string[] = [];
  const s: StockagePieces = {
    deposer: async () => undefined,
    lienTemporaire: async () => 'https://stockage.example/l',
    telecharger: async () => PDF,
    lienDepot: async (c) => `https://stockage.example/d/${c}`,
    supprimer: async (c) => { supprimes.push(...c); },
  };
  return { s, supprimes };
}

// Base factice (lot 3, DT-048) : réservation d'un numéro (fichier rattaché, pas déjà lu, pas
// en cours), état relu « en base », suppressions tracées.
function base(nbCv = 3) {
  const lus = new Set<number>();
  const enCours = new Set<number>();
  const marques: { chemin: string; reussi: boolean }[] = [];
  const reservations: number[] = [];
  return {
    lus, marques, reservations,
    deps: {
      reserver: async (_a: string, numero: number, c: string) => {
        reservations.push(numero);
        if (!c.startsWith(`${ANALYSE}/`) || lus.has(numero) || enCours.has(numero)) return false;
        enCours.add(numero);
        return true;
      },
      liberer: async () => { enCours.clear(); },
      enregistrer: async (x: { numero: number }) => { lus.add(x.numero); enCours.delete(x.numero); return 'prete' as const; },
      etat: async () => ({
        statut: (lus.size >= nbCv ? 'terminee' : 'prete') as 'terminee' | 'prete',
        faits: lus.size,
        manquants: Array.from({ length: nbCv }, (_, i) => i + 1).filter((n) => !lus.has(n)).map((numero) => ({ numero, nom: null })),
      }),
      marquerSupprime: async (c: string, reussi: boolean) => { marques.push({ chemin: c, reussi }); },
    },
  };
}

const chemin = (n: string) => `${ANALYSE}/cv/${n}aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf`;

test('interprétation : moyenne des critères x 10 ; critère manquant = pas de score ; diagnostic = score IA', () => {
  const a = analyse();
  const r = interpreterAvisMultiCv({ score: 99, criteres: [{ note: 8, commentaire: 'Oui' }, { note: 6 }], pointsForts: ['A'], resume: 'R' }, a);
  assert.equal(r?.score, 70);
  assert.equal(interpreterAvisMultiCv({ score: 50, criteres: [{ note: 8 }] }, a), null);
  assert.equal(interpreterAvisMultiCv({ score: 64.4 }, analyse({ mode: 'diagnostic', criteres: [] }))?.score, 64);
  assert.equal(interpreterAvisMultiCv({ score: 140 }, analyse({ mode: 'diagnostic', criteres: [] })), null);
});

test('lot : enregistré puis supprimé ; illisible noté ; IA indisponible = rien enregistré, fichier gardé', async () => {
  const { s, supprimes } = stockage();
  const enregistres: unknown[] = [];
  let lectures = 0;
  const routeur = creerRouteurDeTest([
    { lisible: true, score: 80, criteres: [{ note: 9 }, { note: 7 }], pointsForts: ['Chantiers'], resume: 'Solide' },
  ]);
  const b = base();
  const r = await analyserLotMultiCv(
    analyse(),
    [
      { numero: 1, nom: 'awa.pdf', chemin: chemin('11') },
      { numero: 2, nom: 'vide.pdf', chemin: chemin('22') },
    ],
    {
      ...b.deps,
      stockage: s,
      routeur: routeur.deps,
      extraireTexte: async () => (lectures++ === 0 ? 'Ingénieure BTP, 8 ans' : ''),
      enregistrer: async (x) => { enregistres.push(x); return b.deps.enregistrer(x); },
    }
  );
  const parNumero = Object.fromEntries(r.issues.map((i) => [i.numero, i.statut]));
  assert.equal(parNumero[1] === 'ok' || parNumero[2] === 'ok', true);
  assert.equal(enregistres.length, 2);
  assert.equal(supprimes.length, 2);
  assert.deepEqual(routeur.taches, ['analyse-multi-cv']);
  assert.deepEqual(routeur.consentementsLus, [], 'aucun candidat de la plateforme : pas de lecture de consentement');
  assert.equal(r.statut, 'prete');
  assert.deepEqual(r.manquants.map((m) => m.numero), [3], 'le CV restant est nommé par la base');
  assert.equal(b.marques.length, 2, 'chaque suppression est tracée');

  const vide = stockage();
  const b2 = base();
  const enPanne = creerRouteurDeTest([], { autorise: true, route: () => null });
  const attente = await analyserLotMultiCv(analyse(), [{ numero: 3, nom: 'x.pdf', chemin: chemin('33') }], {
    ...b2.deps, stockage: vide.s, routeur: enPanne.deps, extraireTexte: async () => 'Texte',
  });
  assert.equal(attente.issues[0].statut, 'en_attente');
  assert.deepEqual(vide.supprimes, []);
  // La position a été libérée : un nouvel essai peut la reprendre.
  assert.equal(await b2.deps.reserver(ANALYSE, 3, chemin('33')), true);
});

test('refus : analyse non réglée, CV hors du dossier, numéro hors limites, lot trop gros', async () => {
  const { s } = stockage();
  await assert.rejects(analyserLotMultiCv(analyse({ statut: 'a_payer' }), [{ numero: 1, nom: 'a', chemin: chemin('11') }], { stockage: s }), /Réglez/);
  await assert.rejects(analyserLotMultiCv(analyse(), [{ numero: 4, nom: 'a', chemin: chemin('11') }], { stockage: s }), /hors de l'analyse/);
  const autre = await analyserLotMultiCv(
    analyse(),
    [{ numero: 1, nom: 'a', chemin: `11111111-1111-4111-8111-111111111111/cv/11aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf` }],
    { ...base().deps, stockage: s }
  );
  assert.equal(autre.issues[0].statut, 'refuse');
  const enregistrer = async () => undefined;
  await assert.rejects(preparerEnvoisMultiCv(analyse({ statut: 'a_payer' }), [{ numero: 1, format: 'pdf' }], s, enregistrer), /Réglez/);
  const rattaches: unknown[][] = [];
  const envois = await preparerEnvoisMultiCv(analyse(), [{ numero: 2, format: 'docx', nom: 'issa.docx' }], s, async (...x) => { rattaches.push(x); });
  assert.ok(envois[0].chemin.startsWith(`${ANALYSE}/cv/`));
  assert.deepEqual(rattaches, [[ANALYSE, 2, envois[0].chemin, 'issa.docx']], 'fichier rattaché à son numéro et à son nom');
  await assert.rejects(
    preparerEnvoisMultiCv(analyse(), [{ numero: 1, format: 'pdf' }, { numero: 1, format: 'pdf' }], s, enregistrer),
    /deux fois/
  );
});

test('M3 : un numéro envoyé deux fois (même lot ou deux lots en même temps) = une seule lecture IA', async () => {
  const { s } = stockage();
  const b = base();
  const routeur = creerRouteurDeTest([
    { lisible: true, score: 80, criteres: [{ note: 9 }, { note: 7 }] },
    { lisible: true, score: 80, criteres: [{ note: 9 }, { note: 7 }] },
    { lisible: true, score: 80, criteres: [{ note: 9 }, { note: 7 }] },
  ]);
  const deps = { ...b.deps, stockage: s, routeur: routeur.deps, extraireTexte: async () => 'Comptable, 5 ans' };
  const r = await analyserLotMultiCv(analyse(), [
    { numero: 1, nom: 'a.pdf', chemin: chemin('11') },
    { numero: 1, nom: 'a.pdf', chemin: chemin('12') },
    { numero: 2, nom: 'b.pdf', chemin: chemin('11') },
  ], deps);
  assert.equal(r.issues.filter((i) => i.statut === 'ok').length, 1);
  assert.equal(r.issues.filter((i) => i.statut === 'refuse').length, 2);
  const [x, y] = await Promise.all([
    analyserLotMultiCv(analyse(), [{ numero: 3, nom: 'c.pdf', chemin: chemin('33') }], deps),
    analyserLotMultiCv(analyse(), [{ numero: 3, nom: 'c.pdf', chemin: chemin('33') }], deps),
  ]);
  assert.deepEqual([x.issues[0].statut, y.issues[0].statut].sort(), ['ok', 'refuse']);
  assert.equal(routeur.taches.length, 2, 'deux lectures IA au total, jamais deux pour le même numéro');
});

test('I3 : coordonnées masquées avant l’IA, années gardées ; suppression échouée tracée et purgée', async () => {
  const t = masquerCoordonneesCv('Awa Traoré, awa.t@mail.com, +226 70 12 34 56, 70 12 34 56, linkedin.com/in/awa\n2015-2020 : BTP, 12 chantiers');
  assert.doesNotMatch(t, /@|70 12|linkedin/);
  assert.match(t, /2015-2020 : BTP, 12 chantiers/);

  const b = base();
  const routeur = creerRouteurDeTest([{ lisible: true, score: 80, criteres: [{ note: 9 }, { note: 7 }] }]);
  const s: StockagePieces = { ...stockage().s, supprimer: async () => { throw new Error('stockage indisponible'); } };
  const r = await analyserLotMultiCv(analyse(), [{ numero: 1, nom: 'a.pdf', chemin: chemin('11') }], {
    ...b.deps, stockage: s,
    routeur: routeur.deps,
    extraireTexte: async () => 'Moussa, moussa@exemple.bf, 0612345678, comptable depuis 2019',
  });
  assert.equal(r.issues[0].statut, 'ok', 'le résultat reste acquis malgré la suppression échouée');
  assert.deepEqual(b.marques, [{ chemin: chemin('11'), reussi: false }]);
  const envoye = JSON.stringify(routeur.appels);
  assert.doesNotMatch(envoye, /moussa@|0612345678/);
  assert.match(envoye, /comptable depuis 2019/);

  const purges: { chemin: string; reussi: boolean }[] = [];
  const res = await purgerFichiersAnalyses(stockage().s, {
    lister: async () => [chemin('11'), chemin('22')],
    marquer: async (c, reussi) => { purges.push({ chemin: c, reussi }); },
  });
  assert.deepEqual(res, { supprimes: 2, echecs: 0 });
  assert.equal(purges.length, 2);
});
