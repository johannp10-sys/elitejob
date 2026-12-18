import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  base32,
  chiffrerCleTotp,
  codeTotp,
  dechiffrerCleTotp,
  depuisBase32,
  nouvelleCleTotp,
  verifierCodeTotp,
} from './totp';

// Vecteurs de la RFC 6238 (annexe B, SHA-1, clé « 12345678901234567890 ») : 8 chiffres
// 94287082, 07081804… ; en 6 chiffres on garde les 6 derniers.
const CLE_RFC = base32(Buffer.from('12345678901234567890'));

test('totp : vecteurs de la RFC 6238', () => {
  assert.equal(codeTotp(CLE_RFC, Math.floor(59 / 30)), '287082');
  assert.equal(codeTotp(CLE_RFC, Math.floor(1111111109 / 30)), '081804');
  assert.equal(codeTotp(CLE_RFC, Math.floor(1234567890 / 30)), '005924');
  assert.equal(codeTotp(CLE_RFC, Math.floor(2000000000 / 30)), '279037');
});

test('totp : base 32 aller-retour, code accepté à un pas près, refusé au-delà', () => {
  const cle = nouvelleCleTotp();
  assert.equal(cle.length, 32);
  assert.deepEqual(base32(depuisBase32(cle)), cle);
  const maintenant = new Date(1_800_000_000_000);
  const pas = Math.floor(maintenant.getTime() / 30_000);
  assert.equal(verifierCodeTotp(cle, codeTotp(cle, pas), maintenant), pas);
  assert.equal(verifierCodeTotp(cle, codeTotp(cle, pas - 1), maintenant), pas - 1);
  assert.equal(verifierCodeTotp(cle, codeTotp(cle, pas - 3), maintenant), null);
  assert.equal(verifierCodeTotp(cle, 'abcdef', maintenant), null);
});

test('totp : clé chiffrée, illisible en base, intacte au déchiffrement', () => {
  const cle = nouvelleCleTotp();
  const chiffre = chiffrerCleTotp(cle);
  assert.ok(!chiffre.includes(cle));
  assert.notEqual(chiffrerCleTotp(cle), chiffre);
  assert.equal(dechiffrerCleTotp(chiffre), cle);
  const [v, iv, corps, tag] = chiffre.split('.');
  const altere = [v, iv, corps.slice(0, -2) + (corps.endsWith('A') ? 'BB' : 'AA'), tag].join('.');
  assert.throws(() => dechiffrerCleTotp(altere));
});
