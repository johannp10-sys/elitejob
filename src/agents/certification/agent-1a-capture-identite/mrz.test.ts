import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyserMrz, chiffreControle } from './mrz';

const MAINTENANT = new Date('2026-09-25T00:00:00Z');

// Exemples officiels du document ICAO 9303 (personne fictive : ANNA MARIA ERIKSSON, Utopia).
const TD3 = [
  'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
  'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
];
const TD1 = [
  'I<UTOD231458907<<<<<<<<<<<<<<<',
  '7408122F1204159UTO<<<<<<<<<<<6',
  'ERIKSSON<<ANNA<MARIA<<<<<<<<<<',
];

test('chiffre de contrôle : exemples ICAO (7-3-1)', () => {
  assert.equal(chiffreControle('L898902C3'), 6);
  assert.equal(chiffreControle('740812'), 2);
  assert.equal(chiffreControle('120415'), 9);
  assert.equal(chiffreControle('D23145890'), 7);
  assert.equal(chiffreControle('12$'), -1, 'caractère invalide');
});

test('TD3 (passeport) : lecture et contrôles valides', () => {
  const m = analyserMrz(TD3, MAINTENANT);
  assert.ok(m);
  assert.equal(m.format, 'TD3');
  assert.equal(m.controlesValides, true, m.controlesEchoues.join(','));
  assert.equal(m.nom, 'ERIKSSON');
  assert.equal(m.prenoms, 'ANNA MARIA');
  assert.equal(m.numeroDocument, 'L898902C3');
  assert.equal(m.nationalite, 'UTO');
  assert.equal(m.sexe, 'F');
  assert.equal(m.dateNaissance.toISOString().slice(0, 10), '1974-08-12');
  assert.equal(m.dateExpiration.toISOString().slice(0, 10), '2012-04-15');
});

test('TD1 (carte d\'identité) : lecture et contrôles valides', () => {
  const m = analyserMrz(TD1, MAINTENANT);
  assert.ok(m);
  assert.equal(m.format, 'TD1');
  assert.equal(m.controlesValides, true, m.controlesEchoues.join(','));
  assert.equal(m.nom, 'ERIKSSON');
  assert.equal(m.prenoms, 'ANNA MARIA');
  assert.equal(m.numeroDocument, 'D23145890');
  assert.equal(m.dateNaissance.toISOString().slice(0, 10), '1974-08-12');
});

test('un caractère mal lu est détecté par les chiffres de contrôle', () => {
  const abime = [TD3[0], TD3[1].replace('7408122', '7408132')]; // 12 lu 13 : date plausible, chiffre de contrôle faux
  const m = analyserMrz(abime, MAINTENANT);
  assert.ok(m);
  assert.equal(m.controlesValides, false);
  assert.ok(m.controlesEchoues.includes('date de naissance'));

  const numero = [TD3[0], TD3[1].replace('L898902C36', 'L898902G36')];
  assert.equal(analyserMrz(numero, MAINTENANT)?.controlesValides, false);

  const td1 = [TD1[0].replace('D23145890', 'D23145B90'), TD1[1], TD1[2]];
  assert.equal(analyserMrz(td1, MAINTENANT)?.controlesValides, false);
});

test('format inconnu, lignes de mauvaise longueur ou date impossible : null', () => {
  assert.equal(analyserMrz([], MAINTENANT), null);
  assert.equal(analyserMrz(['ABC', 'DEF'], MAINTENANT), null);
  assert.equal(analyserMrz([TD3[0], TD3[1].slice(0, 43)], MAINTENANT), null);
  assert.equal(analyserMrz([TD3[0], TD3[1].replace('740812', '741312')], MAINTENANT), null);
});

test('espaces et minuscules tolérés (transcription OCR)', () => {
  const m = analyserMrz(TD3.map((l) => l.toLowerCase().replace(/(.{11})/g, '$1 ')), MAINTENANT);
  assert.equal(m?.controlesValides, true);
});
