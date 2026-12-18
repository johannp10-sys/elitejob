import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapOffrePubliqueRow, motifContient } from './offres';

// Offres publiques (accueil du site et de l'application) : anonymat des offres de la plateforme.

const ligne = {
  id: 'o1', titre: 'Comptable', secteur: 'Finance', type_contrat: 'CDD', pays: 'SN', localisation: 'Dakar',
  date_limite_soumission: '2027-01-10', date_publication: '2026-12-17T08:00:00Z',
  nom_entreprise_externe: 'Société X', lien_externe: 'https://emploi.example/offre/1',
};

test("offre de la plateforme : ni entreprise ni lien, même s'ils étaient remplis", () => {
  const o = mapOffrePubliqueRow({ ...ligne, source: 'plateforme' });
  assert.equal(o.entreprise, null);
  assert.equal(o.lien, null);
  assert.equal(o.typeContrat, 'CDD');
});

test('offre collectée (#24) : entreprise et lien de la source donnés', () => {
  const o = mapOffrePubliqueRow({ ...ligne, source: 'agent_24' });
  assert.equal(o.entreprise, 'Société X');
  assert.equal(o.lien, 'https://emploi.example/offre/1');
});

test('recherche « contient » : % _ et \\ échappés', () => {
  assert.equal(motifContient('chef'), '%chef%');
  assert.equal(motifContient('100%_a\\b'), '%100\\%\\_a\\\\b%');
});
