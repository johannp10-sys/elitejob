import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  codeValide,
  emailValide,
  formatDate,
  formatMontant,
  libellePalier,
  libelleProduit,
  sessionValide,
  telephoneInternational,
} from './espaces-outils.js';

test('montant en francs CFA avec espaces fines entre milliers', () => {
  assert.equal(formatMontant(16900), '16\u202f900 F CFA');
  assert.equal(formatMontant(1000000), '1\u202f000\u202f000 F CFA');
  assert.equal(formatMontant(900), '900 F CFA');
  assert.equal(formatMontant('abc'), '');
});

test('date courte en français, sans décalage horaire', () => {
  assert.equal(formatDate('2026-12-18T23:30:00Z'), '18/12/2026');
  assert.equal(formatDate(null), '');
  assert.equal(formatDate('pas une date'), '');
});

test('email et code à 6 chiffres', () => {
  assert.equal(emailValide(' a.b@exemple.bf '), true);
  assert.equal(emailValide('a@b'), false);
  assert.equal(codeValide('012345'), true);
  assert.equal(codeValide('12345'), false);
  assert.equal(codeValide('12a456'), false);
});

test('session utilisable seulement avec au moins une minute de marge', () => {
  const maintenant = Date.parse('2026-12-18T12:00:00Z');
  assert.equal(sessionValide({ jeton: 'x', expireLe: '2026-12-18T12:05:00Z' }, maintenant), true);
  assert.equal(sessionValide({ jeton: 'x', expireLe: '2026-12-18T12:00:30Z' }, maintenant), false);
  assert.equal(sessionValide(null, maintenant), false);
});

test('téléphone ramené au format international', () => {
  assert.equal(telephoneInternational('+226 70 00 00 00'), '+22670000000');
  assert.equal(telephoneInternational('70000000'), null);
});

test('libellés des produits et paliers, code brut si inconnu', () => {
  assert.equal(libelleProduit('abonnement_platinium'), 'Abonnement Platinium');
  assert.equal(libelleProduit('inconnu'), 'inconnu');
  assert.equal(libellePalier('or'), 'Or');
  assert.equal(libellePalier(null), 'Aucun');
});
