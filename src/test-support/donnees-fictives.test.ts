import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Phase 6 (DT-019) : jeu de données fictives pour la démonstration.
// Le script est rejoué tel quel sur la base de test (vraies migrations) : il passe par les
// mêmes fonctions qu'un vrai client (facture, confirmation de l'agrégateur), lit les prix
// dans la grille, et tout ce qu'il crée est marqué simulé, hors des revenus réels.

const SCRIPT = readFileSync(
  fileURLToPath(new URL('../../supabase/demo/donnees_fictives.sql', import.meta.url)), 'utf8');
const PERIODE = `now() - interval '1 day', now() + interval '1 day'`;

async function baseChargee(): Promise<PGlite> {
  const db = await creerBaseDeTest();
  await db.exec(SCRIPT);
  return db;
}

async function compter(db: PGlite, sql: string): Promise<number> {
  return Number((await db.query<{ n: string }>(sql)).rows[0].n);
}

async function superAdmin(db: PGlite): Promise<string> {
  return (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
}

test('le script crée candidats, entreprises, commandes, abonnements et révélations fictifs', async () => {
  const db = await baseChargee();
  try {
    assert.equal(await compter(db, `select count(*) as n from candidats where email like '%@elitejob.example'`), 30);
    assert.equal(await compter(db, `select count(*) as n from candidats where email not like '%@elitejob.example'`), 0);
    assert.equal(await compter(db, `select count(*) as n from entreprises where nom like '%(démo)'`), 10);
    assert.equal(await compter(db, `select count(distinct pays_residence_declare) as n from candidats`), 5);
    assert.equal(await compter(db, `select count(distinct palier_paye) as n from candidats`), 4);
    assert.ok(await compter(db, `select count(*) as n from candidats where visible_recruteur`) >= 5);
    assert.ok(await compter(db, `select count(*) as n from commandes where statut = 'reussi'`) >= 20);
    assert.ok(await compter(db, `select count(*) as n from commandes where statut = 'en_attente'`) >= 3);
    assert.ok(await compter(db, `select count(*) as n from abonnements_recruteurs`) >= 5);
    assert.ok(await compter(db, `select count(*) as n from revelations_profil where abonnement_id is not null`) >= 1);
    assert.ok(await compter(db, `select count(*) as n from revelations_profil where transaction_id is not null`) >= 1);
    assert.ok(await compter(db, `select count(*) as n from profils_candidats`) === 30);
  } finally {
    await db.close();
  }
});

test('tout est simulé : revenus réels à zéro, la console montre les paiements simulés à part', async () => {
  const db = await baseChargee();
  try {
    assert.equal(await compter(db, `select count(*) as n from commandes where not simulee`), 0);
    assert.equal(await compter(db, `select count(*) as n from transactions where not simulee`), 0);
    const admin = await superAdmin(db);
    const reels = await db.query(`select * from fn_admin_revenus_par_service($1, ${PERIODE})`, [admin]);
    assert.equal(reels.rows.length, 0, 'aucun revenu réel');
    const simules = await db.query(`select * from fn_admin_revenus_par_service($1, ${PERIODE}, null, null, null, true)`, [admin]);
    assert.ok(simules.rows.length > 0);
    const tableau = await db.query<{ indicateur: string; nombre: string }>(
      `select indicateur, nombre from fn_admin_tableau_de_bord($1, ${PERIODE})`, [admin]);
    const ind = new Map(tableau.rows.map((r) => [r.indicateur, Number(r.nombre)]));
    assert.ok((ind.get('paiements_simules_reussis') ?? 0) >= 20);
    assert.equal(ind.get('paiements_reussis') ?? 0, 0);
    assert.ok((ind.get('paiements_simules_en_attente') ?? 0) >= 3);
    assert.equal(ind.get('paiements_en_attente') ?? 0, 0);
    assert.equal(ind.get('inscriptions_candidats'), 30);
    const fil = await db.query(`select * from fn_admin_fil_activite($1, now() - interval '1 day', 20)`, [admin]);
    assert.equal(fil.rows.length, 20);
  } finally {
    await db.close();
  }
});

test('les montants suivent la grille : aucun prix écrit dans le script', async () => {
  const db = await creerBaseDeTest();
  try {
    await db.query(`update grille_tarifaire set prix = prix + 100 where produit = 'certif_entreprise'`);
    await db.exec(SCRIPT);
    const ecarts = await compter(db, `
      select count(*) as n from transactions t
        join entreprises e on e.id = t.entreprise_id
        join pays p on p.code = e.tariff_country
        join grille_tarifaire g on g.produit = t.produit and g.palier_pays = p.palier_pays
       where t.produit = 'certif_entreprise' and t.montant_du <> g.prix`);
    assert.equal(ecarts, 0);
    // Produits hors palier candidat (le palier est payé en delta) : montant = prix de la grille.
    const hors = await compter(db, `
      select count(*) as n from transactions t
        join pays p on p.code = t.pays
        join grille_tarifaire g on g.produit = t.produit and g.palier_pays = p.palier_pays
       where t.produit not in ('bronze', 'argent', 'or', 'diamant') and t.montant_du <> g.prix * t.quantite`);
    assert.equal(hors, 0);
    assert.equal(/\b\d+00\b/.test(SCRIPT.replace(/--.*$/gm, '').replace(/'[^']*'/g, "''").replace(/\b1000\)?/g, '')), false,
      'aucun montant (nombre rond) hors commentaires, textes et priorité de l\'agrégateur');
  } finally {
    await db.close();
  }
});

test('refus : déjà chargées, ou base contenant un vrai client', async () => {
  const db = await baseChargee();
  try {
    await assert.rejects(() => db.exec(SCRIPT), /déjà chargées/);
  } finally {
    await db.close();
  }
  const prod = await creerBaseDeTest();
  try {
    await insererCandidat(prod, 1);
    await assert.rejects(() => prod.exec(SCRIPT), /vrais clients/);
    assert.equal(await compter(prod, `select count(*) as n from entreprises`), 0, 'rien n\'a été écrit');
  } finally {
    await prod.close();
  }
  // Base de production d'aujourd'hui : aucun client, mais un super-administrateur.
  const vide = await creerBaseDeTest();
  try {
    await superAdmin(vide);
    await assert.rejects(() => vide.exec(SCRIPT), /vrais clients/);
    assert.equal(await compter(vide, `select count(*) as n from candidats`), 0);
  } finally {
    await vide.close();
  }
});

test('E1 (DT-046) : CGU fictives de recette publiées après l\'administrateur, jamais hors de la démo', async () => {
  const CGU = readFileSync(fileURLToPath(new URL('../../supabase/demo/cgu_fictives.sql', import.meta.url)), 'utf8');
  const vide = await creerBaseDeTest();
  try {
    await assert.rejects(() => vide.exec(CGU), /Base de démonstration introuvable/);
  } finally {
    await vide.close();
  }
  const db = await baseChargee();
  try {
    await assert.rejects(() => db.exec(CGU), /administrateur/);
    await superAdmin(db);
    await db.exec(CGU);
    for (const publicCgu of ['candidat', 'recruteur']) {
      const t = (await db.query<{ t: { version: string; texte: string } }>(
        `select fn_texte_cgu_en_vigueur($1, 'BF') as t`, [publicCgu])).rows[0].t;
      assert.equal(t.version, 'recette-fictive');
      assert.match(t.texte, /aucune valeur juridique/);
    }
  } finally {
    await db.close();
  }
});
