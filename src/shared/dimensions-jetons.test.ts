import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { dimensionsImage } from './dimensions-image';
import { JetonInvalideError, signerJeton, verifierJeton } from './jetons';
import { ConfigurationManquanteError } from './configuration';
import {
  JPEG_MINIMAL,
  jpegDeTaille,
  pngDeTaille,
  webpVp8DeTaille,
  webpVp8lDeTaille,
  webpVp8xDeTaille,
} from '../test-support/fichiers-de-test';

test('dimensions lues dans l’en-tête des photos', () => {
  assert.deepEqual(dimensionsImage(jpegDeTaille(1920, 1080), 'jpeg'), { largeur: 1920, hauteur: 1080 });
  assert.deepEqual(dimensionsImage(pngDeTaille(1280, 720), 'png'), { largeur: 1280, hauteur: 720 });
  assert.deepEqual(dimensionsImage(webpVp8xDeTaille(4000, 3000), 'webp'), { largeur: 4000, hauteur: 3000 });
  assert.deepEqual(dimensionsImage(webpVp8DeTaille(1600, 900), 'webp'), { largeur: 1600, hauteur: 900 });
  assert.deepEqual(dimensionsImage(webpVp8lDeTaille(1500, 1000), 'webp'), { largeur: 1500, hauteur: 1000 });
  assert.equal(dimensionsImage(JPEG_MINIMAL, 'jpeg'), null);
  assert.equal(dimensionsImage(new Uint8Array(10), 'png'), null);
});

const CANDIDAT = '0b6f8c1e-3f7a-4d2b-9c1e-5a6b7c8d9e0f';
const sauve = { secret: process.env.ELITEJOB_SECRET_JETONS, env: process.env.NODE_ENV };
afterEach(() => {
  if (sauve.secret === undefined) delete process.env.ELITEJOB_SECRET_JETONS;
  else process.env.ELITEJOB_SECRET_JETONS = sauve.secret;
  if (sauve.env === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = sauve.env;
});

test('jeton : valable, expiré, falsifié, autre usage', () => {
  process.env.ELITEJOB_SECRET_JETONS = 'x'.repeat(40);
  const maintenant = new Date('2026-12-17T00:00:00Z');
  const jeton = signerJeton(CANDIDAT, 'depot-pieces', new Date('2026-12-24T00:00:00Z'));
  assert.equal(verifierJeton(jeton, 'depot-pieces', maintenant), CANDIDAT);
  assert.throws(() => verifierJeton(jeton, 'depot-pieces', new Date('2026-12-24T00:00:00Z')), JetonInvalideError);

  const [charge, signe] = jeton.split('.');
  const autreCharge = Buffer.from(
    JSON.stringify({ c: '11111111-1111-4111-8111-111111111111', u: 'depot-pieces', e: 9e9 })
  ).toString('base64url');
  assert.throws(() => verifierJeton(`${autreCharge}.${signe}`, 'depot-pieces', maintenant), JetonInvalideError);
  assert.throws(() => verifierJeton(`${charge}.${signe}x`, 'depot-pieces', maintenant), JetonInvalideError);
  assert.throws(() => verifierJeton('nimporte', 'depot-pieces', maintenant), JetonInvalideError);

  process.env.ELITEJOB_SECRET_JETONS = 'y'.repeat(40);
  assert.throws(() => verifierJeton(jeton, 'depot-pieces', maintenant), JetonInvalideError);
});

test('jeton : secret obligatoire en production, 32 caractères au moins', () => {
  delete process.env.ELITEJOB_SECRET_JETONS;
  process.env.NODE_ENV = 'production';
  assert.throws(() => signerJeton(CANDIDAT, 'depot-pieces', new Date()), ConfigurationManquanteError);
  process.env.ELITEJOB_SECRET_JETONS = 'court';
  assert.throws(() => signerJeton(CANDIDAT, 'depot-pieces', new Date()), ConfigurationManquanteError);
});
