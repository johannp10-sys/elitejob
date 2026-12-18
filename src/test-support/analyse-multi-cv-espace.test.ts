import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Analyse multi-CV des recruteurs (DT-041) : prix dégressif lu dans la grille, commande,
// paiement confirmé = analyse prête, inclusion dans l'abonnement qui la prévoit, résultats.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

let db: PGlite;
let versionRecruteur: string;

async function un<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

async function recruteur(email: string): Promise<{ recruteurId: string; entrepriseId: string }> {
  const r = await un<{ recruteurId: string; entrepriseId: string }>(
    `select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, 'test') as v`,
    [JSON.stringify({ nom: 'Sahel Routes', pays: 'BF' }), JSON.stringify({ email, nom: 'Sawadogo', prenoms: 'Issouf' }), versionRecruteur]
  );
  await db.query(`update entreprises set certifiee = true, ifu_statut = 'actif', tariff_country = 'BF' where id = $1`, [r.entrepriseId]);
  return r;
}

async function creerAnalyse(recruteurId: string, nb: number, mode = 'classement'): Promise<Json> {
  return un<Json>(
    `select fn_creer_analyse_multi_cv($1, $2, null, 'Conducteur de travaux', null, array['Expérience BTP', '  ', 'AutoCAD'], $3) as v`,
    [recruteurId, mode, nb]
  );
}

async function prixGrille(nb: number): Promise<number> {
  return Number(await un<string>(`select fn_prix_analyse_multi_cv($1) as v`, [nb]));
}

before(async () => {
  db = await creerBaseDeTest();
  const admin = (await db.query<{ id: string }>(`select fn_creer_super_admin('admin@t.local', 'Admin') as id`)).rows[0].id;
  versionRecruteur = await un(
    `select fn_admin_publier_version_cgu($1, 'recruteur', null, '1.0', $2, true, null::timestamptz) as v`,
    [admin, 'a'.repeat(64)]
  );
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Test', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agg', 'BF')`);
  await db.query(`update pays set etat = 'ouvert' where code = 'BF'`);
});

after(async () => {
  await db.close();
});

test('création : prix de la grille dégressive, critères nettoyés, à payer', async () => {
  const { recruteurId } = await recruteur('rh1@sahel.bf');
  const a = await creerAnalyse(recruteurId, 12);
  assert.equal(Number(a.montant), await prixGrille(12));
  assert.equal(a.incluse, false);
  assert.equal(a.statut, 'a_payer');
  const lue = await un<Json>(`select fn_lire_analyse_multi_cv($1, $2) as v`, [recruteurId, a.id]);
  assert.deepEqual(lue.criteres, ['Expérience BTP', 'AutoCAD']);
  assert.equal(lue.poste, 'Conducteur de travaux');
  // Un autre recruteur ne la voit pas.
  const autre = await recruteur('rh2@sahel.bf');
  assert.equal(await un(`select fn_lire_analyse_multi_cv($1, $2) as v`, [autre.recruteurId, a.id]), null);
  await assert.rejects(db.query(`select fn_creer_analyse_multi_cv($1, 'classement', null, '', null, null, 3)`, [recruteurId]), /Poste visé/);
  await assert.rejects(db.query(`select fn_creer_analyse_multi_cv($1, 'diagnostic', null, null, null, null, 501)`, [recruteurId]), /1 à 500/);
});

test('commande : prix de l\'analyse, quantité, résultats refusés avant paiement, prête après confirmation', async () => {
  const { recruteurId, entrepriseId } = await recruteur('rh3@sahel.bf');
  const a = await creerAnalyse(recruteurId, 3, 'diagnostic');
  await assert.rejects(
    db.query(`select fn_enregistrer_resultat_analyse_multi_cv($1, 1, 'a.pdf', 'ok', 70, '{}')`, [a.id]),
    /non réglée/
  );
  const commande = await un<string>(
    `select fn_creer_commande(null, $1, $2::jsonb, 'orange_money') as v`,
    [entrepriseId, JSON.stringify([{ produit: 'analyse_multi_cv', analyse_id: a.id }])]
  );
  const tx = (await db.query<{ type: string; quantite: number; montant_du: string }>(
    `select type, quantite, montant_du from transactions where commande_id = $1`, [commande])).rows[0];
  assert.deepEqual({ ...tx, montant_du: Number(tx.montant_du) }, { type: 'analyse_multi_cv', quantite: 3, montant_du: await prixGrille(3) });
  // Une analyse d'une autre entreprise ne se commande pas.
  const autre = await recruteur('rh4@sahel.bf');
  await assert.rejects(
    db.query(`select fn_creer_commande(null, $1, $2::jsonb, null)`, [autre.entrepriseId, JSON.stringify([{ produit: 'analyse_multi_cv', analyse_id: a.id }])]),
    /introuvable ou déjà réglée/
  );
  // Un candidat ne commande pas d'analyse multi-CV.
  const c = await insererCandidat(db, 990001);
  await db.query(`update candidats set pays_residence_declare = 'BF' where id = $1`, [c]);
  await assert.rejects(
    db.query(`select fn_creer_commande($1, null, $2::jsonb, null)`, [c, JSON.stringify([{ produit: 'analyse_multi_cv', analyse_id: a.id }])]),
    /non proposé aux candidats/
  );

  const ref = await un<string>(`select reference_paiement as v from commandes where id = $1`, [commande]);
  const montant = await un<string>(`select montant_total as v from commandes where id = $1`, [commande]);
  await db.query(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, 'XOF', 'wave')`, [ref, Number(montant)]);
  assert.equal(await un(`select statut as v from analyses_multi_cv where id = $1`, [a.id]), 'prete');
  assert.equal(await un(`select count(*)::int as v from fournitures_service where entreprise_id = $1 and produit = 'analyse_multi_cv'`, [entrepriseId]), 1);

  // Résultats : un par CV, jamais réécrits ; au troisième, l'analyse est terminée.
  assert.equal(await un(`select fn_enregistrer_resultat_analyse_multi_cv($1, 2, 'b.pdf', 'ok', 55, '{"resume":"r"}') as v`, [a.id]), 'prete');
  assert.equal(await un(`select fn_enregistrer_resultat_analyse_multi_cv($1, 2, 'b2.pdf', 'ok', 99, '{}') as v`, [a.id]), 'prete');
  await un(`select fn_enregistrer_resultat_analyse_multi_cv($1, 1, 'a.pdf', 'ok', 80, '{}') as v`, [a.id]);
  await assert.rejects(db.query(`select fn_enregistrer_resultat_analyse_multi_cv($1, 4, 'd.pdf', 'ok', 10, '{}')`, [a.id]), /hors de l'analyse/);
  assert.equal(await un(`select fn_enregistrer_resultat_analyse_multi_cv($1, 3, 'c.docx', 'illisible', null, '{}') as v`, [a.id]), 'terminee');
  const lue = await un<Json>(`select fn_lire_analyse_multi_cv($1, $2) as v`, [recruteurId, a.id]);
  assert.deepEqual(lue.resultats.map((r: Json) => [r.nom, r.score]), [['a.pdf', 80], ['b.pdf', 55], ['c.docx', null]]);
  assert.equal(lue.statut, 'terminee');
  // Analyse déjà payée : elle ne se commande plus.
  await assert.rejects(
    db.query(`select fn_creer_commande(null, $1, $2::jsonb, null)`, [entrepriseId, JSON.stringify([{ produit: 'analyse_multi_cv', analyse_id: a.id }])]),
    /introuvable ou déjà réglée/
  );
});

test('abonnement qui inclut les analyses : gratuite et prête tout de suite ; visible dans l\'espace', async () => {
  const { recruteurId, entrepriseId } = await recruteur('rh5@sahel.bf');
  // Abonnement Platinium payé (prix de la grille), confirmé par l'agrégateur.
  const commande = await un<string>(
    `select fn_creer_commande(null, $1, '[{"produit":"abonnement_platinium"}]'::jsonb, 'wave') as v`, [entrepriseId]);
  const c = (await db.query<{ reference_paiement: string; montant_total: string }>(
    `select reference_paiement, montant_total from commandes where id = $1`, [commande])).rows[0];
  await db.query(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, 'XOF', 'wave')`, [c.reference_paiement, Number(c.montant_total)]);
  const illimitee = await un<boolean>(
    `select analyse_multi_cv_illimitee as v from grille_tarifaire g join pays p on p.palier_pays = g.palier_pays
      where p.code = 'BF' and g.produit = 'abonnement_platinium'`
  );
  assert.equal(illimitee, true);
  const a = await creerAnalyse(recruteurId, 40);
  assert.equal(a.incluse, illimitee);
  assert.equal(a.statut, illimitee ? 'prete' : 'a_payer');
  const espace = await un<Json>(`select fn_espace_recruteur($1) as v`, [recruteurId]);
  assert.equal(espace.analyseMultiCv.illimitee, illimitee);
  assert.ok(espace.analyseMultiCv.tranches.length > 0);
  assert.equal(espace.analyseMultiCv.analyses[0].id, a.id);
  assert.equal(espace.analyseMultiCv.analyses[0].nbCv, 40);
});
