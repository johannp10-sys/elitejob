import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';
import { analyserLotMultiCv, preparerEnvoisMultiCv } from '../agents/analyse-cv/analyse-multi-cv';
import { creerRouteurDeTest, routeDeTest } from '../agents/transversal/agent-22-deepseek/routeur-de-test';
import type { AnalyseMultiCv, StockagePieces } from '../agents/transversal/agent-21-supabase';

// Audit du 19/12/2026, lot 3 « Analyse multi-CV » (migration 20261219030000, DT-048).
// M1 : pas d'analyse à payer sans commande possible. M2/M3 : numéros stables, réservation avant
// l'IA, manquants lus en base. M4 : une seule commande en attente, confirmation tardive livrée
// ou signalée. I3 : suppression tracée, purge des fichiers lus, échoués ou abandonnés.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
let version: string;

async function un<T = Json>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

async function recruteur(email: string, facturable = true): Promise<{ recruteurId: string; entrepriseId: string }> {
  if (!facturable) {
    // Entreprise d'avant DT-053 (pays tarifaire non figé à l'inscription) : cas encore possible en base.
    const entrepriseId = await un<string>(`insert into entreprises (nom) values ('Sahel Routes') returning id as v`);
    const recruteurId = await un<string>(
      `insert into comptes_recruteurs (entreprise_id, email, nom, prenoms) values ($1, $2, 'Sawadogo', 'Issouf') returning id as v`,
      [entrepriseId, email]);
    await db.query(`insert into acceptations_cgu (compte_recruteur_id, version_id, adresse_ip, appareil) values ($1, $2, '10.0.0.1', 'test')`,
      [recruteurId, version]);
    return { recruteurId, entrepriseId };
  }
  const r = await un<{ recruteurId: string; entrepriseId: string }>(
    `select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, 'test') as v`,
    [JSON.stringify({ nom: 'Sahel Routes', pays: 'BF' }), JSON.stringify({ email, nom: 'Sawadogo', prenoms: 'Issouf' }), version]);
  if (facturable) await db.query(`update entreprises set certifiee = true, tariff_country = 'BF' where id = $1`, [r.entrepriseId]);
  return r;
}

const analyse = (recruteurId: string, nb: number) => un<Json>(
  `select fn_creer_analyse_multi_cv($1, 'diagnostic', null, null, null, null, $2) as v`, [recruteurId, nb]);

async function commander(entrepriseId: string, analyseId: string): Promise<string> {
  return un<string>(`select fn_creer_commande(null, $1, $2::jsonb, 'wave') as v`,
    [entrepriseId, JSON.stringify([{ produit: 'analyse_multi_cv', analyse_id: analyseId }])]);
}

async function confirmer(commande: string): Promise<void> {
  const c = (await db.query<{ reference_paiement: string; montant_total: string; devise: string }>(
    `select reference_paiement, montant_total, devise from commandes where id = $1`, [commande])).rows[0];
  await db.query(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, $3, 'wave')`, [c.reference_paiement, Number(c.montant_total), c.devise]);
}

before(async () => {
  db = await creerBaseDeTest();
  const admin = (await db.query<{ id: string }>(`select fn_creer_super_admin('a@t.local', 'Admin') as id`)).rows[0].id;
  version = await un(`select fn_admin_publier_version_cgu($1, 'recruteur', null, '1.0', $2, true, null::timestamptz) as v`, [admin, 'a'.repeat(64)]);
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Test', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agg', 'BF')`);
  await db.query(`update pays set etat = 'ouvert' where code = 'BF'`);
});
after(async () => { await db.close(); });

test('M1 : sans pays de facturation, aucune analyse créée ; une fois régularisé, une analyse et une commande', async () => {
  const { recruteurId, entrepriseId } = await recruteur('m1@sahel.bf', false);
  await assert.rejects(() => analyse(recruteurId, 3), /Pays de facturation non déterminé/);
  assert.equal(Number(await un(`select count(*) as v from analyses_multi_cv where entreprise_id = $1`, [entrepriseId])), 0);
  await db.query(`update entreprises set tariff_country = 'BF' where id = $1`, [entrepriseId]);
  const a = await analyse(recruteurId, 3);
  const c = await commander(entrepriseId, a.id);
  assert.equal(await un(`select fn_commande_active_analyse($1) as v`, [a.id]), c);
});

test('M4 : seconde commande refusée tant que la première attend ; confirmation livre l\'analyse une seule fois', async () => {
  const { recruteurId, entrepriseId } = await recruteur('m4@sahel.bf');
  const a = await analyse(recruteurId, 2);
  const c1 = await commander(entrepriseId, a.id);
  await assert.rejects(() => commander(entrepriseId, a.id), /déjà commandée/);
  assert.equal(Number(await un(`select count(*) as v from commandes where entreprise_id = $1`, [entrepriseId])), 1, 'aucune commande orpheline');
  await confirmer(c1);
  assert.equal(await un(`select statut as v from analyses_multi_cv where id = $1`, [a.id]), 'prete');
  await confirmer(c1);
  assert.equal(Number(await un(`select count(*) as v from anomalies_paiement where commande_id = $1`, [c1])), 0);
});

test('Avoir déplacé vers une autre commande, analyse payée par l’ancienne page : analyse non livrée, un seul avoir', async () => {
  const { recruteurId, entrepriseId } = await recruteur('avoir@sahel.bf');
  await un(`select fn_admin_emettre_avoir((select id from utilisateurs_plateforme limit 1), null, $1, 500, 'Avoir de test') as v`, [entrepriseId]);
  const a = await analyse(recruteurId, 20);
  const c1 = await commander(entrepriseId, a.id);
  const recu = Number(await un(`select montant_total as v from commandes where id = $1`, [c1]));
  await confirmer(await un(`select fn_creer_commande(null, $1, '[{"produit":"abonnement_bronze"}]'::jsonb, 'wave') as v`, [entrepriseId]));
  await confirmer(c1);
  assert.equal(await un(`select statut as v from analyses_multi_cv where id = $1`, [a.id]), 'a_payer');
  assert.deepEqual(await un(`select array_agg(nature) as v from anomalies_paiement where commande_id = $1`, [c1]), ['avoir_deja_utilise']);
  assert.equal(Number(await un(`select sum(montant) as v from avoirs where entreprise_id = $1 and origine <> 'geste_commercial'`, [entrepriseId])), recu);
  const c2 = await commander(entrepriseId, a.id); // l'analyse se commande à nouveau
  await confirmer(c2);
  assert.equal(await un(`select statut as v from analyses_multi_cv where id = $1`, [a.id]), 'prete');
});

test('M4 : paire de commandes héritée, confirmation tardive de l\'ancienne = analyse livrée, puis l\'autre signalée', async () => {
  const { recruteurId, entrepriseId } = await recruteur('m4b@sahel.bf');
  const a = await analyse(recruteurId, 2);
  const ancienne = await commander(entrepriseId, a.id);
  // Paire créée avant cette correction : la seconde commande a pris la place de la première.
  await db.query(`alter table analyses_multi_cv disable trigger trg_controle_commande_analyse`);
  const nouvelle = await commander(entrepriseId, a.id);
  await db.query(`insert into commandes_analyses_multi_cv (commande_id, analyse_id) values ($1, $2) on conflict do nothing`, [nouvelle, a.id]);
  await db.query(`alter table analyses_multi_cv enable trigger trg_controle_commande_analyse`);
  await confirmer(ancienne);
  assert.equal(await un(`select statut as v from analyses_multi_cv where id = $1`, [a.id]), 'prete', 'confirmation tardive : service rendu');
  await confirmer(nouvelle);
  const anomalies = await un<string[]>(`select array_agg(nature) as v from anomalies_paiement where commande_id = $1`, [nouvelle]);
  assert.deepEqual(anomalies, ['analyse_deja_reglee'], 'second paiement visible pour rapprochement');
});

test('M2/M3 : 12 CV, positions 1 et 7 interrompues, doublon refusé, 12 résultats distincts', async () => {
  const { recruteurId, entrepriseId } = await recruteur('m2@sahel.bf');
  const a = await analyse(recruteurId, 12);
  await confirmer(await commander(entrepriseId, a.id));
  const chemin = (n: number, essai = 1) => `${a.id}/cv/${String(n).padStart(8, '0')}-0000-4000-8000-${String(essai).padStart(12, '0')}.pdf`;
  for (let n = 1; n <= 12; n++) await db.query(`select fn_preparer_fichier_analyse($1, $2, $3, $4)`, [a.id, n, chemin(n), `Dossier_${n}.pdf`]);
  const reserver = (n: number, c: string) => un<boolean>(`select fn_reserver_position_analyse($1, $2, $3, 300) as v`, [a.id, n, c]);
  assert.equal(await reserver(2, chemin(1)), false, 'fichier préparé pour un autre numéro');
  for (let n = 1; n <= 12; n++) {
    assert.equal(await reserver(n, chemin(n)), true);
    if (n === 3) assert.equal(await reserver(3, chemin(3)), false, 'même position envoyée deux fois : une seule lecture');
    if (n === 1 || n === 7) {
      await db.query(`select fn_liberer_position_analyse($1, $2)`, [a.id, chemin(n)]); // interruption
      continue;
    }
    await db.query(`select fn_enregistrer_resultat_analyse_multi_cv($1, $2, $3, 'ok', 60, '{}')`, [a.id, n, `Dossier_${n}.pdf`]);
  }
  let etat = await un<Json>(`select fn_etat_analyse_multi_cv($1) as v`, [a.id]);
  assert.equal(Number(etat.faits), 10);
  assert.deepEqual(etat.manquants, [{ numero: 1, nom: 'Dossier_1.pdf' }, { numero: 7, nom: 'Dossier_7.pdf' }]);
  await assert.rejects(() => db.query(`select fn_preparer_fichier_analyse($1, 2, $2, 'x.pdf')`, [a.id, chemin(2, 2)]), /déjà analysé/);
  for (const n of [1, 7]) {
    await db.query(`select fn_preparer_fichier_analyse($1, $2, $3, $4)`, [a.id, n, chemin(n, 2), `Dossier_${n}.pdf`]);
    assert.equal(await reserver(n, chemin(n, 2)), true);
    await db.query(`select fn_enregistrer_resultat_analyse_multi_cv($1, $2, $3, 'ok', 70, '{}')`, [a.id, n, `Dossier_${n}.pdf`]);
  }
  etat = await un<Json>(`select fn_etat_analyse_multi_cv($1) as v`, [a.id]);
  assert.equal(etat.statut, 'terminee');
  assert.equal(Number(etat.faits), 12);
  assert.deepEqual(etat.manquants, []);
  const lue = await un<Json>(`select fn_lire_analyse_multi_cv($1, $2) as v`, [recruteurId, a.id]);
  assert.equal(new Set(lue.resultats.map((r: Json) => r.numero)).size, 12);

  // I3 : tous les fichiers de l'analyse terminée sont à purger ; suppression tracée.
  const aPurger = (await db.query<{ c: string }>(`select fn_fichiers_analyse_a_purger(interval '7 days') as c`)).rows.map((r) => r.c);
  assert.equal(aPurger.filter((c) => c.startsWith(a.id)).length, 14);
  await db.query(`select fn_marquer_fichier_analyse_supprime($1, false)`, [chemin(5)]);
  assert.equal(Number(await un(`select echecs_suppression as v from fichiers_analyse_multi_cv where chemin = $1`, [chemin(5)])), 1);
  for (const c of aPurger) await db.query(`select fn_marquer_fichier_analyse_supprime($1, true)`, [c]);
  assert.equal((await db.query(`select fn_fichiers_analyse_a_purger(interval '7 days')`)).rows.length, 0);
});

test('I3 : fichier jamais lu d\'une analyse abandonnée purgé après le délai, jamais pendant une lecture', async () => {
  const { recruteurId, entrepriseId } = await recruteur('i3@sahel.bf');
  const a = await analyse(recruteurId, 5);
  await confirmer(await commander(entrepriseId, a.id));
  const c = `${a.id}/cv/11111111-1111-4111-8111-111111111111.pdf`;
  await db.query(`select fn_preparer_fichier_analyse($1, 1, $2, 'abandon.pdf')`, [a.id, c]);
  const purge = async () => (await db.query<{ c: string }>(`select fn_fichiers_analyse_a_purger(interval '7 days') as c`)).rows.map((r) => r.c);
  assert.ok(!(await purge()).includes(c), 'délai non écoulé');
  await db.query(`update fichiers_analyse_multi_cv set prepare_le = now() - interval '8 days', reserve_le = now() where chemin = $1`, [c]);
  assert.ok(!(await purge()).includes(c), 'lecture en cours : jamais supprimé');
  await db.query(`update fichiers_analyse_multi_cv set reserve_le = null where chemin = $1`, [c]);
  assert.ok((await purge()).includes(c));
});

// Essai demandé par le plan (lot 3) : 500 fichiers avec un moteur fictif, une panne de route
// IA sur 23 lectures, un double envoi d'un lot sur 10, puis reprises par les CV manquants lus en
// base. On relève manquants, doublons et appels ; aucune capacité de production n'en est déduite.
test('M2/M3 : essai de 500 CV avec moteur fictif, pannes, doubles envois et reprises', async () => {
  const { recruteurId, entrepriseId } = await recruteur('cinq-cents@sahel.bf');
  const a0 = await analyse(recruteurId, 500);
  await confirmer(await commander(entrepriseId, a0.id));
  const a: AnalyseMultiCv = {
    id: a0.id, mode: 'diagnostic', offreId: null, poste: 'Agent administratif', description: null, criteres: [],
    nbCv: 500, montant: 0, incluse: false, statut: 'prete', commandeId: null, le: '2026-12-19', resultats: [],
  };
  const rpc = async (f: string, args: unknown[]) =>
    (await db.query<{ v: unknown }>(`select ${f}(${args.map((_, i) => '$' + (i + 1)).join(', ')}) as v`, args)).rows[0].v;
  const supprimes: string[] = [];
  const stockage: StockagePieces = {
    deposer: async () => undefined,
    lienTemporaire: async () => 'https://stockage.example/l',
    telecharger: async () => new TextEncoder().encode('%PDF-1.7 fictif'),
    lienDepot: async (c) => 'https://stockage.example/d/' + c,
    supprimer: async (c) => { supprimes.push(...c); },
  };
  let lectures = 0;
  const routeur = creerRouteurDeTest(Array.from({ length: 1000 }, (_, i) => ({ lisible: true, score: 40 + (i % 50) })), {
    route: (t) => (lectures++ % 23 === 7 ? null : routeDeTest(t)),
  });
  type Etat = { statut: 'prete' | 'terminee'; faits: number; manquants: { numero: number; nom: string | null }[] };
  const deps = {
    stockage,
    routeur: routeur.deps,
    extraireTexte: async () => 'Agent administratif, 4 ans, Ouagadougou, 2019-2023',
    reserver: async (id: string, n: number, c: string, d: number) => (await rpc('fn_reserver_position_analyse', [id, n, c, d])) as boolean,
    liberer: async (id: string, c: string) => { await rpc('fn_liberer_position_analyse', [id, c]); },
    enregistrer: async (x: { analyseId: string; numero: number; nom: string; statut: 'ok' | 'illisible'; score: number | null; details: Record<string, unknown> }) =>
      (await rpc('fn_enregistrer_resultat_analyse_multi_cv', [x.analyseId, x.numero, x.nom, x.statut, x.score, JSON.stringify(x.details)])) as 'prete',
    etat: async (id: string): Promise<Etat> => {
      const e = (await rpc('fn_etat_analyse_multi_cv', [id])) as Etat;
      return { ...e, faits: Number(e.faits) };
    },
    marquerSupprime: async (c: string, ok: boolean) => { await rpc('fn_marquer_fichier_analyse_supprime', [c, ok]); },
  };
  const enregistrerFichier = async (id: string, n: number, c: string, nom: string | null) => { await rpc('fn_preparer_fichier_analyse', [id, n, c, nom]); };

  const debut = Date.now();
  let aEnvoyer = Array.from({ length: 500 }, (_, i) => i + 1);
  let passes = 0;
  let refusDoublons = 0;
  while (aEnvoyer.length && passes < 6) {
    passes++;
    for (let i = 0; i < aEnvoyer.length; i += 10) {
      const numeros = aEnvoyer.slice(i, i + 10);
      const envois = await preparerEnvoisMultiCv(a, numeros.map((n) => ({ numero: n, format: 'pdf' as const, nom: 'cv-' + n + '.pdf' })), stockage, enregistrerFichier);
      const lot = envois.map((e) => ({ numero: e.numero, nom: 'cv-' + e.numero + '.pdf', chemin: e.chemin }));
      const doubler = (i / 10) % 10 === 3;
      const reponses = await Promise.all(doubler ? [analyserLotMultiCv(a, lot, deps), analyserLotMultiCv(a, lot, deps)] : [analyserLotMultiCv(a, lot, deps)]);
      refusDoublons += reponses.flatMap((r) => r.issues).filter((x) => x.statut === 'refuse').length;
    }
    aEnvoyer = (await deps.etat(a.id)).manquants.map((m) => m.numero);
  }
  const duree = Date.now() - debut;
  const etat = await deps.etat(a.id);
  const lignes = (await db.query<{ numero: number; n: string }>(
    'select numero, count(*) as n from resultats_analyse_multi_cv where analyse_id = $1 group by numero', [a.id])).rows;
  assert.equal(etat.statut, 'terminee');
  assert.deepEqual(etat.manquants, []);
  assert.equal(lignes.length, 500, 'aucune position manquante');
  assert.equal(lignes.filter((l) => Number(l.n) > 1).length, 0, 'aucun doublon');
  assert.equal(routeur.appels.length, 500, 'une seule lecture IA par CV payé');
  assert.ok(refusDoublons > 0, 'les doubles envois ont été écartés');
  assert.equal(supprimes.length, 500, 'chaque fichier lu supprimé');
  console.log('[essai 500 CV] passes=' + passes + ' appels_ia=' + routeur.appels.length + ' doubles_ecartes=' + refusDoublons +
    ' pannes_de_route=' + (lectures - routeur.appels.length) + ' duree_ms=' + duree);
});
