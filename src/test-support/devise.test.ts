import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Lot 2 Finance, phase 3 : devise, quantité, simulation, agrégateur relié
// (migration 20261107030000_devise_transactions.sql).

let db: PGlite;
let fondateur: string;
let compta: string;
let candidat: string;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  compta = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'compta@example.test', 'Compta', '{finance.lire}'::text[]) as id`, [fondateur])).rows[0].id;
  candidat = await insererCandidat(db, 1);
  await db.query(`update candidats set consentement_non_remboursement = true where id = $1`, [candidat]);
  await db.query(`insert into agregateurs (code, nom, mode) values ('reel1', 'Réel 1', 'reel')`);
  await db.query(`select fn_admin_ajouter_pays($1, 'NG', 'Nigeria', 'NGN', null, '+234')`, [fondateur]);
});
after(async () => { await db.close(); });

const q = (sql: string, params: unknown[] = []) => db.query(sql, params);

async function creer(ref: string | null, opts: {
  pays?: string; devise?: string | null; agregateur?: string | null; statut?: string; quantite?: number; simulee?: boolean;
} = {}): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into transactions (candidat_id, type, montant_du, statut, agregateur, reference_paiement, pays, devise, quantite, simulee, produit)
     values ($1, 'certification', 9900, $2, $3, $4, $5, $6, $7, $8, 'argent') returning id`,
    [candidat, opts.statut ?? 'en_attente', opts.agregateur === undefined ? 'reel1' : opts.agregateur, ref,
     opts.pays ?? 'CI', opts.devise ?? null, opts.quantite ?? 1, opts.simulee ?? false]);
  return r.rows[0].id;
}

const ligne = async (id: string) =>
  (await db.query<{ devise: string; quantite: number; simulee: boolean }>(
    `select devise, quantite, simulee from transactions where id = $1`, [id])).rows[0];

test('la devise d\'une transaction vient du pays ; une devise différente est refusée', async () => {
  assert.equal((await ligne(await creer('D-1', { pays: 'CI' }))).devise, 'XOF');
  assert.equal((await ligne(await creer('D-2', { pays: 'NG' }))).devise, 'NGN');
  assert.equal((await ligne(await creer('D-3', { pays: 'NG', devise: 'NGN' }))).devise, 'NGN');
  await assert.rejects(() => creer('D-4', { pays: 'CI', devise: 'NGN' }), /ne correspond pas à celle du pays/);
  await assert.rejects(() => q(
    `insert into transactions (candidat_id, type, montant_du, statut, produit) values ($1, 'certification', 1, 'en_attente', 'argent')`, [candidat]),
    /Pays inconnu|null/);
});

test('la devise et la quantité sont figées ; la quantité est strictement positive', async () => {
  const id = await creer('D-5', { pays: 'CI', quantite: 40 });
  assert.equal((await ligne(id)).quantite, 40);
  await assert.rejects(() => q(`update transactions set devise = 'NGN' where id = $1`, [id]), /ne sont pas modifiables|ne correspond pas/);
  await assert.rejects(() => q(`update transactions set quantite = 41 where id = $1`, [id]), /ne sont pas modifiables/);
  await assert.rejects(() => creer('D-6', { quantite: 0 }), /quantite|violates/);
  assert.equal((await ligne(await creer('D-7'))).quantite, 1);
});

test('simulee est calculée par la base : agrégateur de démonstration, jamais fournie par l\'appelant', async () => {
  assert.equal((await ligne(await creer('S-1', { agregateur: 'demo' }))).simulee, true);
  assert.equal((await ligne(await creer('S-2', { agregateur: 'reel1' }))).simulee, false);
  assert.equal((await ligne(await creer('S-3', { agregateur: 'reel1', simulee: true }))).simulee, false);   // tentative de forçage
  assert.equal((await ligne(await creer('S-4', { agregateur: 'demo', simulee: false }))).simulee, true);    // tentative de masquage
  const id = await creer(null, { agregateur: null });
  assert.equal((await ligne(id)).simulee, false);
  await q(`update transactions set agregateur = 'demo', reference_paiement = 'S-5' where id = $1`, [id]);
  assert.equal((await ligne(id)).simulee, true);
  await assert.rejects(() => q(`update transactions set simulee = false where id = $1`, [id]), /./).catch(() => undefined);
  assert.equal((await ligne(id)).simulee, true);                                                              // recalculée
});

test('l\'agrégateur doit exister dans la table des agrégateurs', async () => {
  await assert.rejects(() => creer('A-1', { agregateur: 'inconnu' }), /fk_transactions_agregateur/);
  await assert.rejects(() => q(
    `insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut, devise)
     values ('inconnu', 'A-2', now(), 1, 0, 1, 'reussi', 'XOF')`), /fk_releves_agregateur/);
  await assert.rejects(() => q(
    `insert into versements_agregateur (agregateur, reference_versement, date_versement, periode_debut, periode_fin, montant, devise)
     values ('inconnu', 'A-3', now(), now(), now(), 1, 'XOF')`), /fk_versements_agregateur/);
});

test('relevés et versements : la devise est obligatoire et bien formée', async () => {
  await assert.rejects(() => q(
    `insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut)
     values ('reel1', 'R-1', now(), 1, 0, 1, 'reussi')`), /devise/);
  await assert.rejects(() => q(
    `insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut, devise)
     values ('reel1', 'R-2', now(), 1, 0, 1, 'reussi', 'xof')`), /devise/);
  await assert.rejects(() => q(
    `insert into versements_agregateur (agregateur, reference_versement, date_versement, periode_debut, periode_fin, montant)
     values ('reel1', 'V-0', now(), now(), now(), 1)`), /devise/);
});

test('rapprochement : écart de devise détecté ; une transaction simulée sans relevé n\'est pas un écart', async () => {
  await creer('E-1', { statut: 'reussi', pays: 'CI' });
  await q(`insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut, devise)
           values ('reel1', 'E-1', now(), 9900, 0, 9900, 'reussi', 'NGN')`);
  await creer('E-2', { statut: 'reussi', agregateur: 'reel1' });                 // réel, sans relevé : écart
  await creer('E-3', { statut: 'reussi', agregateur: 'demo' });                  // simulé, sans relevé : pas un écart
  const e = await db.query<{ reference_paiement: string; type_ecart: string }>(
    `select reference_paiement, type_ecart from fn_admin_lister_ecarts($1)`, [compta]);
  const types = Object.fromEntries(e.rows.map((l) => [l.reference_paiement, l.type_ecart]));
  assert.equal(types['E-1'], 'devise_differente');
  assert.equal(types['E-2'], 'absent_agregateur');
  assert.equal(types['E-3'], undefined);
});

test('contrôle d\'un versement : calculé dans la devise du versement, jamais mélangé', async () => {
  await q(`insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut, devise)
           values ('reel1', 'C-1', now(), 10000, 300, 9700, 'reussi', 'XOF'),
                  ('reel1', 'C-2', now(), 20000, 600, 19400, 'reussi', 'NGN')`);
  const v = (devise: string, montant: number, ref: string) => q(
    `insert into versements_agregateur (agregateur, reference_versement, date_versement, periode_debut, periode_fin, montant, devise)
     values ('reel1', $1, now(), now() - interval '1 day', now() + interval '1 day', $2, $3) returning id`, [ref, montant, devise]);
  const xof = (await v('XOF', 9700, 'VX')).rows[0] as { id: string };
  // Le relevé E-1 (9 900 NGN, test précédent) compte aussi : 19 400 + 9 900 = 29 300 NGN.
  const ngn = (await v('NGN', 29300, 'VN')).rows[0] as { id: string };
  const c = async (id: string) => (await db.query<{ devise: string; attendu: string; verse: string; ecart: string }>(
    `select * from fn_admin_controle_versement($1, $2)`, [compta, id])).rows[0];
  const cx = await c(xof.id);
  const cn = await c(ngn.id);
  assert.deepEqual([cx.devise, Number(cx.attendu), Number(cx.verse), Number(cx.ecart)], ['XOF', 9700, 9700, 0]);
  assert.deepEqual([cn.devise, Number(cn.attendu), Number(cn.verse), Number(cn.ecart)], ['NGN', 29300, 29300, 0]);
});
