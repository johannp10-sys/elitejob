import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matcherOffre, type DependancesMatching } from './index';
import { creerScoreurCompatibiliteIA, scoreValide } from './scoreur-deepseek';
import { creerRouteurDeTest, routeDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import type { CandidatPreFiltre, Offre } from '../../transversal/agent-21-supabase';

// Contrôle des agents du 20/12/2026 (PR #9), A4 : un score IA hors limites n'est jamais
// transformé en 100/100 (ni en 0). Il est refusé avant le classement : seconde lecture si la
// route le prévoit, sinon retour à la formule avec le motif.

const OFFRE = {
  id: 'o', source: 'plateforme', entrepriseId: null, nomEntrepriseExterne: null, titre: 'Comptable',
  secteur: 'Finance', typeContrat: 'CDI', pays: 'BF', localisation: null, description: 'Excel, comptabilité.',
  statut: 'active', lienExterne: null, dateLimiteSoumission: null,
} as unknown as Offre;
const CANDIDAT: CandidatPreFiltre = { candidatId: 'a', competences: ['Excel', 'Comptabilité'], niveauSeniorite: 'confirme', scoreProfil: 69 };

function deps(reponses: unknown[], escalade = false): { deps: DependancesMatching; appels: () => number } {
  const routeur = creerRouteurDeTest(reponses, escalade
    ? { route: (t) => ({ ...routeDeTest(t), modele_escalade: 'modele-pro', escalade_lit_images: true }) }
    : {});
  return {
    deps: { chargerOffre: async () => OFFRE, prefiltrer: async () => [CANDIDAT], scoreur: creerScoreurCompatibiliteIA(routeur.deps) },
    appels: () => routeur.appels.length,
  };
}

test('A4 : bornes du score IA (−1, 0, 100, 101, 140, absent, texte)', () => {
  assert.equal(scoreValide({ score: -1 }), false);
  assert.equal(scoreValide({ score: 0 }), true);
  assert.equal(scoreValide({ score: 100 }), true);
  assert.equal(scoreValide({ score: 101 }), false);
  assert.equal(scoreValide({ score: 140 }), false);
  assert.equal(scoreValide({}), false);
  assert.equal(scoreValide({ score: '83' }), false);
  assert.equal(scoreValide({ score: Number.NaN }), false);
});

test('A4 : score de 140 sans seconde lecture prévue → formule, motif « réponse IA invalide », jamais 100', async () => {
  const d = deps([{ score: 140 }]);
  const [r] = await matcherOffre('o', {}, d.deps);
  assert.equal(r.moteur, 'formule');
  assert.match(r.repli ?? '', /réponse IA invalide/);
  assert.notEqual(r.scoreCompatibilite, 100);
  assert.equal(d.appels(), 1);
});

test('A4 : score de 140 puis lecture valide par le modèle supérieur → score retenu, moteur IA', async () => {
  const d = deps([{ score: 140 }, { score: 83 }], true);
  const [r] = await matcherOffre('o', {}, d.deps);
  assert.equal(r.moteur, 'ia');
  assert.equal(r.scoreCompatibilite, 83);
  assert.equal(d.appels(), 2);
});

test('A4 : valeurs limites acceptées telles quelles (0 et 100)', async () => {
  for (const score of [0, 100]) {
    const [r] = await matcherOffre('o', {}, deps([{ score }]).deps);
    assert.equal(r.moteur, 'ia');
    assert.equal(r.scoreCompatibilite, score);
  }
});
