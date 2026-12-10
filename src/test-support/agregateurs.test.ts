import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';

// Lot 2 Finance, phase 2 : agrégateurs et barème de frais (migration 20261107020000_agregateurs.sql).

let db: PGlite;
let fondateur: string;
let gestionnaire: string;
let sansDroit: string;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  gestionnaire = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'agg@example.test', 'Agg', '{agregateurs.gerer,agregateurs.lire,frais.gerer,pays.gerer}'::text[]) as id`,
    [fondateur])).rows[0].id;
  sansDroit = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'sans@example.test', 'Sans', '{}'::text[]) as id`, [fondateur])).rows[0].id;
});
after(async () => { await db.close(); });

const q = (sql: string, params: unknown[] = []) => db.query(sql, params);

const actifPour = async (pays: string): Promise<string | null> =>
  (await db.query<{ a: string | null }>(`select fn_agregateur_actif_pour_pays($1) as a`, [pays])).rows[0].a;

const bareme = async (agregateur: string, moyen: string | null, devise: string, date: string) =>
  (await db.query<{ taux_pct: string; montant_fixe: string }>(
    `select taux_pct, montant_fixe from fn_bareme_frais($1, $2, $3, $4::timestamptz)`, [agregateur, moyen, devise, date])).rows;

test('l\'agrégateur de démonstration existe, inactif ; le barème démarre vide', async () => {
  const a = await db.query<{ code: string; mode: string; actif: boolean }>(`select code, mode, actif from agregateurs`);
  assert.deepEqual(a.rows.map((l) => [l.code, l.mode, l.actif]), [['demo', 'demo', false]]);
  const b = await db.query<{ n: string }>(`select count(*) as n from baremes_frais`);
  assert.equal(Number(b.rows[0].n), 0);
  assert.equal(await actifPour('CI'), null);
});

test('droits : agregateurs.gerer requis ; la démonstration est réservée au super-administrateur', async () => {
  await assert.rejects(() => q(`select fn_admin_ajouter_agregateur($1, 'agregateur_reel', 'Agrégateur réel', 'reel')`, [sansDroit]), /Droit agregateurs.gerer requis/);
  await assert.rejects(() => q(`select * from fn_admin_lister_agregateurs($1)`, [sansDroit]), /Droit agregateurs.lire requis/);
  await q(`select fn_admin_ajouter_agregateur($1, 'agregateur_reel', 'Agrégateur réel', 'reel')`, [gestionnaire]);
  await assert.rejects(() => q(`select fn_admin_ajouter_agregateur($1, 'demo2', 'Démo 2', 'demo')`, [gestionnaire]), /réservée au super-administrateur/);
  await assert.rejects(() => q(`select fn_admin_changer_actif_agregateur($1, 'demo', true)`, [gestionnaire]), /réservée au super-administrateur/);
  await q(`select fn_admin_changer_actif_agregateur($1, 'demo', true)`, [fondateur]);
  await q(`select fn_admin_changer_actif_agregateur($1, 'demo', false)`, [gestionnaire]);
  await assert.rejects(() => q(`select fn_admin_ajouter_agregateur($1, 'Mauvais Code', 'X', 'reel')`, [gestionnaire]), /agregateurs_code_check|violates/);
});

test('un agrégateur ne se supprime pas ; son code et son mode ne changent pas', async () => {
  await assert.rejects(() => q(`delete from agregateurs where code = 'agregateur_reel'`), /ne peut pas être supprimé/);
  await assert.rejects(() => q(`update agregateurs set mode = 'demo' where code = 'agregateur_reel'`), /ne sont pas modifiables/);
  await assert.rejects(() => q(`update agregateurs set code = 'autre' where code = 'agregateur_reel'`), /ne sont pas modifiables/);
});

test('association aux pays : agrégateur actif choisi par priorité, désactivation respectée', async () => {
  await q(`select fn_admin_ajouter_agregateur($1, 'cinetpay', 'CinetPay', 'reel')`, [gestionnaire]);
  await assert.rejects(() => q(`select fn_admin_associer_agregateur_pays($1, 'inconnu', 'CI', 1, true)`, [gestionnaire]), /Agrégateur inconnu/);
  await assert.rejects(() => q(`select fn_admin_associer_agregateur_pays($1, 'agregateur_reel', 'ZZ', 1, true)`, [gestionnaire]), /Pays inconnu/);
  await q(`select fn_admin_associer_agregateur_pays($1, 'agregateur_reel', 'BF', 1, true)`, [gestionnaire]);
  await q(`select fn_admin_associer_agregateur_pays($1, 'cinetpay', 'BF', 2, true)`, [gestionnaire]);
  assert.equal(await actifPour('BF'), null);                              // aucun agrégateur actif encore
  await q(`select fn_admin_changer_actif_agregateur($1, 'cinetpay', true)`, [gestionnaire]);
  assert.equal(await actifPour('BF'), 'cinetpay');                        // seul actif
  await q(`select fn_admin_changer_actif_agregateur($1, 'agregateur_reel', true)`, [gestionnaire]);
  assert.equal(await actifPour('BF'), 'agregateur_reel');                         // priorité 1 avant 2
  await q(`select fn_admin_associer_agregateur_pays($1, 'agregateur_reel', 'BF', 1, false)`, [gestionnaire]);
  assert.equal(await actifPour('BF'), 'cinetpay');                        // association désactivée
  await q(`select fn_admin_changer_actif_agregateur($1, 'cinetpay', false)`, [gestionnaire]);
  assert.equal(await actifPour('BF'), null);
  await q(`select fn_admin_associer_agregateur_pays($1, 'agregateur_reel', 'BF', 1, true)`, [gestionnaire]);
  assert.equal(await actifPour('BF'), 'agregateur_reel');
});

test('un pays ne s\'ouvre pas sans agrégateur actif qui le couvre', async () => {
  await q(`select fn_admin_ajouter_pays($1, 'GH', 'Ghana', 'XOF', 'palier_1', '+233')`, [gestionnaire]);
  await assert.rejects(
    () => q(`select fn_admin_changer_etat_pays($1, 'GH', 'ouvert')`, [gestionnaire]),
    /aucun agrégateur actif ne couvre ce pays/);
  await q(`select fn_admin_associer_agregateur_pays($1, 'agregateur_reel', 'GH', 1, true)`, [gestionnaire]);
  await q(`select fn_admin_changer_actif_agregateur($1, 'agregateur_reel', true)`, [gestionnaire]);
  await q(`select fn_admin_changer_etat_pays($1, 'GH', 'ouvert')`, [gestionnaire]);
  const e = await db.query<{ etat: string }>(`select etat from pays where code = 'GH'`);
  assert.equal(e.rows[0].etat, 'ouvert');
});

test('barème de frais : droit frais.gerer, versionné par date, jamais modifié', async () => {
  await assert.rejects(
    () => q(`select fn_admin_definir_bareme_frais($1, 'agregateur_reel', '*', 'XOF', 3, 0, now())`, [sansDroit]), /Droit frais.gerer requis/);
  await assert.rejects(
    () => q(`select fn_admin_definir_bareme_frais($1, 'inconnu', '*', 'XOF', 3, 0, now())`, [gestionnaire]), /Agrégateur inconnu/);
  await assert.rejects(
    () => q(`select fn_admin_definir_bareme_frais($1, 'agregateur_reel', '*', 'XOF', 120, 0, now())`, [gestionnaire]), /taux_pct|violates/);
  assert.deepEqual(await bareme('agregateur_reel', 'wave', 'XOF', '2026-12-01T00:00:00Z'), []);   // vide : rien d'inventé

  await q(`select fn_admin_definir_bareme_frais($1, 'agregateur_reel', '*', 'XOF', 3, 0, '2026-11-01T00:00:00Z')`, [gestionnaire]);
  await q(`select fn_admin_definir_bareme_frais($1, 'agregateur_reel', 'WAVE ', 'XOF', 2, 25, '2026-11-01T00:00:00Z')`, [gestionnaire]);
  await q(`select fn_admin_definir_bareme_frais($1, 'agregateur_reel', '*', 'XOF', 4, 0, '2027-01-01T00:00:00Z')`, [gestionnaire]);

  const taux = async (moyen: string | null, date: string) => {
    const r = await bareme('agregateur_reel', moyen, 'XOF', date);
    return r.length ? [Number(r[0].taux_pct), Number(r[0].montant_fixe)] : null;
  };
  assert.deepEqual(await taux('wave', '2026-12-01T00:00:00Z'), [2, 25]);          // moyen exact avant le générique
  assert.deepEqual(await taux('orange_money', '2026-12-01T00:00:00Z'), [3, 0]);   // générique
  assert.deepEqual(await taux('orange_money', '2027-02-01T00:00:00Z'), [4, 0]);   // nouvelle version datée
  assert.deepEqual(await taux('orange_money', '2026-10-01T00:00:00Z'), null);     // avant la première version
  assert.deepEqual(await bareme('agregateur_reel', 'wave', 'NGN', '2026-12-01T00:00:00Z'), []); // autre devise

  await assert.rejects(() => q(`update baremes_frais set taux_pct = 0`), /ajout seul/);
  await assert.rejects(() => q(`delete from baremes_frais`), /ajout seul/);
  await assert.rejects(() => q(`truncate baremes_frais`), /ajout seul|foreign key/);
});

test('lister : agrégateurs actifs, pays couverts, nombre de lignes de barème ; tout est journalisé', async () => {
  const l = await db.query<{ code: string; actif: boolean; pays: string[]; baremes: string }>(
    `select code, actif, pays, baremes from fn_admin_lister_agregateurs($1) where code = 'agregateur_reel'`, [gestionnaire]);
  assert.equal(l.rows[0].actif, true);
  assert.deepEqual(l.rows[0].pays, ['BF', 'GH']);
  assert.equal(Number(l.rows[0].baremes), 3);
  const j = await db.query<{ action: string }>(`select distinct action from journal_admin where action like 'agregateur%' or action like 'bareme%'`);
  const actions = j.rows.map((r) => r.action);
  for (const a of ['agregateur_ajoute', 'agregateur_active', 'agregateur_desactive', 'agregateur_pays_defini', 'bareme_frais_defini']) {
    assert.ok(actions.includes(a), a);
  }
});
