import { test } from 'node:test';
import assert from 'node:assert/strict';
import { masquerAdresseCv, masquerCoordonneesCv, masquerIdentiteCv, masquerIdentiteCvReversible } from './masquage';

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

// Nom et adresse masqués avant l'envoi du CV à l'IA (#8a), contrôle des agents du 20/12/2026.

test('masquage : nom et prénoms du candidat, sans tenir compte des accents ni de la casse', () => {
  const texte = 'KONATÉ Awa Mariam\nAwa Konate, comptable. N\'Guessan Konaté-Traoré.';
  const r = masquerIdentiteCv(texte, ['Konaté', 'Awa Mariam', null, '']);
  assert.ok(!/konat|awa|mariam/i.test(r), r);
  assert.match(r, /comptable/);
  assert.match(r, /Traoré/);
});

test('masquage : un nom de deux lettres est masqué seul, pas dans un autre mot', () => {
  const r = masquerIdentiteCv('Moussa BA, titulaire du BAC, banque BACI', ['Ba', 'Moussa']);
  assert.equal(r, '[nom masqué] [nom masqué], titulaire du BAC, banque BACI');
});

test('masquage : lignes d’adresse et boîtes postales, compétences et dates gardées', () => {
  const texte = [
    'Adresse : Cocody Riviera 2, villa 14',
    '• Domicile - Ouaga 2000',
    'Quartier : Medina',
    'Résidant à Bamako, Hamdallaye ACI',
    '01 BP 1234 Abidjan 01',
    'Boîte postale 567',
    'Adresse email : [coordonnée masquée]',
    'Compétences : SAP, Excel avancé, audit',
    'Comptable chez BP 2015-2018',
  ].join('\n');
  const r = masquerAdresseCv(texte);
  for (const mot of ['Cocody', 'Ouaga', 'Medina', 'Hamdallaye', '1234', '567']) assert.ok(!r.includes(mot), `${mot} : ${r}`);
  assert.match(r, /Compétences : SAP, Excel avancé, audit/);
  assert.match(r, /Comptable chez BP 2015-2018/);
  assert.match(r, /Adresse email : \[coordonnée masquée\]/);
});

test('masquage : particules et mots de 2 lettres masqués seulement à côté du nom', () => {
  const r = masquerIdentiteCv('Ange De Souza. Master de Finance, gestion de projet, Da Silva SA.', ['De Souza', 'Ange']);
  assert.equal(r, '[nom masqué] [nom masqué] [nom masqué]. Master de Finance, gestion de projet, Da Silva SA.');
});

test('masquage : le nom masqué est remis dans un employeur rendu par l’IA', () => {
  const m = masquerIdentiteCvReversible('Comptable aux Établissements Traoré, Bamako. Moussa TRAORÉ.', ['Traoré', 'Moussa']);
  assert.ok(!/traor|moussa/i.test(m.texte), m.texte);
  assert.equal(m.restaurer('Établissements [nom masqué 1]'), 'Établissements Traoré');
  assert.equal(m.restaurer('[nom masqué 9]'), '[nom masqué 9]', 'numéro inconnu : laissé tel quel');
});

test('masquage : adresse en milieu de ligne, texte décomposé (NFD), « BP 567 » seul', () => {
  const r = masquerAdresseCv('Tél : [coordonnée masquée] | Adresse : Cocody Angré | Né en 1990\n'
    + 'Re\u0301sidence : Hamdallaye\nBP 567 Bamako');
  for (const mot of ['Cocody', 'Angré', 'Hamdallaye', '567']) assert.ok(!r.includes(mot), `${mot} : ${r}`);
  assert.match(r, /Né en 1990/);
  assert.match(r, /Bamako/);
});
