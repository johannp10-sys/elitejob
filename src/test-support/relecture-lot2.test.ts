import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Relecture SQL du lot 2 (10/12/2026) : corrections de la migration 20261210010000.
// Un paiement confirmé par l'agrégateur ne peut jamais être refusé (l'argent est pris) :
// quand l'activation n'a plus de sens, elle est consignée comme anomalie pour l'administrateur.

let db: PGlite;
let fondateur: string;
let indexCandidat = 500;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Test', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agg', 'CI')`);
});
after(async () => { await db.close(); });

async function candidat(options: { palierPaye?: string; palierValide?: string } = {}): Promise<string> {
  indexCandidat += 1;
  const id = await insererCandidat(db, indexCandidat, options);
  await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = 'CI' where id = $1`, [id]);
  return id;
}

async function entreprise(): Promise<string> {
  return (await db.query<{ id: string }>(
    `insert into entreprises (nom, tariff_country, consentement_non_remboursement, certifiee) values ('E', 'CI', true, true) returning id`)).rows[0].id;
}

async function commander(client: { candidat?: string; entreprise?: string }, lignes: object[]): Promise<string> {
  return (await db.query<{ id: string }>(`select fn_creer_commande($1, $2, $3::jsonb, 'wave') as id`,
    [client.candidat ?? null, client.entreprise ?? null, JSON.stringify(lignes)])).rows[0].id;
}

async function confirmer(id: string): Promise<string> {
  const c = (await db.query<{ reference_paiement: string; montant_total: string; devise: string }>(
    `select reference_paiement, montant_total, devise from commandes where id = $1`, [id])).rows[0];
  return (await db.query<{ s: string }>(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, $3, 'wave') as s`,
    [c.reference_paiement, Number(c.montant_total), c.devise])).rows[0].s;
}

async function anomalies(commande: string): Promise<string[]> {
  return (await db.query<{ nature: string }>(
    `select nature from anomalies_paiement where commande_id = $1 order by nature`, [commande])).rows.map((r) => r.nature);
}

test('deux paliers en attente confirmés : le second est payé mais signalé, le palier ne redescend pas', async () => {
  const c = await candidat({ palierPaye: 'bronze' });
  const versOr = await commander({ candidat: c }, [{ produit: 'or' }]);
  const versArgent = await commander({ candidat: c }, [{ produit: 'argent' }]);
  assert.equal(await confirmer(versOr), 'reussi');
  assert.deepEqual(await anomalies(versOr), []);
  assert.equal(await confirmer(versArgent), 'reussi', 'l\'argent est pris : la confirmation n\'est jamais refusée');
  assert.deepEqual(await anomalies(versArgent), ['palier_deja_depasse']);
  const p = await db.query<{ palier_paye: string }>(`select palier_paye from candidats where id = $1`, [c]);
  assert.equal(p.rows[0].palier_paye, 'or');
  const livre = await db.query(`select 1 from fournitures_service f join transactions t on t.id = f.transaction_id
                                 where t.commande_id = $1`, [versArgent]);
  assert.equal(livre.rows.length, 0, 'aucune fourniture : le service n\'a pas été rendu par ce paiement');
});

test('palier inférieur confirmé entre-temps : la montée est appliquée, le delta périmé est signalé', async () => {
  const c = await candidat();
  const versOr = await commander({ candidat: c }, [{ produit: 'or' }]);
  const versBronze = await commander({ candidat: c }, [{ produit: 'bronze' }]);
  await confirmer(versBronze);
  await confirmer(versOr);
  assert.deepEqual(await anomalies(versOr), ['delta_perime']);
  const p = await db.query<{ palier_paye: string }>(`select palier_paye from candidats where id = $1`, [c]);
  assert.equal(p.rows[0].palier_paye, 'or');
});

test('révélation payée : profil devenu invisible = identité non révélée ; déjà révélé = signalé', async () => {
  const e = await entreprise();
  const cible = await candidat({ palierPaye: 'or', palierValide: 'or' });
  const cmd = await commander({ entreprise: e }, [{ produit: 'revelation_profil', cible_candidat_id: cible }]);
  await db.query(`update candidats set palier_valide_actuel = 'argent' where id = $1`, [cible]);  // rétrogradé
  assert.equal(await confirmer(cmd), 'reussi');
  const rev = await db.query(`select 1 from revelations_profil where entreprise_id = $1 and candidat_id = $2`, [e, cible]);
  assert.equal(rev.rows.length, 0, 'anonymat : aucune révélation d\'un profil non visible');
  assert.deepEqual(await anomalies(cmd), ['profil_non_visible']);
  const f = await db.query(`select 1 from fournitures_service where entreprise_id = $1`, [e]);
  assert.equal(f.rows.length, 0);

  const e2 = await entreprise();
  const cible2 = await candidat({ palierPaye: 'or', palierValide: 'or' });
  const cmd2 = await commander({ entreprise: e2 }, [{ produit: 'revelation_profil', cible_candidat_id: cible2 }]);
  const cmd3 = await commander({ entreprise: e2 }, [{ produit: 'revelation_profil', cible_candidat_id: cible2 }]);
  await confirmer(cmd2);
  await confirmer(cmd3);
  assert.deepEqual(await anomalies(cmd3), ['revelation_deja_faite']);
});

test('abonnement dont la ligne de grille a disparu : quota repris d\'un autre palier, signalé, jamais bloqué', async () => {
  const e = await entreprise();
  const cmd = await commander({ entreprise: e }, [{ produit: 'abonnement_bronze' }]);
  const repris = Number((await db.query<{ q: number }>(
    `select quota_cv_30j as q from grille_tarifaire where produit = 'abonnement_bronze' and palier_pays = 'palier_2'`)).rows[0].q);
  await db.query(`delete from grille_tarifaire where produit = 'abonnement_bronze' and palier_pays = 'palier_1'`);
  assert.equal(await confirmer(cmd), 'reussi');
  const a = await db.query<{ quota_cv: number }>(`select quota_cv from abonnements_recruteurs where entreprise_id = $1`, [e]);
  assert.equal(a.rows[0].quota_cv, repris);
  assert.deepEqual(await anomalies(cmd), ['quota_introuvable']);
});

test('console : anomalies comptées et listées, droit console.lire exigé', async () => {
  const t = await db.query<{ indicateur: string; nombre: string }>(
    `select indicateur, nombre from fn_admin_tableau_de_bord($1, now() - interval '1 day', now() + interval '1 day')`, [fondateur]);
  assert.ok(Number(t.rows.find((r) => r.indicateur === 'anomalies_paiement')?.nombre) >= 4);
  assert.equal(t.rows.find((r) => r.indicateur === 'anomalies_paiement_simulees'), undefined, 'aucune anomalie simulée ici');
  await assert.rejects(() => db.query(`truncate anomalies_paiement`));
  const l = await db.query(`select * from fn_admin_anomalies_paiement($1)`, [fondateur]);
  assert.ok(l.rows.length >= 4);
  const sansDroit = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'x@example.test', 'X', '{}'::text[]) as id`, [fondateur])).rows[0].id;
  await assert.rejects(() => db.query(`select * from fn_admin_anomalies_paiement($1)`, [sansDroit]), /console.lire/);
});

test('frais réels répartis sur 3 lignes : la somme retombe exactement sur le relevé', async () => {
  const c = await candidat();
  const cmd = await commander({ candidat: c },
    [{ produit: 'cv_personnalise' }, { produit: 'lettre_motivation' }, { produit: 'mail_recruteur' }]);
  await confirmer(cmd);
  const ref = (await db.query<{ r: string; m: string }>(`select reference_paiement r, montant_total m from commandes where id = $1`, [cmd])).rows[0];
  await db.query(`insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut, devise)
                  values ('agg', $1, now(), $2, 2, $2::numeric - 2, 'reussi', 'XOF')`, [ref.r, ref.m]);
  const f = await db.query<{ f_frais: string }>(
    `select f_frais from fn_transactions_financieres(now() - interval '1 day', now() + interval '1 day') where f_reference = $1`, [ref.r]);
  assert.equal(f.rows.length, 3);
  assert.equal(Math.round(f.rows.reduce((s, l) => s + Number(l.f_frais), 0) * 100), 200, 'arrondis compris');
});

test('agrégateur de démonstration : seul le super-administrateur l\'associe à un pays', async () => {
  const gestionnaire = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'agg@example.test', 'G', '{agregateurs.gerer}'::text[]) as id`, [fondateur])).rows[0].id;
  await assert.rejects(() => db.query(`select fn_admin_associer_agregateur_pays($1, 'demo', 'SN', 1, true)`, [gestionnaire]),
    /super-administrateur/i);
  // Contournement : le super-administrateur met « demo » en secours sur CI ; un gestionnaire
  // désactive l'agrégateur réel de CI, ce qui ferait passer CI sur « demo » : refusé.
  await db.query(`select fn_admin_associer_agregateur_pays($1, 'demo', 'CI', 1000, true)`, [fondateur]);
  await db.query(`select fn_admin_changer_actif_agregateur($1, 'demo', true)`, [fondateur]);
  await assert.rejects(() => db.query(`select fn_admin_associer_agregateur_pays($1, 'agg', 'CI', 1, false)`, [gestionnaire]),
    /super-administrateur/i);
  await assert.rejects(() => db.query(`select fn_admin_changer_actif_agregateur($1, ' AGG ', false)`, [gestionnaire]),
    /super-administrateur/i);
  const actif = await db.query<{ a: string }>(`select fn_agregateur_actif_pour_pays('CI') as a`);
  assert.equal(actif.rows[0].a, 'agg');
  await db.query(`select fn_admin_changer_actif_agregateur($1, 'demo', false)`, [fondateur]);
});

test('codes normalisés dans les fonctions d\'administration ; révélation du quota idempotente (appels successifs)', async () => {
  await db.query(`select fn_admin_modifier_pays($1, ' ci ', 'Côte d''Ivoire', 'XOF', ' Palier_1 ', '+225')`, [fondateur]);
  await assert.rejects(() => db.query(`select fn_admin_modifier_pays($1, 'CI', 'Côte d''Ivoire', null, 'palier_1', '+225')`, [fondateur]),
    /Devise obligatoire/);
  const e = await entreprise();
  await confirmer(await commander({ entreprise: e }, [{ produit: 'abonnement_argent' }]));
  const cible = await candidat({ palierPaye: 'diamant', palierValide: 'diamant' });
  const [a, b] = await Promise.all([
    db.query<{ id: string }>(`select fn_reveler_profil_quota($1, $2) as id`, [e, cible]),
    db.query<{ id: string }>(`select fn_reveler_profil_quota($1, $2) as id`, [e, cible])]);
  assert.equal(a.rows[0].id, b.rows[0].id);
});

test('droits : aucune fonction exécutable par anon, authenticated ni public (rôles Supabase simulés)', async () => {
  const base = await creerBaseDeTest();
  try {
    await base.exec(`create role anon; create role authenticated; create role service_role; create role autre_proprietaire;`);
    // Rejoue le bloc des droits de la migration, maintenant que les rôles Supabase existent.
    const migration = readFileSync(fileURLToPath(
      new URL('../../supabase/migrations/20261210010000_relecture_lot2.sql', import.meta.url)), 'utf8');
    await base.exec(migration.slice(migration.lastIndexOf('do $$')));
    const r = await base.query<{ n: string }>(`
      select count(*) as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
       where s.nspname = 'public' and p.proname like 'fn\\_%'
         and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    assert.equal(Number(r.rows[0].n), 0);
    const s = await base.query<{ ok: boolean }>(
      `select has_function_privilege('service_role', 'fn_confirmer_paiement(text,text,text,numeric,text,text,text)', 'execute') as ok`);
    assert.equal(s.rows[0].ok, true);
    await base.exec(`create function fn_test_nouvelle() returns int language sql as 'select 1'`);
    const n = await base.query<{ ok: boolean }>(`select has_function_privilege('anon', 'fn_test_nouvelle()', 'execute') as ok`);
    assert.equal(n.rows[0].ok, false, 'une fonction créée plus tard n\'est pas non plus exécutable par anon');
  } finally {
    await base.close();
  }
});
