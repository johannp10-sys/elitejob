import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculerScoreProfil, type ProfilNormalise } from './index';

const MAINTENANT = new Date('2026-09-25T00:00:00Z');

const profilComplet: ProfilNormalise = {
  secteurs: ['Génie civil'],
  typesContrat: ['CDI'],
  localisations: ['Abidjan'],
  paysCibles: ['CI'],
  competences: ['béton', 'topographie', 'autocad', 'gestion de chantier', 'budget'],
  niveauSeniorite: 'confirme',
  experiences: [{ entreprise: 'Bouygues', debut: new Date('2018-01-01'), fin: new Date('2022-06-30') }],
  diplomes: [{ etablissement: 'INP-HB', date: new Date('2017-07-01') }],
};

test('profil complet et cohérent : score 100', () => {
  assert.equal(calculerScoreProfil(profilComplet, MAINTENANT), 100);
});

test('profil vide : score bas mais dans [0, 100]', () => {
  const score = calculerScoreProfil(
    { secteurs: [], typesContrat: [], localisations: [], paysCibles: [], competences: [] },
    MAINTENANT
  );
  assert.ok(score >= 0 && score <= 100);
  assert.ok(score < 40, `score inattendu : ${score}`);
});

test('un profil plus complet a un meilleur score', () => {
  const partiel = { ...profilComplet, competences: ['béton'], diplomes: [], experiences: [] };
  assert.ok(calculerScoreProfil(profilComplet, MAINTENANT) > calculerScoreProfil(partiel, MAINTENANT));
});

test('incohérences (fin avant début, dates futures) : le score baisse', () => {
  const incoherent: ProfilNormalise = {
    ...profilComplet,
    experiences: [{ debut: new Date('2022-01-01'), fin: new Date('2019-01-01') }],
    diplomes: [{ date: new Date('2030-01-01') }],
  };
  assert.ok(calculerScoreProfil(incoherent, MAINTENANT) < calculerScoreProfil(profilComplet, MAINTENANT));
});

test('le score reste dans [0, 100] même avec beaucoup d\'incohérences', () => {
  const enorme: ProfilNormalise = {
    ...profilComplet,
    experiences: Array.from({ length: 20 }, () => ({
      debut: new Date('2030-01-01'), fin: new Date('2020-01-01'),
    })),
  };
  const score = calculerScoreProfil(enorme, MAINTENANT);
  assert.ok(score >= 0 && score <= 100);
});

test('recalcul : un profil modifié donne un nouveau score', () => {
  const avant = calculerScoreProfil({ ...profilComplet, competences: [] }, MAINTENANT);
  const apres = calculerScoreProfil(profilComplet, MAINTENANT);
  assert.ok(apres > avant);
});
