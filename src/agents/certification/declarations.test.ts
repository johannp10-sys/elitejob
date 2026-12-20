import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparerDiplome, comparerExperience, nomsProches } from './declarations';
import { verifierDiplome } from './agent-2-diplomes';
import { verifierExperience } from './agent-3-experience';

// C2 (audit du 19/12/2026, DT-046) : dossier conforme, contradictoire, incomplet.

const DOC = { type: 'diplome', url: 'https://signed.test/doc.jpg', chemin: 'c/diplome/1.jpg' };

test('noms proches : sigle et nom complet, mots vides ignorés ; noms différents refusés', () => {
  assert.ok(nomsProches('Université Joseph Ki-Zerbo', 'Univ. Joseph Ki Zerbo (Ouagadougou)'));
  assert.ok(nomsProches('ESC Abidjan', 'ESC d\'Abidjan'));
  assert.ok(nomsProches('Sahel BTP SARL', 'Sahel BTP'));
  assert.ok(!nomsProches('Sahel BTP', 'Orange Burkina'));
  assert.ok(!nomsProches('', 'Orange'));
});

test('diplôme : CV non lu = indéterminé (en attente), jamais validé par défaut', () => {
  const r = comparerDiplome({ nomEtablissement: 'ESC Abidjan', dateDiplome: new Date('2015-07-01') }, { cvLu: false });
  assert.equal(r.statut, 'en_attente');
});

test('diplôme : conforme, établissement absent du CV, année différente', () => {
  const declarations = { cvLu: true as const, diplomes: [{ etablissement: 'Lycée X', annee: 2009 }, { etablissement: 'ESC Abidjan', annee: 2015 }] };
  assert.equal(comparerDiplome({ nomEtablissement: 'ESC d\'Abidjan', dateDiplome: new Date('2015-07-01') }, declarations).statut, 'valide');
  const absent = comparerDiplome({ nomEtablissement: 'INP-HB Yamoussoukro', dateDiplome: new Date('2015-07-01') }, declarations);
  assert.equal(absent.statut, 'suspendu');
  assert.equal(absent.corrigible, true);
  assert.equal(absent.champCorrige, 'nom_etablissement');
  const annee = comparerDiplome({ nomEtablissement: 'ESC Abidjan', dateDiplome: new Date('2018-07-01') }, declarations);
  assert.equal(annee.statut, 'suspendu');
  assert.equal(annee.champCorrige, 'date');
  assert.equal(comparerDiplome({ nomEtablissement: 'ESC Abidjan' }, declarations).statut, 'valide', 'date absente : non comparée');
  assert.equal(comparerDiplome({ nomEtablissement: 'X' }, { cvLu: true, diplomes: [] }).statut, 'suspendu');
});

test('expérience : conforme au mois près, en cours, employeur absent, période différente', () => {
  const declarations = { cvLu: true as const, experiences: [
    { entreprise: 'Sahel BTP', debut: '2016-01', fin: '2020-06', enCours: false },
    { entreprise: 'Orange Burkina', debut: '2020-09', enCours: true },
  ] };
  assert.equal(comparerExperience({ nomEntreprise: 'SAHEL BTP SARL', dateDebut: new Date('2016-02-01'), dateFin: new Date('2020-06-30') }, declarations).statut, 'valide');
  assert.equal(comparerExperience({ nomEntreprise: 'Orange Burkina', dateDebut: new Date('2020-09-15'), dateFin: new Date('2026-11-30') }, declarations).statut, 'valide');
  const absent = comparerExperience({ nomEntreprise: 'Moov Africa', dateDebut: new Date('2016-01-01') }, declarations);
  assert.equal(absent.statut, 'suspendu');
  const periode = comparerExperience({ nomEntreprise: 'Sahel BTP', dateDebut: new Date('2014-01-01'), dateFin: new Date('2020-06-30') }, declarations);
  assert.equal(periode.statut, 'suspendu');
  assert.equal(periode.champCorrige, 'periode');
  assert.equal(comparerExperience({ nomEntreprise: 'Sahel BTP' }, { cvLu: false }).statut, 'en_attente');
});

test('niveaux 2 et 3 par les vérificateurs : déclarations du CV utilisées, pays de l\'employeur proposé', async () => {
  const diplome = { verifier: async () => ({ valide: true, donnees: { nomEtablissement: 'ESC Abidjan', dateDiplome: new Date('2015-07-01') } }) };
  assert.equal((await verifierDiplome(DOC, { declarations: { cvLu: false } }, diplome)).statut, 'en_attente');
  assert.equal((await verifierDiplome(DOC, { declarations: { cvLu: true, diplomes: [{ etablissement: 'ESC Abidjan', annee: 2015 }] } }, diplome)).statut, 'valide');
  assert.equal((await verifierDiplome(DOC, { declarations: { cvLu: true, diplomes: [{ etablissement: 'Autre école', annee: 2015 }] } }, diplome)).statut, 'suspendu');
  const attestation = { verifier: async () => ({ valide: true, donnees: { nomEntreprise: 'Sahel BTP', dateDebut: new Date('2016-01-05'), paysEmployeur: 'BF' as const } }) };
  const r = await verifierExperience(DOC, { declarations: { cvLu: true, experiences: [{ entreprise: 'Sahel BTP', debut: '2016-01', enCours: true }] } }, attestation);
  assert.equal(r.statut, 'valide');
  assert.deepEqual(r.propositionTariffCountry, { pays: 'BF', source: 'attestation' });
  const faux = { verifier: async () => ({ valide: false, motif: 'Document illisible' }) };
  assert.equal((await verifierExperience(DOC, { declarations: { cvLu: true, experiences: [] } }, faux)).corrigible, false,
    'pièce non authentique : jamais corrigible, avant toute comparaison');
});
