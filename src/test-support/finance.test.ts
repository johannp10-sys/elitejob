import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Flux financier : pas de paiement confirmé, pas de service ; services offerts par le
// super-administrateur ; transactions non modifiables ; rapprochement avec l'agrégateur.

let db: PGlite;
let fondateur: string;
let comptable: string;
let candidat: string;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  comptable = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'compta@example.test', 'Compta', '{finance.lire}'::text[]) as id`, [fondateur])).rows[0].id;
  candidat = await insererCandidat(db, 1);
  await db.query(`update candidats set consentement_non_remboursement = true where id = $1`, [candidat]);
  await db.query(`insert into agregateurs (code, nom, mode) values ('agg', 'Test', 'reel')`);
});
after(async () => { await db.close(); });

async function transaction(ref: string, statut: string, montant = 9900, produit = 'argent'): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into transactions (candidat_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
     values ($1, 'certification', $2, $3, 'agg', $4, 'CI', $5) returning id`,
    [candidat, montant, statut, ref, produit]);
  return r.rows[0].id;
}

async function releve(ref: string, statut: string, brut = 9900, frais = 300): Promise<void> {
  await db.query(
    `insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut, devise)
     values ('agg', $1, now(), $2, $3, $4, $5, 'XOF')`, [ref, brut, frais, brut - frais, statut]);
}

test('transaction : statut à quatre valeurs, jamais supprimée, champs financiers figés, statut définitif', async () => {
  await assert.rejects(() => transaction('R-bad', 'inconnu'), /transactions_statut_check|violates/);
  const id = await transaction('R-1', 'en_attente');
  await assert.rejects(() => db.query(`update transactions set montant_du = 1 where id = $1`, [id]), /ne sont pas modifiables/);
  await assert.rejects(() => db.query(`delete from transactions where id = $1`, [id]), /ne peut pas être supprimée/);
  await db.query(`update transactions set statut = 'reussi' where id = $1`, [id]);
  await assert.rejects(() => db.query(`update transactions set statut = 'echoue' where id = $1`, [id]), /définitif/);
  const ev = await db.query<{ statut: string }>(
    `select statut from transactions_evenements where transaction_id = $1 order by created_at`, [id]);
  assert.deepEqual(ev.rows.map((l) => l.statut), ['en_attente', 'reussi']);
});

test('service fourni seulement contre une transaction réussie, du bon produit et du bon client', async () => {
  const attente = await transaction('R-2', 'en_attente');
  const ok = await transaction('R-3', 'reussi');
  const fournir = (tx: string, produit: string) => db.query(
    `insert into fournitures_service (produit, candidat_id, transaction_id) values ($1, $2, $3)`, [produit, candidat, tx]);
  await assert.rejects(() => fournir(attente, 'argent'), /pas au statut reussi/);
  await assert.rejects(() => fournir(ok, 'or'), /concerne le produit argent/);
  await fournir(ok, 'argent');
  const autre = await insererCandidat(db, 2);
  await assert.rejects(() => db.query(
    `insert into fournitures_service (produit, candidat_id, transaction_id) values ('argent', $1, $2)`, [autre, ok]),
    /autre client/);
  await assert.rejects(() => db.query(`delete from fournitures_service`), /ni modifiée ni supprimée/);
});

test('service offert : super-administrateur seul, motif obligatoire, compté à part et journalisé', async () => {
  await assert.rejects(
    () => db.query(`select fn_admin_offrir_service($1, 'cv_personnalise', $2, null, 'geste commercial')`, [comptable, candidat]),
    /réservée au super-administrateur/);
  await assert.rejects(
    () => db.query(`select fn_admin_offrir_service($1, 'cv_personnalise', $2, null, '')`, [fondateur, candidat]), /motif est obligatoire/);
  await db.query(`select fn_admin_offrir_service($1, 'cv_personnalise', $2, null, 'geste commercial partenaire')`, [fondateur, candidat]);
  const offerts = await db.query<{ produit: string; nb: string }>(
    `select * from fn_admin_services_offerts($1, now() - interval '1 day', now() + interval '1 day')`, [comptable]);
  assert.deepEqual(offerts.rows.map((l) => [l.produit, Number(l.nb)]), [['cv_personnalise', 1]]);
  const j = await db.query(`select 1 from journal_admin where action = 'service_offert'`);
  assert.equal(j.rows.length, 1);
});

test('paiement réussi sans service fourni : détecté', async () => {
  await transaction('R-4', 'reussi', 1000, 'correction_cv');
  const r = await db.query<{ produit: string }>(`select produit from v_paiements_sans_service`);
  assert.ok(r.rows.some((l) => l.produit === 'correction_cv'));
});

test('rapprochement : absent de l\'agrégateur, absent de la plateforme, montant, statut ; traitement avec motif', async () => {
  await transaction('R-A', 'reussi', 9900);
  await releve('R-B', 'reussi');
  await transaction('R-C', 'reussi', 9900); await releve('R-C', 'reussi', 5000, 100);
  await transaction('R-D', 'reussi', 9900); await releve('R-D', 'echoue');
  await transaction('R-E', 'reussi', 9900); await releve('R-E', 'reussi');
  await transaction('R-F', 'en_attente', 9900);

  const e = await db.query<{ reference_paiement: string; type_ecart: string }>(
    `select reference_paiement, type_ecart from fn_admin_lister_ecarts($1)`, [comptable]);
  const types = Object.fromEntries(e.rows.map((l) => [l.reference_paiement, l.type_ecart]));
  assert.equal(types['R-A'], 'absent_agregateur');
  assert.equal(types['R-B'], 'absent_plateforme');
  assert.equal(types['R-C'], 'montant_different');
  assert.equal(types['R-D'], 'statut_different');
  assert.equal(types['R-E'], undefined);
  assert.equal(types['R-F'], undefined);

  await assert.rejects(
    () => db.query(`select fn_admin_traiter_ecart($1, 'agg', 'R-A', 'absent_agregateur', 'resolu', 'ok')`, [comptable]),
    /Droit finance.rapprocher requis/);
  await assert.rejects(
    () => db.query(`select fn_admin_traiter_ecart($1, 'agg', 'R-A', 'absent_agregateur', 'resolu', '')`, [fondateur]),
    /motif est obligatoire/);
  await db.query(`select fn_admin_traiter_ecart($1, 'agg', 'R-A', 'absent_agregateur', 'resolu', 'relevé du mois suivant reçu')`, [fondateur]);
  const apres = await db.query<{ etat: string }>(
    `select etat from fn_admin_lister_ecarts($1) where reference_paiement = 'R-A'`, [comptable]);
  assert.equal(apres.rows[0].etat, 'resolu');
});

test('contrôle d\'un versement : attendu = net des paiements réussis de la période', async () => {
  const v = await db.query<{ id: string }>(
    `insert into versements_agregateur (agregateur, reference_versement, date_versement, periode_debut, periode_fin, montant, devise)
     values ('agg', 'V-1', now(), now() - interval '1 day', now() + interval '1 day', 9000, 'XOF') returning id`);
  const c = await db.query<{ attendu: string; verse: string; ecart: string }>(
    `select * from fn_admin_controle_versement($1, $2)`, [comptable, v.rows[0].id]);
  // relevés réussis : R-B (net 9600), R-C (net 4900), R-E (net 9600) ; R-D est échoué
  assert.equal(Number(c.rows[0].attendu), 9600 + 4900 + 9600);
  assert.equal(Number(c.rows[0].verse), 9000);
  assert.equal(Number(c.rows[0].ecart), 9000 - (9600 + 4900 + 9600));
});

test('état des paiements : par service, pays, type d\'utilisateur et statut ; droit finance.lire requis', async () => {
  const etat = await db.query<{ produit: string; pays: string; type_utilisateur: string; statut: string }>(
    `select * from fn_admin_etat_paiements($1, now() - interval '1 day', now() + interval '1 day')`, [comptable]);
  const ligne = etat.rows.find((l) => l.produit === 'argent' && l.statut === 'reussi');
  assert.ok(ligne);
  assert.equal(ligne.pays, 'CI');
  assert.equal(ligne.type_utilisateur, 'candidat');
  const sansDroit = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'sans@example.test', 'Sans', '{}'::text[]) as id`, [fondateur])).rows[0].id;
  await assert.rejects(
    () => db.query(`select * from fn_admin_etat_paiements($1, now() - interval '1 day', now())`, [sansDroit]),
    /Droit finance.lire requis/);
});

test('liste des paiements d\'un pays sur une période : client, service, montant, date, statut ; consultation journalisée', async () => {
  await db.query(`update candidats set nom = 'Kone', prenoms = 'Awa' where id = $1`, [candidat]);
  const liste = await db.query<{ client_nom: string; produit: string; montant: string; statut: string; pays: string; type_utilisateur: string; date_paiement: Date }>(
    `select * from fn_admin_liste_paiements($1, now() - interval '1 day', now() + interval '1 day', array['CI'], null, 'reussi')`, [comptable]);
  assert.ok(liste.rows.length > 0);
  for (const l of liste.rows) {
    assert.equal(l.pays, 'CI');
    assert.equal(l.statut, 'reussi');
    assert.equal(l.client_nom, 'Awa Kone');
    assert.equal(l.type_utilisateur, 'candidat');
    assert.ok(l.date_paiement instanceof Date);
  }
  assert.ok(liste.rows.some((l) => l.produit === 'argent' && Number(l.montant) === 9900));

  const hors = await db.query(`select * from fn_admin_liste_paiements($1, now() - interval '1 day', now() + interval '1 day', array['SN'])`, [comptable]);
  assert.equal(hors.rows.length, 0);
  const passee = await db.query(`select * from fn_admin_liste_paiements($1, now() - interval '3 day', now() - interval '2 day', array['CI'])`, [comptable]);
  assert.equal(passee.rows.length, 0);

  const j = await db.query(`select detail from journal_admin where action = 'liste_paiements_consultee' and acteur_id = $1`, [comptable]);
  assert.ok(j.rows.length >= 3);
  const sansDroit = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'liste-sans@example.test', 'Sans', '{}'::text[]) as id`, [fondateur])).rows[0].id;
  await assert.rejects(
    () => db.query(`select * from fn_admin_liste_paiements($1, now() - interval '1 day', now(), array['CI'])`, [sansDroit]), /Droit finance.lire requis/);
});
