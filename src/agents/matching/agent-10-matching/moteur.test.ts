import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matcherOffre, type DependancesMatching } from './index';
import { scoreurCompatibiliteSimule } from './scoreur-ia';
import { ConsentementAnalyseIAAbsentError, TacheIAEnAttenteError } from '../../transversal/agent-22-deepseek';
import type { CandidatPreFiltre, Offre } from '../../transversal/agent-21-supabase';

// V3 (audit du 19/12/2026, DT-047) : moteur réellement utilisé tracé pour chaque profil,
// repli vers la formule quand l'IA demandée ne peut pas noter un profil.

const OFFRE = {
  id: 'o', source: 'plateforme', entrepriseId: null, nomEntrepriseExterne: null, titre: 'Comptable',
  secteur: 'Finance', typeContrat: 'CDI', pays: 'CI', localisation: null, description: 'Comptabilité générale, Sage, Excel',
  statut: 'active', lienExterne: null, dateLimiteSoumission: null,
} as unknown as Offre;

const candidat = (id: string, competences: string[]): CandidatPreFiltre => ({ candidatId: id, competences, niveauSeniorite: null, scoreProfil: 60 });

function deps(scoreur: DependancesMatching['scoreur']): DependancesMatching {
  return {
    chargerOffre: async () => OFFRE,
    prefiltrer: async () => [candidat('a', ['Sage', 'Excel']), candidat('b', ['Excel']), candidat('c', ['Sage'])],
    scoreur,
  };
}

test('formule par défaut : moteur « formule » sur chaque profil, aucun repli', async () => {
  const r = await matcherOffre('o', {}, deps(scoreurCompatibiliteSimule));
  assert.ok(r.every((x) => x.moteur === 'formule' && !x.repli));
  assert.equal(r[0].candidat.candidatId, 'a', 'plus de compétences retrouvées dans l\'offre = mieux classé');
});

test('IA demandée : profil sans clause IA ou IA en panne noté par la formule, repli tracé ; autre erreur remontée', async () => {
  const ia = {
    moteur: 'ia' as const,
    async scorer(_o: Offre, c: CandidatPreFiltre) {
      if (c.candidatId === 'b') throw new ConsentementAnalyseIAAbsentError('clause');
      if (c.candidatId === 'c') throw new TacheIAEnAttenteError('score-compatibilite', 'route_inactive');
      return 95;
    },
  };
  const r = await matcherOffre('o', {}, deps(ia));
  const parId = new Map(r.map((x) => [x.candidat.candidatId, x]));
  assert.equal(parId.get('a')?.moteur, 'ia');
  assert.equal(parId.get('a')?.scoreCompatibilite, 95);
  assert.equal(parId.get('b')?.moteur, 'formule');
  assert.match(String(parId.get('b')?.repli), /non autorisée/);
  assert.match(String(parId.get('c')?.repli), /indisponible/);
  const casse = { moteur: 'ia' as const, async scorer(): Promise<number> { throw new Error('bug'); } };
  await assert.rejects(() => matcherOffre('o', {}, deps(casse)), /bug/);
});
