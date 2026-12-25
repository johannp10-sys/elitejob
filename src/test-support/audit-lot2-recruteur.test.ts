import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Audit du 19/12/2026, lot 2 « Recruteur » (migration 20261219020000, DT-047).
// R1 : demandes de certification de l'entreprise gardées et montrées. R2 : historique des
// révélations complet (50, 51, 101 et 150 profils), totaux indépendants de la page, profil
// déjà acquis rouvert sans nouvelle consommation.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
let version: string;
let index = 9300;

async function un<T = Json>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

before(async () => {
  db = await creerBaseDeTest();
  const admin = (await db.query<{ id: string }>(`select fn_creer_super_admin('a@t.local', 'Admin') as id`)).rows[0].id;
  version = await un(`select fn_admin_publier_version_cgu($1, 'recruteur', null, '1.0', $2, true, null::timestamptz) as v`, [admin, 'a'.repeat(64)]);
});
after(async () => { await db.close(); });

async function recruteur(email: string): Promise<{ recruteurId: string; entrepriseId: string }> {
  return un(`select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, 'test') as v`, [
    JSON.stringify({ nom: 'Bâtir SA', pays: 'BF' }),
    JSON.stringify({ email, nom: 'Ouédraogo', prenoms: 'Awa' }),
    version,
  ]);
}

async function candidatVisible(): Promise<string> {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide'), ($1, 2, 'valide'), ($1, 3, 'valide')`, [id]);
  await db.query(`update candidats set consentement_non_remboursement = true, palier_paye = 'or', pays_residence_declare = 'BF' where id = $1`, [id]);
  return id;
}

test('R1 : demande de certification ouverte, décidée une fois, montrée dans l\'espace avec son responsable', async () => {
  const { recruteurId, entrepriseId } = await recruteur('r1@batir.bf');
  const autre = await recruteur('r1b@autre.bf');
  assert.equal((await un<Json>(`select fn_espace_recruteur($1) as v`, [recruteurId])).certification, null, 'aucune demande');
  // Certification payée avant la vérification (DT-053), par un agrégateur réel (un paiement simulé ne compte pas).
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('aggr', 'Test', 'reel', true) on conflict do nothing`);
  await db.query(`insert into transactions (entreprise_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
                  values ($1, fn_type_transaction('certif_entreprise'), 1, 'reussi', 'aggr', 'R1-CERT', 'BF', 'certif_entreprise')`, [entrepriseId]);
  await assert.rejects(() => db.query(`select fn_ouvrir_demande_certification($1, $2, 'a', 'b')`, [entrepriseId, autre.recruteurId]),
    /étranger/);
  const d = await un<string>(`select fn_ouvrir_demande_certification($1, $2, $3, $4) as v`,
    [entrepriseId, recruteurId, `${entrepriseId}/rccm/x.jpg`, `${entrepriseId}/ifu/y.jpg`]);
  let e = await un<Json>(`select fn_espace_recruteur($1) as v`, [recruteurId]);
  assert.equal(e.certification.statut, 'en_cours');
  assert.match(e.certification.responsable, /Agent #6/);
  await db.query(`select fn_decider_demande_certification($1, 'a_corriger', $2::jsonb)`, [d, JSON.stringify(['IFU radié'])]);
  await assert.rejects(() => db.query(`select fn_decider_demande_certification($1, 'certifiee', '[]'::jsonb)`, [d]), /déjà décidée/);
  e = await un<Json>(`select fn_espace_recruteur($1) as v`, [recruteurId]);
  assert.equal(e.certification.statut, 'a_corriger');
  assert.deepEqual(e.certification.motifs, ['IFU radié']);
  assert.equal(e.entreprise.certifiee, false, 'la publication reste fermée tant que #6 n\'a pas certifié');
});

test('R2 : 150 révélations Or, 101 utilisées : total exact, pages de 50, recherche, premier profil rouvert sans débit', async () => {
  const { recruteurId, entrepriseId } = await recruteur('r2@batir.bf');
  await db.query(`update entreprises set certifiee = true where id = $1`, [entrepriseId]);
  await db.query(`insert into abonnements_recruteurs (entreprise_id, pays, niveau, debut, fin, quota_cv, quota_illimite, transaction_id)
                  select $1, 'BF', 'abonnement_or', now() - interval '1 day', now() + interval '29 days', 150, false, null`, [entrepriseId])
    .catch(async () => {
      // Abonnement rattaché à une transaction fictive si la base l'exige.
      const t = await un<string>(`insert into transactions (entreprise_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
                                  values ($1, fn_type_transaction('abonnement_or'), 1, 'reussi', 'demo', 'R2-ABO', 'BF', 'abonnement_or') returning id as v`, [entrepriseId]);
      await db.query(`insert into abonnements_recruteurs (entreprise_id, pays, niveau, debut, fin, quota_cv, quota_illimite, transaction_id)
                      values ($1, 'BF', 'abonnement_or', now() - interval '1 day', now() + interval '29 days', 150, false, $2)`, [entrepriseId, t]);
    });
  const revelees: string[] = [];
  const total = async () => (await un<Json>(`select fn_espace_recruteur($1) as v`, [recruteurId])).totaux.revelations;
  for (let i = 1; i <= 101; i++) {
    const c = await candidatVisible();
    await db.query(`select fn_reveler_profil_quota($1, $2)`, [entrepriseId, c]);
    revelees.push(c);
    if (i === 50) assert.equal(Number(await total()), 50);
    if (i === 51) assert.equal(Number(await total()), 51);
  }
  assert.equal(Number(await total()), 101);
  const p1 = await un<Json>(`select fn_historique_recruteur($1, 'revelations', null, 0, 50) as v`, [recruteurId]);
  const p3 = await un<Json>(`select fn_historique_recruteur($1, 'revelations', null, 100, 50) as v`, [recruteurId]);
  assert.equal(Number(p1.total), 101);
  assert.equal(p1.elements.length, 50);
  assert.equal(p3.elements.length, 1);
  const toutes = new Set<string>();
  for (const decalage of [0, 50, 100]) {
    const p = await un<Json>(`select fn_historique_recruteur($1, 'revelations', null, $2, 50) as v`, [recruteurId, decalage]);
    for (const x of p.elements) toutes.add(x.reference);
  }
  assert.equal(toutes.size, 101, 'les 101 profils restent consultables');
  const abo = await un<Json>(`select fn_espace_recruteur($1) as v`, [recruteurId]);
  assert.equal(Number(abo.abonnements[0].quota) - Number(abo.abonnements[0].utilises), 49, '49 droits restent');
  // Le premier profil acquis se rouvre sans nouvelle consommation.
  await db.query(`select fn_reveler_profil_quota($1, $2)`, [entrepriseId, revelees[0]]);
  assert.equal(Number(await total()), 101);
  // Recherche par email du candidat.
  const email = (await db.query<{ email: string }>(`select email from candidats where id = $1`, [revelees[0]])).rows[0].email;
  const trouve = await un<Json>(`select fn_historique_recruteur($1, 'revelations', $2, 0, 20) as v`, [recruteurId, email.toUpperCase()]);
  assert.equal(Number(trouve.total), 1);
  assert.equal(trouve.elements[0].reference, revelees[0]);
  assert.equal(Number((await un<Json>(`select fn_historique_recruteur($1, 'revelations', '100%', 0, 20) as v`, [recruteurId])).total), 0,
    'caractères spéciaux pris à la lettre');
  await assert.rejects(() => db.query(`select fn_historique_recruteur($1, 'inconnu')`, [recruteurId]), /Historique inconnu/);
  for (const type of ['offres', 'commandes', 'analyses']) {
    const h = await un<Json>(`select fn_historique_recruteur($1, $2) as v`, [recruteurId, type]);
    assert.equal(Number(h.total), 0);
  }
});
