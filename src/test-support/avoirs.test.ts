import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Avoirs (décisions du fondateur, 11/12/2026, DT-021) :
// - un paiement confirmé dont le service ne peut pas être rendu (même palier payé deux fois,
//   révélation déjà faite, profil devenu invisible, abonnement sans quota, trop-perçu sur un delta
//   périmé) devient automatiquement un avoir, sans intervention humaine ;
// - jamais d'avoir pour un échec ou un rejet de certification ; jamais de remboursement en argent ;
// - un avoir vaut 12 mois et paie n'importe quel service ; s'il ne couvre pas tout, le client
//   paie le complément chez l'agrégateur.

let db: PGlite;
let fondateur: string;
let index = 700;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Test', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agg', 'CI')`);
});
after(async () => { await db.close(); });

async function candidat(options: { palierPaye?: string; palierValide?: string } = {}): Promise<string> {
  index += 1;
  const id = await insererCandidat(db, index, options);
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

async function commande(id: string): Promise<{ statut: string; montant_total: number; montant_avoir: number; reference: string }> {
  const r = (await db.query<{ statut: string; montant_total: string; montant_avoir: string; reference_paiement: string }>(
    `select statut, montant_total, montant_avoir, reference_paiement from commandes where id = $1`, [id])).rows[0];
  return { statut: r.statut, montant_total: Number(r.montant_total), montant_avoir: Number(r.montant_avoir), reference: r.reference_paiement };
}

async function confirmer(id: string): Promise<string> {
  const c = await commande(id);
  return (await db.query<{ s: string }>(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, 'XOF', 'wave') as s`,
    [c.reference, c.montant_total])).rows[0].s;
}

/** Même service commandé deux fois avant toute confirmation, puis les deux paiements confirmés. */
async function payerDeuxFois(client: { candidat?: string; entreprise?: string }, lignes: object[]): Promise<void> {
  const a = await commander(client, lignes);
  const b = await commander(client, lignes);
  await confirmer(a);
  await confirmer(b);
}

async function prix(produit: string): Promise<number> {
  return Number((await db.query<{ p: string }>(
    `select prix as p from grille_tarifaire where produit = $1 and palier_pays = 'palier_1' and devise = 'XOF'`, [produit])).rows[0].p);
}

async function avoirs(client: { candidat?: string; entreprise?: string }) {
  return (await db.query<{ numero: string; origine: string; montant: string; solde: string; expire_le: string; created_at: string }>(
    `select a.numero, a.origine, a.montant, fn_solde_avoir(a.id) as solde, a.expire_le, a.created_at
       from avoirs a where a.candidat_id is not distinct from $1 and a.entreprise_id is not distinct from $2
      order by a.created_at`, [client.candidat ?? null, client.entreprise ?? null])).rows
    .map((r) => ({ ...r, montant: Number(r.montant), solde: Number(r.solde) }));
}

test('même palier payé deux fois par erreur : on encaisse, le paiement devient un avoir de 12 mois', async () => {
  const c = await candidat();
  const a = await commander({ candidat: c }, [{ produit: 'or' }]);
  const b = await commander({ candidat: c }, [{ produit: 'or' }]);
  await confirmer(a);
  assert.deepEqual(await avoirs({ candidat: c }), [], 'le premier paiement rend le service : pas d\'avoir');
  assert.equal(await confirmer(b), 'reussi');
  const l = await avoirs({ candidat: c });
  assert.equal(l.length, 1);
  assert.equal(l[0].origine, 'palier_deja_depasse');
  assert.equal(l[0].montant, await prix('or'));
  assert.equal(l[0].solde, await prix('or'));
  assert.match(l[0].numero, /^AV-\d{4}-\d{6}$/);
  const mois = (new Date(l[0].expire_le).getTime() - new Date(l[0].created_at).getTime()) / 86_400_000;
  assert.ok(mois >= 365 && mois <= 366, `validité de 12 mois (${mois} jours)`);
  // Une notification répétée ne crée pas un second avoir.
  await confirmer(b);
  assert.equal((await avoirs({ candidat: c })).length, 1);
});

test('échec ou rejet de certification : jamais d\'avoir', async () => {
  const c = await candidat();
  const cmd = await commander({ candidat: c }, [{ produit: 'diamant' }]);
  await confirmer(cmd);
  // Niveau 4 rejeté définitivement (casier avec mention) : le palier payé reste, rien n'est rendu.
  await db.query(`update candidats set palier_valide_actuel = 'or' where id = $1`, [c]);
  assert.deepEqual(await avoirs({ candidat: c }), []);
});

test('révélation déjà faite ou profil devenu invisible : avoir automatique du montant payé', async () => {
  const e = await entreprise();
  const cible = await candidat({ palierPaye: 'or', palierValide: 'or' });
  const r1 = await commander({ entreprise: e }, [{ produit: 'revelation_profil', cible_candidat_id: cible }]);
  const r2 = await commander({ entreprise: e }, [{ produit: 'revelation_profil', cible_candidat_id: cible }]);
  const cible2 = await candidat({ palierPaye: 'or', palierValide: 'or' });
  const r3 = await commander({ entreprise: e }, [{ produit: 'revelation_profil', cible_candidat_id: cible2 }]);
  await confirmer(r1);
  await confirmer(r2);
  await db.query(`update candidats set palier_valide_actuel = 'argent' where id = $1`, [cible2]);
  await confirmer(r3);
  const l = await avoirs({ entreprise: e });
  assert.deepEqual(l.map((x) => x.origine).sort(), ['profil_non_visible', 'revelation_deja_faite']);
  const p = await prix('revelation_profil');
  assert.ok(l.every((x) => x.montant === p));
});

test('delta périmé : seul le trop-perçu devient un avoir', async () => {
  const c = await candidat();
  const versOr = await commander({ candidat: c }, [{ produit: 'or' }]);       // delta calculé depuis aucun palier
  const versBronze = await commander({ candidat: c }, [{ produit: 'bronze' }]);
  await confirmer(versBronze);
  await confirmer(versOr);
  const l = await avoirs({ candidat: c });
  assert.equal(l.length, 1);
  assert.equal(l[0].origine, 'delta_perime');
  assert.equal(l[0].montant, await prix('bronze'), 'payé : prix(or) ; dû : prix(or) - prix(bronze)');
});

test('avoir suffisant : la commande est réglée sans l\'agrégateur et le service s\'active tout de suite', async () => {
  const c = await candidat();
  await payerDeuxFois({ candidat: c }, [{ produit: 'or' }]);   // avoir = prix(or)
  const cmd = await commander({ candidat: c }, [{ produit: 'cv_personnalise' }]);
  const k = await commande(cmd);
  assert.equal(k.statut, 'reussi');
  assert.equal(k.montant_total, 0, 'rien à payer chez l\'agrégateur');
  assert.equal(k.montant_avoir, await prix('cv_personnalise'));
  const f = await db.query(`select 1 from fournitures_service f join transactions t on t.id = f.transaction_id
                             where t.commande_id = $1`, [cmd]);
  assert.equal(f.rows.length, 1, 'service rendu');
  const l = await avoirs({ candidat: c });
  assert.equal(l[0].solde, await prix('or') - await prix('cv_personnalise'));
  const e = await db.query(`select 1 from v_ecarts_rapprochement where reference_paiement = $1`, [k.reference]);
  assert.equal(e.rows.length, 0, 'rien à rapprocher avec l\'agrégateur');
  const fin = await db.query<{ f_brut: string; f_frais: string | null }>(
    `select f_brut, f_frais from fn_transactions_financieres(now() - interval '1 day', now() + interval '1 day')
      where f_reference = $1`, [k.reference]);
  assert.equal(Number(fin.rows[0].f_brut), 0, 'l\'argent a déjà été encaissé avec le paiement d\'origine');
});

test('avoir insuffisant : le client paie le complément chez l\'agrégateur', async () => {
  const e = await entreprise();
  const cible = await candidat({ palierPaye: 'or', palierValide: 'or' });
  await payerDeuxFois({ entreprise: e }, [{ produit: 'revelation_profil', cible_candidat_id: cible }]);
  const avoir = await prix('revelation_profil');
  const cmd = await commander({ entreprise: e }, [{ produit: 'certif_entreprise' }]);
  const k = await commande(cmd);
  assert.equal(k.statut, 'en_attente');
  assert.equal(k.montant_avoir, avoir);
  assert.equal(k.montant_total, await prix('certif_entreprise') - avoir);
  assert.equal(await confirmer(cmd), 'reussi');
  assert.equal((await avoirs({ entreprise: e }))[0].solde, 0);
  const fin = await db.query<{ f_brut: string }>(
    `select f_brut from fn_transactions_financieres(now() - interval '1 day', now() + interval '1 day') where f_reference = $1`,
    [k.reference]);
  assert.equal(Number(fin.rows[0].f_brut), k.montant_total, 'chiffre d\'affaires = argent réellement encaissé');
});

test('avoir expiré : plus utilisable, son solde est éteint par l\'expiration', async () => {
  const c = await candidat();
  await payerDeuxFois({ candidat: c }, [{ produit: 'bronze' }]);
  const id = (await db.query<{ id: string }>(`select id from avoirs where candidat_id = $1`, [c])).rows[0].id;
  // Simule l'échéance (seul moyen en test : la date est figée par la base à l'émission).
  await db.query(`alter table avoirs disable trigger trg_immuable_avoirs`);
  await db.query(`update avoirs set created_at = now() - interval '13 months', expire_le = now() - interval '1 second' where id = $1`, [id]);
  await db.query(`alter table avoirs enable trigger trg_immuable_avoirs`);
  const cmd = await commander({ candidat: c }, [{ produit: 'cv_personnalise' }]);
  assert.equal((await commande(cmd)).montant_avoir, 0);
  const n = (await db.query<{ n: number }>(`select fn_expirer_avoirs() as n`)).rows[0].n;
  assert.ok(n >= 1);
  assert.equal((await avoirs({ candidat: c }))[0].solde, 0);
  assert.equal((await db.query<{ n: number }>(`select fn_expirer_avoirs() as n`)).rows[0].n, 0, 'idempotent');
});

test('garde-fous : un avoir ne se modifie pas, son solde ne devient jamais négatif', async () => {
  const c = await candidat();
  await payerDeuxFois({ candidat: c }, [{ produit: 'argent' }]);
  const id = (await db.query<{ id: string }>(`select id from avoirs where candidat_id = $1`, [c])).rows[0].id;
  await assert.rejects(() => db.query(`update avoirs set montant = 1 where id = $1`, [id]));
  await assert.rejects(() => db.query(`delete from avoirs where id = $1`, [id]));
  await assert.rejects(
    () => db.query(`insert into avoirs_mouvements (avoir_id, nature, montant) values ($1, 'expiration', 999999999)`, [id]),
    /Solde/);
});

test('geste commercial : droit avoirs.emettre et motif exigés', async () => {
  const c = await candidat();
  const sansDroit = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'g@example.test', 'G', '{}'::text[]) as id`, [fondateur])).rows[0].id;
  await assert.rejects(() => db.query(`select fn_admin_emettre_avoir($1, $2, null, 1000, 'Panne du 11/12')`, [sansDroit, c]),
    /avoirs.emettre/);
  await assert.rejects(() => db.query(`select fn_admin_emettre_avoir($1, $2, null, 1000, 'x')`, [fondateur, c]), /motif/i);
  await db.query(`select fn_admin_emettre_avoir($1, $2, null, 1000, 'Panne du 11/12')`, [fondateur, c]);
  const l = await avoirs({ candidat: c });
  assert.equal(l[0].origine, 'geste_commercial');
  assert.equal(l[0].solde, 1000);
});

test('console : avoirs émis, utilisés et en cours', async () => {
  const t = await db.query<{ indicateur: string; montant: string }>(
    `select indicateur, montant from fn_admin_tableau_de_bord($1, now() - interval '1 day', now() + interval '1 day')`, [fondateur]);
  for (const i of ['avoirs_emis', 'avoirs_utilises', 'avoirs_en_cours']) {
    assert.ok(Number(t.rows.find((r) => r.indicateur === i)?.montant) > 0, i);
  }
  const l = await db.query(`select * from fn_admin_avoirs($1)`, [fondateur]);
  assert.ok(l.rows.length >= 5);
});
