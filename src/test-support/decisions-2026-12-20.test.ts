import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';
import { RESERVATION_AVOIR_HEURES } from '../agents/transversal/agent-17-paiement';

// Décisions du fondateur du 20/12/2026 sur l'audit du 19/12/2026 (DT-053) :
// R1 : la certification d'entreprise se paie avant la vérification, au tarif du pays déclaré à
//      l'inscription (on certifie ce qui est déclaré ; on paie le processus, pas son résultat).
// R3 : un abonnement ne révèle que les candidats qui résident dans son pays (décision du 26/09/2026).
// F3 : un avoir réservé par une commande non payée est gardé 2 mois.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
let version: string;
let index = 7700;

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

async function recruteur(email: string, pays: string): Promise<{ recruteurId: string; entrepriseId: string }> {
  return un(`select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, 'test') as v`, [
    JSON.stringify({ nom: 'Bâtir SA', pays }), JSON.stringify({ email, nom: 'Ouédraogo', prenoms: 'Awa' }), version,
  ]);
}

async function payer(entreprise: string, produit: string): Promise<void> {
  const commande = await un<string>(`select fn_creer_commande(null, $1, $2::jsonb, 'wave') as v`,
    [entreprise, JSON.stringify([{ produit }])]);
  const c = (await db.query<{ reference_paiement: string; montant_total: string }>(
    'select reference_paiement, montant_total from commandes where id = $1', [commande])).rows[0];
  assert.equal(await un(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, 'XOF', 'wave') as v`,
    [c.reference_paiement, Number(c.montant_total)]), 'reussi');
}

const ouvrirDemande = (e: { recruteurId: string; entrepriseId: string }) =>
  un<string>(`select fn_ouvrir_demande_certification($1, $2, 'r', 'i') as v`, [e.entrepriseId, e.recruteurId]);

test('R1 : pays tarifaire de l’entreprise = pays déclaré à l’inscription', async () => {
  const e = await recruteur('r1@batir.bf', 'BF');
  assert.equal(await un(`select tariff_country as v from entreprises where id = $1`, [e.entrepriseId]), 'BF');
});

test('R1 : vérification refusée tant que la certification n’est pas payée ; puis renvois sans nouveau paiement', async () => {
  const e = await recruteur('r1b@batir.bf', 'BF');
  await assert.rejects(() => ouvrirDemande(e), /Certification de l'entreprise non réglée/);
  await payer(e.entrepriseId, 'certif_entreprise');
  const d1 = await ouvrirDemande(e);
  await db.query(`select fn_decider_demande_certification($1, 'a_corriger', '["IFU illisible"]'::jsonb)`, [d1]);
  assert.ok(await ouvrirDemande(e), 'nouvel envoi des pièces sans nouveau paiement');
  const n = await un<string>(`select count(*) as v from transactions where entreprise_id = $1 and produit = 'certif_entreprise'`, [e.entrepriseId]);
  assert.equal(Number(n), 1, 'une seule certification payée');
});

async function candidatVisible(paysResidence: string): Promise<string> {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = $2, palier_paye = 'or' where id = $1`, [id, paysResidence]);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide'), ($1, 2, 'valide'), ($1, 3, 'valide')`, [id]);
  return id;
}

test('R3 : l’abonnement d’un pays ne révèle que les candidats qui y résident ; hors pays = révélation payante', async () => {
  const e = await recruteur('r3@batir.bf', 'BF');
  await db.query(`update entreprises set certifiee = true where id = $1`, [e.entrepriseId]);
  await payer(e.entrepriseId, 'abonnement_platinium');
  const auBurkina = await candidatVisible('BF');
  const enCoteDIvoire = await candidatVisible('CI');
  assert.ok(await un(`select fn_reveler_profil_quota($1, $2) as v`, [e.entrepriseId, auBurkina]));
  await assert.rejects(() => db.query(`select fn_reveler_profil_quota($1, $2)`, [e.entrepriseId, enCoteDIvoire]),
    /Quota épuisé, aucun abonnement actif ou candidat hors du pays/);
});

test('F3 : réservation d’un avoir gardée 2 mois', () => {
  assert.equal(RESERVATION_AVOIR_HEURES, 61 * 24);
});
