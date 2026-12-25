import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Audit du 19/12/2026, lot 4 « Services payés et récupération » (migration 20261219040000, DT-049).
// F2 : jeton de l'agrégateur gardé à l'ouverture, commandes à relancer. F3 : avoir réservé puis
// consommé, libéré par un nouveau panier ou le délai, repris s'il est libre, jamais deux fois.
// S1 : correction payante fermée, documents et droits renvoyés par l'espace. S2 : simulations
// renvoyées par l'espace. S4 : file de relecture des commentaires, décision tracée.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
let fondateur: string;
let index = 900;

async function un<T = Json>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

before(async () => {
  db = await creerBaseDeTest();
  fondateur = await un(`select fn_creer_super_admin('f@example.test', 'Fondateur') as v`);
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Test', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agg', 'CI')`);
});
after(async () => { await db.close(); });

async function candidat(): Promise<string> {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = 'CI' where id = $1`, [id]);
  return id;
}

const commander = (c: string, produits: string[]) =>
  un<string>(`select fn_creer_commande($1, null, $2::jsonb, 'wave') as v`, [c, JSON.stringify(produits.map((produit) => ({ produit })))]);

async function commande(id: string) {
  const r = (await db.query<{ statut: string; montant_total: string; montant_avoir: string; reference_paiement: string }>(
    `select statut, montant_total, montant_avoir, reference_paiement from commandes where id = $1`, [id])).rows[0];
  return { statut: r.statut, total: Number(r.montant_total), avoir: Number(r.montant_avoir), reference: r.reference_paiement };
}

async function confirmer(id: string): Promise<string> {
  const c = await commande(id);
  return un(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, 'XOF', 'wave') as v`, [c.reference, c.total]);
}

const solde = (avoir: string) => un<string>(`select fn_solde_avoir($1) as v`, [avoir]).then(Number);

async function avoirDe500(c: string): Promise<string> {
  return un(`select fn_admin_emettre_avoir($1, $2, null, 500, 'Geste commercial de test') as v`, [fondateur, c]);
}

/** Commandes dont l'avoir pèse vraiment sur le solde (destinations de l'avoir). */
async function destinations(avoir: string): Promise<string[]> {
  return (await db.query<{ commande_id: string }>(
    `select m.commande_id from avoirs_mouvements m
      where m.avoir_id = $1 and m.nature = 'utilisation'
        and not exists (select 1 from reservations_avoirs_liberees l where l.commande_id = m.commande_id)`, [avoir])).rows
    .map((r) => r.commande_id);
}

test('F3 : panier abandonné, nouveau panier, paiement tardif de l’ancien : l’avoir n’a qu’une destination', async () => {
  const c = await candidat();
  const av = await avoirDe500(c);
  const a = await commander(c, ['simulation_entretien']);
  assert.equal((await commande(a)).avoir, 500, 'avoir réservé par la première commande');
  assert.equal(await solde(av), 0);
  const b = await commander(c, ['simulation_entretien']);
  assert.equal((await commande(b)).avoir, 500, 'le nouveau panier reprend la réservation');
  assert.deepEqual(await destinations(av), [b]);
  // Paiement tardif de l'ancien panier (complément seulement) : service non livré, écart signalé et
  // argent reçu rendu en avoir (décision du fondateur, 25/12/2026).
  assert.equal(await confirmer(a), 'reussi');
  assert.deepEqual(await destinations(av), [b], 'toujours une seule destination');
  assert.equal(await solde(av), 0);
  const anomalie = await un<Json>(`select jsonb_build_object('nature', nature, 'detail', detail) as v from anomalies_paiement where commande_id = $1`, [a]);
  assert.equal(anomalie.nature, 'avoir_deja_utilise');
  assert.equal(Number(anomalie.detail.montantAvoirNonCouvert), 500);
  assert.equal(Number(await un(`select count(*) as v from fournitures_service where transaction_id in (select id from transactions where commande_id = $1)`, [a])), 0, 'service non livré');
  assert.equal(Number(await un(`select montant as v from avoirs where candidat_id = $1 and origine = 'avoir_deja_utilise'`, [c])), (await commande(a)).total);
  // L'autre commande se paie normalement.
  assert.equal(await confirmer(b), 'reussi');
  assert.deepEqual(await destinations(av), [b]);
});

test('F3 : délai dépassé = avoir rendu ; reprise du paiement si l’avoir est libre, refus clair sinon', async () => {
  const c = await candidat();
  const av = await avoirDe500(c);
  const a = await commander(c, ['simulation_entretien']);
  assert.equal(await un(`select fn_liberer_reservations_echues(interval '1 hour') as v`), 0, 'commande récente : rien de libéré');
  assert.equal(await un(`select fn_liberer_reservations_echues(interval '0 seconds') as v`), 1);
  assert.equal(await solde(av), 500, 'avoir de nouveau disponible');
  await db.query(`select fn_preparer_reprise_paiement($1)`, [a]);
  assert.equal(await solde(av), 0, 'reprise : avoir de nouveau réservé');
  assert.deepEqual(await destinations(av), [a]);
  assert.equal(await confirmer(a), 'reussi');
  assert.equal(Number(await un(`select count(*) as v from anomalies_paiement where commande_id = $1`, [a])), 0);

  // Avoir pris par un autre panier entre-temps : la reprise est refusée.
  const c2 = await candidat();
  await avoirDe500(c2);
  const x = await commander(c2, ['simulation_entretien']);
  await db.query(`select fn_liberer_reservations_echues(interval '0 seconds')`);
  await commander(c2, ['simulation_entretien']);
  await assert.rejects(() => db.query(`select fn_preparer_reprise_paiement($1)`, [x]), /déjà servi/);
});

test('F2 : jeton de l’agrégateur gardé à l’ouverture ; commande ouverte relancée, puis espacée', async () => {
  const c = await candidat();
  const a = await commander(c, ['simulation_entretien']);
  assert.deepEqual(await un(`select fn_commandes_a_relancer() as v`).catch(() => null), null);
  const aRelancer = async () => (await db.query<{ id: string }>(`select fn_commandes_a_relancer(500) as id`)).rows.map((r) => r.id);
  assert.equal((await aRelancer()).includes(a), false, 'jamais ouverte chez l’agrégateur : rien à relancer');
  await db.query(`select fn_enregistrer_ouverture_paiement($1, 'tok_ancien', 'https://app.paydunya.com/checkout/invoice/tok_ancien')`, [a]);
  await db.query(`select fn_enregistrer_ouverture_paiement($1, 'tok_recent', 'https://app.paydunya.com/checkout/invoice/tok_recent')`, [a]);
  assert.deepEqual(await un(`select fn_jetons_paiement($1) as v`, [a]), ['tok_recent', 'tok_ancien']);
  await assert.rejects(() => db.query(`select fn_enregistrer_ouverture_paiement($1, 'x y', 'https://p.example')`, [a]));
  assert.ok((await aRelancer()).includes(a));
  await db.query(`select fn_noter_relance_paiement($1, 'en_attente')`, [a]);
  assert.equal((await aRelancer()).includes(a), false, 'relancée il y a moins de 5 minutes');
  await db.query(`update relances_paiement set derniere_le = now() - interval '6 minutes' where commande_id = $1`, [a]);
  assert.ok((await aRelancer()).includes(a));
  await confirmer(a);
  assert.equal((await aRelancer()).includes(a), false, 'payée : plus de relance');
});

test('S1 : correction payante fermée ; documents et droits du pack retrouvés depuis l’espace', async () => {
  const c = await candidat();
  await assert.rejects(() => commander(c, ['correction_cv']), /pas encore disponible/);
  const tarifs = await un<Json[]>(`select fn_tarifs_espace('CI', 'candidat') as v`);
  assert.equal(tarifs.some((t) => t.produit === 'correction_cv'), false);
  const p = await commander(c, ['pack_complet']);
  await confirmer(p);
  let espace = await un<Json>(`select fn_espace_candidat($1) as v`, [c]);
  assert.deepEqual(espace.documents.droits, { cv_personnalise: 1, lettre_motivation: 1, mail_recruteur: 1 });
  assert.equal(espace.documents.cvDisponible, false);
  const fourniture = await un<string>(`select id as v from fournitures_service where candidat_id = $1 and produit = 'pack_complet'`, [c]);
  const doc = await un<string>(
    `insert into redactions (candidat_id, fourniture_id, produit, contenu) values ($1, $2, 'lettre_motivation', 'Objet : candidature') returning id as v`,
    [c, fourniture]);
  espace = await un<Json>(`select fn_espace_candidat($1) as v`, [c]);
  assert.deepEqual(espace.documents.droits, { cv_personnalise: 1, lettre_motivation: 0, mail_recruteur: 1 });
  assert.equal(espace.documents.liste.length, 1);
  assert.equal(espace.documents.liste[0].contenu, undefined, 'la liste ne porte pas le texte');
  assert.equal((await un<Json>(`select fn_document_candidat($1, $2) as v`, [c, doc])).contenu, 'Objet : candidature');
  const autre = await candidat();
  assert.equal(await un(`select fn_document_candidat($1, $2) as v`, [autre, doc]), null, 'document d’un autre candidat');
});

test('S2 : simulation commencée renvoyée par l’espace (reprise sur un autre appareil sans rachat)', async () => {
  const c = await candidat();
  const p = await commander(c, ['simulation_entretien']);
  await confirmer(p);
  assert.equal((await un<Json>(`select fn_espace_candidat($1) as v`, [c])).simulationDisponible, true);
  const fourniture = await un<string>(`select id as v from fournitures_service where candidat_id = $1 and produit = 'simulation_entretien'`, [c]);
  const questions = JSON.stringify([1, 2, 3].map((n) => ({ question: `Question ${n}`, attendu: 'x' })));
  const s = await un<string>(
    `insert into simulations_entretien (candidat_id, fourniture_id, poste, questions, reponses)
     values ($1, $2, 'Comptable', $3::jsonb, $4::jsonb) returning id as v`,
    [c, fourniture, questions, JSON.stringify([{ reponse: 'Première réponse' }])]);
  const espace = await un<Json>(`select fn_espace_candidat($1) as v`, [c]);
  assert.equal(espace.simulationDisponible, false, 'le droit est utilisé');
  assert.deepEqual(
    { id: espace.simulations[0].id, statut: espace.simulations[0].statut, repondues: espace.simulations[0].repondues, total: espace.simulations[0].total },
    { id: s, statut: 'en_cours', repondues: 1, total: 3 });
});

test('S4 : commentaire en attente relu par un responsable, décision tracée ; sans droit, refus', async () => {
  const c = await candidat();
  const e = await un<string>(`insert into entreprises (nom, tariff_country) values ('Sahel BTP', 'CI') returning id as v`);
  const r = await un<string>(
    `insert into comptes_recruteurs (entreprise_id, email, nom, prenoms) values ($1, 'r@sahel.ci', 'Kone', 'Awa') returning id as v`, [e]);
  const com = await un<string>(
    `insert into reactions_profil (candidat_id, recruteur_id, type, commentaire_texte, commentaire_filtre_statut)
     values ($1, $2, 'commentaire', 'Profil intéressant, à revoir', 'en_attente_validation') returning id as v`, [c, r]);
  const file = await un<Json[]>(`select fn_admin_commentaires_a_relire($1) as v`, [fondateur]);
  assert.equal(file.find((x) => x.id === com)?.entreprise, 'Sahel BTP');
  await db.query(`select fn_admin_prendre_commentaire($1, $2)`, [fondateur, com]);
  assert.equal((await un<Json[]>(`select fn_admin_commentaires_a_relire($1) as v`, [fondateur])).find((x) => x.id === com)?.responsable, 'Fondateur');
  await db.query(`select fn_admin_decider_commentaire($1, $2, true, null)`, [fondateur, com]);
  assert.equal(await un(`select commentaire_filtre_statut as v from reactions_profil where id = $1`, [com]), 'ok');
  assert.equal(await un(`select decision as v from moderation_commentaires where reaction_id = $1`, [com]), 'transmis');
  assert.equal(Number(await un(`select count(*) as v from journal_admin where action = 'transmettre_commentaire'`)), 1);
  await assert.rejects(() => db.query(`select fn_admin_decider_commentaire($1, $2, false, null)`, [fondateur, com]), /déjà traité/);
  const espace = await un<Json>(`select fn_espace_candidat($1) as v`, [c]);
  assert.equal(espace.commentaires[0].texte, 'Profil intéressant, à revoir');
  const sansDroit = await un<string>(`select fn_admin_creer_utilisateur($1, 'm@example.test', 'Moderateur', array['console.lire']) as v`, [fondateur]);
  await assert.rejects(() => db.query(`select fn_admin_commentaires_a_relire($1)`, [sansDroit]), /commentaires\.moderer/);
});

test('F3 (console) : un avoir réservé par une commande en attente n’est pas compté comme utilisé', async () => {
  const indicateurs = async () => {
    const r = await db.query<{ indicateur: string; montant: string }>(
      `select indicateur, montant from fn_admin_tableau_de_bord($1, now() - interval '1 day', now() + interval '1 day')`, [fondateur]);
    const m = (i: string) => Number(r.rows.find((l) => l.indicateur === i)?.montant ?? 0);
    return { utilises: m('avoirs_utilises'), reserves: m('avoirs_reserves') };
  };
  const avant = await indicateurs();
  const c = await candidat();
  await avoirDe500(c);
  const a = await commander(c, ['simulation_entretien']);
  const reserve = await indicateurs();
  assert.equal(reserve.utilises, avant.utilises, 'réservation non comptée comme utilisée');
  assert.equal(reserve.reserves, avant.reserves + 500, 'réservation comptée à part');
  assert.equal(await confirmer(a), 'reussi');
  const paye = await indicateurs();
  assert.equal(paye.utilises, avant.utilises + 500, 'utilisé une fois la commande payée');
  assert.equal(paye.reserves, avant.reserves, 'plus réservé');
});
