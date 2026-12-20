import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import {
  enregistrerReaction,
  recommanderCandidats,
  type DependancesReaction,
} from './index';
import { matcherOffre, type OptionsMatching } from '../agent-10-matching';
import {
  creerBaseDeTest,
  dependancesMatchingPglite,
  insererCandidat,
  insererOffre,
  insererProfil,
} from '../../../test-support/base-de-test';
let db: PGlite;
let offreId: string;
const visibles = new Set<string>();
const nonVisibles = new Set<string>();

const espion = { scorer: async () => 75 };

before(async () => {
  db = await creerBaseDeTest();
  offreId = await insererOffre(db, { secteur: 'Mines', typeContrat: 'CDI', pays: 'ML' });

  for (let i = 0; i < 9; i++) {
    // 3 candidats Or/Diamant (visibles), 3 Bronze/Argent (N3 non atteint), 3 sans palier.
    const options =
      i < 2 ? { palierPaye: 'or', palierValide: 'or' }
      : i === 2 ? { palierPaye: 'diamant', palierValide: 'diamant' }
      : i < 6 ? { palierPaye: 'argent', palierValide: 'argent' }
      : {};
    const id = await insererCandidat(db, i, options);
    await insererProfil(db, id, { secteurs: ['mines'], typesContrat: ['cdi'], paysCibles: ['ML'], competences: ['forage'] });
    (i < 3 ? visibles : nonVisibles).add(id);
  }
});

after(async () => {
  await db.close();
});

test('Agent #12 : uniquement les candidats visible_recruteur = true (Or/Diamant)', async () => {
  let optionsRecues: OptionsMatching | undefined;
  const resultats = await recommanderCandidats(offreId, {
    matcher: (id, options) => {
      optionsRecues = options;
      return matcherOffre(id, options, dependancesMatchingPglite(db, espion));
    },
  });

  assert.equal(optionsRecues?.visibleRecruteurUniquement, true, 'filtre obligatoire toujours activé');
  assert.deepEqual(new Set(resultats.map((r) => r.reference)), visibles);
  for (const r of resultats) {
    assert.ok(!nonVisibles.has(r.reference));
  }
});

test('Agent #12 : profils anonymisés — aucun nom, téléphone ni email', async () => {
  const resultats = await recommanderCandidats(offreId, {
    matcher: (id, options) => matcherOffre(id, options, dependancesMatchingPglite(db, espion)),
  });

  assert.ok(resultats.length > 0);
  for (const r of resultats) {
    assert.deepEqual(
      Object.keys(r).sort(),
      ['competences', 'moteur', 'niveauSeniorite', 'reference', 'scoreCompatibilite', 'scoreProfil']
    );
  }
  const brut = JSON.stringify(resultats);
  assert.ok(!/telephone|email|@test\.local|\+225/i.test(brut), 'aucune donnée de contact dans la sortie');
});

function dependancesReaction(statut: 'ok' | 'bloque'): { deps: DependancesReaction; insertions: unknown[] } {
  const insertions: unknown[] = [];
  return {
    insertions,
    deps: {
      filtre: { filtrer: async () => ({ statut }) },
      inserer: async (i) => { insertions.push(i); },
    },
  };
}

test('réactions : une vue ne passe pas par le filtre de commentaires', async () => {
  const { deps, insertions } = dependancesReaction('ok');
  await enregistrerReaction({ candidatId: 'c', recruteurId: 'r', type: 'vue' }, deps);
  assert.deepEqual(insertions, [{ candidatId: 'c', recruteurId: 'r', type: 'vue' }]);
});

test('réactions : un commentaire est filtré et son statut stocké', async () => {
  const { deps, insertions } = dependancesReaction('bloque');
  const sortie = await enregistrerReaction(
    { candidatId: 'c', recruteurId: 'r', type: 'commentaire', commentaireTexte: 'appelez-moi au 0700000000' },
    deps
  );
  assert.equal(sortie.commentaireFiltreStatut, 'bloque');
  assert.equal((insertions[0] as { commentaireFiltreStatut: string }).commentaireFiltreStatut, 'bloque');
});

test('réactions : un commentaire sans texte est refusé', async () => {
  const { deps } = dependancesReaction('ok');
  await assert.rejects(
    () => enregistrerReaction({ candidatId: 'c', recruteurId: 'r', type: 'commentaire' }, deps),
    /texte/
  );
});

test('bouchon Agent #7 : laisse tout passer (TODO bloquant avant production)', async () => {
  const { filtreCommentaireSimule } = await import('./filtre-commentaire');
  assert.deepEqual(await filtreCommentaireSimule.filtrer('contactez-moi au 0700000000'), { statut: 'ok' });
});
