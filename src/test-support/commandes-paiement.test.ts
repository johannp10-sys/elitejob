import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';

// Phase 5 : commandes (panier), confirmation par l'agrégateur, activation des services,
// abonnements, révélations du quota, rapprochement par commande, console.
// Les prix ne sont jamais écrits ici : ils sont lus dans la grille.

let db: PGlite;
let fondateur: string;
let lecteurFinance: string;
let indexCandidat = 100;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  lecteurFinance = (await db.query<{ id: string }>(
    `select fn_admin_creer_utilisateur($1, 'compta@example.test', 'Compta', '{finance.lire}'::text[]) as id`, [fondateur])).rows[0].id;
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Test', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agg', 'CI'), ('agg', 'BF')`);
});
after(async () => { await db.close(); });

async function prix(produit: string, palier = 'palier_1'): Promise<number> {
  const r = await db.query<{ prix: string }>(
    `select prix from grille_tarifaire where produit = $1 and palier_pays = $2`, [produit, palier]);
  return Number(r.rows[0].prix);
}

async function candidat(options: { pays?: string; palierPaye?: string; palierValide?: string } = {}): Promise<string> {
  indexCandidat += 1;
  const id = await insererCandidat(db, indexCandidat, { palierPaye: options.palierPaye, palierValide: options.palierValide });
  await db.query(
    `update candidats set consentement_non_remboursement = true, pays_residence_declare = $2 where id = $1`,
    [id, options.pays ?? 'CI']);
  return id;
}

async function entreprise(pays = 'CI'): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into entreprises (nom, tariff_country, consentement_non_remboursement) values ('Entreprise test', $1, true) returning id`,
    [pays]);
  return r.rows[0].id;
}

async function commander(client: { candidat?: string; entreprise?: string }, lignes: object[]): Promise<string> {
  const r = await db.query<{ id: string }>(
    `select fn_creer_commande($1, $2, $3::jsonb, 'orange_money') as id`,
    [client.candidat ?? null, client.entreprise ?? null, JSON.stringify(lignes)]);
  return r.rows[0].id;
}

async function commande(id: string): Promise<{ reference_paiement: string; montant_total: string; statut: string; devise: string }> {
  return (await db.query<{ reference_paiement: string; montant_total: string; statut: string; devise: string }>(
    `select reference_paiement, montant_total, statut, devise from commandes where id = $1`, [id])).rows[0];
}

async function confirmer(id: string, statut = 'reussi', montant?: number): Promise<string> {
  const c = await commande(id);
  const r = await db.query<{ s: string }>(
    `select fn_confirmer_paiement('agg', $1, $2, $3, $4, 'wave') as s`,
    [c.reference_paiement, statut, montant ?? Number(c.montant_total), c.devise]);
  return r.rows[0].s;
}

test('facture : panier CV + lettre au prix de la grille, une ligne par produit, en attente', async () => {
  const c = await candidat();
  const id = await commander({ candidat: c }, [{ produit: 'cv_personnalise' }, { produit: 'lettre_motivation' }]);
  const lignes = await db.query<{ ligne_produit: string; ligne_montant: string; montant_total: string; statut: string; agregateur: string }>(
    `select * from fn_lire_commande($1)`, [id]);
  assert.deepEqual(lignes.rows.map((l) => l.ligne_produit), ['cv_personnalise', 'lettre_motivation']);
  const attendu = (await prix('cv_personnalise')) + (await prix('lettre_motivation'));
  assert.equal(Number(lignes.rows[0].montant_total), attendu);
  assert.equal(lignes.rows[0].statut, 'en_attente');
  assert.equal(lignes.rows[0].agregateur, 'agg');
  const tx = await db.query(`select 1 from transactions where commande_id = $1 and statut = 'en_attente'`, [id]);
  assert.equal(tx.rows.length, 2);
});

test('facture : le palier pays vient du profil (BF = palier 2)', async () => {
  const c = await candidat({ pays: 'BF' });
  const id = await commander({ candidat: c }, [{ produit: 'bronze' }]);
  assert.equal(Number((await commande(id)).montant_total), await prix('bronze', 'palier_2'));
});

test('palier : montant dû = delta, palier déjà payé refusé, un seul palier en attente', async () => {
  const c = await candidat({ palierPaye: 'argent' });
  await assert.rejects(() => commander({ candidat: c }, [{ produit: 'argent' }]), /déjà payé/);
  const id = await commander({ candidat: c }, [{ produit: 'or' }]);
  assert.equal(Number((await commande(id)).montant_total), (await prix('or')) - (await prix('argent')));
  await assert.rejects(() => commander({ candidat: c }, [{ produit: 'diamant' }]), /déjà en attente/);
});

test('refus : panier vide, produit non proposé, doublon, pays sans agrégateur', async () => {
  const c = await candidat();
  await assert.rejects(() => commander({ candidat: c }, []), /panier est vide/);
  await assert.rejects(() => commander({ candidat: c }, [{ produit: 'abonnement_or' }]), /non proposé aux candidats/);
  await assert.rejects(() => commander({ candidat: c }, [{ produit: 'diagnostic_cv' }]), /non proposé/);
  await assert.rejects(() => commander({ candidat: c }, [{ produit: 'cv_personnalise' }, { produit: 'cv_personnalise' }]), /deux fois/);
  const sn = await candidat({ pays: 'SN' });
  await assert.rejects(() => commander({ candidat: sn }, [{ produit: 'cv_personnalise' }]), /Aucun agrégateur actif/);
});

test('confirmation : services activés, palier payé mis à jour, source agrégateur, idempotente', async () => {
  const c = await candidat();
  const id = await commander({ candidat: c }, [{ produit: 'bronze' }, { produit: 'cv_personnalise' }]);
  const avant = await db.query(`select 1 from fournitures_service where candidat_id = $1`, [c]);
  assert.equal(avant.rows.length, 0, 'rien n\'est activé avant la confirmation');

  assert.equal(await confirmer(id), 'reussi');
  const f = await db.query<{ produit: string }>(`select produit from fournitures_service where candidat_id = $1 order by produit`, [c]);
  assert.deepEqual(f.rows.map((l) => l.produit), ['bronze', 'cv_personnalise']);
  const cand = await db.query<{ palier_paye: string }>(`select palier_paye from candidats where id = $1`, [c]);
  assert.equal(cand.rows[0].palier_paye, 'bronze');
  const ev = await db.query<{ source: string }>(
    `select source from commandes_evenements where commande_id = $1 and statut = 'reussi'`, [id]);
  assert.deepEqual(ev.rows.map((l) => l.source), ['agregateur']);
  const moyen = await db.query<{ moyen_paiement: string }>(`select moyen_paiement from commandes where id = $1`, [id]);
  assert.equal(moyen.rows[0].moyen_paiement, 'orange_money');

  assert.equal(await confirmer(id), 'reussi');
  assert.equal(await confirmer(id, 'echoue'), 'reussi', 'une notification tardive ne défait pas un paiement');
  const f2 = await db.query(`select 1 from fournitures_service where candidat_id = $1`, [c]);
  assert.equal(f2.rows.length, 2, 'aucun service activé deux fois');
});

test('confirmation refusée si le montant ou la devise diffèrent', async () => {
  const c = await candidat();
  const id = await commander({ candidat: c }, [{ produit: 'correction_cv' }]);
  await assert.rejects(() => confirmer(id, 'reussi', 1), /montant ou devise différents/);
  assert.equal((await commande(id)).statut, 'en_attente');
});

test('échec puis confirmation tardive de l\'agrégateur : le paiement passe à réussi', async () => {
  const c = await candidat();
  const id = await commander({ candidat: c }, [{ produit: 'simulation_entretien' }]);
  assert.equal(await confirmer(id, 'expire'), 'expire');
  assert.equal((await db.query(`select 1 from fournitures_service where candidat_id = $1`, [c])).rows.length, 0);
  await assert.rejects(() => db.query(`update commandes set statut = 'reussi', confirmee_le = now() where id = $1`, [id]), /définitif/);
  await assert.rejects(() => db.query(`update transactions set statut = 'reussi' where commande_id = $1`, [id]), /définitif/);
  assert.equal(await confirmer(id), 'reussi');
  const f = await db.query<{ produit: string }>(`select produit from fournitures_service where candidat_id = $1`, [c]);
  assert.deepEqual(f.rows.map((l) => l.produit), ['simulation_entretien']);
});

test('commande : champs financiers figés, jamais supprimée', async () => {
  const c = await candidat();
  const id = await commander({ candidat: c }, [{ produit: 'mail_recruteur' }]);
  await assert.rejects(() => db.query(`update commandes set montant_total = 1 where id = $1`, [id]), /pas modifiables/);
  await assert.rejects(() => db.query(`delete from commandes where id = $1`, [id]), /ne peut pas être supprimée/);
});

test('abonnement : activé à la confirmation, 30 jours, quota figé ; révélations du quota tracées à part', async () => {
  await db.query(`update grille_tarifaire set quota_cv_30j = 1 where produit = 'abonnement_bronze'`);
  const e = await entreprise();
  const id = await commander({ entreprise: e }, [{ produit: 'abonnement_bronze' }]);
  assert.equal(Number((await commande(id)).montant_total), await prix('abonnement_bronze'));
  await confirmer(id);
  const a = await db.query<{ quota_cv: number; jours: number }>(
    `select quota_cv, extract(day from fin - debut)::int as jours from abonnements_recruteurs where entreprise_id = $1`, [e]);
  assert.equal(a.rows[0].quota_cv, 1);
  assert.equal(a.rows[0].jours, 30);

  const visible1 = await candidat({ palierPaye: 'or', palierValide: 'or' });
  const visible2 = await candidat({ palierPaye: 'or', palierValide: 'or' });
  const cache = await candidat();
  await assert.rejects(() => db.query(`select fn_reveler_profil_quota($1, $2)`, [e, cache]), /pas visible/);
  const r1 = (await db.query<{ id: string }>(`select fn_reveler_profil_quota($1, $2) as id`, [e, visible1])).rows[0].id;
  const r1bis = (await db.query<{ id: string }>(`select fn_reveler_profil_quota($1, $2) as id`, [e, visible1])).rows[0].id;
  assert.equal(r1, r1bis, 'une révélation déjà faite ne consomme pas le quota');
  await assert.rejects(() => db.query(`select fn_reveler_profil_quota($1, $2)`, [e, visible2]), /Quota épuisé/);
  const f = await db.query(`select 1 from fournitures_service where entreprise_id = $1 and produit = 'revelation_profil'`, [e]);
  assert.equal(f.rows.length, 0, 'une révélation du quota n\'est pas une fourniture payée');

  // Hors quota : révélation payante, activée à la confirmation.
  await assert.rejects(() => commander({ entreprise: e }, [{ produit: 'revelation_profil' }]), /candidat à révéler manquant/);
  await assert.rejects(() => commander({ entreprise: e }, [{ produit: 'revelation_profil', cible_candidat_id: visible1 }]), /déjà révélé/);
  const payee = await commander({ entreprise: e }, [{ produit: 'revelation_profil', cible_candidat_id: visible2 }]);
  await confirmer(payee);
  const rev = await db.query<{ transaction_id: string | null }>(
    `select transaction_id from revelations_profil where entreprise_id = $1 and candidat_id = $2`, [e, visible2]);
  assert.ok(rev.rows[0].transaction_id);
});

test('rapprochement : l\'agrégateur voit la commande, pas ses lignes ; frais répartis au prorata', async () => {
  const c = await candidat();
  const id = await commander({ candidat: c }, [{ produit: 'cv_personnalise' }, { produit: 'lettre_motivation' }]);
  await confirmer(id);
  const { reference_paiement: ref, montant_total } = await commande(id);
  const total = Number(montant_total);

  let e = await db.query<{ type_ecart: string }>(`select type_ecart from v_ecarts_rapprochement where reference_paiement like $1`, [`${ref}%`]);
  assert.deepEqual(e.rows.map((l) => l.type_ecart), ['absent_agregateur'], 'une seule ligne d\'écart : la commande');

  await db.query(
    `insert into releves_agregateur (agregateur, reference_paiement, date_paiement, montant_brut, frais, montant_net, statut, devise)
     values ('agg', $1, now(), $2, 100, $3, 'reussi', 'XOF')`, [ref, total, total - 100]);
  e = await db.query<{ type_ecart: string }>(`select type_ecart from v_ecarts_rapprochement where reference_paiement like $1`, [`${ref}%`]);
  assert.equal(e.rows.length, 0);

  const fin = await db.query<{ f_frais: string; f_source_frais: string; f_reference: string }>(
    `select f_frais, f_source_frais, f_reference from fn_transactions_financieres(now() - interval '1 day', now() + interval '1 day')
      where f_reference = $1`, [ref]);
  assert.equal(fin.rows.length, 2);
  assert.ok(fin.rows.every((l) => l.f_source_frais === 'reel'));
  assert.equal(fin.rows.reduce((s, l) => s + Number(l.f_frais), 0), 100);
});

test('console : tableau de bord et fil d\'activité, réservés au droit console.lire', async () => {
  const debut = (await db.query<{ t: string }>(`select now() - interval '1 hour' as t`)).rows[0].t;
  await assert.rejects(
    () => db.query(`select * from fn_admin_tableau_de_bord($1, now() - interval '1 day', now() + interval '1 day')`, [lecteurFinance]),
    /droit|Droit|refus/);

  const tb = await db.query<{ indicateur: string; nombre: string }>(
    `select indicateur, nombre from fn_admin_tableau_de_bord($1, now() - interval '1 day', now() + interval '1 day')`, [fondateur]);
  const val = (i: string) => Number(tb.rows.find((l) => l.indicateur === i)?.nombre ?? 0);
  assert.ok(val('inscriptions_candidats') > 0);
  assert.ok(val('paiements_reussis') > 0);
  assert.ok(val('paiements_en_attente') > 0);
  assert.equal(val('abonnements_actifs'), 1);

  const deux = await db.query(`select * from fn_admin_fil_activite($1, $2, 2)`, [fondateur, debut]);
  assert.equal(deux.rows.length, 2, 'la limite est respectée');
  const recent = await db.query<{ categorie: string; evenement: string; horodatage: string }>(
    `select categorie, evenement, horodatage from fn_admin_fil_activite($1, $2, 200)`, [fondateur, debut]);
  const categories = new Set(recent.rows.map((l) => l.categorie));
  for (const c of ['inscription', 'paiement', 'abonnement']) assert.ok(categories.has(c), c);
  const dernier = recent.rows[0].horodatage;
  const rien = await db.query(`select * from fn_admin_fil_activite($1, $2)`, [fondateur, dernier]);
  assert.equal(rien.rows.length, 0, 'seuls les événements postérieurs sont renvoyés');
});
