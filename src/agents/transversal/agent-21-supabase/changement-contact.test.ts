import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from '../../../test-support/base-de-test';

// Changement de contact (DT-015) : un nouveau téléphone / email / WhatsApp n'est
// accepté que si CE nouveau contact a été vérifié ; sinon l'ancien reste en place.
// Testé sur le vrai SQL de la migration (PGlite).

let db: PGlite;

before(async () => {
  db = await creerBaseDeTest();
});

after(async () => {
  await db.close();
});

async function contactActuel(id: string) {
  return (
    await db.query<{ telephone: string; email: string; numero_whatsapp: string; telephone_verifie: boolean; email_verifie: boolean }>(
      `select telephone, email, numero_whatsapp, telephone_verifie, email_verifie from candidats where id = $1`,
      [id]
    )
  ).rows[0];
}

async function verification(id: string, canal: string, cible: string, verifie: boolean) {
  await db.query(
    `insert into verifications_contact (candidat_id, canal, valeur, expire_le, cible, verifie_le)
     values ($1, $2, 'code', now() + interval '1 day', $3, ${verifie ? 'now()' : 'null'})`,
    [id, canal, cible]
  );
}

test('téléphone : nouveau numéro NON vérifié → refusé, l\'ancien reste en place', async () => {
  const id = await insererCandidat(db, 800);
  const avant = await contactActuel(id);

  // aucune vérification du tout
  await assert.rejects(() => db.query(`update candidats set telephone = '+22507000801' where id = $1`, [id]), /nouveau numéro n'a pas été vérifié/);
  // code envoyé mais pas encore confirmé
  await verification(id, 'telephone', '+22507000801', false);
  await assert.rejects(() => db.query(`update candidats set telephone = '+22507000801' where id = $1`, [id]), /n'a pas été vérifié/);
  // vérification d'un AUTRE numéro
  await verification(id, 'telephone', '+22507000802', true);
  await assert.rejects(() => db.query(`update candidats set telephone = '+22507000801' where id = $1`, [id]), /n'a pas été vérifié/);

  assert.equal((await contactActuel(id)).telephone, avant.telephone, 'ancien numéro inchangé');
});

test('téléphone : numéro vérifié → changement appliqué, marqué vérifié, et la vérification ne sert qu\'une fois', async () => {
  const id = await insererCandidat(db, 810);
  const ancien = (await contactActuel(id)).telephone;

  await verification(id, 'telephone', '+22507000811', true);
  await db.query(`update candidats set telephone = '+22507000811' where id = $1`, [id]);
  const apres = await contactActuel(id);
  assert.equal(apres.telephone, '+22507000811');
  assert.equal(apres.telephone_verifie, true);

  // revenir à l'ancien numéro exige une NOUVELLE vérification
  await assert.rejects(() => db.query(`update candidats set telephone = $2 where id = $1`, [id, ancien]), /n'a pas été vérifié/);
  // la même vérification ne peut pas être réutilisée pour un autre changement vers ce numéro
  await db.query(`update candidats set telephone = '+22507000812' where id = $1`, [id]).then(
    () => assert.fail('devait être refusé'),
    (e: Error) => assert.match(e.message, /n'a pas été vérifié/)
  );
});

test('vérification d\'un autre candidat : inutilisable', async () => {
  const a = await insererCandidat(db, 820);
  const b = await insererCandidat(db, 821);
  await verification(b, 'telephone', '+22507000822', true);
  await assert.rejects(() => db.query(`update candidats set telephone = '+22507000822' where id = $1`, [a]), /n'a pas été vérifié/);
});

test('email : même règle', async () => {
  const id = await insererCandidat(db, 830);
  const ancien = (await contactActuel(id)).email;

  await assert.rejects(() => db.query(`update candidats set email = 'nouveau830@t.local' where id = $1`, [id]), /nouvel email n'a pas été vérifié/);
  assert.equal((await contactActuel(id)).email, ancien);

  await verification(id, 'email', 'nouveau830@t.local', true);
  await db.query(`update candidats set email = 'nouveau830@t.local' where id = $1`, [id]);
  const apres = await contactActuel(id);
  assert.equal(apres.email, 'nouveau830@t.local');
  assert.equal(apres.email_verifie, true);
});

test('WhatsApp : nouveau numéro à vérifier ; identique au téléphone vérifié → pas de nouveau code', async () => {
  const id = await insererCandidat(db, 840);
  const ancien = (await contactActuel(id)).numero_whatsapp;

  await assert.rejects(() => db.query(`update candidats set numero_whatsapp = '+22507000841' where id = $1`, [id]), /WhatsApp refusé/);
  assert.equal((await contactActuel(id)).numero_whatsapp, ancien);

  await verification(id, 'whatsapp', '+22507000841', true);
  await db.query(`update candidats set numero_whatsapp = '+22507000841' where id = $1`, [id]);
  assert.equal((await contactActuel(id)).numero_whatsapp, '+22507000841');

  // hypothèse : un WhatsApp égal au téléphone DÉJÀ vérifié ne demande pas de nouveau code
  await db.query(`update candidats set telephone_verifie = true where id = $1`, [id]);
  const tel = (await contactActuel(id)).telephone;
  await db.query(`update candidats set numero_whatsapp = $2 where id = $1`, [id, tel]);
  assert.equal((await contactActuel(id)).numero_whatsapp, tel);

  // mais pas si le téléphone n'est pas vérifié
  const autre = await insererCandidat(db, 842);
  await db.query(`update candidats set numero_whatsapp = '+22507000843' where id = $1`, [autre]).then(
    () => assert.fail('devait être refusé'),
    (e: Error) => assert.match(e.message, /WhatsApp refusé/)
  );
});

test('réécrire la même valeur n\'est pas un changement ; les autres champs restent libres', async () => {
  const id = await insererCandidat(db, 850);
  await db.query(`update candidats set telephone = telephone, email = email, numero_whatsapp = numero_whatsapp where id = $1`, [id]);
  await db.query(`update candidats set niveau_seniorite = 'confirme', statut_matrimonial = 'marie' where id = $1`, [id]);
});

test('canal whatsapp accepté dans verifications_contact ; canal inconnu refusé', async () => {
  const id = await insererCandidat(db, 860);
  await verification(id, 'whatsapp', '+22507000861', false);
  await assert.rejects(() => verification(id, 'signal', '+22507000862', false), /verifications_contact_canal_check/);
});
