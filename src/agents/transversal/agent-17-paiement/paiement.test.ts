import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from '../../../test-support/base-de-test';
import { mapFacture } from '../agent-21-supabase';
import type { Facture, StatutCommande } from '../agent-21-supabase';
import {
  AgregateurSimule,
  ENTETE_SIGNATURE,
  AgregateurNonConfigure,
  NotificationRejetee,
  StatutIndisponible,
  ouvrirPaiement,
  preparerFacture,
  recevoirNotification,
  relancerStatut,
} from '.';
import type { DependancesPaiement, DepotPaiements } from '.';

// Agent #17 de bout en bout sur la vraie base (PGlite) : facture, page de paiement,
// notification signée, activation ; signature invalide rejetée.

let db: PGlite;
let deps: DependancesPaiement;
let demo: AgregateurSimule;
let candidat: string;

function depotSurBase(base: PGlite): DepotPaiements {
  return {
    async creerCommande(input) {
      const r = await base.query<{ id: string }>(`select fn_creer_commande($1, $2, $3::jsonb, $4) as id`, [
        input.candidatId ?? null, input.entrepriseId ?? null,
        JSON.stringify(input.lignes.map((l) => ({ produit: l.produit, cible_candidat_id: l.cibleCandidatId ?? null }))),
        input.moyenPaiement ?? null]);
      return r.rows[0].id;
    },
    async lireCommande(id) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = await base.query<any>(`select * from fn_lire_commande($1)`, [id]);
      return mapFacture(r.rows);
    },
    async confirmerPaiement(i) {
      const r = await base.query<{ s: StatutCommande }>(`select fn_confirmer_paiement($1, $2, $3, $4, $5, $6) as s`,
        [i.agregateur, i.reference, i.statut, i.montant, i.devise, i.moyenPaiement ?? null]);
      return r.rows[0].s;
    },
  };
}

before(async () => {
  db = await creerBaseDeTest();
  await db.query(`update agregateurs set actif = true where code = 'demo'`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('demo', 'CI')`);
  candidat = await insererCandidat(db, 1);
  await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = 'CI' where id = $1`, [candidat]);
  demo = new AgregateurSimule({ secret: 'secret-de-test-assez-long' });
  deps = { depot: depotSurBase(db), agregateurs: { demo } };
});
after(async () => { await db.close(); });

async function factureCv(): Promise<Facture> {
  return preparerFacture(deps, { candidatId: candidat, lignes: [{ produit: 'cv_personnalise' }, { produit: 'lettre_motivation' }] });
}

test('facture puis page de paiement de l\'agrégateur actif ; transaction marquée simulée', async () => {
  const f = await factureCv();
  assert.equal(f.agregateur, 'demo');
  assert.equal(f.lignes.length, 2);
  assert.equal(f.montantTotal, f.lignes.reduce((s, l) => s + l.montant, 0));
  const { urlPaiement } = await ouvrirPaiement(deps, f, 'orange_money');
  assert.match(urlPaiement, new RegExp(f.referencePaiement));
  const sim = await db.query<{ simulee: boolean }>(`select simulee from commandes where id = $1`, [f.commandeId]);
  assert.equal(sim.rows[0].simulee, true);
});

test('notification signée : paiement confirmé et services activés', async () => {
  const f = await factureCv();
  const { corpsBrut, entetes } = demo.notifier({ reference: f.referencePaiement, statut: 'reussi', montant: f.montantTotal, devise: f.devise, moyenPaiement: 'wave' });
  assert.equal(await recevoirNotification(deps, 'demo', corpsBrut, entetes), 'reussi');
  const n = await db.query(`select 1 from fournitures_service f join transactions t on t.id = f.transaction_id where t.commande_id = $1`, [f.commandeId]);
  assert.equal(n.rows.length, 2);
});

test('notification falsifiée ou non signée : rejetée, rien n\'est activé', async () => {
  const f = await factureCv();
  const { corpsBrut } = demo.notifier({ reference: f.referencePaiement, statut: 'reussi', montant: f.montantTotal, devise: f.devise });
  const falsifie = corpsBrut.replace(String(f.montantTotal), '1');
  await assert.rejects(() => recevoirNotification(deps, 'demo', falsifie, { [ENTETE_SIGNATURE]: demo.signer(corpsBrut) }), NotificationRejetee);
  await assert.rejects(() => recevoirNotification(deps, 'demo', corpsBrut, {}), NotificationRejetee);
  await assert.rejects(() => recevoirNotification(deps, 'inconnu', corpsBrut, {}), AgregateurNonConfigure);
  const s = await db.query<{ statut: string }>(`select statut from commandes where id = $1`, [f.commandeId]);
  assert.equal(s.rows[0].statut, 'en_attente');
});

test('notification sans statut (type CinetPay) : la plateforme interroge l\'agrégateur avant de confirmer', async () => {
  // Paiement encore en cours chez l'agrégateur : la notification ne change rien.
  const f = await factureCv();
  await ouvrirPaiement(deps, f);
  const attente = demo.notifierSansStatut(f.referencePaiement);
  assert.equal(await recevoirNotification(deps, 'demo', attente.corpsBrut, attente.entetes), 'en_attente');
  // Paiement réussi chez l'agrégateur : le statut lu chez lui confirme et active.
  demo.notifier({ reference: f.referencePaiement, statut: 'reussi', montant: f.montantTotal, devise: f.devise });
  const ok = demo.notifierSansStatut(f.referencePaiement);
  assert.equal(await recevoirNotification(deps, 'demo', ok.corpsBrut, ok.entetes), 'reussi');
  const n = await db.query(`select 1 from fournitures_service s join transactions t on t.id = s.transaction_id where t.commande_id = $1`, [f.commandeId]);
  assert.equal(n.rows.length, 2);
  // Référence inconnue de l'agrégateur : rien n'est confirmé.
  const inconnue = demo.notifierSansStatut('EJ-INCONNUE');
  await assert.rejects(() => recevoirNotification(deps, 'demo', inconnue.corpsBrut, inconnue.entetes), NotificationRejetee);
  // Agrégateur injoignable : erreur temporaire, l'agrégateur renverra sa notification.
  const panne = new AgregateurSimule({ secret: 'secret-de-test-assez-long' });
  panne.lireStatut = async () => { throw new Error('délai dépassé'); };
  const avis = panne.notifierSansStatut(f.referencePaiement);
  await assert.rejects(() => recevoirNotification({ ...deps, agregateurs: { demo: panne } }, 'demo', avis.corpsBrut, avis.entetes), StatutIndisponible);
});

test('notification signée pour une commande que la plateforme ne connaît pas : rejet définitif', async () => {
  const { corpsBrut, entetes } = demo.notifier({ reference: 'EJ-AUTRE-ENVIRONNEMENT', statut: 'reussi', montant: 100, devise: 'XOF' });
  await assert.rejects(() => recevoirNotification(deps, 'demo', corpsBrut, entetes), NotificationRejetee);
});

test('relance : statut lu chez l\'agrégateur quand la notification s\'est perdue', async () => {
  const f = await factureCv();
  demo.notifier({ reference: f.referencePaiement, statut: 'reussi', montant: f.montantTotal, devise: f.devise });
  assert.equal(await relancerStatut(deps, f), 'reussi');
});

test('agrégateur sans adaptateur refusé ; secret de démonstration obligatoire', async () => {
  const f = await factureCv();
  await assert.rejects(() => ouvrirPaiement(deps, { ...f, agregateur: 'inconnu' }), AgregateurNonConfigure);
  assert.throws(() => new AgregateurSimule({ secret: 'court' }), /trop court/);
  await assert.rejects(() => preparerFacture(deps, { lignes: [{ produit: 'cv_personnalise' }] }), /candidat OU une entreprise/);
});

test('avoir qui couvre tout : facture réglée, aucune page de paiement ouverte', async () => {
  const c = await insererCandidat(db, 2);
  await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = 'CI' where id = $1`, [c]);
  // Même palier payé deux fois par erreur : le second paiement devient un avoir.
  const a = await preparerFacture(deps, { candidatId: c, lignes: [{ produit: 'or' }] });
  const b = await preparerFacture(deps, { candidatId: c, lignes: [{ produit: 'or' }] });
  for (const f of [a, b]) {
    const { corpsBrut, entetes } = demo.notifier({ reference: f.referencePaiement, statut: 'reussi', montant: f.montantTotal, devise: f.devise });
    await recevoirNotification(deps, 'demo', corpsBrut, entetes);
  }
  const cv = await preparerFacture(deps, { candidatId: c, lignes: [{ produit: 'cv_personnalise' }] });
  assert.equal(cv.statut, 'reussi');
  assert.equal(cv.montantTotal, 0);
  assert.equal(cv.montantAvoir, cv.lignes[0].montant);
  assert.equal(cv.lignes[0].montantAvoir, cv.lignes[0].montant);
  await assert.rejects(() => ouvrirPaiement(deps, cv), /réglée par avoir/);
});

test('DT-062 : page ouverte mais réservation non libérée (base en panne) : le client reçoit quand même sa page', async () => {
  const f = await factureCv();
  const depot: DepotPaiements = {
    ...deps.depot,
    reserverOuverture: async () => true,
    libererOuverture: async () => { throw new Error('base en panne'); },
  };
  const { urlPaiement } = await ouvrirPaiement({ ...deps, depot }, f);
  assert.match(urlPaiement, /^https:\/\//);
});
