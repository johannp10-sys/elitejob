import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Lot 2 Finance, phase 4 : ce que chaque service rapporte (migration 20261107040000_etats_financiers.sql).
// Montants calculés à la main :
//   T1 cv_personnalise CI  4 900  wave, sans relevé   -> estimé  : 2 % + 25 = 123  -> net 4 777
//   T2 cv_personnalise CI  4 900  orange, avec relevé -> réel    : frais 150       -> net 4 750
//   T3 lettre_motivation SN 3 900 sans moyen          -> estimé  : 3 % = 117       -> net 3 783
//   T4 analyse_multi_cv CI 36 000 (30 CV, recruteur)  -> estimé  : 3 % = 1 080     -> net 34 920
//   T5 cv_personnalise CI  4 900  en attente          -> hors revenus
//   T6 cv_personnalise CI  4 900  agrégateur démo     -> simulée, hors revenus réels
//   T7 cv_personnalise NG  5 000 NGN                  -> aucun barème NGN : « barème non renseigné »

let db: PGlite;
let fondateur: string;
let compta: string;
let sansDroit: string;
let candidatA: string;
let candidatB: string;
let entreprise: string;

const DEBUT = `now() - interval '1 day'`;
const FIN = `now() + interval '1 day'`;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  compta = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'compta@example.test', 'Compta', '{finance.lire}'::text[]) as id`, [fondateur])).rows[0].id;
  sansDroit = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'sans@example.test', 'Sans', '{}'::text[]) as id`, [fondateur])).rows[0].id;

  candidatA = await insererCandidat(db, 1);
  candidatB = await insererCandidat(db, 2);
  await db.query(`update candidats set nom = 'Kone', prenoms = 'Awa', consentement_non_remboursement = true where id = $1`, [candidatA]);
  await db.query(`update candidats set nom = 'Traore', prenoms = 'Issa', consentement_non_remboursement = true where id = $1`, [candidatB]);
  entreprise = (await db.query<{ id: string }>(
    `insert into entreprises (nom, consentement_non_remboursement) values ('Société Test SA', true) returning id`)).rows[0].id;

  await db.query(`insert into agregateurs (code, nom, mode) values ('agregateur_reel', 'Agrégateur réel', 'reel')`);
  await db.query(`select fn_admin_ajouter_pays($1, 'NG', 'Nigeria', 'NGN', null, '+234')`, [fondateur]);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agregateur_reel', 'NG')`);
  await db.query(`insert into baremes_frais (agregateur, moyen_paiement, devise, taux_pct, montant_fixe, valide_depuis)
                  values ('agregateur_reel', 'wave', 'XOF', 2, 25, '2026-01-01T00:00:00Z'), ('agregateur_reel', '*', 'XOF', 3, 0, '2026-01-01T00:00:00Z')`);

  const tx = (client: { candidat?: string; entreprise?: string }, type: string, produit: string, montant: number, pays: string,
             agregateur: string, moyen: string | null, statut: string, ref: string, quantite = 1) =>
    db.query(
      `insert into transactions (candidat_id, entreprise_id, type, produit, montant_du, pays, agregateur, moyen_paiement, statut, reference_paiement, quantite)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [client.candidat ?? null, client.entreprise ?? null, type, produit, montant, pays, agregateur, moyen, statut, ref, quantite]);

  await tx({ candidat: candidatA }, 'redaction', 'cv_personnalise', 4900, 'CI', 'agregateur_reel', 'wave', 'reussi', 'T1');
  await tx({ candidat: candidatB }, 'redaction', 'cv_personnalise', 4900, 'CI', 'agregateur_reel', 'orange_money', 'reussi', 'T2');
  await tx({ candidat: candidatA }, 'redaction', 'lettre_motivation', 3900, 'SN', 'agregateur_reel', null, 'reussi', 'T3');
  await tx({ entreprise }, 'analyse_multi_cv', 'analyse_multi_cv', 36000, 'CI', 'agregateur_reel', 'visa', 'reussi', 'T4', 30);
  await tx({ candidat: candidatB }, 'redaction', 'cv_personnalise', 4900, 'CI', 'agregateur_reel', 'wave', 'en_attente', 'T5');
  await tx({ candidat: candidatA }, 'redaction', 'cv_personnalise', 4900, 'CI', 'demo', 'wave', 'reussi', 'T6');
  await tx({ candidat: candidatA }, 'redaction', 'cv_personnalise', 5000, 'NG', 'agregateur_reel', 'card', 'reussi', 'T7');
  await db.query(`insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut, devise)
                  values ('agregateur_reel', 'T2', now(), 4900, 150, 4750, 'reussi', 'XOF')`);
});
after(async () => { await db.close(); });

interface Revenu {
  devise: string; produit: string; pays: string; nb: string; quantite: string; brut: string; frais: string;
  net_attendu: string; nb_reel: string; nb_estime: string; nb_sans_bareme: string;
}
const revenus = async (extra = '') =>
  (await db.query<Revenu>(`select * from fn_admin_revenus_par_service($1, ${DEBUT}, ${FIN}${extra})`, [compta])).rows;
const cle = (r: Revenu) => `${r.devise}|${r.produit}|${r.pays}`;
const num = (v: string) => Number(v);

test('ce que chaque service rapporte : brut, frais, net attendu, réel ou estimé, par service et par pays', async () => {
  const lignes = Object.fromEntries((await revenus()).map((r) => [cle(r), r]));
  assert.equal(Object.keys(lignes).length, 4);                        // ni T5 (en attente) ni T6 (simulée)

  const cv = lignes['XOF|cv_personnalise|CI'];
  assert.deepEqual([num(cv.nb), num(cv.brut), num(cv.frais), num(cv.net_attendu), num(cv.nb_reel), num(cv.nb_estime), num(cv.nb_sans_bareme)],
    [2, 9800, 273, 9527, 1, 1, 0]);

  const lettre = lignes['XOF|lettre_motivation|SN'];
  assert.deepEqual([num(lettre.brut), num(lettre.frais), num(lettre.net_attendu), num(lettre.nb_estime)], [3900, 117, 3783, 1]);

  const analyse = lignes['XOF|analyse_multi_cv|CI'];
  assert.deepEqual([num(analyse.nb), num(analyse.quantite), num(analyse.brut), num(analyse.frais), num(analyse.net_attendu)],
    [1, 30, 36000, 1080, 34920]);

  const naira = lignes['NGN|cv_personnalise|NG'];                      // jamais additionné aux XOF
  assert.deepEqual([num(naira.brut), num(naira.frais), num(naira.net_attendu), num(naira.nb_sans_bareme)], [5000, 0, 0, 1]);
});

test('filtres : un ou plusieurs services, un ou plusieurs pays, type de client', async () => {
  const unService = await revenus(`, null, array['cv_personnalise']`);
  assert.deepEqual(unService.map(cle).sort(), ['NGN|cv_personnalise|NG', 'XOF|cv_personnalise|CI']);
  const deuxPays = await revenus(`, array['CI', 'SN']`);
  assert.deepEqual(deuxPays.map(cle).sort(), ['XOF|analyse_multi_cv|CI', 'XOF|cv_personnalise|CI', 'XOF|lettre_motivation|SN']);
  const croise = await revenus(`, array['CI'], array['cv_personnalise']`);
  assert.deepEqual(croise.map(cle), ['XOF|cv_personnalise|CI']);
  const recruteurs = await revenus(`, null, null, 'recruteur'`);
  assert.deepEqual(recruteurs.map(cle), ['XOF|analyse_multi_cv|CI']);
});

test('transactions simulées : exclues des revenus réels, visibles à part', async () => {
  const simulees = await revenus(`, null, null, null, true`);
  assert.deepEqual(simulees.map(cle), ['XOF|cv_personnalise|CI']);
  assert.equal(num(simulees[0].brut), 4900);
  assert.equal(num(simulees[0].nb_sans_bareme), 1);                   // aucun barème pour l'agrégateur de démonstration
});

test('barème datée : une version future ne change pas un paiement passé ; une version passée s\'applique', async () => {
  await db.query(`insert into baremes_frais (agregateur, moyen_paiement, devise, taux_pct, montant_fixe, valide_depuis)
                  values ('agregateur_reel', '*', 'XOF', 10, 0, '2099-01-01T00:00:00Z')`);
  const lettre = (await revenus(`, array['SN']`))[0];
  assert.equal(num(lettre.frais), 117);                               // inchangé
});

test('état des paiements : statuts et quantités par devise, service, pays et type d\'utilisateur', async () => {
  const r = await db.query<{ devise: string; produit: string; pays: string; type_utilisateur: string; statut: string; nb: string; quantite: string; montant: string }>(
    `select * from fn_admin_etat_paiements($1, ${DEBUT}, ${FIN})`, [compta]);
  const ligne = (produit: string, pays: string, type: string, statut: string) =>
    r.rows.find((l) => l.produit === produit && l.pays === pays && l.type_utilisateur === type && l.statut === statut);
  assert.equal(num(ligne('cv_personnalise', 'CI', 'candidat', 'reussi')!.nb), 2);
  assert.equal(num(ligne('cv_personnalise', 'CI', 'candidat', 'reussi')!.montant), 9800);
  assert.equal(num(ligne('cv_personnalise', 'CI', 'candidat', 'en_attente')!.nb), 1);
  assert.equal(num(ligne('analyse_multi_cv', 'CI', 'recruteur', 'reussi')!.quantite), 30);
  assert.equal(ligne('cv_personnalise', 'NG', 'candidat', 'reussi')!.devise, 'NGN');
});

test('liste des paiements : un ou plusieurs pays et services, nom du client, frais, source ; consultation journalisée', async () => {
  const l = await db.query<{ client_nom: string; produit: string; montant: string; frais: string; source_frais: string; pays: string; simulee: boolean }>(
    `select * from fn_admin_liste_paiements($1, ${DEBUT}, ${FIN}, array['CI', 'SN'], array['cv_personnalise', 'lettre_motivation'], 'reussi')`, [compta]);
  assert.equal(l.rows.length, 3);                                     // T1, T2, T3 (T6 simulée exclue)
  assert.ok(l.rows.every((r) => !r.simulee));
  assert.deepEqual(l.rows.map((r) => r.client_nom).sort(), ['Awa Kone', 'Awa Kone', 'Issa Traore']);
  const t2 = l.rows.find((r) => r.client_nom === 'Issa Traore')!;
  assert.deepEqual([num(t2.montant), num(t2.frais), t2.source_frais], [4900, 150, 'reel']);
  const j = await db.query(`select 1 from journal_admin where action = 'liste_paiements_consultee' and acteur_id = $1`, [compta]);
  assert.ok(j.rows.length >= 1);
});

test('versements : ce que l\'agrégateur doit remettre, comparé au versé, par devise', async () => {
  await db.query(`insert into versements_agregateur (agregateur, reference_versement, date_versement, periode_debut, periode_fin, montant, devise)
                  values ('agregateur_reel', 'V1', now(), now() - interval '1 day', now() + interval '1 day', 9000, 'XOF')`);
  const s = await db.query<{ agregateur: string; devise: string; brut: string; frais: string; net_attendu: string; verse: string; ecart: string; nb_sans_bareme: string }>(
    `select * from fn_admin_synthese_versements($1, ${DEBUT}, ${FIN}, 'agregateur_reel')`, [compta]);
  const parDevise = Object.fromEntries(s.rows.map((r) => [r.devise, r]));
  const xof = parDevise['XOF'];
  assert.deepEqual([num(xof.brut), num(xof.frais), num(xof.net_attendu), num(xof.verse), num(xof.ecart)],
    [49700, 1470, 48230, 9000, 9000 - 48230]);
  const ngn = parDevise['NGN'];
  assert.deepEqual([num(ngn.brut), num(ngn.net_attendu), num(ngn.verse), num(ngn.nb_sans_bareme)], [5000, 0, 0, 1]);
});

test('droit finance.lire requis pour tous les états', async () => {
  const appels = [
    `select * from fn_admin_revenus_par_service($1, ${DEBUT}, ${FIN})`,
    `select * from fn_admin_etat_paiements($1, ${DEBUT}, ${FIN})`,
    `select * from fn_admin_liste_paiements($1, ${DEBUT}, ${FIN})`,
    `select * from fn_admin_synthese_versements($1, ${DEBUT}, ${FIN})`,
  ];
  for (const sql of appels) {
    await assert.rejects(() => db.query(sql, [sansDroit]), /Droit finance.lire requis/);
  }
});
