import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estAnalyseIAEnAttente,
  lisibiliteRenseignee,
  obtenirResultatTacheIA,
  TacheIAEnAttenteError,
} from './tache';
import { ConsentementAnalyseIAAbsentError } from './consentement-cgu';
import { AnalyseIAIndisponibleError } from './client';
import { creerRouteurDeTest } from './routeur-de-test';
import { PROMPT_DIPLOME } from './prompts';

const DEMANDE = {
  tache: 'analyse-diplome',
  agent: '#2',
  candidatId: 'cand-1',
  prompt: PROMPT_DIPLOME,
  contenu: { imageUrl: 'https://signe.test/diplome.jpg' },
  suffisant: lisibiliteRenseignee,
};

test('tâche réussie : le résultat de la route est rendu tel quel', async () => {
  const { deps, taches, journal } = creerRouteurDeTest([{ lisible: true, nomEtablissement: 'INP-HB' }]);
  assert.deepEqual(await obtenirResultatTacheIA(DEMANDE, deps), { lisible: true, nomEtablissement: 'INP-HB' });
  assert.deepEqual(taches, ['analyse-diplome']);
  assert.deepEqual(journal.map((j) => [j.tache, j.agent, j.resultat]), [['analyse-diplome', '#2', 'ok']]);
});

test('clause d\'analyse IA non acceptée : refus explicite, aucune image envoyée', async () => {
  const { deps, appels } = creerRouteurDeTest([{ lisible: true }], { autorise: false });
  await assert.rejects(() => obtenirResultatTacheIA(DEMANDE, deps), ConsentementAnalyseIAAbsentError);
  assert.equal(appels.length, 0);
});

test('panne, route absente ou réponse sans « lisible » : tâche en attente, jamais une validation', async () => {
  const cas: Array<[ReturnType<typeof creerRouteurDeTest>, string]> = [
    [creerRouteurDeTest([new Error('réseau')]), 'ia_indisponible'],
    [creerRouteurDeTest([], { route: () => null }), 'route_absente'],
    [creerRouteurDeTest([{ nomEtablissement: 'INP-HB' }]), 'reponse_insuffisante'],
    [creerRouteurDeTest(['pas du json']), 'reponse_insuffisante'],
  ];
  for (const [{ deps }, raison] of cas) {
    await assert.rejects(
      () => obtenirResultatTacheIA(DEMANDE, deps),
      (e: unknown) => e instanceof TacheIAEnAttenteError && e.raison === raison && e instanceof AnalyseIAIndisponibleError
    );
  }
});

test('estAnalyseIAEnAttente : consentement absent et tâche en attente seulement', () => {
  assert.equal(estAnalyseIAEnAttente(new ConsentementAnalyseIAAbsentError('x')), true);
  assert.equal(estAnalyseIAEnAttente(new TacheIAEnAttenteError('t', 'ia_indisponible')), true);
  assert.equal(estAnalyseIAEnAttente(new AnalyseIAIndisponibleError('x')), false);
  assert.equal(estAnalyseIAEnAttente(new Error('x')), false);
});
