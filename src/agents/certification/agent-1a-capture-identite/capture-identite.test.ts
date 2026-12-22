import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chiffreControle,
  comparerAvecInscription,
  civiliteACorriger,
  creerLecteurPieceIdentiteIA,
  lecteurNonConfigure,
  LecteurNonConfigureError,
  reconstituerIdentite,
  validerImages,
  verifierPieceIdentite,
  verifierPieceResponsable,
  type DossierPieceIdentite,
  type IdentiteInscrite,
  type ImageCapturee,
  type LectureVisuelle,
  type LecteurPieceIdentite,
} from './index';
import { ConsentementAnalyseIAAbsentError } from '../../transversal/agent-22-deepseek';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';

const MAINTENANT = new Date('2026-09-25T00:00:00Z');

// --- Construction d'une MRZ TD3 valide pour une personne fictive burkinabè ----------
function completer(s: string, longueur: number): string {
  return s.padEnd(longueur, '<');
}

function mrzTd3(o: { nom: string; prenoms: string; nationalite: string; naissance: string; sexe: 'F' | 'M'; expiration: string; numero: string }): string[] {
  const l1 = completer(`P<BFA${o.nom}<<${o.prenoms.replace(/ /g, '<')}`, 44);
  const num = completer(o.numero, 9);
  const opt = '<'.repeat(14);
  const partiel =
    num + chiffreControle(num) + o.nationalite + o.naissance + chiffreControle(o.naissance) +
    o.sexe + o.expiration + chiffreControle(o.expiration) + opt + '<';
  const composite = chiffreControle(partiel.slice(0, 10) + partiel.slice(13, 20) + partiel.slice(21, 43));
  return [l1, partiel + composite];
}

const MRZ_OUEDRAOGO = mrzTd3({
  nom: 'OUEDRAOGO', prenoms: 'SAFIATOU', nationalite: 'BFA',
  naissance: '900412', sexe: 'F', expiration: '300101', numero: 'B1234567',
});

const INSCRITE: IdentiteInscrite = {
  nom: 'Ouedraogo',
  prenoms: 'Safiatou',
  dateNaissance: new Date('1990-04-12T00:00:00Z'),
  lieuNaissance: 'Ouagadougou',
  nationalite: 'BF',
  genre: 'feminin',
  civilite: 'mlle',
  nomEpoux: null,
};

function lecture(surcharge: Partial<LectureVisuelle> = {}): LectureVisuelle {
  return {
    lisible: true,
    confiance: 0.95,
    lignesMrz: MRZ_OUEDRAOGO,
    nom: 'OUEDRAOGO',
    prenoms: 'Safiatou',
    dateNaissance: new Date('1990-04-12T00:00:00Z'),
    lieuNaissance: 'Ouagadougou',
    sexe: 'F',
    suspicionFalsification: false,
    ...surcharge,
  };
}

function image(surcharge: Partial<ImageCapturee> = {}): ImageCapturee {
  return {
    url: 'https://signed.test/img.jpg', largeur: 1920, hauteur: 1080, format: 'jpeg',
    octets: 400_000, empreinte: 'aaa', sourceCapture: 'camera_guidee', ...surcharge,
  };
}

const CNI: DossierPieceIdentite = { typePiece: 'cni', recto: image({ empreinte: 'r' }), verso: image({ empreinte: 'v' }) };
const PASSEPORT: DossierPieceIdentite = { typePiece: 'passeport', recto: image() };

function lecteurFixe(l: LectureVisuelle): { lecteur: LecteurPieceIdentite; appels: number[] } {
  const appels: number[] = [];
  return { appels, lecteur: { lire: async () => { appels.push(1); return l; } } };
}

// --- Images ---------------------------------------------------------------------
test('images : CNI recto + verso valides, passeport recto seul valide', () => {
  assert.deepEqual(validerImages(CNI), []);
  assert.deepEqual(validerImages(PASSEPORT), []);
});

test('images : résolution minimale, orientation indifférente', () => {
  assert.deepEqual(validerImages({ typePiece: 'passeport', recto: image({ largeur: 1080, hauteur: 1920 }) }), []);
  const petit = validerImages({ typePiece: 'passeport', recto: image({ largeur: 800, hauteur: 600 }) });
  assert.match(petit.join(' '), /résolution insuffisante \(800 × 600 px/);
  assert.match(validerImages({ typePiece: 'passeport', recto: image({ largeur: 1280, hauteur: 700 }) }).join(' '), /résolution insuffisante/);
});

test('images : téléversement de fichier, format, taille, verso manquant ou identique : refusés', () => {
  assert.match(validerImages({ typePiece: 'passeport', recto: image({ sourceCapture: 'autre' }) }).join(' '), /capture guidée/);
  assert.match(validerImages({ typePiece: 'passeport', recto: image({ format: 'pdf' as never }) }).join(' '), /format non accepté/);
  assert.match(validerImages({ typePiece: 'passeport', recto: image({ octets: 50 * 1024 * 1024 }) }).join(' '), /taille/);
  assert.match(validerImages({ typePiece: 'cni', recto: image() }).join(' '), /Verso manquant/);
  assert.match(validerImages({ typePiece: 'cni', recto: image({ empreinte: 'x' }), verso: image({ empreinte: 'x' }) }).join(' '), /identique au recto/);
});

test('images inacceptables : nouvelle capture demandée, et le lecteur (donc l\'IA) n\'est JAMAIS appelé', async () => {
  const { lecteur, appels } = lecteurFixe(lecture());
  const r = await verifierPieceIdentite({ typePiece: 'passeport', recto: image({ largeur: 640, hauteur: 480 }) }, INSCRITE, lecteur, MAINTENANT);
  assert.equal(r.etat, 'recapture');
  assert.equal(appels.length, 0);
});

// --- Reconstitution -------------------------------------------------------------
test('reconstitution : MRZ valide + lecture visuelle cohérente → identité complète (lieu de naissance inclus)', () => {
  const { identite, anomalies } = reconstituerIdentite(lecture(), MAINTENANT);
  assert.deepEqual(anomalies, []);
  assert.equal(identite.sourceMrz, true);
  assert.equal(identite.nationalite, 'BF', 'ICAO alpha-3 converti en alpha-2');
  assert.equal(identite.lieuNaissance, 'Ouagadougou', 'vient de l\'OCR : la MRZ ne le contient pas');
  assert.equal(identite.dateNaissance?.toISOString().slice(0, 10), '1990-04-12');
  assert.equal(identite.sexe, 'F');
});

test('reconstitution : chaque cause d\'échec est signalée', () => {
  const codes = (l: LectureVisuelle) => reconstituerIdentite(l, MAINTENANT).anomalies.map((a) => a.code);

  assert.deepEqual(codes(lecture({ confiance: 0.5 })), ['confiance_insuffisante']);
  assert.deepEqual(codes(lecture({ lisible: false, motif: 'flou' })), ['illisible']);
  assert.deepEqual(codes(lecture({ lignesMrz: ['ABC'] })), ['mrz_illisible']);
  // jour de naissance altéré (le dernier chiffre de 900412 devient 3) : chiffre de contrôle faux
  const l2 = MRZ_OUEDRAOGO[1];
  assert.notEqual(l2[18], '3');
  const altere = l2.slice(0, 18) + '3' + l2.slice(19);
  assert.deepEqual(codes(lecture({ lignesMrz: [MRZ_OUEDRAOGO[0], altere] })), ['mrz_invalide']);
  assert.deepEqual(codes(lecture({ nom: 'KABORE' })), ['mrz_ocr_divergent']);
  assert.deepEqual(codes(lecture({ prenoms: 'Fatimata' })), ['mrz_ocr_divergent']);
  assert.deepEqual(codes(lecture({ dateNaissance: new Date('1990-04-13T00:00:00Z') })), ['mrz_ocr_divergent']);
  assert.deepEqual(codes(lecture({ lieuNaissance: undefined })), ['lieu_naissance_absent']);
  assert.deepEqual(codes(lecture({ suspicionFalsification: true })), ['falsification']);
});

test('reconstitution : pièce expirée et nationalité inconnue', () => {
  const expiree = mrzTd3({ nom: 'OUEDRAOGO', prenoms: 'SAFIATOU', nationalite: 'BFA', naissance: '900412', sexe: 'F', expiration: '200101', numero: 'B1234567' });
  assert.deepEqual(reconstituerIdentite(lecture({ lignesMrz: expiree }), MAINTENANT).anomalies.map((a) => a.code), ['piece_expiree']);

  const inconnue = mrzTd3({ nom: 'OUEDRAOGO', prenoms: 'SAFIATOU', nationalite: 'UTO', naissance: '900412', sexe: 'F', expiration: '300101', numero: 'B1234567' });
  assert.deepEqual(reconstituerIdentite(lecture({ lignesMrz: inconnue }), MAINTENANT).anomalies.map((a) => a.code), ['nationalite_inconnue']);
});

test('reconstitution : ancienne carte sans MRZ — lecture visuelle seule, mais confiance exigée', () => {
  const sans = lecture({ lignesMrz: undefined });
  const r = reconstituerIdentite(sans, MAINTENANT);
  assert.equal(r.identite.sourceMrz, false);
  assert.deepEqual(r.anomalies, []);
  assert.deepEqual(reconstituerIdentite({ ...sans, confiance: 0.6 }, MAINTENANT).anomalies.map((a) => a.code), ['confiance_insuffisante']);
});

// --- Comparaison avec l'inscription --------------------------------------------
test('comparaison : identité conforme ; casse, accents et ordre des prénoms ignorés', () => {
  const { identite } = reconstituerIdentite(lecture({ nom: 'OUÉDRAOGO', prenoms: 'safiatou' }), MAINTENANT);
  assert.deepEqual(comparerAvecInscription({ ...identite, nom: 'Ouedraogo' }, INSCRITE), []);
  assert.deepEqual(
    comparerAvecInscription({ ...identite, nom: 'Ouedraogo', prenoms: 'Marie Safiatou' }, { ...INSCRITE, prenoms: 'Safiatou Marie' }),
    []
  );
});

test('comparaison : chaque champ différent est signalé', () => {
  const { identite } = reconstituerIdentite(lecture(), MAINTENANT);
  const base = { ...identite, nom: 'Ouedraogo' };

  assert.deepEqual(comparerAvecInscription({ ...base, nom: 'Kabore' }, INSCRITE), ['nom']);
  assert.deepEqual(comparerAvecInscription({ ...base, prenoms: 'Fatimata' }, INSCRITE), ['prénoms']);
  assert.deepEqual(comparerAvecInscription({ ...base, dateNaissance: new Date('1990-04-13T00:00:00Z') }, INSCRITE), ['date de naissance']);
  assert.deepEqual(comparerAvecInscription({ ...base, lieuNaissance: 'Bobo-Dioulasso' }, INSCRITE), ['lieu de naissance']);
  assert.deepEqual(comparerAvecInscription({ ...base, nationalite: 'CI' }, INSCRITE), ['nationalité']);
  assert.deepEqual(comparerAvecInscription({ ...base, sexe: 'M' }, INSCRITE), ['genre']);
});

test("civilité déduite de la pièce ; nom de l'époux jamais une incohérence", () => {
  const { identite } = reconstituerIdentite(lecture({ nom: 'OUEDRAOGO epse KABORE' }), MAINTENANT);
  assert.equal(identite.civiliteDeduite, 'mme');
  assert.equal(identite.nom, 'OUEDRAOGO');
  assert.equal(identite.nomEpoux, 'KABORE');

  // Inscrite Mlle, pièce « epse » : aucun écart, la civilité est corrigée d'après la pièce.
  assert.deepEqual(comparerAvecInscription(identite, INSCRITE), []);
  assert.equal(civiliteACorriger(identite, INSCRITE)?.civilite, 'mme');

  // Inscrite Mme avec un autre nom d'époux : toujours aucun écart (la pièce fait foi).
  const mariee: IdentiteInscrite = { ...INSCRITE, civilite: 'mme', nomEpoux: 'Kabre' };
  assert.deepEqual(comparerAvecInscription(identite, mariee), []);
  assert.equal(civiliteACorriger(identite, mariee)?.nomEpoux, 'KABORE');

  // Pièce sans « epse » : Mlle par défaut ; inscrite Mme, corrigée en Mlle.
  const { identite: simple } = reconstituerIdentite(lecture(), MAINTENANT);
  assert.equal(simple.civiliteDeduite, 'mlle');
  assert.equal(civiliteACorriger(simple, INSCRITE), null);
  assert.equal(civiliteACorriger(simple, mariee)?.civilite, 'mlle');
});

// --- Chaîne complète -----------------------------------------------------------
test('chaîne complète : conforme', async () => {
  const { lecteur } = lecteurFixe(lecture());
  const r = await verifierPieceIdentite(PASSEPORT, INSCRITE, lecteur, MAINTENANT);
  assert.equal(r.etat, 'conforme');
  assert.equal(r.identite?.lieuNaissance, 'Ouagadougou');
});

test('chaîne complète : identité différente de l\'inscription → incohérente (pas de nouvelle capture)', async () => {
  const { lecteur } = lecteurFixe(lecture({ lieuNaissance: 'Bobo-Dioulasso' }));
  const r = await verifierPieceIdentite(PASSEPORT, INSCRITE, lecteur, MAINTENANT);
  assert.equal(r.etat, 'incoherente');
  assert.match(r.motifs[0], /lieu de naissance/);
});

test('chaîne complète : lecture non fiable → nouvelle capture ; falsification → incohérente', async () => {
  const peu = await verifierPieceIdentite(PASSEPORT, INSCRITE, lecteurFixe(lecture({ confiance: 0.4 })).lecteur, MAINTENANT);
  assert.equal(peu.etat, 'recapture');

  const faux = await verifierPieceIdentite(PASSEPORT, INSCRITE, lecteurFixe(lecture({ suspicionFalsification: true, motif: 'retouche' })).lecteur, MAINTENANT);
  assert.equal(faux.etat, 'incoherente');
  assert.match(faux.motifs[0], /retouche/);
});

test('aucun lecteur branché : erreur explicite (jamais de lecture inventée)', async () => {
  await assert.rejects(() => lecteurNonConfigure.lire(PASSEPORT), LecteurNonConfigureError);
  await assert.rejects(() => verifierPieceIdentite(PASSEPORT, INSCRITE), LecteurNonConfigureError);
});

// --- Lecteur IA (DeepSeek Vision via l'Agent #22) -------------------------------
function depsIA(reponses: unknown[], consentement = true) {
  return creerRouteurDeTest(reponses, { autorise: consentement });
}

const RECTO_IA = { lisible: true, confiance: 0.93, lignesMrz: null, nom: 'OUEDRAOGO', prenoms: 'Safiatou', dateNaissance: '1990-04-12', lieuNaissance: 'Ouagadougou', sexe: 'F', suspicionFalsification: false, motif: null };
const VERSO_IA = { lisible: true, confiance: 0.9, lignesMrz: MRZ_OUEDRAOGO, nom: null, prenoms: null, dateNaissance: null, lieuNaissance: null, sexe: null, suspicionFalsification: false, motif: null };

test('lecteur IA : recto et verso lus séparément puis fusionnés (MRZ du verso, lieu de naissance du recto)', async () => {
  const { deps, appels, taches, journal } = depsIA([RECTO_IA, VERSO_IA]);
  const l = await creerLecteurPieceIdentiteIA('candidat-1', deps).lire(CNI);

  assert.equal(appels.length, 2);
  assert.deepEqual(taches, ['analyse-piece-identite', 'analyse-piece-identite']);
  assert.ok(journal.every((j) => j.agent === '#1a'));
  assert.equal(l.lieuNaissance, 'Ouagadougou');
  assert.deepEqual(l.lignesMrz, MRZ_OUEDRAOGO);
  assert.equal(l.confiance, 0.9, 'la confiance de la fusion est la plus basse');

  const r = await verifierPieceIdentite(CNI, INSCRITE, { lire: async () => l }, MAINTENANT);
  assert.equal(r.etat, 'conforme');
});

test('lecteur IA : lectures contradictoires entre recto et verso → non lisible', async () => {
  const { deps } = depsIA([RECTO_IA, { ...VERSO_IA, nom: 'KABORE' }]);
  const l = await creerLecteurPieceIdentiteIA('c', deps).lire(CNI);
  assert.equal(l.lisible, false);
  assert.match(l.motif ?? '', /contradictoires/);
});

test('lecteur IA : sans consentement CGU, refus — aucune image n\'est envoyée', async () => {
  const { deps, appels } = depsIA([RECTO_IA], false);
  await assert.rejects(() => creerLecteurPieceIdentiteIA('c', deps).lire(PASSEPORT), ConsentementAnalyseIAAbsentError);
  assert.equal(appels.length, 0);
});

test('lecteur IA : confiance basse → lecture rendue (nouvelle capture décidée par #1a, pas par le routeur)', async () => {
  const { deps } = depsIA([{ ...RECTO_IA, confiance: 0.3 }]);
  const l = await creerLecteurPieceIdentiteIA('c', deps).lire(PASSEPORT);
  assert.equal(l.confiance, 0.3);
});

test('lecteur IA : confiance absente ou hors bornes ramenée dans [0, 1]', async () => {
  const { deps } = depsIA([{ ...RECTO_IA, confiance: 7 }]);
  assert.equal((await creerLecteurPieceIdentiteIA('c', deps).lire(PASSEPORT)).confiance, 1);
  const sans = depsIA([{ ...RECTO_IA, confiance: undefined }]);
  assert.equal((await creerLecteurPieceIdentiteIA('c', sans.deps).lire(PASSEPORT)).confiance, 0);
});

// DT-059 (21/12/2026) : pièce du responsable d'un compte recruteur, comparée au nom et aux
// prénoms déclarés à son inscription. Même capture et même lecture que pour un candidat.
const lecteurDe = (l: LectureVisuelle): LecteurPieceIdentite => ({ lire: async () => l });

test('#1a responsable : pièce conforme au nom et aux prénoms déclarés (ordre et accents ignorés)', async () => {
  const r = await verifierPieceResponsable(PASSEPORT, { nom: 'Ouédraogo', prenoms: 'SAFIATOU' }, lecteurDe(lecture()), MAINTENANT);
  assert.equal(r.etat, 'conforme');
});

test('#1a responsable : autre nom = incohérente ; image non guidée = nouvelle capture ; falsification = incohérente', async () => {
  const autre = await verifierPieceResponsable(PASSEPORT, { nom: 'Traoré', prenoms: 'Safiatou' }, lecteurDe(lecture()), MAINTENANT);
  assert.equal(autre.etat, 'incoherente');
  assert.match(autre.motifs[0], /nom/);
  const prenoms = await verifierPieceResponsable(PASSEPORT, { nom: 'Ouedraogo', prenoms: 'Awa' }, lecteurDe(lecture()), MAINTENANT);
  assert.equal(prenoms.etat, 'incoherente');
  const nonGuidee: DossierPieceIdentite = { typePiece: 'passeport', recto: image({ sourceCapture: 'autre' }) };
  assert.equal((await verifierPieceResponsable(nonGuidee, { nom: 'Ouedraogo', prenoms: 'Safiatou' }, lecteurDe(lecture()), MAINTENANT)).etat, 'recapture');
  const fausse = await verifierPieceResponsable(PASSEPORT, { nom: 'Ouedraogo', prenoms: 'Safiatou' }, lecteurDe(lecture({ suspicionFalsification: true })), MAINTENANT);
  assert.equal(fausse.etat, 'incoherente');
});

test('#1a responsable : lecture par l’IA sans consentement candidat (CGU recruteur)', async () => {
  const r = creerRouteurDeTest([{ ...lecture(), dateNaissance: '1990-04-12' }]);
  const lecteur = creerLecteurPieceIdentiteIA(null, r.deps);
  const res = await verifierPieceResponsable(PASSEPORT, { nom: 'Ouedraogo', prenoms: 'Safiatou' }, lecteur, MAINTENANT);
  assert.equal(res.etat, 'conforme');
  assert.deepEqual(r.consentementsLus, []);
});
