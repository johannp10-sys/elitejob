import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifierNiveau1, verifierNiveau1CvSeul, type ContexteNiveau1 } from './niveau1';
import { ExtracteurCvNonConfigureError, type LectureCv, type LecteurCv } from './cv';
import { TelechargementCvImpossibleError } from './extracteur-cv';
import {
  chiffreControle,
  type DossierPieceIdentite,
  type ImageCapturee,
  type LectureVisuelle,
  type LecteurPieceIdentite,
} from '../agent-1a-capture-identite';
import { ConsentementAnalyseIAAbsentError } from '../../transversal/agent-22-deepseek';

// Niveau 1 complet : pièce, puis CV (lu seulement si la pièce est conforme).

function mrz(): string[] {
  const num = 'B1234567<';
  const dob = '900412';
  const exp = '400101';
  const l1 = 'P<BFAOUEDRAOGO<<SAFIATOU'.padEnd(44, '<');
  const partiel = num + chiffreControle(num) + 'BFA' + dob + chiffreControle(dob) + 'F' + exp + chiffreControle(exp) + '<'.repeat(14) + '<';
  const composite = chiffreControle(partiel.slice(0, 10) + partiel.slice(13, 20) + partiel.slice(21, 43));
  return [l1, partiel + composite];
}

const image: ImageCapturee = {
  url: 'https://signed.test/i.jpg', largeur: 1920, hauteur: 1080, format: 'jpeg', octets: 300_000, empreinte: 'a', sourceCapture: 'camera_guidee',
};
const PASSEPORT: DossierPieceIdentite = { typePiece: 'passeport', recto: image };

const CONTEXTE: ContexteNiveau1 = {
  identiteInscrite: {
    nom: 'Ouedraogo', prenoms: 'Safiatou', dateNaissance: new Date('1990-04-12T00:00:00Z'),
    lieuNaissance: 'Ouagadougou', nationalite: 'BF', civilite: 'mlle', genre: 'feminin', nomEpoux: null,
  },
  paysResidenceDeclare: 'BF',
  telephone: '+22670000000',
  telephoneVerifie: true,
  email: 'safiatou@test.local',
  numeroWhatsapp: '+22670000000',
};

const LECTURE: LectureVisuelle = {
  lisible: true, confiance: 0.95, lignesMrz: mrz(), nom: 'OUEDRAOGO', prenoms: 'Safiatou',
  dateNaissance: new Date('1990-04-12T00:00:00Z'), lieuNaissance: 'Ouagadougou', sexe: 'F', suspicionFalsification: false,
};
const piece = (l: Partial<LectureVisuelle> = {}): LecteurPieceIdentite => ({ lire: async () => ({ ...LECTURE, ...l }) });

const CV_OK: LectureCv = {
  lisible: true, nomComplet: 'Safiatou Ouedraogo', email: 'safiatou@test.local', telephones: ['70 00 00 00'], fautes: [],
};
function lecteurCv(l: Partial<LectureCv> = {}): { lecteur: LecteurCv; lectures: () => number } {
  let n = 0;
  return { lecteur: { lire: async () => { n++; return { ...CV_OK, ...l }; } }, lectures: () => n };
}
const DOC = { type: 'cv', url: 'https://signed.test/cv.pdf' };

test('pièce conforme + CV cohérent → niveau 1 validé', async () => {
  const cv = lecteurCv();
  const r = await verifierNiveau1(PASSEPORT, CONTEXTE, piece(), { document: DOC, lecteur: cv.lecteur });
  assert.equal(r.statut, 'valide');
  assert.deepEqual(r.propositionTariffCountry, { pays: 'BF', source: 'n1_fallback' });
  assert.equal(r.rapportCv, undefined);
});

test('pièce conforme sans CV → en attente (le niveau 1 confirme aussi le CV)', async () => {
  const r = await verifierNiveau1(PASSEPORT, CONTEXTE, piece());
  assert.equal(r.statut, 'en_attente');
  assert.match(r.motifBlocage ?? '', /CV requis/);
});

test("la pièce prime : pièce à recapturer ou incohérente → le CV n'est PAS lu", async () => {
  const cv = lecteurCv();
  const recapture = await verifierNiveau1(PASSEPORT, CONTEXTE, piece({ confiance: 0.3 }), { document: DOC, lecteur: cv.lecteur });
  assert.equal(recapture.statut, 'en_attente');
  assert.equal(recapture.recaptureDemandee, true);

  const incoherente = await verifierNiveau1(PASSEPORT, CONTEXTE, piece({ lieuNaissance: 'Bobo-Dioulasso' }), { document: DOC, lecteur: cv.lecteur });
  assert.equal(incoherente.statut, 'suspendu');
  assert.equal(incoherente.corrigible, false);
  assert.equal(cv.lectures(), 0);
});

test('CV incohérent → suspendu corrigible, un seul rapport regroupant tous les écarts et les fautes', async () => {
  const cv = lecteurCv({ nomComplet: 'Autre Personne', email: 'x@y.z', fautes: ["Faute d'orthographe"] });
  const r = await verifierNiveau1(PASSEPORT, CONTEXTE, piece(), { document: DOC, lecteur: cv.lecteur });
  assert.equal(r.statut, 'suspendu');
  assert.equal(r.corrigible, true);
  assert.equal(r.champCorrige, 'nom');
  assert.equal(r.rapportCv?.ecarts.length, 2);
  assert.deepEqual(r.rapportCv?.fautes, ["Faute d'orthographe"]);
});

test('fautes seules : le niveau 1 est validé (jamais bloquant), avec rapport', async () => {
  const cv = lecteurCv({ fautes: ['Accord du participe passé', 'Style trop familier'] });
  const r = await verifierNiveau1(PASSEPORT, CONTEXTE, piece(), { document: DOC, lecteur: cv.lecteur });
  assert.equal(r.statut, 'valide');
  assert.equal(r.rapportCv?.fautes.length, 2);
  assert.deepEqual(r.rapportCv?.ecarts, []);
});

test("civilité corrigée d'après la pièce : le nom de l'époux de la pièce sert pour le CV", async () => {
  const cv = lecteurCv({ nomComplet: 'Safiatou Ouedraogo épouse Kabore' });
  const r = await verifierNiveau1(PASSEPORT, CONTEXTE, piece({ nom: 'OUEDRAOGO epse KABORE' }), { document: DOC, lecteur: cv.lecteur });
  assert.equal(r.statut, 'valide');
  assert.equal(r.correctionCivilite?.civilite, 'mme');
  assert.equal(r.correctionCivilite?.nomEpoux, 'KABORE');
});

test('CV illisible ou lecture indisponible → en attente, sans suspension', async () => {
  const illisible = lecteurCv({ lisible: false });
  const r1 = await verifierNiveau1(PASSEPORT, CONTEXTE, piece(), { document: DOC, lecteur: illisible.lecteur });
  assert.equal(r1.statut, 'en_attente');
  assert.equal(r1.cvIllisible, true);

  for (const erreur of [
    new ConsentementAnalyseIAAbsentError('x'),
    new ExtracteurCvNonConfigureError('x'),
    new TelechargementCvImpossibleError('x'),
  ]) {
    const r = await verifierNiveau1(PASSEPORT, CONTEXTE, piece(), {
      document: DOC,
      lecteur: { lire: async () => { throw erreur; } },
    });
    assert.equal(r.statut, 'en_attente');
    assert.equal(r.cvIllisible, undefined);
  }
  // panne technique : l'erreur remonte, le candidat n'est pas pénalisé
  await assert.rejects(() =>
    verifierNiveau1(PASSEPORT, CONTEXTE, piece(), {
      document: DOC,
      lecteur: { lire: async () => { throw new Error('panne'); } },
    })
  );
});

test('resoumission du seul CV corrigé : validé, sans relire la pièce', async () => {
  const cv = lecteurCv();
  const r = await verifierNiveau1CvSeul(CONTEXTE, { document: DOC, lecteur: cv.lecteur });
  assert.equal(r.statut, 'valide');
  assert.deepEqual(r.propositionTariffCountry, { pays: 'BF', source: 'n1_fallback' });

  const encoreFaux = lecteurCv({ email: 'x@y.z' });
  assert.equal((await verifierNiveau1CvSeul(CONTEXTE, { document: DOC, lecteur: encoreFaux.lecteur })).statut, 'suspendu');

  const sansTel = await verifierNiveau1CvSeul({ ...CONTEXTE, telephoneVerifie: false }, { document: DOC, lecteur: cv.lecteur });
  assert.equal(sansTel.statut, 'en_attente');
});
