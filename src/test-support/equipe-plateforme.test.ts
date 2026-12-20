import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';

// Équipe de la plateforme : un super-administrateur crée des comptes et affecte des droits ;
// les prix changent séance tenante, tracés avec l'identifiant de l'acteur.

let db: PGlite;
let fondateur: string;
before(async () => {
  db = await creerBaseDeTest();
  const r = await db.query<{ id: string }>(`select fn_creer_super_admin('fondateur@example.test', 'Fondateur') as id`);
  fondateur = r.rows[0].id;
});
after(async () => { await db.close(); });

async function creer(email: string, droits: string[]): Promise<string> {
  const r = await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, $2, 'Membre', $3::text[]) as id`, [fondateur, email, droits]);
  return r.rows[0].id;
}

async function prix(produit: string, palier: string): Promise<number> {
  const r = await db.query<{ prix: string }>(
    'select prix from grille_tarifaire where produit = $1 and palier_pays = $2', [produit, palier]);
  return Number(r.rows[0].prix);
}

test('un seul super-administrateur ; il ne peut ni être désactivé ni perdre ses droits', async () => {
  await assert.rejects(() => db.query(`select fn_creer_super_admin('autre@example.test', 'Autre')`), /existe déjà/);
  await assert.rejects(
    () => db.query(`select fn_admin_changer_statut_utilisateur($1, $1, false)`, [fondateur]), /ne peut pas être désactivé/);
  await assert.rejects(
    () => db.query(`select fn_admin_definir_droits($1, $1, '{}'::text[])`, [fondateur]), /ne sont pas modifiables/);
});

test('le super-administrateur crée un membre avec des droits ; un membre ne peut pas créer de compte', async () => {
  const membre = await creer('membre@example.test', ['prix.lire']);
  await assert.rejects(
    () => db.query(`select fn_admin_creer_utilisateur($1, 'x@example.test', 'X', '{}'::text[])`, [membre]),
    /réservée au super-administrateur/
  );
  await assert.rejects(
    () => db.query(`select fn_admin_definir_droits($1, $1, '{prix.modifier}'::text[])`, [membre]),
    /réservée au super-administrateur/
  );
});

test('droit inconnu refusé ; e-mail unique', async () => {
  await assert.rejects(() => creer('inconnu@example.test', ['droit.inexistant']));
  await creer('unique@example.test', []);
  await assert.rejects(() => creer('UNIQUE@example.test', []), /duplicate|unique/);
});

test('prix : refusé sans le droit prix.modifier, immédiat avec, tracé avec l\'identifiant de l\'acteur', async () => {
  const lecteur = await creer('lecteur@example.test', ['prix.lire']);
  const editeur = await creer('editeur@example.test', ['prix.modifier', 'historique.lire']);
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_prix($1, 'mail_recruteur', 'palier_1', 3000)`, [lecteur]), /Droit prix.modifier requis/);
  assert.equal(await prix('mail_recruteur', 'palier_1'), 2900);

  await db.query(`select fn_admin_modifier_prix($1, 'mail_recruteur', 'palier_1', 3000)`, [editeur]);
  assert.equal(await prix('mail_recruteur', 'palier_1'), 3000);

  await db.query(`select fn_admin_modifier_prix($1, 'lettre_motivation', 'palier_2', 4000)`, [fondateur]);
  const h = await db.query<{ modifie_par: string; produit: string }>(
    `select modifie_par, produit from fn_admin_lire_historique($1) order by modifie_le`, [editeur]);
  assert.ok(h.rows.some((l) => l.produit === 'mail_recruteur' && l.modifie_par === editeur));
  assert.ok(h.rows.some((l) => l.produit === 'lettre_motivation' && l.modifie_par === fondateur));
  await assert.rejects(() => db.query(`select fn_admin_lire_historique($1)`, [lecteur]), /Droit historique.lire requis/);
});

test('une modification incohérente est refusée et rien n\'est changé', async () => {
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_prix($1, 'pack_complet', 'palier_1', 20000)`, [fondateur]), /doit être < somme/);
  assert.equal(await prix('pack_complet', 'palier_1'), 9900);
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_prix($1, 'produit_inconnu', 'palier_1', 100)`, [fondateur]), /violates|introuvable/);
});

test('tranche d\'analyse multi-CV : modifiable avec le droit, tracée', async () => {
  const editeur = await creer('tranches@example.test', ['prix.modifier']);
  await db.query(`select fn_admin_modifier_tranche_analyse($1, 1, 1250)`, [editeur]);
  const r = await db.query<{ p: string }>('select fn_prix_analyse_multi_cv(30) as p');
  assert.equal(Number(r.rows[0].p), 37500);
  const h = await db.query<{ modifie_par: string }>(
    `select modifie_par from historique_prix where produit = 'analyse_multi_cv' and tranche_min = 1 order by modifie_le desc limit 1`);
  assert.equal(h.rows[0].modifie_par, editeur);
});

test('droits remplacés, compte désactivé : plus aucun accès ; tout est journalisé', async () => {
  const membre = await creer('rotation@example.test', ['prix.modifier']);
  await db.query(`select fn_admin_definir_droits($1, $2, '{prix.lire}'::text[])`, [fondateur, membre]);
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_prix($1, 'mail_recruteur', 'palier_1', 2900)`, [membre]), /Droit prix.modifier requis/);

  await db.query(`select fn_admin_definir_droits($1, $2, '{prix.modifier}'::text[])`, [fondateur, membre]);
  await db.query(`select fn_admin_changer_statut_utilisateur($1, $2, false)`, [fondateur, membre]);
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_prix($1, 'mail_recruteur', 'palier_1', 2900)`, [membre]), /Droit prix.modifier requis/);

  const j = await db.query<{ action: string }>(`select action from journal_admin where cible_id = $1 order by created_at`, [membre]);
  const actions = j.rows.map((l) => l.action);
  assert.ok(actions.includes('utilisateur_cree') && actions.includes('droits_modifies') && actions.includes('utilisateur_desactive'));
});
