import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifierIdentiteParCapture, type ContexteVerificationCapture } from './index';
import {
  chiffreControle,
  LecteurNonConfigureError,
  lecteurNonConfigure,
  type DossierPieceIdentite,
  type ImageCapturee,
  type LectureVisuelle,
  type LecteurPieceIdentite,
} from '../agent-1a-capture-identite';
import { ConsentementAnalyseIAAbsentError } from '../../transversal/agent-22-deepseek';

// Correspondance entre les états du sous-agent #1a (Capture d'identité) et les statuts du
// niveau 1 de l'Agent #1 (Certif N1 Identité).

function mrz(): string[] {
  const num = 'B1234567<';
  const dob = '900412';
  const exp = '400101';
  const l1 = 'P<BFAOUEDRAOGO<<SAFIATOU'.padEnd(44, '<');
  const partiel = num + chiffreControle(num) + 'BFA' + dob + chiffreControle(dob) + 'F' + exp + chiffreControle(exp) + '<'.repeat(14) + '<';
  const composite = chiffreControle(partiel.slice(0, 10) + partiel.slice(13, 20) + partiel.slice(21, 43));
  return [l1, partiel + composite];
}

const image = (empreinte: string): ImageCapturee => ({
  url: 'https://signed.test/i.jpg', largeur: 1920, hauteur: 1080, format: 'jpeg', octets: 300_000, empreinte, sourceCapture: 'camera_guidee',
});
const PASSEPORT: DossierPieceIdentite = { typePiece: 'passeport', recto: image('a') };

const CONTEXTE: ContexteVerificationCapture = {
  identiteInscrite: {
    nom: 'Ouedraogo', prenoms: 'Safiatou', dateNaissance: new Date('1990-04-12T00:00:00Z'),
    lieuNaissance: 'Ouagadougou', nationalite: 'BF', civilite: 'mlle', genre: 'feminin', nomEpoux: null,
  },
  paysResidenceDeclare: 'BF',
  telephone: '+22670000000',
  telephoneVerifie: true,
};

const LECTURE: LectureVisuelle = {
  lisible: true, confiance: 0.95, lignesMrz: mrz(), nom: 'OUEDRAOGO', prenoms: 'Safiatou',
  dateNaissance: new Date('1990-04-12T00:00:00Z'), lieuNaissance: 'Ouagadougou', sexe: 'F', suspicionFalsification: false,
};

const lecteur = (l: Partial<LectureVisuelle> = {}): LecteurPieceIdentite => ({ lire: async () => ({ ...LECTURE, ...l }) });

test('pièce conforme + téléphone vérifié → niveau 1 validé, avec la proposition de repli de tariff_country', async () => {
  const r = await verifierIdentiteParCapture(PASSEPORT, CONTEXTE, lecteur());
  assert.equal(r.niveau, 1);
  assert.equal(r.statut, 'valide');
  assert.deepEqual(r.propositionTariffCountry, { pays: 'BF', source: 'n1_fallback' });
});

test('téléphone non vérifié → en attente, la pièce n\'est même pas lue', async () => {
  let lectures = 0;
  const espion: LecteurPieceIdentite = { lire: async () => { lectures++; return LECTURE; } };
  const r = await verifierIdentiteParCapture(PASSEPORT, { ...CONTEXTE, telephoneVerifie: false }, espion);
  assert.equal(r.statut, 'en_attente');
  assert.match(r.motifBlocage ?? '', /Téléphone non vérifié/);
  assert.equal(lectures, 0);
});

test('capture inexploitable → en attente + recapture demandée, sans suspension', async () => {
  const petite = { typePiece: 'passeport' as const, recto: { ...image('a'), largeur: 640, hauteur: 480 } };
  const r = await verifierIdentiteParCapture(petite, CONTEXTE, lecteur());
  assert.equal(r.statut, 'en_attente');
  assert.equal(r.recaptureDemandee, true);
  assert.equal(r.suspenduJusquA, undefined);

  const flou = await verifierIdentiteParCapture(PASSEPORT, CONTEXTE, lecteur({ confiance: 0.4 }));
  assert.equal(flou.statut, 'en_attente');
  assert.equal(flou.recaptureDemandee, true);
});

test('identité de la pièce différente de l\'inscription → suspendu, non corrigible, resoumission possible', async () => {
  const r = await verifierIdentiteParCapture(PASSEPORT, CONTEXTE, lecteur({ lieuNaissance: 'Bobo-Dioulasso' }));
  assert.equal(r.statut, 'suspendu');
  assert.equal(r.corrigible, false);
  assert.match(r.motifBlocage ?? '', /lieu de naissance/);
  assert.ok(r.suspenduJusquA instanceof Date);
});

test('lecture IA indisponible (CGU non vérifiables, ou aucun lecteur) → en attente, sans pénaliser', async () => {
  const refus: LecteurPieceIdentite = { lire: async () => { throw new ConsentementAnalyseIAAbsentError('non autorisé'); } };
  for (const l of [refus, lecteurNonConfigure]) {
    const r = await verifierIdentiteParCapture(PASSEPORT, CONTEXTE, l);
    assert.equal(r.statut, 'en_attente');
    assert.match(r.motifBlocage ?? '', /indisponible/);
    assert.equal(r.recaptureDemandee, undefined, 'ce n\'est pas au candidat de refaire sa capture');
  }
  assert.ok(new LecteurNonConfigureError('x') instanceof Error);
});

test('panne technique de l\'IA : l\'erreur remonte, le candidat n\'est pas pénalisé', async () => {
  const panne: LecteurPieceIdentite = { lire: async () => { throw new Error('DeepSeek indisponible'); } };
  await assert.rejects(() => verifierIdentiteParCapture(PASSEPORT, CONTEXTE, panne), /DeepSeek indisponible/);
});

test('sans pays de résidence renseigné : niveau validé, sans proposition de tariff_country', async () => {
  const r = await verifierIdentiteParCapture(PASSEPORT, { ...CONTEXTE, paysResidenceDeclare: null }, lecteur());
  assert.equal(r.statut, 'valide');
  assert.equal(r.propositionTariffCountry, undefined);
});

test('pays de résidence incohérent avec l\'indicatif du téléphone → suspendu (repli tarifaire)', async () => {
  const r = await verifierIdentiteParCapture(PASSEPORT, { ...CONTEXTE, paysResidenceDeclare: 'CI' }, lecteur());
  assert.equal(r.statut, 'suspendu');
  assert.match(r.motifBlocage ?? '', /indicatif/);
});
