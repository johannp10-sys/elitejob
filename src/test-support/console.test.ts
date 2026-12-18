import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';

// Console de l'équipe (DT-043) : connexion par code email réservée aux membres actifs, double
// vérification par application d'authentification (un code ne sert qu'une fois), lectures
// soumises aux droits.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

let db: PGlite;
let admin: string;
let membre: string;
const CLE = 'x'.repeat(60);

async function un<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

before(async () => {
  db = await creerBaseDeTest();
  admin = (await db.query<{ id: string }>(`select fn_creer_super_admin('admin@t.local', 'Admin') as id`)).rows[0].id;
  membre = await un(`select fn_admin_creer_utilisateur($1, 'compta@t.local', 'Compta', array['finance.lire']) as v`, [admin]);
});

after(async () => {
  await db.close();
});

test('console : code email pour un membre actif seulement', async () => {
  assert.equal(await un(`select fn_demander_code_connexion('console', 'ADMIN@t.local ', $1, 10) as v`, ['e'.repeat(64)]), admin);
  assert.equal(await un(`select fn_verifier_code_connexion('console', 'admin@t.local', $1) as v`, ['e'.repeat(64)]), admin);
  assert.equal(await un(`select fn_demander_code_connexion('console', 'inconnu@t.local', $1, 10) as v`, ['e'.repeat(64)]), null);
  await db.query(`select fn_admin_changer_statut_utilisateur($1, $2, false)`, [admin, membre]);
  assert.equal(await un(`select fn_demander_code_connexion('console', 'compta@t.local', $1, 10) as v`, ['e'.repeat(64)]), null);
  await db.query(`select fn_admin_changer_statut_utilisateur($1, $2, true)`, [admin, membre]);
});

test('console : application d\'authentification, un code ne sert qu\'une fois', async () => {
  assert.equal((await un<Json>(`select fn_console_totp_lire($1) as v`, [membre])).active, false);
  await db.query(`select fn_console_totp_preparer($1, $2)`, [membre, CLE]);
  // Sans confirmation, un code ne connecte pas.
  assert.equal(await un(`select fn_console_totp_accepter($1, 100, false) as v`, [membre]), false);
  assert.equal(await un(`select fn_console_totp_accepter($1, 100, true) as v`, [membre]), true);
  assert.equal(await un(`select fn_console_totp_accepter($1, 100, false) as v`, [membre]), false);
  assert.equal(await un(`select fn_console_totp_accepter($1, 99, false) as v`, [membre]), false);
  assert.equal(await un(`select fn_console_totp_accepter($1, 101, false) as v`, [membre]), true);
  await assert.rejects(db.query(`select fn_console_totp_preparer($1, $2)`, [membre, CLE]), /déjà active/);

  await assert.rejects(db.query(`select fn_admin_reinitialiser_totp($1, $2)`, [membre, admin]), /super-administrateur/);
  await assert.rejects(db.query(`select fn_admin_reinitialiser_totp($1, $1)`, [admin]), /propre authentification/);
  await db.query(`select fn_admin_reinitialiser_totp($1, $2)`, [admin, membre]);
  assert.deepEqual(await un<Json>(`select fn_console_totp_lire($1) as v`, [membre]), { secretChiffre: null, active: false });
});

test('console : profil et lectures selon les droits', async () => {
  const p = await un<Json>(`select fn_console_profil($1) as v`, [membre]);
  assert.deepEqual(p.droits, ['finance.lire']);
  assert.equal(p.superAdmin, false);
  const pa = await un<Json>(`select fn_console_profil($1) as v`, [admin]);
  assert.ok(pa.droits.includes('prix.modifier'));

  for (const f of ['fn_admin_lire_grille', 'fn_admin_lister_equipe', 'fn_admin_lister_ia', 'fn_admin_lister_versions_cgu']) {
    await assert.rejects(db.query(`select ${f}($1)`, [membre]), /requis|super-administrateur/, f);
  }
  await assert.rejects(db.query(`select fn_admin_lister_avis($1, 10)`, [membre]), /super-administrateur/);
  await assert.rejects(db.query(`select fn_admin_lire_journal($1, 10)`, [membre]), /requis/);

  const grille = await un<Json>(`select fn_admin_lire_grille($1) as v`, [admin]);
  assert.ok(Array.isArray(grille.grille) && Array.isArray(grille.tranches));
  const equipe = await un<Json>(`select fn_admin_lister_equipe($1) as v`, [admin]);
  assert.equal(equipe.membres.length, 2);
  assert.equal(equipe.membres[0].superAdmin, true);
  assert.ok(!JSON.stringify(equipe).includes('secret'));
  const ia = await un<Json>(`select fn_admin_lister_ia($1) as v`, [admin]);
  assert.ok(ia.routes.length > 0 && ia.modeles.length > 0);
  const journal = await un<Json[]>(`select fn_admin_lire_journal($1, 50) as v`, [admin]);
  assert.ok(journal.some((l) => l.action === 'authentification_reinitialisee' && l.cible === 'Compta'));
  assert.deepEqual(await un(`select fn_admin_lister_avis($1, 10) as v`, [admin]), []);
});
