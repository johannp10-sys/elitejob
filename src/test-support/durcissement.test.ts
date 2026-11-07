import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Corrections de la relecture SQL (migration 20260926050000_durcissement.sql).

let db: PGlite;
let fondateur: string;
let candidat: string;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  candidat = await insererCandidat(db, 1);
  await db.query(`update candidats set consentement_non_remboursement = true where id = $1`, [candidat]);
  await db.query(`insert into agregateurs (code, nom, mode) values ('agg', 'Test', 'reel'), ('cinetpay', 'CinetPay', 'reel'), ('wave', 'Wave', 'reel')`);
});
after(async () => { await db.close(); });

async function transaction(ref: string | null, statut: string, agregateur: string | null = 'agg', pays = 'CI'): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into transactions (candidat_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
     values ($1, 'certification', 9900, $2, $3, $4, $5, 'argent') returning id`,
    [candidat, statut, agregateur, ref, pays]);
  return r.rows[0].id;
}

test('vues financières : droits de l\'appelant (security_invoker)', async () => {
  const r = await db.query<{ relname: string; reloptions: string[] | null }>(
    `select relname, reloptions from pg_class where relname in
       ('v_ecarts_rapprochement', 'v_paiements_sans_service', 'v_services_sans_paiement_valide')`);
  assert.equal(r.rows.length, 3);
  for (const v of r.rows) {
    assert.ok(v.reloptions?.includes('security_invoker=true'), v.relname);
  }
});

test('pays : plus de liste codée en dur ; un pays se déclare dans la table (clé étrangère)', async () => {
  await assert.rejects(() => transaction('P-0', 'reussi', 'agg', 'NG'), /Pays inconnu pour la transaction|fk_transactions_pays/);
  await db.query(`select fn_admin_ajouter_pays($1, 'NG', 'Nigeria', 'NGN', null, '+234')`, [fondateur]);
  await db.query(`select fn_admin_ajouter_pays($1, 'CM', 'Cameroun', 'XAF', null, '+237')`, [fondateur]);
  await transaction('P-1', 'reussi', 'agg', 'NG');
  await transaction('P-2', 'reussi', 'agg', 'CM');
  await assert.rejects(() => transaction('P-3', 'reussi', 'agg', 'ci'), /Pays inconnu pour la transaction|fk_transactions_pays/);
  await assert.rejects(() => transaction('P-4', 'reussi', 'agg', 'NGA'), /Pays inconnu pour la transaction|fk_transactions_pays/);
});

test('un paiement réussi exige une référence et un agrégateur ; agrégateur en minuscules', async () => {
  await assert.rejects(() => transaction(null, 'reussi', 'agg'), /chk_transactions_reussi_prouve/);
  await assert.rejects(() => transaction('R-1', 'reussi', null), /chk_transactions_reference_agregateur/);
  await assert.rejects(() => transaction('R-2', 'reussi', 'CinetPay'), /chk_transactions_agregateur_minuscules/);
});

test('transaction en attente : l\'agrégateur et la référence se posent une fois, puis sont figés', async () => {
  const id = await transaction(null, 'en_attente', null);
  await db.query(`update transactions set agregateur = 'cinetpay', reference_paiement = 'CP-1' where id = $1`, [id]);
  await db.query(`update transactions set statut = 'reussi' where id = $1`, [id]);
  await assert.rejects(() => db.query(`update transactions set reference_paiement = 'AUTRE' where id = $1`, [id]), /ne sont pas modifiables/);
  await assert.rejects(() => db.query(`update transactions set agregateur = 'autre' where id = $1`, [id]), /ne sont pas modifiables/);
  await assert.rejects(() => db.query(`update transactions set created_at = now() - interval '9 day' where id = $1`, [id]), /ne sont pas modifiables/);
  await assert.rejects(() => db.query(`truncate transactions`), /ajout seul|foreign key/);
});

test('source de l\'événement de statut : réglage de session, plateforme par défaut', async () => {
  const id = await transaction(null, 'en_attente', null);
  await db.exec(`begin; set local app.source = 'agregateur';
    update transactions set agregateur = 'wave', reference_paiement = 'W-1', statut = 'reussi' where id = '${id}'; commit;`);
  const e = await db.query<{ statut: string; source: string }>(
    `select statut, source from transactions_evenements where transaction_id = $1`, [id]);
  assert.deepEqual(e.rows.map((l) => [l.statut, l.source]).sort(), [['en_attente', 'plateforme'], ['reussi', 'agregateur']]);
});

test('une transaction ne finance qu\'une seule fourniture', async () => {
  const id = await transaction('F-1', 'reussi');
  const fournir = () => db.query(
    `insert into fournitures_service (produit, candidat_id, transaction_id) values ('argent', $1, $2)`, [candidat, id]);
  await fournir();
  await assert.rejects(fournir, /uq_fourniture_par_transaction|duplicate/);
});

test('journaux et historiques en ajout seul ; vidage interdit', async () => {
  await db.query(`select fn_admin_modifier_prix($1, 'mail_recruteur', 'palier_1', 3000)`, [fondateur]);
  for (const table of ['journal_admin', 'historique_prix', 'transactions_evenements']) {
    await assert.rejects(() => db.query(`update ${table} set id = id`), /ajout seul/, table);
    await assert.rejects(() => db.query(`delete from ${table}`), /ajout seul/, table);
    await assert.rejects(() => db.query(`truncate ${table}`), /ajout seul/, table);
  }
  await db.query(
    `insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut, devise)
     values ('agg', 'X-1', now(), 100, 0, 100, 'reussi', 'XOF')`);
  await assert.rejects(() => db.query(`update releves_agregateur set montant_net = 1`), /ajout seul/);
  await assert.rejects(() => db.query(`delete from releves_agregateur`), /ajout seul/);
});

test('super-administrateur : ni supprimé, ni rétrogradé, ni désactivé, même en requête directe', async () => {
  await assert.rejects(() => db.query(`delete from utilisateurs_plateforme where id = $1`, [fondateur]), /ne peut pas être supprimé/);
  await assert.rejects(() => db.query(`update utilisateurs_plateforme set super_admin = false where id = $1`, [fondateur]), /ni rétrogradé ni désactivé/);
  await assert.rejects(() => db.query(`update utilisateurs_plateforme set actif = false where id = $1`, [fondateur]), /chk_super_admin_actif|ni rétrogradé/);
  await assert.rejects(() => db.query(`truncate utilisateurs_plateforme`), /ajout seul|foreign key/);
  await assert.rejects(
    () => db.query(`insert into utilisateurs_plateforme (email, nom) values ('Maj@Example.test ', 'X')`), /chk_utilisateurs_email_normalise/);
});

test('grille : produit et palier figés ; options réservées aux abonnements ; quotas tracés', async () => {
  await assert.rejects(
    () => db.query(`update grille_tarifaire set produit = 'or' where produit = 'argent' and palier_pays = 'palier_1'`), /ne sont pas modifiables/);
  await assert.rejects(
    () => db.query(`update grille_tarifaire set acces_api = true where produit = 'bronze' and palier_pays = 'palier_1'`), /chk_grille_options_abonnement/);
  await db.exec(`begin; set local app.admin_id = 'admin-q';
    update grille_tarifaire set quota_cv_30j = 60 where produit = 'abonnement_bronze' and palier_pays = 'palier_1'; commit;`);
  const h = await db.query<{ champ: string; ancien_prix: string; nouveau_prix: string; modifie_par: string }>(
    `select champ, ancien_prix, nouveau_prix, modifie_par from historique_prix where champ = 'quota_cv_30j'`);
  assert.equal(h.rows.length, 1);
  assert.deepEqual([Number(h.rows[0].ancien_prix), Number(h.rows[0].nouveau_prix), h.rows[0].modifie_par], [50, 60, 'admin-q']);
});

test('administration : écart inconnu, produit inconnu et versement inconnu refusés', async () => {
  const compta = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'compta2@example.test', 'Compta', '{finance.lire,finance.rapprocher,finance.lire}'::text[]) as id`,
    [fondateur])).rows[0].id;
  await assert.rejects(
    () => db.query(`select fn_admin_traiter_ecart($1, 'agg', 'INCONNU', 'absent_agregateur', 'resolu', 'motif valable')`, [compta]), /Écart inconnu/);
  await assert.rejects(
    () => db.query(`select fn_admin_offrir_service($1, 'produit_inexistant', $2, null, 'geste commercial')`, [fondateur, candidat]),
    /absent de la grille/);
  await assert.rejects(
    () => db.query(`select * from fn_admin_controle_versement($1, gen_random_uuid())`, [compta]), /Versement inconnu/);
});

test('index de performance présents', async () => {
  const r = await db.query<{ indexname: string }>(
    `select indexname from pg_indexes where indexname in
       ('idx_transactions_evenements_tx', 'idx_transactions_pays_date', 'idx_transactions_statut_date',
        'idx_releves_date_reussi', 'idx_fournitures_candidat', 'idx_journal_admin_acteur')`);
  assert.equal(r.rows.length, 6);
});

test('fonctions fn_* : search_path fixé', async () => {
  const r = await db.query<{ n: string }>(
    `select count(*) as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      where s.nspname = 'public' and p.proname like 'fn\\_%' and p.prokind = 'f'
        and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))`);
  assert.equal(Number(r.rows[0].n), 0);
});
