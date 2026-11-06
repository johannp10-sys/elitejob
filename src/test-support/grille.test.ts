import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';

// Migration 20260926010000_grille_tarifaire_prix.sql rejouée sur un vrai Postgres (PGlite) :
// les triggers de cohérence de la grille valident les montants confirmés.

let db: PGlite;
before(async () => { db = await creerBaseDeTest(); });
after(async () => { await db.close(); });

async function prix(produit: string, palier: string): Promise<number> {
  const r = await db.query<{ prix: string }>(
    'select prix from grille_tarifaire where produit = $1 and palier_pays = $2', [produit, palier]
  );
  return Number(r.rows[0].prix);
}

test('grille : montants confirmés par le fondateur (26/09/2026)', async () => {
  const attendus: Array<[string, string, number]> = [
    ['bronze', 'palier_1', 4900], ['argent', 'palier_1', 9900], ['or', 'palier_1', 16900], ['diamant', 'palier_1', 19900],
    ['bronze', 'palier_2', 2900], ['argent', 'palier_2', 5900], ['or', 'palier_2', 10900], ['diamant', 'palier_2', 13900],
    ['certif_entreprise', 'palier_1', 24900], ['certif_entreprise', 'palier_2', 15900],
    ['correction_cv', 'palier_1', 1000], ['correction_cv', 'palier_2', 1000],
  ];
  for (const [produit, palier, montant] of attendus) {
    assert.equal(await prix(produit, palier), montant, `${produit} ${palier}`);
  }
  const n = await db.query<{ n: string }>('select count(*) as n from grille_tarifaire');
  assert.ok(Number(n.rows[0].n) >= attendus.length);
});

test('grille : les triggers de cohérence refusent toujours une valeur incohérente', async () => {
  await assert.rejects(() => db.query(`update grille_tarifaire set prix = 25000 where produit = 'diamant' and palier_pays = 'palier_1'`), /Incohérence grille/);
  await assert.rejects(() => db.query(`update grille_tarifaire set prix = 2000 where produit = 'correction_cv' and palier_pays = 'palier_2'`), /Incohérence grille/);
});

test('grille v2 : services, conseils RH gratuits et 5 packs recruteurs (26/09/2026)', async () => {
  for (const palier of ['palier_1', 'palier_2']) {
    assert.equal(await prix('cv_personnalise', palier), 4900);
    assert.equal(await prix('lettre_motivation', palier), 3900);
    assert.equal(await prix('mail_recruteur', palier), 2900);
    assert.equal(await prix('pack_complet', palier), 9900);
    assert.equal(await prix('simulation_entretien', palier), 14900);
    assert.equal(await prix('conseils_rh', palier), 0);
    assert.equal(await prix('diagnostic_cv', palier), 0);
    assert.equal(await prix('revelation_profil', palier), 5000);
  }
  const abos: Array<[string, number, number, number | null]> = [
    ['abonnement_bronze', 199000, 119000, 50], ['abonnement_argent', 299000, 179000, 100],
    ['abonnement_or', 349000, 209000, 150], ['abonnement_diamant', 449000, 269000, 250],
    ['abonnement_platinium', 1900000, 1900000, null],
  ];
  for (const [produit, p1, p2, quota] of abos) {
    assert.equal(await prix(produit, 'palier_1'), p1, produit);
    assert.equal(await prix(produit, 'palier_2'), p2, produit);
    const r = await db.query<{ quota_cv_30j: number | null; quota_illimite: boolean }>(
      'select quota_cv_30j, quota_illimite from grille_tarifaire where produit = $1 and palier_pays = $2', [produit, 'palier_1']);
    assert.equal(r.rows[0].quota_cv_30j, quota);
    assert.equal(r.rows[0].quota_illimite, quota === null);
  }
  const anciens = await db.query(`select 1 from grille_tarifaire where produit in ('abonnement_bas', 'abonnement_haut')`);
  assert.equal(anciens.rows.length, 0);
});

test('grille v2 : les règles de cohérence refusent les valeurs incohérentes', async () => {
  const refus = (sql: string) => assert.rejects(() => db.query(sql), /Incohérence grille|violates check/);
  await refus(`update grille_tarifaire set prix = 12000 where produit = 'pack_complet' and palier_pays = 'palier_1'`);
  await refus(`update grille_tarifaire set prix = 500 where produit = 'conseils_rh' and palier_pays = 'palier_1'`);
  await refus(`update grille_tarifaire set prix = 400000 where produit = 'abonnement_bronze' and palier_pays = 'palier_1'`);
  await refus(`update grille_tarifaire set quota_cv_30j = 300 where produit = 'abonnement_bronze' and palier_pays = 'palier_1'`);
  await refus(`update grille_tarifaire set prix = 6000 where produit = 'revelation_profil' and palier_pays = 'palier_2'`);
  await refus(`update grille_tarifaire set quota_illimite = false where produit = 'abonnement_platinium' and palier_pays = 'palier_1'`);
});
