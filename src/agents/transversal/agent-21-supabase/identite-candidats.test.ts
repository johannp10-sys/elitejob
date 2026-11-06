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
   civilite, statut_matrimonial)
  values ($1, $2, $3, $4, $5, $6, $7, $8, 'mr', 'celibataire')`;

const INSERT_CIVILITE = `insert into candidats
  (nom, prenoms, date_naissance, lieu_naissance, nationalite, telephone, numero_whatsapp, email,
   civilite, statut_matrimonial, nom_complet, nom_epoux)
  values ('Ouedraogo', 'Safiatou', date '1990-01-01', 'Ouagadougou', 'BF', $1, $1, $2, $3, $4, $5, $6)`;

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

test('civilité : liste fermée ; genre déduit (Mr masculin, Mlle et Mme féminin) ; statut matrimonial fermé', async () => {
  await assert.rejects(
    () => db.query(INSERT_CIVILITE, ['+22607000010', 'g1@t.local', 'dr', 'celibataire', null, null]),
    /chk_candidats_civilite/
  );
  await assert.rejects(
    () => db.query(INSERT_CIVILITE, ['+22607000011', 'g2@t.local', 'mlle', 'pacse', null, null]),
    /chk_candidats_statut_matrimonial/
  );
  for (const [i, civilite, genre] of [[0, 'mr', 'masculin'], [1, 'mlle', 'feminin']] as const) {
    const r = await db.query<{ genre: string }>(
      INSERT_CIVILITE + ' returning genre',
      [`+2260700002${i}`, `g3${i}@t.local`, civilite, 'celibataire', null, null]
    );
    assert.equal(r.rows[0].genre, genre);
  }
  const mme = await db.query<{ genre: string }>(
    INSERT_CIVILITE + ' returning genre',
    ['+22607000030', 'g4@t.local', 'mme', 'marie', 'OUEDRAOGO epse KABORE Safiatou', 'Kaboré']
  );
  assert.equal(mme.rows[0].genre, 'feminin');
  // le statut matrimonial est déclaratif : jamais lié à la civilité
  await db.query(INSERT_CIVILITE, ['+22607000031', 'g5@t.local', 'mlle', 'marie', null, null]);
});

test("Mme : nom complet avec « epse »/« epouse » ET nom de l'époux obligatoires ; interdits pour Mr/Mlle", async () => {
  await db.query(INSERT_CIVILITE, ['+22607000040', 'n1@t.local', 'mme', 'marie', 'Ouedraogo EPOUSE Kaboré Safiatou', 'Kaboré']);
  await assert.rejects(
    () => db.query(INSERT_CIVILITE, ['+22607000050', 'n2@t.local', 'mme', 'marie', 'Ouedraogo Kaboré Safiatou', 'Kaboré']),
    /chk_candidats_mme/, 'sans epse'
  );
  await assert.rejects(
    () => db.query(INSERT_CIVILITE, ['+22607000051', 'n3@t.local', 'mme', 'marie', 'Ouedraogo epse Kaboré', null]),
    /chk_candidats_mme/, "sans nom d'époux"
  );
  await assert.rejects(
    () => db.query(INSERT_CIVILITE, ['+22607000052', 'n4@t.local', 'mlle', 'celibataire', 'Ouedraogo epse Kaboré', 'Kaboré']),
    /chk_candidats_mme/, "Mlle avec nom d'époux"
  );
});

test("âge minimum : 18 ans révolus à l'inscription", async () => {
  const majeur = `${new Date().getFullYear() - 18}-01-01`;
  const mineur = `${new Date().getFullYear() - 17}-12-31`;
  await db.query(INSERT_BASE, ['Kouassi', 'Jean', majeur, 'Abidjan', 'CI', '+22507000200', '+22507000200', 'age1@t.local']);
  await assert.rejects(
    () => db.query(INSERT_BASE, ['Kouassi', 'Jean', mineur, 'Abidjan', 'CI', '+22507000201', '+22507000201', 'age2@t.local']),
    /chk_candidats_majorite/
  );
  // Modification de la date de naissance avant validation du niveau 1 : aussi contrôlée.
  const id = await insererCandidat(db, 903);
  await assert.rejects(
    () => db.query(`update candidats set date_naissance = $2 where id = $1`, [id, mineur]),
    /chk_candidats_majorite/
  );
});

test("verrou : civilité et nom de l'époux figés après le niveau 1, statut matrimonial toujours modifiable", async () => {
  const r = await db.query<{ id: string }>(
    INSERT_CIVILITE + ' returning id',
    ['+22607000060', 'v1@t.local', 'mme', 'marie', 'Ouedraogo epse Kaboré Safiatou', 'Kaboré']
  );
  const id = r.rows[0].id;

  // Avant validation : la pièce peut corriger civilité et nom de l'époux.
  await db.query(`update candidats set nom_epoux = 'Kabre' where id = $1`, [id]);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [id]);

  await assert.rejects(() => db.query(`update candidats set nom_epoux = 'Kaboré' where id = $1`, [id]), /Identité figée/);
  await assert.rejects(
    () => db.query(`update candidats set civilite = 'mlle', nom_complet = null, nom_epoux = null where id = $1`, [id]),
    /Identité figée/
  );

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

test('corrections_cv : accepte le niveau 1 et les champs nom, contact, date de naissance, qualité', async () => {
  const id = await insererCandidat(db, 910);
  for (const champ of ['nom', 'contact', 'date_naissance', 'qualite', 'date']) {
    await db.query(`insert into corrections_cv (candidat_id, niveau, champ_corrige) values ($1, 1, $2)`, [id, champ]);
  }
  await assert.rejects(
    () => db.query(`insert into corrections_cv (candidat_id, niveau, champ_corrige) values ($1, 4, 'nom')`, [id]),
    /corrections_cv_niveau_check/
  );
  await assert.rejects(
    () => db.query(`insert into corrections_cv (candidat_id, niveau, champ_corrige) values ($1, 1, 'autre_chose')`, [id]),
    /corrections_cv_champ_corrige_check/
  );
});
