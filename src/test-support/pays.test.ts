import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Lot 2 Finance, phase 1 : pays gérés par l'administrateur (migration 20261107010000_pays.sql).

let db: PGlite;
let fondateur: string;
let sansDroit: string;
let gestionnaire: string;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  sansDroit = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'sans@example.test', 'Sans', '{}'::text[]) as id`, [fondateur])).rows[0].id;
  gestionnaire = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'pays@example.test', 'Pays', '{pays.gerer,pays.lire}'::text[]) as id`, [fondateur])).rows[0].id;
  // Un agrégateur actif (réel, de test) couvre les pays utilisés : sans lui, un pays ne s'ouvre pas.
  await db.query(`select fn_admin_ajouter_agregateur($1, 'agg_test', 'Agrégateur de test', 'reel')`, [fondateur]);
  await db.query(`select fn_admin_changer_actif_agregateur($1, 'agg_test', true)`, [fondateur]);
  await db.query(`select fn_admin_associer_agregateur_pays($1, 'agg_test', 'CI', 1, true)`, [fondateur]);
});
after(async () => { await db.close(); });

const ajouter = async (acteur: string, code: string, nom: string, devise: string, palier: string | null, indicatif: string | null) => {
  await db.query(`select fn_admin_ajouter_pays($1, $2, $3, $4, $5, $6)`, [acteur, code, nom, devise, palier, indicatif]);
  // Le nouveau pays est couvert par l'agrégateur de test (c'est une autre exigence que le prix).
  await db.query(`select fn_admin_associer_agregateur_pays($1, 'agg_test', $2, 1, true)`, [fondateur, code.toUpperCase()]);
};

const etat = (acteur: string, code: string, e: string) =>
  db.query(`select fn_admin_changer_etat_pays($1, $2, $3)`, [acteur, code, e]);

test('les 5 pays existants sont repris, ouverts, en XOF, avec leur palier', async () => {
  const r = await db.query<{ code: string; devise: string; palier_pays: string; etat: string }>(
    `select code, devise, palier_pays, etat from pays order by code`);
  assert.deepEqual(r.rows.map((l) => [l.code, l.devise, l.palier_pays, l.etat]), [
    ['BF', 'XOF', 'palier_2', 'ouvert'], ['CI', 'XOF', 'palier_1', 'ouvert'], ['ML', 'XOF', 'palier_2', 'ouvert'],
    ['NE', 'XOF', 'palier_2', 'ouvert'], ['SN', 'XOF', 'palier_1', 'ouvert'],
  ]);
  const g = await db.query<{ n: string }>(`select count(*) as n from grille_tarifaire where devise <> 'XOF'`);
  assert.equal(Number(g.rows[0].n), 0);
});

test('fn_palier_pays lit la table : plus de liste codée en dur', async () => {
  const palier = async (c: string) =>
    (await db.query<{ p: string | null }>(`select fn_palier_pays($1) as p`, [c])).rows[0].p;
  assert.equal(await palier('CI'), 'palier_1');
  assert.equal(await palier('BF'), 'palier_2');
  assert.equal(await palier('ZZ'), null);
  await ajouter(fondateur, 'TG', 'Togo', 'XOF', 'palier_2', '+228');
  assert.equal(await palier('TG'), 'palier_2');
});

test('clés étrangères : candidats, entreprises, profils refusent un pays inconnu', async () => {
  const candidat = await insererCandidat(db, 1);
  await assert.rejects(() => db.query(`update candidats set pays_residence_declare = 'ZZ' where id = $1`, [candidat]), /fk_candidats_pays_residence/);
  await db.query(`update candidats set pays_residence_declare = 'CI' where id = $1`, [candidat]);
  await assert.rejects(() => db.query(`insert into entreprises (nom, tariff_country) values ('X', 'ZZ')`), /fk_entreprises_tariff_country/);
  await assert.rejects(() => db.query(`insert into profils_candidats (candidat_id, pays_cibles) values ($1, '{CI,ZZ}')`, [candidat]), /pays inconnu/);
  await db.query(`insert into profils_candidats (candidat_id, pays_cibles) values ($1, '{CI,TG}')`, [candidat]);
  await assert.rejects(() => db.query(`update profils_candidats set pays_cibles = '{ZZ}' where candidat_id = $1`, [candidat]), /pays inconnu/);
});

test('administration : droit pays.gerer requis ; actions journalisées ; un pays ne se supprime pas', async () => {
  await assert.rejects(() => ajouter(sansDroit, 'GH', 'Ghana', 'GHS', null, '+233'), /Droit pays.gerer requis/);
  await assert.rejects(() => etat(sansDroit, 'TG', 'ferme'), /Droit pays.gerer requis/);
  await assert.rejects(() => db.query(`select * from fn_admin_lister_pays($1)`, [sansDroit]), /Droit pays.lire requis/);
  await ajouter(gestionnaire, 'NG', 'Nigeria', 'ngn', null, '+234');
  const ng = await db.query<{ devise: string; etat: string }>(`select devise, etat from pays where code = 'NG'`);
  assert.deepEqual([ng.rows[0].devise, ng.rows[0].etat], ['NGN', 'en_preparation']);
  await assert.rejects(() => ajouter(gestionnaire, 'NGA', 'Trop long', 'NGN', null, '+234'), /pays_code_check|violates/);
  await assert.rejects(() => db.query(`delete from pays where code = 'NG'`), /ne peut pas être supprimé/);
  await assert.rejects(() => db.query(`update pays set code = 'XX' where code = 'NG'`), /n'est pas modifiable/);
  await assert.rejects(() => db.query(`truncate pays`), /ajout seul|foreign key/);
  const j = await db.query<{ action: string }>(`select action from journal_admin where action like 'pays_%'`);
  assert.ok(j.rows.some((l) => l.action === 'pays_ajoute'));
});

test('ouverture contrôlée : un pays sans palier ou sans grille dans sa devise ne s\'ouvre pas', async () => {
  await assert.rejects(() => etat(gestionnaire, 'NG', 'ouvert'), /n'est pas prêt : aucun palier de prix défini/);
  await db.query(`select fn_admin_modifier_pays($1, 'NG', 'Nigeria', 'NGN', 'palier_1', '+234')`, [gestionnaire]);
  await assert.rejects(() => etat(gestionnaire, 'NG', 'ouvert'), /aucune grille de prix en NGN pour le palier palier_1/);
  const l = await db.query<{ code: string; problemes: string[] }>(
    `select code, problemes from fn_admin_lister_pays($1) where code in ('NG', 'CI')`, [gestionnaire]);
  const parCode = Object.fromEntries(l.rows.map((r) => [r.code, r.problemes]));
  assert.equal(parCode['CI'].length, 0);
  assert.equal(parCode['NG'].length, 1);
});

test('cycle de vie : ouvrir un pays prêt, le fermer, le rouvrir ; jamais de retour en préparation', async () => {
  await etat(gestionnaire, 'TG', 'ouvert');
  const t = await db.query<{ etat: string; ouvert_le: Date | null }>(`select etat, ouvert_le from pays where code = 'TG'`);
  assert.equal(t.rows[0].etat, 'ouvert');
  assert.ok(t.rows[0].ouvert_le);
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_pays($1, 'TG', 'Togo', 'XOF', 'palier_1', '+228')`, [gestionnaire]),
    /ne se modifie pas tant que le pays est ouvert/);
  await etat(gestionnaire, 'TG', 'ferme');
  await assert.rejects(() => etat(gestionnaire, 'TG', 'en_preparation'), /ne revient pas en préparation/);
  await etat(gestionnaire, 'TG', 'ouvert');
  await assert.rejects(() => etat(gestionnaire, 'TG', 'inconnu'), /État inconnu/);
});

test('la devise d\'un pays ne change plus dès qu\'une transaction existe', async () => {
  const candidat = await insererCandidat(db, 2);
  await db.query(`update candidats set consentement_non_remboursement = true where id = $1`, [candidat]);
  await db.query(
    `insert into transactions (candidat_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
     values ($1, 'certification', 4900, 'reussi', 'agg_test', 'PAYS-1', 'TG', 'bronze')`, [candidat]);
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_pays($1, 'TG', 'Togo', 'GHS', 'palier_2', '+228')`, [fondateur]),
    /La devise de TG ne peut plus changer/);
  await db.query(`select fn_admin_modifier_pays($1, 'TG', 'République togolaise', 'XOF', 'palier_2', '+228')`, [fondateur]);
});
