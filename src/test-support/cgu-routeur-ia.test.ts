import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';

// Étape 1 du plan de relance (PLAN_RELANCE.md §7, DT-017, DT-022) :
// versions et acceptations des CGU, création de compte candidat, routes et journal de l'IA.

let db: PGlite;
let admin: string;
let sansDroit: string;

const EMPREINTE = 'a'.repeat(64);

before(async () => {
  db = await creerBaseDeTest();
  admin = (await db.query<{ id: string }>(`select fn_creer_super_admin('admin@t.local', 'Admin') as id`)).rows[0].id;
  sansDroit = (
    await db.query<{ id: string }>(
      `select fn_admin_creer_utilisateur($1, 'agent@t.local', 'Agent', array['prix.lire']) as id`,
      [admin]
    )
  ).rows[0].id;
});

after(async () => {
  await db.close();
});

async function publier(
  acteur: string,
  o: { public?: string; pays?: string | null; version: string; clauseIa?: boolean; enVigueurLe?: string }
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `select fn_admin_publier_version_cgu($1, $2, $3, $4, $5, $6, $7::timestamptz) as id`,
    [acteur, o.public ?? 'candidat', o.pays ?? null, o.version, EMPREINTE, o.clauseIa ?? true, o.enVigueurLe ?? null]
  );
  return r.rows[0].id;
}

async function creerCompte(versionId: string, n: number, extra: { pays?: string | null; email?: string } = {}): Promise<string> {
  const suffixe = String(n).padStart(6, '0');
  const r = await db.query<{ id: string }>(
    `select fn_creer_compte_candidat(
       $1::jsonb, $2::uuid, $3::inet, $4) as id`,
    [
      JSON.stringify({
        telephone: `+226${suffixe}`,
        numero_whatsapp: `+226${suffixe}`,
        email: extra.email ?? `cgu${suffixe}@t.local`,
        civilite: 'mr',
        nom: 'Sawadogo',
        prenoms: 'Issa',
        date_naissance: '1992-05-04',
        lieu_naissance: 'Ouagadougou',
        nationalite: 'BF',
        statut_matrimonial: 'celibataire',
        pays_residence_declare: extra.pays === undefined ? 'BF' : extra.pays,
      }),
      versionId,
      '196.28.10.1',
      'Navigateur de test',
    ]
  );
  return r.rows[0].id;
}

test('publier une version des CGU exige le droit cgu.publier', async () => {
  await assert.rejects(() => publier(sansDroit, { version: 'refus' }), /cgu\.publier/);
});

test('une version publiée ne se modifie ni ne se supprime', async () => {
  const id = await publier(admin, { version: 'immuable-1' });
  await assert.rejects(() => db.query(`update versions_cgu set version = 'x' where id = $1`, [id]), /ajout seul/);
  await assert.rejects(() => db.query(`delete from versions_cgu where id = $1`, [id]), /ajout seul/);
});

test('empreinte du texte : SHA-256 en hexadécimal obligatoire', async () => {
  await assert.rejects(
    () =>
      db.query(`select fn_admin_publier_version_cgu($1, 'candidat', null, 'mauvaise', 'abc', true, null)`, [admin]),
    /chk_versions_cgu_empreinte/
  );
});

test('version en vigueur : celle du pays avant la version commune, jamais une version future', async () => {
  const commune = await publier(admin, { version: 'commune-1', enVigueurLe: '2026-01-01T00:00:00Z' });
  const senegal = await publier(admin, { version: 'sn-1', pays: 'SN', enVigueurLe: '2026-01-02T00:00:00Z' });
  await publier(admin, { version: 'sn-futur', pays: 'SN', enVigueurLe: '2099-01-01T00:00:00Z' });

  const sn = await db.query<{ id: string }>(`select (fn_version_cgu_en_vigueur('candidat', 'SN')).id as id`);
  assert.equal(sn.rows[0].id, senegal);
  const ml = await db.query<{ id: string }>(`select (fn_version_cgu_en_vigueur('candidat', 'ML')).id as id`);
  const sansPays = await db.query<{ id: string }>(`select (fn_version_cgu_en_vigueur('candidat', null)).id as id`);
  assert.notEqual(ml.rows[0].id, senegal);
  assert.equal(ml.rows[0].id, sansPays.rows[0].id);
  assert.ok(commune);
});

test('compte candidat : refusé sans la version des CGU en vigueur', async () => {
  const recruteur = await publier(admin, { public: 'recruteur', version: 'rec-1' });
  await assert.rejects(() => creerCompte(recruteur, 1), /CGU/);
  const ancienne = await publier(admin, { version: 'ancienne', pays: 'NE', enVigueurLe: '2026-01-01T00:00:00Z' });
  await publier(admin, { version: 'nouvelle', pays: 'NE', enVigueurLe: '2026-02-01T00:00:00Z' });
  await assert.rejects(() => creerCompte(ancienne, 2, { pays: 'NE' }), /CGU/);
  await assert.rejects(
    () => db.query(`select fn_creer_compte_candidat('{}'::jsonb, null, '1.1.1.1', null)`),
    /CGU/
  );
});

test('compte candidat : candidat et acceptation créés ensemble', async () => {
  const version = (await db.query<{ id: string }>(`select (fn_version_cgu_en_vigueur('candidat', 'BF')).id as id`)).rows[0].id;
  const candidat = await creerCompte(version, 10);
  const acc = await db.query<{ version_id: string; adresse_ip: string; appareil: string }>(
    `select version_id, host(adresse_ip) as adresse_ip, appareil from acceptations_cgu where candidat_id = $1`,
    [candidat]
  );
  assert.equal(acc.rows.length, 1);
  assert.equal(acc.rows[0].version_id, version);
  assert.equal(acc.rows[0].adresse_ip, '196.28.10.1');

  // Échec de création (e-mail déjà pris) : aucune acceptation orpheline.
  const avant = (await db.query<{ n: number }>(`select count(*)::int as n from acceptations_cgu`)).rows[0].n;
  await assert.rejects(() => creerCompte(version, 11, { email: 'cgu000010@t.local' }), /duplicate|unique/i);
  const apres = (await db.query<{ n: number }>(`select count(*)::int as n from acceptations_cgu`)).rows[0].n;
  assert.equal(apres, avant);
});

test('une acceptation ne se modifie ni ne se supprime', async () => {
  const version = (await db.query<{ id: string }>(`select (fn_version_cgu_en_vigueur('candidat', 'BF')).id as id`)).rows[0].id;
  const candidat = await creerCompte(version, 20);
  await assert.rejects(() => db.query(`delete from acceptations_cgu where candidat_id = $1`, [candidat]), /ajout seul/);
  await assert.rejects(
    () => db.query(`update acceptations_cgu set appareil = 'x' where candidat_id = $1`, [candidat]),
    /ajout seul/
  );
});

test('analyse IA autorisée seulement si la version acceptée contient la clause IA', async () => {
  await publier(admin, { version: 'ci-sans-ia', pays: 'CI', clauseIa: false, enVigueurLe: '2026-03-01T00:00:00Z' });
  const sansIa = (await db.query<{ id: string }>(`select (fn_version_cgu_en_vigueur('candidat', 'CI')).id as id`)).rows[0].id;
  const c1 = await creerCompte(sansIa, 30, { pays: 'CI' });
  const r1 = await db.query<{ ok: boolean }>(`select fn_analyse_ia_autorisee($1) as ok`, [c1]);
  assert.equal(r1.rows[0].ok, false);

  const version = (await db.query<{ id: string }>(`select (fn_version_cgu_en_vigueur('candidat', 'BF')).id as id`)).rows[0].id;
  const c2 = await creerCompte(version, 31);
  const r2 = await db.query<{ ok: boolean }>(`select fn_analyse_ia_autorisee($1) as ok`, [c2]);
  assert.equal(r2.rows[0].ok, true);

  const r3 = await db.query<{ ok: boolean }>(`select fn_analyse_ia_autorisee(gen_random_uuid()) as ok`);
  assert.equal(r3.rows[0].ok, false);
});

test('routes IA : Flash par défaut, Pro pour les tâches difficiles, escalade jamais vers un modèle sans images pour une image', async () => {
  const routes = await db.query<{ tache: string; difficulte: string; modele_principal: string; modele_escalade: string | null; avec_image: boolean }>(
    `select tache, difficulte, modele_principal, modele_escalade, avec_image from routes_ia`
  );
  assert.ok(routes.rows.length >= 8);
  for (const r of routes.rows) {
    if (r.difficulte === 'difficile') assert.equal(r.modele_principal, 'deepseek-v4-pro', r.tache);
    else assert.equal(r.modele_principal, 'deepseek-flash', r.tache);
    if (r.avec_image) assert.equal(r.modele_escalade, null, r.tache);
  }
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_route_ia($1, 'analyse-diplome', 'moyen', 'deepseek-flash', 'deepseek-v4-pro', null, 2000, 60000, true)`, [admin]),
    /images/
  );
});

test('routes IA : modification réservée au droit ia.routes.modifier, historisée, suppression interdite', async () => {
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_route_ia($1, 'score-compatibilite', 'moyen', 'deepseek-flash', null, null, 2000, 60000, true)`, [sansDroit]),
    /ia\.routes\.modifier/
  );
  await db.query(
    `select fn_admin_modifier_route_ia($1, 'score-compatibilite', 'moyen', 'deepseek-flash', 'deepseek-v4-pro', null, 1500, 45000, true)`,
    [admin]
  );
  const h = await db.query<{ n: number }>(
    `select count(*)::int as n from historique_routes_ia where tache = 'score-compatibilite' and modifie_par = $1`,
    [admin]
  );
  assert.equal(h.rows[0].n, 1);
  await assert.rejects(() => db.query(`delete from routes_ia where tache = 'score-compatibilite'`), /supprim/);
  await assert.rejects(
    () => db.query(`select fn_admin_modifier_route_ia($1, 'score-compatibilite', 'moyen', 'modele-inconnu', null, null, 1500, 45000, true)`, [admin]),
    /foreign key|clé étrangère|modele/i
  );
});

test('journal des appels IA : coût estimé (doublé aux heures de pointe), ajout seul, aucun contenu', async () => {
  // Mardi 15/12/2026 12:00 UTC : hors pointe. Mardi 02:00 UTC : pointe.
  await db.query(
    `insert into journal_appels_ia (tache, agent, modele, role, resultat, jetons_entree, jetons_sortie, duree_ms, appele_le)
     values ('analyse-cv-niveau1', '#1', 'deepseek-flash', 'principal', 'ok', 1000000, 1000000, 900, '2026-12-15T12:00:00Z'),
            ('analyse-cv-niveau1', '#1', 'deepseek-flash', 'principal', 'ok', 1000000, 1000000, 900, '2026-12-15T02:00:00Z')`
  );
  const couts = await db.query<{ cout: string }>(
    `select cout_estime_usd::text as cout from journal_appels_ia where tache = 'analyse-cv-niveau1' order by appele_le desc`
  );
  assert.equal(Number(couts.rows[0].cout), 0.75);
  assert.equal(Number(couts.rows[1].cout), 1.5);
  await assert.rejects(() => db.query(`delete from journal_appels_ia`), /ajout seul/);

  const colonnes = await db.query<{ column_name: string }>(
    `select column_name from information_schema.columns where table_name = 'journal_appels_ia'`
  );
  const noms = colonnes.rows.map((c) => c.column_name);
  for (const interdit of ['contenu', 'prompt', 'reponse', 'candidat_id']) {
    assert.ok(!noms.includes(interdit), interdit);
  }
});

test('acceptation directe d\'une version pas encore en vigueur : refusée', async () => {
  const future = await publier(admin, { version: 'bf-futur', pays: 'BF', enVigueurLe: '2099-01-01T00:00:00Z' });
  const version = (await db.query<{ id: string }>(`select (fn_version_cgu_en_vigueur('candidat', 'BF')).id as id`)).rows[0].id;
  const candidat = await creerCompte(version, 40);
  await assert.rejects(
    () =>
      db.query(`insert into acceptations_cgu (candidat_id, version_id, adresse_ip) values ($1, $2, '1.2.3.4')`, [
        candidat,
        future,
      ]),
    /pas encore en vigueur/
  );
});

test('routes IA : une modification sans changement n\'ajoute rien à l\'historique', async () => {
  const avant = (await db.query<{ n: number }>(`select count(*)::int as n from historique_routes_ia`)).rows[0].n;
  await db.query(
    `select fn_admin_modifier_route_ia($1, 'reponse-faq', 'simple', 'deepseek-flash', null, null, 500, 30000, true)`,
    [admin]
  );
  const apres = (await db.query<{ n: number }>(`select count(*)::int as n from historique_routes_ia`)).rows[0].n;
  assert.equal(apres, avant);
});
