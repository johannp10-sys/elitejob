import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';

// Analyse multi-CV : grille dégressive modifiable par l'administrateur, historisée.
// Platinium : prix unique, accès API, analyse illimitée, 2 utilisateurs inclus.

let db: PGlite;
before(async () => { db = await creerBaseDeTest(); });
after(async () => { await db.close(); });

async function prixTotal(n: number): Promise<number> {
  const r = await db.query<{ p: string }>('select fn_prix_analyse_multi_cv($1) as p', [n]);
  return Number(r.rows[0].p);
}

test('analyse multi-CV : prix progressif par tranches de 50 (F1, DT-051), volume hors grille refusé', async () => {
  // Chaque CV paie le prix de sa tranche : 1-50 à 1 200 F, 51-100 à 900 F, 101-150 à 800 F...
  assert.equal(await prixTotal(3), 3600);
  assert.equal(await prixTotal(30), 36000);
  assert.equal(await prixTotal(50), 60000);
  assert.equal(await prixTotal(51), 60900);
  assert.equal(await prixTotal(100), 105000);
  assert.equal(await prixTotal(101), 105800);
  assert.equal(await prixTotal(250), 217500);
  assert.equal(await prixTotal(500), 361250);
  await assert.rejects(() => prixTotal(501), /hors grille/);
  await assert.rejects(() => prixTotal(0), /hors grille/);
});

test('analyse multi-CV : le total augmente à chaque CV ajouté, de 1 à 500 (aucune chute au changement de tranche)', async () => {
  const r = await db.query<{ n: number; p: string }>(
    'select n, fn_prix_analyse_multi_cv(n) as p from generate_series(1, 500) as n order by n');
  let precedent = 0;
  for (const ligne of r.rows) {
    const total = Number(ligne.p);
    assert.ok(total > precedent, `total de ${ligne.n} CV (${total}) <= total de ${ligne.n - 1} CV (${precedent})`);
    precedent = total;
  }
});

test('analyse multi-CV : 10 tranches de 50 CV, de 1 à 500', async () => {
  const r = await db.query<{ min_cv: number; max_cv: number; prix_par_cv: string }>(
    'select min_cv, max_cv, prix_par_cv from grille_analyse_multi_cv order by min_cv');
  assert.deepEqual(
    r.rows.map((l) => [l.min_cv, l.max_cv, Number(l.prix_par_cv)]),
    [[1, 50, 1200], [51, 100, 900], [101, 150, 800], [151, 200, 750], [201, 250, 700],
     [251, 300, 650], [301, 350, 600], [351, 400, 575], [401, 450, 550], [451, 500, 500]]);
});

test('analyse multi-CV : cohérence vérifiée au commit (chevauchement, prix croissant, trou entre tranches)', async () => {
  await assert.rejects(
    () => db.exec(`update grille_analyse_multi_cv set prix_par_cv = 9000 where min_cv = 451`),
    /ne peut pas augmenter/
  );
  await assert.rejects(
    () => db.exec(`insert into grille_analyse_multi_cv (min_cv, max_cv, prix_par_cv) values (10, 30, 1000)`),
    /chevauchent/
  );
  await assert.rejects(
    () => db.exec(`delete from grille_analyse_multi_cv where min_cv = 51`),
    /se suivre/
  );
  await assert.rejects(
    () => db.exec(`update grille_analyse_multi_cv set min_cv = 2 where min_cv = 1`),
    /se suivre/
  );
});

test('Platinium : 1 900 000 F dans les deux paliers, illimité, accès API, analyse illimitée, 2 utilisateurs', async () => {
  const r = await db.query<{
    prix: string; quota_cv_30j: number | null; quota_illimite: boolean;
    acces_api: boolean; analyse_multi_cv_illimitee: boolean; utilisateurs_inclus: number;
  }>(`select prix, quota_cv_30j, quota_illimite, acces_api, analyse_multi_cv_illimitee, utilisateurs_inclus
        from grille_tarifaire where produit = 'abonnement_platinium'`);
  assert.equal(r.rows.length, 2);
  for (const l of r.rows) {
    assert.equal(Number(l.prix), 1900000);
    assert.equal(l.quota_cv_30j, null);
    assert.ok(l.quota_illimite && l.acces_api && l.analyse_multi_cv_illimitee);
    assert.equal(l.utilisateurs_inclus, 2);
  }
  const ancien = await db.query(`select 1 from grille_tarifaire where produit = 'abonnement_api'`);
  assert.equal(ancien.rows.length, 0);
  await assert.rejects(
    () => db.exec(`update grille_tarifaire set prix = 1500000 where produit = 'abonnement_platinium' and palier_pays = 'palier_2'`),
    /même prix/
  );
});

test('Platinium : un troisième utilisateur est refusé ; les autres abonnements ne sont pas limités', async () => {
  const e = await db.query<{ id: string }>(`insert into entreprises (nom) values ('Test SA') returning id`);
  const id = e.rows[0].id;
  const ajouter = (abo: string) =>
    db.query(`insert into comptes_recruteurs (entreprise_id, abonnement_palier) values ($1, $2)`, [id, abo]);
  await ajouter('abonnement_platinium');
  await ajouter('abonnement_platinium');
  await assert.rejects(() => ajouter('abonnement_platinium'), /2 utilisateur\(s\) maximum/);
  await ajouter('abonnement_bronze');
  await ajouter('abonnement_bronze');
  await ajouter('abonnement_bronze');
});

test('admin : modifie plusieurs prix en une transaction ; tout est historisé avec son identifiant', async () => {
  await db.exec(`begin; set local app.admin_id = 'admin-1';
    update grille_analyse_multi_cv set prix_par_cv = prix_par_cv + 100;
    update grille_tarifaire set prix = 5100 where produit = 'revelation_profil' and palier_pays = 'palier_1';
    update grille_tarifaire set prix = 5100 where produit = 'revelation_profil' and palier_pays = 'palier_2';
    commit;`);
  assert.equal(await prixTotal(3), 3900);
  // 10 tranches + 2 lignes de la grille, toutes au nom de l'administrateur.
  const h = await db.query<{ n: string }>(
    `select count(*) as n from historique_prix where ancien_prix is not null and modifie_par = 'admin-1'`);
  assert.equal(Number(h.rows[0].n), 12);
});
