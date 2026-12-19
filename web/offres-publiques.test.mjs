import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compte, lienSur, resumeOffre } from './offres-publiques.js';

// Offres publiques (site et application) : anonymat des offres de la plateforme, liens sûrs.

const NOMS = { BF: 'Burkina Faso' };
const base = {
  id: 'o1', titre: 'Conducteur de travaux', secteur: 'BTP', typeContrat: 'CDI', pays: 'BF', localisation: 'Ouagadougou',
  dateLimite: '2027-01-10', publieeLe: '2026-12-17', entreprise: null, lien: null,
};

test('offre Elite Job : sans entreprise, le candidat se fait repérer par son compte (jamais de contact direct)', () => {
  const r = resumeOffre({ ...base, source: 'plateforme', entreprise: 'Fuite SA', lien: 'https://fuite.example' }, NOMS, '../');
  assert.equal(r.ligne, 'Ouagadougou, Burkina Faso · CDI');
  assert.deepEqual(r.action, {
    libelle: 'Être repéré pour cette offre', href: '../connexion.html?espace=candidat&suite=offres&offre=o1', externe: false,
  });
  assert.equal(r.echeance, 'Jusqu’au 10/01/2027');
});

test('offre relayée : entreprise et lien de la source, en https seulement', () => {
  const r = resumeOffre({ ...base, source: 'agent_24', entreprise: 'Bati BF', lien: 'https://emploi.example/1', dateLimite: null }, NOMS);
  assert.equal(r.ligne, 'Bati BF · Ouagadougou, Burkina Faso · CDI');
  assert.equal(r.action.href, 'https://emploi.example/1');
  assert.equal(r.echeance, 'Sans date limite');
  const piege = resumeOffre({ ...base, source: 'agent_24', lien: 'javascript:alert(1)' }, NOMS);
  assert.equal(piege.action.externe, false);
});

test('lienSur et compte', () => {
  assert.equal(lienSur('http://site.example'), null);
  assert.equal(lienSur('pas une adresse'), null);
  assert.equal(lienSur('https://site.example/a'), 'https://site.example/a');
  assert.equal(compte(1, 'offre'), '1 offre');
  assert.equal(compte(1200, 'offre'), `${(1200).toLocaleString('fr-FR')} offres`);
});
