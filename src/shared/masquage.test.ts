import { test } from 'node:test';
import assert from 'node:assert/strict';
import { masquerCoordonneesCv } from './masquage';

// Coordonnées masquées avant l'IA (I3, A1) : formats de numéros de la zone, dates gardées.

test('masquage : numéros de la zone, avec ou sans indicatif, collés ou groupés', () => {
  for (const numero of [
    '+225 07 07 12 34 56', '00226 70 12 34 56', '(+225) 0707123456', '(00221) 77 123 45 67',
    '77 123 45 67', '70 12 34 56', '70123456', '771234567', '0707123456', 'c@test.local', 'linkedin.com/in/test',
  ]) {
    const r = masquerCoordonneesCv(`Contact : ${numero} fin`);
    assert.ok(!/\d{2}/.test(r.replace('[coordonnée masquée]', '')), `${numero} → ${r}`);
  }
});

test('masquage : dates et années gardées', () => {
  const texte = 'Comptable de 2018-01 à 2022-12, Master 2017, du 01/12/2018 au 31.12.2022, 3 ans.';
  assert.equal(masquerCoordonneesCv(texte), texte);
});
