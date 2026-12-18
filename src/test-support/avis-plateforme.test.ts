import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Avis sur EliteJob (DT-042) : un avis par compte, relecture du super-administrateur avant
// publication, un avis bloqué par le filtre ne se publie jamais, aucun nom affiché.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

let db: PGlite;
let admin: string;
let versionRecruteur: string;

async function un<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

before(async () => {
  db = await creerBaseDeTest();
  admin = (await db.query<{ id: string }>(`select fn_creer_super_admin('admin@t.local', 'Admin') as id`)).rows[0].id;
  versionRecruteur = await un(
    `select fn_admin_publier_version_cgu($1, 'recruteur', null, '1.0', $2, true, null::timestamptz) as v`,
    [admin, 'b'.repeat(64)]
  );
});

after(async () => {
  await db.close();
});

test('avis : un par compte, publié après relecture, bloqué jamais publié, sans nom', async () => {
  const candidat = await insererCandidat(db, 1);
  await db.query(`update candidats set pays_residence_declare = 'BF' where id = $1`, [candidat]);
  const r = await un<{ recruteurId: string }>(
    `select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, 'test') as v`,
    [JSON.stringify({ nom: 'Sahel Routes', pays: 'SN' }), JSON.stringify({ email: 'rh@sahel.sn', nom: 'Diop', prenoms: 'Awa' }), versionRecruteur]
  );
  await db.query(`update entreprises set tariff_country = 'SN' where nom = 'Sahel Routes'`);

  await un(`select fn_donner_avis('candidat', $1, 4, 'Premier avis du candidat', 'ok') as v`, [candidat]);
  await un(`select fn_donner_avis('candidat', $1, 5, 'Certification claire et rapide', 'ok') as v`, [candidat]);
  await un(`select fn_donner_avis('recruteur', $1, 2, 'Texte avec un contact caché', 'bloque') as v`, [r.recruteurId]);
  assert.equal(Number(await un(`select count(*) as v from avis_plateforme`)), 2);

  const mien = await un<Json>(`select fn_mon_avis('candidat', $1) as v`, [candidat]);
  assert.equal(mien.note, 5);
  assert.equal(mien.enRelecture, true);
  assert.equal((await un<Json>(`select fn_avis_publies(12) as v`)).nombre, 0);

  const [avisCandidat, avisRecruteur] = (
    await db.query<{ id: string }>(`select id from avis_plateforme order by candidat_id nulls last`)
  ).rows.map((x) => x.id);
  await assert.rejects(db.query(`select fn_admin_publier_avis($1, $2, true)`, [admin, avisRecruteur]), /bloqué par le filtre/);
  await assert.rejects(db.query(`select fn_admin_publier_avis($1, $2, true)`, [candidat, avisCandidat]), /super-administrateur/);
  await db.query(`select fn_admin_publier_avis($1, $2, true)`, [admin, avisCandidat]);

  const publies = await un<Json>(`select fn_avis_publies(12) as v`);
  assert.equal(publies.nombre, 1);
  assert.equal(Number(publies.moyenne), 5);
  assert.deepEqual(Object.keys(publies.avis[0]).sort(), ['auteur', 'le', 'note', 'pays', 'texte']);
  assert.equal(publies.avis[0].auteur, 'candidat');
  assert.equal(publies.avis[0].pays, 'BF');

  // Un avis modifié repasse en relecture.
  await un(`select fn_donner_avis('candidat', $1, 3, 'Avis revu après quelques semaines', 'ok') as v`, [candidat]);
  assert.equal((await un<Json>(`select fn_avis_publies(12) as v`)).nombre, 0);
  await assert.rejects(db.query(`select fn_donner_avis('candidat', $1, 6, 'Note hors limites ici', 'ok')`, [candidat]), /check/);
});
