import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';

// Règles du fondateur du 21/12/2026 (DT-059) : l'IFU vérifié suffit (plus de RCCM) ; une ONG
// ou une association fournit agrément et statuts ; le responsable du compte fait vérifier sa
// pièce d'identité, son numéro WhatsApp et son email avant toute demande de certification.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
let version: string;
const E1 = 'a'.repeat(64);
const E2 = 'b'.repeat(64);

async function un<T = Json>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

before(async () => {
  db = await creerBaseDeTest();
  const admin = await un<string>(`select fn_creer_super_admin('f@t.local', 'F') as v`);
  version = await un(`select fn_admin_publier_version_cgu($1, 'recruteur', null, '1.0', $2, true, null::timestamptz) as v`, [admin, 'a'.repeat(64)]);
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Test', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) select 'agg', code from pays where etat = 'ouvert'`);
});
after(async () => { await db.close(); });

async function recruteur(email: string): Promise<{ recruteurId: string; entrepriseId: string }> {
  return un(`select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, 'test') as v`, [
    JSON.stringify({ nom: 'Bâtir SA', pays: 'SN' }), JSON.stringify({ email, nom: 'Diop', prenoms: 'Awa' }), version,
  ]);
}

async function payerCertification(entreprise: string): Promise<void> {
  const commande = await un<string>(`select fn_creer_commande(null, $1, '[{"produit":"certif_entreprise"}]'::jsonb, 'wave') as v`, [entreprise]);
  const c = (await db.query<{ reference_paiement: string; montant_total: string }>(
    'select reference_paiement, montant_total from commandes where id = $1', [commande])).rows[0];
  assert.equal(await un(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, 'XOF', 'wave') as v`,
    [c.reference_paiement, Number(c.montant_total)]), 'reussi');
}

const verifs = (id: string) => un<Json>(
  `select jsonb_build_object('email', email_verifie, 'tel', telephone_verifie, 'identite', identite_verifiee) as v
     from comptes_recruteurs where id = $1`, [id]);

async function verifierEmail(email: string): Promise<void> {
  await db.query(`select fn_demander_code_connexion('recruteur', $1, $2, 10)`, [email, E1]);
  assert.ok(await un(`select fn_verifier_code_connexion('recruteur', $1, $2) as v`, [email, E1]));
}

async function verifierTelephone(id: string): Promise<void> {
  await db.query(`update comptes_recruteurs set telephone = '+221770000001' where id = $1`, [id]);
  assert.equal(await un(`select fn_demander_code_telephone_recruteur($1, $2, 120) as v`, [id, E2]), '+221770000001');
  assert.equal(await un(`select fn_confirmer_code_telephone_recruteur($1, $2) as v`, [id, E2]), true);
}

/** Lecture de pièce conforme pour la version en cours (point 36, DT-064). */
async function verifierIdentite(id: string): Promise<void> {
  const v = await un<number>(`select fn_commencer_identite_recruteur($1, nom, prenoms) as v from comptes_recruteurs where id = $1`, [id]);
  assert.equal(await un(`select fn_enregistrer_identite_recruteur($1, true, $2) as v`, [id, v]), true);
}

async function responsableVerifie(email: string): Promise<{ recruteurId: string; entrepriseId: string }> {
  const r = await recruteur(email);
  await verifierEmail(email);
  await verifierTelephone(r.recruteurId);
  await verifierIdentite(r.recruteurId);
  return r;
}

test('Email du responsable confirmé par le code de connexion', async () => {
  const r = await recruteur('email@batir.sn');
  assert.equal((await verifs(r.recruteurId)).email, false);
  await verifierEmail('email@batir.sn');
  assert.equal((await verifs(r.recruteurId)).email, true);
});

test('Téléphone : code lié au numéro, 5 essais, une demande par minute, refus sans numéro', async () => {
  const r = await recruteur('tel@batir.sn');
  await assert.rejects(() => db.query(`select fn_demander_code_telephone_recruteur($1, $2, 120)`, [r.recruteurId, E2]),
    /Ajoutez d'abord votre numéro/);
  await db.query(`update comptes_recruteurs set telephone = '+221770000002' where id = $1`, [r.recruteurId]);
  await db.query(`select fn_demander_code_telephone_recruteur($1, $2, 120)`, [r.recruteurId, E2]);
  await assert.rejects(() => db.query(`select fn_demander_code_telephone_recruteur($1, $2, 120)`, [r.recruteurId, E2]),
    /attendez une minute/);
  for (let i = 0; i < 5; i += 1) {
    assert.equal(await un(`select fn_confirmer_code_telephone_recruteur($1, $2) as v`, [r.recruteurId, E1]), false);
  }
  assert.equal(await un(`select fn_confirmer_code_telephone_recruteur($1, $2) as v`, [r.recruteurId, E2]), false,
    'code inutilisable après 5 essais faux');
  assert.equal((await verifs(r.recruteurId)).tel, false);
});

test('Un numéro changé entre la demande et la saisie du code n’est pas confirmé', async () => {
  const r = await recruteur('change@batir.sn');
  await db.query(`update comptes_recruteurs set telephone = '+221770000003' where id = $1`, [r.recruteurId]);
  await db.query(`select fn_demander_code_telephone_recruteur($1, $2, 120)`, [r.recruteurId, E2]);
  await db.query(`update comptes_recruteurs set telephone = '+221770000004' where id = $1`, [r.recruteurId]);
  assert.equal(await un(`select fn_confirmer_code_telephone_recruteur($1, $2) as v`, [r.recruteurId, E2]), false);
  assert.equal((await verifs(r.recruteurId)).tel, false);
});

test('Changer d’email, de téléphone ou de nom remet la vérification correspondante à faux', async () => {
  const r = await responsableVerifie('reset@batir.sn');
  assert.deepEqual(await verifs(r.recruteurId), { email: true, tel: true, identite: true });
  await db.query(`update comptes_recruteurs set telephone = '+221770000009' where id = $1`, [r.recruteurId]);
  assert.deepEqual(await verifs(r.recruteurId), { email: true, tel: false, identite: true });
  await db.query(`update comptes_recruteurs set nom = 'Ndiaye' where id = $1`, [r.recruteurId]);
  assert.deepEqual(await verifs(r.recruteurId), { email: true, tel: false, identite: false });
  await db.query(`update comptes_recruteurs set email = 'autre@batir.sn' where id = $1`, [r.recruteurId]);
  assert.deepEqual(await verifs(r.recruteurId), { email: false, tel: false, identite: false });
});

test('Nouvel email confirmé par son code : il reste vérifié', async () => {
  const r = await recruteur('ancien@batir.sn');
  await verifierEmail('ancien@batir.sn');
  await db.query(`select fn_demander_changement_email_recruteur($1, 'nouveau@batir.sn', $2, 10)`, [r.recruteurId, E2]);
  assert.equal(await un(`select fn_confirmer_changement_email_recruteur($1, $2) as v`, [r.recruteurId, E2]), true);
  assert.equal((await verifs(r.recruteurId)).email, true);
  assert.equal(await un(`select email as v from comptes_recruteurs where id = $1`, [r.recruteurId]), 'nouveau@batir.sn');
});

const ouvrir = (r: { recruteurId: string; entrepriseId: string }, type: string, ifu: string | null, agrement: string | null, statuts: string | null) =>
  un<string>(`select fn_ouvrir_demande_certification_structure($1, $2, $3, $4, $5, $6) as v`,
    [r.entrepriseId, r.recruteurId, type, ifu, agrement, statuts]);

test('Demande refusée tant que le responsable n’a pas ses trois vérifications', async () => {
  const r = await recruteur('nonverifie@batir.sn');
  await payerCertification(r.entrepriseId);
  await assert.rejects(() => ouvrir(r, 'entreprise', 'i', null, null), /Vérifiez d'abord votre identité/);
  await verifierEmail('nonverifie@batir.sn');
  await verifierTelephone(r.recruteurId);
  await assert.rejects(() => ouvrir(r, 'entreprise', 'i', null, null), /Vérifiez d'abord votre identité/);
  await verifierIdentite(r.recruteurId);
  assert.ok(await ouvrir(r, 'entreprise', 'i', null, null));
});

test('Entreprise : IFU seul, sans RCCM ; ONG : agrément et statuts, sans IFU', async () => {
  const e = await responsableVerifie('ifu@batir.sn');
  await payerCertification(e.entrepriseId);
  const d = await ouvrir(e, 'entreprise', 'chemin-ifu', null, null);
  const ligne = (await db.query<Json>(`select type_organisation, chemin_rccm, chemin_ifu from demandes_certification_entreprise where id = $1`, [d])).rows[0];
  assert.deepEqual(ligne, { type_organisation: 'entreprise', chemin_rccm: null, chemin_ifu: 'chemin-ifu' });
  await assert.rejects(() => ouvrir(e, 'entreprise', null, 'a', 's'), /Attestation IFU manquante/);

  const ong = await responsableVerifie('ong@batir.sn');
  await payerCertification(ong.entrepriseId);
  await assert.rejects(() => ouvrir(ong, 'association_ong', null, 'a', null), /Agrément et statuts obligatoires/);
  const d2 = await ouvrir(ong, 'association_ong', 'ignore', 'chemin-agrement', 'chemin-statuts');
  const l2 = (await db.query<Json>(`select chemin_ifu, chemin_agrement, chemin_statuts from demandes_certification_entreprise where id = $1`, [d2])).rows[0];
  assert.deepEqual(l2, { chemin_ifu: null, chemin_agrement: 'chemin-agrement', chemin_statuts: 'chemin-statuts' });
  assert.equal(await un(`select type_organisation as v from entreprises where id = $1`, [ong.entrepriseId]), 'association_ong');
  await assert.rejects(() => ouvrir(ong, 'autre', 'i', null, null), /Type de structure inconnu/);
});

test('Demande refusée si la certification n’est pas payée', async () => {
  const r = await responsableVerifie('nonpaye@batir.sn');
  await assert.rejects(() => ouvrir(r, 'entreprise', 'i', null, null), /Certification de l'entreprise non réglée/);
});

test('Espace du recruteur : état des vérifications et type de structure', async () => {
  const r = await responsableVerifie('espace@batir.sn');
  const espace = await un<Json>(`select fn_espace_recruteur($1) as v`, [r.recruteurId]);
  assert.deepEqual(espace.verification, { emailVerifie: true, telephoneVerifie: true, identiteVerifiee: true, typeOrganisation: null });
  assert.equal(espace.recruteur.telephone, '+221770000001');
});
