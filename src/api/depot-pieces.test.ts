import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { lienDepotPieces, traiterRequeteDepot, type DependancesDepot } from './depot-pieces';
import { handler, versRequete } from './lambda';
import { signerJeton, verifierJeton } from '../shared/jetons';
import type { StockagePieces } from '../agents/transversal/agent-21-supabase';
import type { UploadDocumentsInput } from '../agents/certification/agent-23-orchestrateur';
import { notifierLienDepotPieces } from '../agents/communication/agent-16-notification';
import { DOC_ANCIEN, jpegDeTaille, pdfAvecTexte } from '../test-support/fichiers-de-test';

const CANDIDAT = '0b6f8c1e-3f7a-4d2b-9c1e-5a6b7c8d9e0f';
const AUTRE = '11111111-1111-4111-8111-111111111111';
const BASE = 'https://elitejob.example/api/depot-pieces';

const sauve = { ...process.env };
beforeEach(() => {
  process.env.ELITEJOB_SECRET_JETONS = 's'.repeat(40);
  delete process.env.ELITEJOB_URL_PUBLIQUE;
  delete process.env.NODE_ENV;
});
afterEach(() => {
  for (const cle of ['ELITEJOB_SECRET_JETONS', 'ELITEJOB_URL_PUBLIQUE', 'NODE_ENV']) {
    if (sauve[cle] === undefined) delete process.env[cle];
    else process.env[cle] = sauve[cle];
  }
});

function environnement() {
  const fichiers = new Map<string, Uint8Array>();
  const stockage: StockagePieces = {
    async deposer(chemin, octets) {
      fichiers.set(chemin, octets);
    },
    async lienTemporaire(chemin, duree) {
      return `https://stockage.test/lire/${chemin}?d=${duree}`;
    },
    async telecharger(chemin) {
      const f = fichiers.get(chemin);
      if (!f) throw new Error('introuvable');
      return f;
    },
    async lienDepot(chemin) {
      return `https://stockage.test/envoyer/${chemin}?jeton=z`;
    },
  };
  const dossiers: UploadDocumentsInput[] = [];
  const dependances: DependancesDepot = {
    stockage,
    async traiterDossier(input) {
      dossiers.push(input);
      return {
        resultats: [
          { niveau: 1, statut: 'en_attente' },
          { niveau: 2, statut: 'suspendu', motifBlocage: 'Dates du diplôme différentes du CV' },
        ],
        palierValideActuel: null,
      };
    },
  };
  return { fichiers, dependances, dossiers };
}

function jeton(candidat = CANDIDAT) {
  return signerJeton(candidat, 'depot-pieces', new Date(Date.now() + 3600_000));
}

function post(route: string, corps: unknown, jetonUtilise: string | null = jeton(), origine?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (jetonUtilise) headers.Authorization = `Bearer ${jetonUtilise}`;
  if (origine) headers.Origin = origine;
  return new Request(`${BASE}/${route}`, { method: 'POST', headers, body: JSON.stringify(corps) });
}

async function preparer(env: ReturnType<typeof environnement>, pieces: Array<{ type: string; format: string }>) {
  const r = await traiterRequeteDepot(post('preparer', { pieces }), env.dependances);
  assert.equal(r.status, 200);
  const corps = (await r.json()) as { pieces: Array<{ type: string; chemin: string; urlDepot: string; typeMime: string }> };
  return Object.fromEntries(corps.pieces.map((p) => [p.type, p]));
}

test('préparer : un lien d’envoi par pièce, dans le dossier du candidat', async () => {
  const env = environnement();
  const p = await preparer(env, [
    { type: 'cni_recto', format: 'jpeg' },
    { type: 'cv', format: 'pdf' },
  ]);
  assert.match(p.cni_recto.chemin, new RegExp(`^${CANDIDAT}/cni_recto/[0-9a-f-]{36}\\.jpeg$`));
  assert.equal(p.cni_recto.urlDepot, `https://stockage.test/envoyer/${p.cni_recto.chemin}?jeton=z`);
  assert.equal(p.cv.typeMime, 'application/pdf');
});

test('préparer : refuse sans lien, avec un lien falsifié, un format interdit ou une pièce en double', async () => {
  const env = environnement();
  assert.equal((await traiterRequeteDepot(post('preparer', { pieces: [] }, null), env.dependances)).status, 401);
  assert.equal((await traiterRequeteDepot(post('preparer', { pieces: [] }, `${jeton()}x`), env.dependances)).status, 401);
  const cvImage = await traiterRequeteDepot(post('preparer', { pieces: [{ type: 'cv', format: 'jpeg' }] }), env.dependances);
  assert.equal(cvImage.status, 422);
  const double = await traiterRequeteDepot(
    post('preparer', { pieces: [{ type: 'diplome', format: 'jpeg' }, { type: 'diplome', format: 'png' }] }),
    env.dependances
  );
  assert.equal(double.status, 400);
  assert.equal((await traiterRequeteDepot(new Request(`${BASE}/preparer`), env.dependances)).status, 405);
  assert.equal((await traiterRequeteDepot(post('autre', {}), env.dependances)).status, 404);
});

test('soumettre : relit les fichiers, mesure les photos et lance la certification', async () => {
  const env = environnement();
  const p = await preparer(env, [
    { type: 'cni_recto', format: 'jpeg' },
    { type: 'cni_verso', format: 'jpeg' },
    { type: 'cv', format: 'pdf' },
    { type: 'diplome', format: 'jpeg' },
  ]);
  env.fichiers.set(p.cni_recto.chemin, jpegDeTaille(1920, 1080, 1));
  env.fichiers.set(p.cni_verso.chemin, jpegDeTaille(1920, 1080, 2));
  env.fichiers.set(p.cv.chemin, pdfAvecTexte([['Awa Traore']]));
  env.fichiers.set(p.diplome.chemin, jpegDeTaille(1600, 1200));

  const r = await traiterRequeteDepot(
    post('soumettre', {
      pieceIdentite: {
        typePiece: 'cni',
        recto: { chemin: p.cni_recto.chemin, source: 'camera_guidee' },
        verso: { chemin: p.cni_verso.chemin, source: 'camera_guidee' },
      },
      cv: { chemin: p.cv.chemin },
      diplome: { chemin: p.diplome.chemin },
    }),
    env.dependances
  );
  assert.equal(r.status, 200);
  const corps = (await r.json()) as { niveaux: Array<{ niveau: number; statut: string; message: string }> };
  assert.equal(corps.niveaux[0].statut, 'en_attente');
  assert.match(corps.niveaux[1].message, /Dates du diplôme différentes du CV/);

  const dossier = env.dossiers[0];
  assert.equal(dossier.candidatId, CANDIDAT);
  assert.equal(dossier.dossierPieceIdentite?.recto.largeur, 1920);
  assert.equal(dossier.dossierPieceIdentite?.recto.sourceCapture, 'camera_guidee');
  assert.match(dossier.dossierPieceIdentite?.recto.empreinte ?? '', /^[0-9a-f]{64}$/);
  assert.notEqual(dossier.dossierPieceIdentite?.recto.empreinte, dossier.dossierPieceIdentite?.verso?.empreinte);
  assert.equal(dossier.documentCv?.chemin, p.cv.chemin);
  assert.equal(dossier.documentCv?.url, `https://stockage.test/lire/${p.cv.chemin}?d=1800`);
  assert.equal(dossier.documentDiplome?.type, 'diplome');
});

test('soumettre : photos trop petites, verso manquant ou fichier téléversé → à reprendre, rien n’est lancé', async () => {
  const env = environnement();
  const p = await preparer(env, [{ type: 'cni_recto', format: 'jpeg' }]);
  env.fichiers.set(p.cni_recto.chemin, jpegDeTaille(800, 600));
  const r = await traiterRequeteDepot(
    post('soumettre', { pieceIdentite: { typePiece: 'cni', recto: { chemin: p.cni_recto.chemin, source: 'fichier' } } }),
    env.dependances
  );
  assert.equal(r.status, 422);
  const corps = (await r.json()) as { problemes: string[] };
  assert.ok(corps.problemes.some((x) => /résolution insuffisante/.test(x)));
  assert.ok(corps.problemes.some((x) => /Verso manquant/.test(x)));
  assert.ok(corps.problemes.some((x) => /capture guidée/.test(x)));
  assert.equal(env.dossiers.length, 0);
});

test('soumettre : refuse la pièce d’un autre candidat, un faux format, un fichier absent', async () => {
  const env = environnement();
  const p = await preparer(env, [{ type: 'cv', format: 'pdf' }]);
  const autre = `${AUTRE}/cv/22222222-2222-4222-8222-222222222222.pdf`;
  env.fichiers.set(autre, pdfAvecTexte([['x']]));
  const vol = await traiterRequeteDepot(post('soumettre', { cv: { chemin: autre } }), env.dependances);
  assert.equal(vol.status, 422);

  const absent = await traiterRequeteDepot(post('soumettre', { cv: { chemin: p.cv.chemin } }), env.dependances);
  assert.equal(absent.status, 422);

  env.fichiers.set(p.cv.chemin, DOC_ANCIEN);
  const faux = await traiterRequeteDepot(post('soumettre', { cv: { chemin: p.cv.chemin } }), env.dependances);
  assert.equal(faux.status, 422);

  const vide = await traiterRequeteDepot(post('soumettre', {}), env.dependances);
  assert.equal(vide.status, 400);
  assert.equal(env.dossiers.length, 0);
});

test('erreur interne : message neutre, sans détail', async () => {
  const env = environnement();
  const p = await preparer(env, [{ type: 'cv', format: 'pdf' }]);
  env.fichiers.set(p.cv.chemin, pdfAvecTexte([['x']]));
  env.dependances.traiterDossier = async () => {
    throw new Error('connexion base perdue : secret=abc');
  };
  const original = console.error;
  console.error = () => {};
  try {
    const r = await traiterRequeteDepot(post('soumettre', { cv: { chemin: p.cv.chemin } }), env.dependances);
    assert.equal(r.status, 500);
    assert.doesNotMatch(await r.text(), /secret|base perdue/);
  } finally {
    console.error = original;
  }
});

test('CORS : seule l’adresse publique de la plateforme est autorisée', async () => {
  const env = environnement();
  process.env.ELITEJOB_URL_PUBLIQUE = 'https://elitejob.africa';
  const ok = await traiterRequeteDepot(
    new Request(`${BASE}/preparer`, { method: 'OPTIONS', headers: { Origin: 'https://elitejob.africa' } }),
    env.dependances
  );
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://elitejob.africa');
  const ko = await traiterRequeteDepot(
    new Request(`${BASE}/preparer`, { method: 'OPTIONS', headers: { Origin: 'https://pirate.example' } }),
    env.dependances
  );
  assert.equal(ko.headers.get('access-control-allow-origin'), null);
});

test('lien de dépôt : jeton après « # », valable 7 jours, envoyé par email', async () => {
  process.env.ELITEJOB_URL_PUBLIQUE = 'https://elitejob.africa';
  const maintenant = new Date('2026-12-17T10:00:00Z');
  const { lien, expireLe } = lienDepotPieces(CANDIDAT, maintenant);
  assert.equal(expireLe.toISOString(), '2026-12-24T10:00:00.000Z');
  const [debut, jetonLien] = lien.split('#jeton=');
  assert.equal(debut, 'https://elitejob.africa/depot-pieces.html');
  assert.equal(verifierJeton(jetonLien, 'depot-pieces', maintenant), CANDIDAT);

  const envois: Array<{ email: string; sujet: string; message: string }> = [];
  await notifierLienDepotPieces(
    { email: 'awa@exemple.com', lien, expireLe },
    { envoyer: async (email, sujet, message) => void envois.push({ email, sujet, message }) }
  );
  assert.match(envois[0].message, /24 décembre 2026/);
  assert.ok(envois[0].message.includes(lien));
});

test('adaptateur Lambda : traduit la requête et la réponse', async () => {
  const requete = await versRequete({
    rawPath: '/api/depot-pieces/preparer',
    headers: { authorization: 'Bearer x', 'content-type': 'application/json' },
    body: Buffer.from('{"a":1}').toString('base64'),
    isBase64Encoded: true,
    requestContext: { http: { method: 'POST' } },
  });
  assert.equal(requete.method, 'POST');
  assert.equal(new URL(requete.url).pathname, '/api/depot-pieces/preparer');
  assert.equal(await requete.text(), '{"a":1}');
  const r = await handler({ rawPath: '/inconnue', requestContext: { http: { method: 'GET' } } });
  assert.equal(r.statusCode, 404);
  assert.match(r.headers['content-type'], /json/);
});

test('A6 (contrôle des agents du 20/12/2026) : CV seul → l’état du CV et l’action attendue sont renvoyés', async () => {
  const etats = ['analyse', 'en_attente_analyse', 'illisible', 'en_attente_piece'] as const;
  const corpsRecus: { cv?: { statut: string; message: string } }[] = [];
  for (const statut of etats) {
    const env = environnement();
    env.dependances.traiterDossier = async () => ({ resultats: [], palierValideActuel: null, cv: { statut } });
    const p = await preparer(env, [{ type: 'cv', format: 'pdf' }]);
    env.fichiers.set(p.cv.chemin, pdfAvecTexte([['Awa Traore']]));
    const r = await traiterRequeteDepot(post('soumettre', { cv: { chemin: p.cv.chemin } }), env.dependances);
    assert.equal(r.status, 200);
    corpsRecus.push((await r.json()) as { cv?: { statut: string; message: string } });
  }
  assert.deepEqual(corpsRecus.map((c) => c.cv?.statut), [...etats], 'lecture réussie et IA absente ne donnent plus la même réponse');
  assert.match(corpsRecus[0].cv?.message ?? '', /CV analysé/);
  assert.match(corpsRecus[1].cv?.message ?? '', /pas pu être analysé pour le moment/);
  assert.match(corpsRecus[2].cv?.message ?? '', /PDF ou un Word avec du texte/);
  assert.match(corpsRecus[3].cv?.message ?? '', /pièce d'identité sera validée/);
});
