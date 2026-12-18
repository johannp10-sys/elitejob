import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyserLotMultiCv, interpreterAvisMultiCv, preparerEnvoisMultiCv } from '.';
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
  const r = await analyserLotMultiCv(
    analyse(),
    [
      { numero: 1, nom: 'awa.pdf', chemin: chemin('11') },
      { numero: 2, nom: 'vide.pdf', chemin: chemin('22') },
    ],
    {
      stockage: s,
      routeur: routeur.deps,
      extraireTexte: async () => (lectures++ === 0 ? 'Ingénieure BTP, 8 ans' : ''),
      enregistrer: async (x) => { enregistres.push(x); return 'prete'; },
    }
  );
  const parNumero = Object.fromEntries(r.issues.map((i) => [i.numero, i.statut]));
  assert.equal(parNumero[1] === 'ok' || parNumero[2] === 'ok', true);
  assert.equal(enregistres.length, 2);
  assert.equal(supprimes.length, 2);
  assert.deepEqual(routeur.taches, ['analyse-multi-cv']);
  assert.deepEqual(routeur.consentementsLus, [], 'aucun candidat de la plateforme : pas de lecture de consentement');
  assert.equal(r.statut, 'prete');

  const vide = stockage();
  const enPanne = creerRouteurDeTest([], { autorise: true, route: () => null });
  const attente = await analyserLotMultiCv(analyse(), [{ numero: 3, nom: 'x.pdf', chemin: chemin('33') }], {
    stockage: vide.s, routeur: enPanne.deps, extraireTexte: async () => 'Texte', enregistrer: async () => 'prete',
  });
  assert.equal(attente.issues[0].statut, 'en_attente');
  assert.deepEqual(vide.supprimes, []);
});

test('refus : analyse non réglée, CV hors du dossier, numéro hors limites, lot trop gros', async () => {
  const { s } = stockage();
  await assert.rejects(analyserLotMultiCv(analyse({ statut: 'a_payer' }), [{ numero: 1, nom: 'a', chemin: chemin('11') }], { stockage: s }), /Réglez/);
  await assert.rejects(analyserLotMultiCv(analyse(), [{ numero: 4, nom: 'a', chemin: chemin('11') }], { stockage: s }), /hors de l'analyse/);
  const autre = await analyserLotMultiCv(
    analyse(),
    [{ numero: 1, nom: 'a', chemin: `11111111-1111-4111-8111-111111111111/cv/11aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf` }],
    { stockage: s, enregistrer: async () => 'prete' }
  );
  assert.equal(autre.issues[0].statut, 'refuse');
  await assert.rejects(preparerEnvoisMultiCv(analyse({ statut: 'a_payer' }), [{ numero: 1, format: 'pdf' }], s), /Réglez/);
  const envois = await preparerEnvoisMultiCv(analyse(), [{ numero: 2, format: 'docx' }], s);
  assert.ok(envois[0].chemin.startsWith(`${ANALYSE}/cv/`));
});
