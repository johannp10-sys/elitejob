import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from '../../../test-support/base-de-test';

// Teste la migration 20260925010000_identite_candidats.sql sur un vrai Postgres
// (PGlite) : champs obligatoires, format E.164, verrou d'identité après niveau 1.

let db: PGlite;

before(async () => {
  db = await creerBaseDeTest();
});

after(async () => {
  await db.close();
});

const INSERT_BASE = `insert into candidats
  (nom, prenoms, date_naissance, lieu_naissance, nationalite, telephone, numero_whatsapp, email,
   genre, statut_matrimonial)
  values ($1, $2, $3, $4, $5, $6, $7, $8, 'masculin', 'celibataire')`;

const INSERT_GENRE_STATUT = `insert into candidats
  (nom, prenoms, date_naissance, lieu_naissance, nationalite, telephone, numero_whatsapp, email,
   genre, statut_matrimonial, nom_epouse)
  values ('Ouedraogo', 'Safiatou', date '1990-01-01', 'Ouagadougou', 'BF', $1, $1, $2, $3, $4, $5)`;

test('les champs d\'inscription sont obligatoires (NOT NULL)', async () => {
  await assert.rejects(
    () => db.query(`insert into candidats (telephone, numero_whatsapp, email) values ('+22507000001','+22507000001','a@t.local')`),
    /null value/i
  );
});

test('champs d\'identité vides ou date de naissance absurde : refusés', async () => {
  await assert.rejects(
    () => db.query(INSERT_BASE, ['  ', 'Jean', '1990-01-01', 'Abidjan', 'CI', '+22507000002', '+22507000002', 'b@t.local']),
    /chk_candidats_identite_non_vide/
  );
  await assert.rejects(
    () => db.query(INSERT_BASE, ['Kouassi', 'Jean', '1850-01-01', 'Abidjan', 'CI', '+22507000003', '+22507000003', 'c@t.local']),
    /chk_candidats_date_naissance/
  );
});

test('nationalité : code pays à deux lettres majuscules (aucune liste de pays en dur)', async () => {
  for (const [i, invalide] of ['Ivoirienne', 'ci', 'CIV', 'C1'].entries()) {
    await assert.rejects(
      () => db.query(INSERT_BASE, ['Kouassi', 'Jean', '1990-01-01', 'Abidjan', invalide, `+2250700010${i}`, `+2250700010${i}`, `nat${i}@t.local`]),
      /chk_candidats_nationalite_code/,
      invalide
    );
  }
  // un pays hors des 5 pilotes est accepté : l'expansion ne demande pas de migration
  await db.query(INSERT_BASE, ['Diallo', 'Mamadou', '1990-01-01', 'Conakry', 'GN', '+22407000110', '+22407000110', 'gn@t.local']);
});

test('téléphone et WhatsApp : format E.164 exigé ; WhatsApp peut être identique au téléphone', async () => {
  await assert.rejects(
    () => db.query(INSERT_BASE, ['Kouassi', 'Jean', '1990-01-01', 'Abidjan', 'CI', '0700000004', '+22507000004', 'd@t.local']),
    /chk_candidats_telephone_e164/
  );
  await assert.rejects(
    () => db.query(INSERT_BASE, ['Kouassi', 'Jean', '1990-01-01', 'Abidjan', 'CI', '+22507000005', '07 00 00 00 05', 'e@t.local']),
    /chk_candidats_whatsapp_e164/
  );
  // même numéro pour le téléphone et WhatsApp : accepté
  await db.query(INSERT_BASE, ['Kouassi', 'Jean', '1990-01-01', 'Abidjan', 'CI', '+22507000006', '+22507000006', 'f@t.local']);
});

test('verrou d\'identité : modifiable avant le niveau 1 validé, figée après', async () => {
  const id = await insererCandidat(db, 900);

  // Avant : correction possible (faute de frappe à l'inscription).
  await db.query(`update candidats set nom = 'Kouassi', lieu_naissance = 'Bouaké' where id = $1`, [id]);

  // Niveau 1 en attente : toujours modifiable.
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'en_attente')`, [id]);
  await db.query(`update candidats set prenoms = 'Jean Marc' where id = $1`, [id]);

  // Niveau 1 validé : l'identité est figée.
  await db.query(`update certifications_niveaux set statut = 'valide' where candidat_id = $1 and niveau = 1`, [id]);
  for (const colonne of ['nom', 'prenoms', 'lieu_naissance', 'nationalite']) {
    await assert.rejects(
      () => db.query(`update candidats set ${colonne} = 'Autre' where id = $1`, [id]),
      /Identité figée/,
      colonne
    );
  }
  await assert.rejects(
    () => db.query(`update candidats set date_naissance = date '1991-01-01' where id = $1`, [id]),
    /Identité figée/
  );

  // Réécrire la même valeur n'est pas une modification ; les autres champs restent libres.
  await db.query(`update candidats set nom = nom where id = $1`, [id]);
  await db.query(`update candidats set niveau_seniorite = 'senior' where id = $1`, [id]);
});

test('genre et statut matrimonial : listes de choix fermées', async () => {
  await assert.rejects(
    () => db.query(INSERT_GENRE_STATUT, ['+22607000010', 'g1@t.local', 'autre', 'celibataire', null]),
    /chk_candidats_genre/
  );
  await assert.rejects(
    () => db.query(INSERT_GENRE_STATUT, ['+22607000011', 'g2@t.local', 'feminin', 'pacse', null]),
    /chk_candidats_statut_matrimonial/
  );
  for (const [i, statut] of ['celibataire', 'marie', 'veuf', 'divorce'].entries()) {
    await db.query(INSERT_GENRE_STATUT, [`+2260700002${i}`, `g3${i}@t.local`, 'feminin', statut, null]);
  }
  await db.query(INSERT_GENRE_STATUT, ['+22607000030', 'g4@t.local', 'masculin', 'marie', null]);
});

test('nom d\'épouse : seulement pour une femme non célibataire', async () => {
  // femme mariée, veuve ou divorcée : accepté
  for (const [i, statut] of ['marie', 'veuf', 'divorce'].entries()) {
    await db.query(INSERT_GENRE_STATUT, [`+2260700004${i}`, `n1${i}@t.local`, 'feminin', statut, 'Kaboré']);
  }
  // femme célibataire : refusé
  await assert.rejects(
    () => db.query(INSERT_GENRE_STATUT, ['+22607000050', 'n2@t.local', 'feminin', 'celibataire', 'Kaboré']),
    /chk_candidats_nom_epouse/
  );
  // homme : refusé
  await assert.rejects(
    () => db.query(INSERT_GENRE_STATUT, ['+22607000051', 'n3@t.local', 'masculin', 'marie', 'Kaboré']),
    /chk_candidats_nom_epouse/
  );
  // vide : refusé
  await assert.rejects(
    () => db.query(INSERT_GENRE_STATUT, ['+22607000052', 'n4@t.local', 'feminin', 'marie', '  ']),
    /chk_candidats_nom_epouse/
  );
});

test('verrou : genre et nom d\'épouse figés après le niveau 1, statut matrimonial toujours modifiable', async () => {
  const r = await db.query<{ id: string }>(
    INSERT_GENRE_STATUT + ' returning id',
    ['+22607000060', 'v1@t.local', 'feminin', 'marie', 'Kaboré']
  );
  const id = r.rows[0].id;
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [id]);

  await assert.rejects(() => db.query(`update candidats set nom_epouse = 'Kabre' where id = $1`, [id]), /Identité figée/);
  await assert.rejects(() => db.query(`update candidats set genre = 'masculin' where id = $1`, [id]), /Identité figée/);

  // un veuvage ou un divorce après validation : le statut peut évoluer
  await db.query(`update candidats set statut_matrimonial = 'veuf' where id = $1`, [id]);
});

test('le verrou ne concerne que le niveau 1 du candidat concerné', async () => {
  const autre = await insererCandidat(db, 901);
  const valide = await insererCandidat(db, 902);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [valide]);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 2, 'valide')`, [autre]);

  // `autre` n'a qu'un niveau 2 validé, pas le niveau 1 : identité encore modifiable.
  await db.query(`update candidats set nom = 'Modifie' where id = $1`, [autre]);
  // `valide` a le niveau 1 validé : figée.
  await assert.rejects(() => db.query(`update candidats set nom = 'Modifie' where id = $1`, [valide]), /Identité figée/);
});
