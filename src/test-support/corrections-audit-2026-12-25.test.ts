import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';
import { clientRpcPglite } from './client-pglite';
import { remplacerClientSupabasePourTests } from '../agents/transversal/agent-21-supabase/client';
import { creerCompteCandidat } from '../agents/transversal/agent-21-supabase';
import { AgregateurPayDunya, recevoirNotification, type DependancesPaiement } from '../agents/transversal/agent-17-paiement';
import { depotPaiementsServeur } from '../agents/transversal/agent-17-paiement/depot-serveur';
import { creerRouteurDeTest } from '../agents/transversal/agent-22-deepseek/routeur-de-test';
import { certifierEtEnregistrerStructure, verifierEtEnregistrerPieceResponsable, type StatutSite } from '../agents/verification/agent-6-certif-recruteur';
import { creerCertificationEntreprise } from '../api/espaces';
import { traiterRequeteEspaces } from '../api/espaces';
import { traiterRequeteConsole } from '../api/console';
import { signerJeton } from '../shared/jetons';
import { codeTotp, pasCourant } from '../shared/totp';

// Corrections de l'audit du 25/12/2026 (DT-062), règles du fondateur :
//  1. un second paiement de la même commande est refusé ; un candidat Or ne paie ni Bronze, ni
//     Argent, ni Or ;
//  2. le code de l'application d'authentification de la console : 5 essais au plus ;
//  3. seule une entreprise certifiée révèle un candidat ;
//  4. un même IFU ne sert pas à plusieurs comptes.
// Réel : routes de l'API, Agents #17 et #21, toute la base. Fictif : les réponses de PayDunya.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
let versionRecruteur: string;
let paiement: DependancesPaiement;
let index = 8800;
const secretAvant = process.env.ELITEJOB_SECRET_JETONS;

// PayDunya fictif : chaque facture créée est distincte et garde son propre statut.
interface FactureFictive { reference: string; montant: number; statut: string }
const factures = new Map<string, FactureFictive>();
let payDunyaEnPanne = false;
let lectureEnPanne = false;
const payDunya = (async (url: string | URL, init?: RequestInit) => {
  if (payDunyaEnPanne) return new Response('{}', { status: 503 });
  const adresse = String(url);
  if (adresse.endsWith('/checkout-invoice/create')) {
    const b = JSON.parse(String(init?.body)) as Json;
    const jeton = `facture${factures.size + 1}`;
    factures.set(jeton, { reference: b.custom_data.reference, montant: b.invoice.total_amount, statut: 'pending' });
    return new Response(JSON.stringify({ response_code: '00', response_text: `https://paydunya.com/checkout/${jeton}`, token: jeton }));
  }
  if (lectureEnPanne) return new Response('{}', { status: 503 });
  const f = factures.get(adresse.split('/').pop() as string);
  if (!f) return new Response('{}', { status: 404 });
  return new Response(JSON.stringify({
    response_code: '00', status: f.statut, invoice: { total_amount: f.montant }, custom_data: { reference: f.reference },
  }));
}) as typeof fetch;

async function un<T = Json>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0]?.v;
}
const nombre = async (sql: string, params: unknown[] = []) => Number(await un(sql, params));

before(async () => {
  process.env.ELITEJOB_SECRET_JETONS = 's'.repeat(40);
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
  const admin = await un<string>(`select fn_creer_super_admin('f@t.local', 'F') as v`);
  versionRecruteur = await un(`select fn_admin_publier_version_cgu($1, 'recruteur', null, '1.0', $2, true, null::timestamptz) as v`, [admin, 'a'.repeat(64)]);
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('paydunya', 'PayDunya', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) select 'paydunya', code from pays where etat = 'ouvert'`);
  paiement = {
    depot: depotPaiementsServeur,
    agregateurs: {
      paydunya: new AgregateurPayDunya(
        { cleMaitre: 'm', clePrivee: 'p', jeton: 'j', mode: 'test', urlPublique: 'https://elitejob.test', urlApi: 'https://api.elitejob.test' },
        payDunya
      ),
    },
  };
});
after(async () => {
  remplacerClientSupabasePourTests(null);
  if (secretAvant === undefined) delete process.env.ELITEJOB_SECRET_JETONS;
  else process.env.ELITEJOB_SECRET_JETONS = secretAvant;
  await db.close();
});

async function candidat(): Promise<string> {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = 'SN' where id = $1`, [id]);
  return id;
}

async function recruteur(email: string, pays = 'SN'): Promise<{ recruteurId: string; entrepriseId: string }> {
  return un(`select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, 'test') as v`, [
    JSON.stringify({ nom: 'Bâtir SA', pays }), JSON.stringify({ email, nom: 'Ouédraogo', prenoms: 'Awa' }), versionRecruteur,
  ]);
}

async function appel(espace: 'candidat' | 'recruteur', compte: string, action: string, corps: Json): Promise<{ statut: number; corps: Json }> {
  const session = signerJeton(compte, `session-${espace}`, new Date(Date.now() + 3600_000));
  const r = await traiterRequeteEspaces(new Request(`https://api.elitejob.test/api/${espace}/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-elitejob-ip': '10.0.0.1', authorization: `Bearer ${session}` },
    body: JSON.stringify(corps),
  }), { paiement });
  return { statut: r.status, corps: (await r.json()) as Json };
}

const commanderCandidat = (id: string, produit: string) =>
  un<string>(`select fn_creer_commande($1, null, $2::jsonb) as v`, [id, JSON.stringify([{ produit }])]);
const commanderEntreprise = (id: string, ligne: Json) =>
  un<string>(`select fn_creer_commande(null, $1, $2::jsonb) as v`, [id, JSON.stringify([ligne])]);
const jetonDe = (url: string) => url.split('/').pop() as string;

/** PayDunya encaisse la facture puis avise la plateforme (vraie route de l'Agent #17). */
async function encaisser(jeton: string): Promise<string> {
  const f = factures.get(jeton) as FactureFictive;
  f.statut = 'completed';
  return recevoirNotification(paiement, 'paydunya', JSON.stringify({
    data: { hash: createHash('sha512').update('m').digest('hex'), invoice: { token: jeton }, custom_data: { reference: f.reference } },
  }), { 'content-type': 'application/json' });
}

// ---------------------------------------------------------------------------- Lot 1 : paiement

test('C1, C3 : un candidat Or ne commande ni Bronze, ni Argent, ni Or ; Diamant au prix de la différence', async () => {
  const c = await candidat();
  const or = await appel('candidat', c, 'payer', { commandeId: await commanderCandidat(c, 'or') });
  assert.equal(await encaisser(jetonDe(or.corps.urlPaiement)), 'reussi');
  for (const produit of ['bronze', 'argent', 'or']) {
    await assert.rejects(() => commanderCandidat(c, produit), /est déjà payé/, produit);
  }
  const diamant = await commanderCandidat(c, 'diamant');
  assert.equal(await nombre('select montant_total as v from commandes where id = $1', [diamant]), 19900 - 16900);
  assert.equal((await appel('candidat', c, 'payer', { commandeId: diamant })).statut, 200);
});

test('C2 : une ancienne commande Bronze, Argent ou Or restée ouverte ne se paie plus après Or', async () => {
  const c = await candidat();
  const anciennes = { bronze: await commanderCandidat(c, 'bronze'), argent: await commanderCandidat(c, 'argent'), or: await commanderCandidat(c, 'or') };
  const payee = await appel('candidat', c, 'payer', { commandeId: await commanderCandidat(c, 'or') });
  await encaisser(jetonDe(payee.corps.urlPaiement));
  const avant = factures.size;
  for (const [produit, commandeId] of Object.entries(anciennes)) {
    const r = await appel('candidat', c, 'payer', { commandeId });
    assert.equal(r.statut, 409, produit);
    assert.match(r.corps.erreur, /déjà payé/, produit);
  }
  assert.equal(factures.size, avant, 'aucune page de paiement ouverte');
});

test('C2 : une commande Diamant calculée avant le paiement d’Or est à refaire (sinon trop-perçu)', async () => {
  const c = await candidat();
  const diamantPleinTarif = await commanderCandidat(c, 'diamant');
  const or = await appel('candidat', c, 'payer', { commandeId: await commanderCandidat(c, 'or') });
  await encaisser(jetonDe(or.corps.urlPaiement));
  const r = await appel('candidat', c, 'payer', { commandeId: diamantPleinTarif });
  assert.equal(r.statut, 409);
  assert.match(r.corps.erreur, /refaites votre commande/);
});

test('C4 : deux clics sur « Payer » rendent la même page', async () => {
  const c = await candidat();
  const commandeId = await commanderCandidat(c, 'bronze');
  const avant = factures.size;
  const a = await appel('candidat', c, 'payer', { commandeId });
  const b = await appel('candidat', c, 'payer', { commandeId });
  assert.equal(a.statut, 200);
  assert.equal(b.corps.urlPaiement, a.corps.urlPaiement);
  assert.equal(factures.size, avant + 1);
});

test('C4 : deux clics simultanés n’ouvrent qu’une page', async () => {
  const c = await candidat();
  const commandeId = await commanderCandidat(c, 'bronze');
  const avant = factures.size;
  const r = await Promise.all([1, 2, 3].map(() => appel('candidat', c, 'payer', { commandeId })));
  assert.equal(factures.size, avant + 1);
  assert.ok(r.some((x) => x.statut === 200));
  for (const x of r) assert.ok(x.statut === 200 || x.statut === 409, `statut ${x.statut}`);
  assert.equal((await appel('candidat', c, 'payer', { commandeId })).statut, 200, 'le clic suivant retrouve la page');
});

test('C5 : une commande réglée ne se repaie pas, même si la notification s’est perdue', async () => {
  const c = await candidat();
  const commandeId = await commanderCandidat(c, 'bronze');
  const a = await appel('candidat', c, 'payer', { commandeId });
  (factures.get(jetonDe(a.corps.urlPaiement)) as FactureFictive).statut = 'completed'; // aucune notification
  const avant = factures.size;
  assert.equal((await appel('candidat', c, 'payer', { commandeId })).statut, 409);
  assert.equal(factures.size, avant);
  assert.equal(await un('select statut as v from commandes where id = $1', [commandeId]), 'reussi', 'le paiement perdu est retrouvé');
  assert.equal(await un('select palier_paye as v from candidats where id = $1', [c]), 'bronze');
  assert.equal((await appel('candidat', c, 'payer', { commandeId })).statut, 409);
});

for (const statut of ['cancelled', 'expired', 'failed']) {
  test(`C6 : page « ${statut} » chez PayDunya : une nouvelle page s’ouvre et se paie`, async () => {
    const c = await candidat();
    const commandeId = await commanderCandidat(c, 'bronze');
    const a = await appel('candidat', c, 'payer', { commandeId });
    (factures.get(jetonDe(a.corps.urlPaiement)) as FactureFictive).statut = statut;
    const b = await appel('candidat', c, 'payer', { commandeId });
    assert.equal(b.statut, 200);
    assert.notEqual(b.corps.urlPaiement, a.corps.urlPaiement);
    assert.equal(await encaisser(jetonDe(b.corps.urlPaiement)), 'reussi');
    assert.equal(await nombre('select count(*) as v from anomalies_paiement where commande_id = $1', [commandeId]), 0);
  });
}

test('C6 : PayDunya injoignable : aucune seconde page, réessai possible ensuite', async () => {
  const c = await candidat();
  const commandeId = await commanderCandidat(c, 'bronze');
  const a = await appel('candidat', c, 'payer', { commandeId });
  const avant = factures.size;
  payDunyaEnPanne = true;
  try {
    assert.equal((await appel('candidat', c, 'payer', { commandeId })).statut, 503);
  } finally {
    payDunyaEnPanne = false;
  }
  assert.equal(factures.size, avant);
  assert.equal((await appel('candidat', c, 'payer', { commandeId })).corps.urlPaiement, a.corps.urlPaiement);
});

test('C7 : second encaissement malgré tout : service livré une fois, paiement tracé une fois, avoir du montant', async () => {
  const e = await recruteur('c7@batir.sn');
  const commandeId = await commanderEntreprise(e.entrepriseId, { produit: 'abonnement_bronze' });
  const a = jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId })).corps.urlPaiement);
  (factures.get(a) as FactureFictive).statut = 'cancelled';
  const b = jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId })).corps.urlPaiement);
  assert.notEqual(a, b);
  assert.equal(await encaisser(b), 'reussi');
  await encaisser(b); // notification renvoyée par l'agrégateur : rien de plus
  assert.equal(await nombre('select count(*) as v from anomalies_paiement where commande_id = $1', [commandeId]), 0);
  await encaisser(a); // la page abandonnée a quand même encaissé
  await encaisser(a);
  assert.equal(await nombre('select count(*) as v from abonnements_recruteurs where entreprise_id = $1', [e.entrepriseId]), 1);
  const anomalies = (await db.query<{ nature: string }>('select nature from anomalies_paiement where commande_id = $1', [commandeId])).rows;
  assert.deepEqual(anomalies, [{ nature: 'double_paiement' }]);
  const avoirs = (await db.query<{ montant: string }>('select montant from avoirs where entreprise_id = $1', [e.entrepriseId])).rows;
  assert.deepEqual(avoirs.map((x) => Number(x.montant)), [199000]);
});

// ------------------------------------------------- Point 34 : même service, commandes distinctes

const CERTIF = { produit: 'certif_entreprise' };
const BRONZE = { produit: 'abonnement_bronze' };
const factureDe = (jeton: string) => factures.get(jeton) as FactureFictive;
type Recruteur = { recruteurId: string; entrepriseId: string };

/** Deux commandes du même service, chacune avec sa page : la première est dite annulée, puis encaisse quand même. */
async function deuxPages(e: Recruteur, ligne: Json): Promise<[string, string]> {
  const c1 = await commanderEntreprise(e.entrepriseId, ligne);
  const a = jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c1 })).corps.urlPaiement);
  factureDe(a).statut = 'cancelled';
  const c2 = await commanderEntreprise(e.entrepriseId, ligne);
  const b = jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c2 })).corps.urlPaiement);
  assert.notEqual(a, b);
  return [a, b];
}
const anomaliesDe = async (entrepriseId: string) => (await db.query<{ nature: string }>(
  'select a.nature from anomalies_paiement a join commandes c on c.id = a.commande_id where c.entreprise_id = $1', [entrepriseId]
)).rows.map((x) => x.nature);
const avoirsDe = async (entrepriseId: string) => (await db.query<{ montant: string }>(
  'select montant from avoirs where entreprise_id = $1 order by created_at', [entrepriseId]
)).rows.map((x) => Number(x.montant));
const fournituresDe = (entrepriseId: string, produit: string) =>
  nombre('select count(*) as v from fournitures_service where entreprise_id = $1 and produit = $2', [entrepriseId, produit]);

test('34.1 : une page déjà ouverte pour la certification : la seconde commande renvoie vers elle', async () => {
  const e = await recruteur('p34-1@batir.sn');
  const c1 = await commanderEntreprise(e.entrepriseId, CERTIF);
  const c2 = await commanderEntreprise(e.entrepriseId, CERTIF);
  const a = await appel('recruteur', e.recruteurId, 'payer', { commandeId: c1 });
  const avant = factures.size;
  const b = await appel('recruteur', e.recruteurId, 'payer', { commandeId: c2 });
  assert.equal(b.statut, 200);
  assert.equal(b.corps.urlPaiement, a.corps.urlPaiement);
  assert.equal(b.corps.commandeId, c1, 'l’écran suit la commande réellement payée');
  assert.equal(factures.size, avant);
});

test('34.1 : deux commandes de certification payées au même instant : une seule page', async () => {
  const e = await recruteur('p34-1b@batir.sn');
  const commandes = [await commanderEntreprise(e.entrepriseId, CERTIF), await commanderEntreprise(e.entrepriseId, CERTIF)];
  const avant = factures.size;
  const r = await Promise.all(commandes.map((commandeId) => appel('recruteur', e.recruteurId, 'payer', { commandeId })));
  assert.equal(factures.size, avant + 1);
  assert.ok(r.some((x) => x.statut === 200));
  for (const x of r) assert.ok(x.statut === 200 || x.statut === 409, `statut ${x.statut}`);
});

test('34.1 : un autre service garde sa propre page', async () => {
  const e = await recruteur('p34-1c@batir.sn');
  const a = await appel('recruteur', e.recruteurId, 'payer', { commandeId: await commanderEntreprise(e.entrepriseId, CERTIF) });
  const b = await appel('recruteur', e.recruteurId, 'payer', { commandeId: await commanderEntreprise(e.entrepriseId, BRONZE) });
  assert.equal(b.statut, 200);
  assert.notEqual(b.corps.urlPaiement, a.corps.urlPaiement);
});

test('34.2 : première page annulée : une nouvelle page s’ouvre et se paie', async () => {
  const e = await recruteur('p34-2@batir.sn');
  const [, b] = await deuxPages(e, CERTIF);
  assert.equal(await encaisser(b), 'reussi');
  assert.deepEqual(await anomaliesDe(e.entrepriseId), []);
});

test('34.3 : PayDunya ne répond pas : la seconde commande n’ouvre aucune page', async () => {
  const e = await recruteur('p34-3@batir.sn');
  const c1 = await commanderEntreprise(e.entrepriseId, CERTIF);
  const c2 = await commanderEntreprise(e.entrepriseId, CERTIF);
  await appel('recruteur', e.recruteurId, 'payer', { commandeId: c1 });
  const avant = factures.size;
  // Seule la lecture de statut est en panne : l'ouverture d'une seconde page resterait possible.
  lectureEnPanne = true;
  try {
    assert.equal((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c2 })).statut, 503);
  } finally {
    lectureEnPanne = false;
  }
  assert.equal(factures.size, avant);
});

test('34.3 : première commande réglée sans notification : elle est confirmée, la seconde ne se paie pas', async () => {
  const e = await recruteur('p34-3b@batir.sn');
  const c1 = await commanderEntreprise(e.entrepriseId, CERTIF);
  const c2 = await commanderEntreprise(e.entrepriseId, CERTIF);
  factureDe(jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c1 })).corps.urlPaiement)).statut = 'completed';
  const avant = factures.size;
  assert.equal((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c2 })).statut, 409);
  assert.equal(factures.size, avant);
  assert.equal(await un('select statut as v from commandes where id = $1', [c1]), 'reussi');
});

for (const inverse of [false, true]) {
  test(`34.4, 34.5 : deux commandes de certification encaissées${inverse ? ' (ordre inverse)' : ''}, notifications répétées : un service, un avoir`, async () => {
    const e = await recruteur(`p34-4${inverse}@batir.sn`);
    const pages = await deuxPages(e, CERTIF);
    if (inverse) pages.reverse();
    await encaisser(pages[0]);
    assert.deepEqual(await avoirsDe(e.entrepriseId), []);
    for (let i = 0; i < 3; i++) await encaisser(pages[1]);
    await encaisser(pages[0]);
    assert.equal(await fournituresDe(e.entrepriseId, 'certif_entreprise'), 1);
    assert.deepEqual(await anomaliesDe(e.entrepriseId), ['double_paiement']);
    assert.deepEqual(await avoirsDe(e.entrepriseId), [24900]);
  });
}

test('34.7 : deux commandes du même abonnement encaissées : un abonnement, un avoir', async () => {
  const e = await recruteur('p34-7@batir.sn');
  for (const page of await deuxPages(e, BRONZE)) await encaisser(page);
  assert.equal(await nombre('select count(*) as v from abonnements_recruteurs where entreprise_id = $1', [e.entrepriseId]), 1);
  assert.deepEqual(await anomaliesDe(e.entrepriseId), ['double_paiement']);
  assert.deepEqual(await avoirsDe(e.entrepriseId), [199000]);
});

test('34.8 : renouvellement commandé après le premier paiement : accepté, sans avoir', async () => {
  const e = await recruteur('p34-8@batir.sn');
  await abonner(e);
  await abonner(e);
  assert.equal(await nombre('select count(*) as v from abonnements_recruteurs where entreprise_id = $1', [e.entrepriseId]), 2);
  assert.deepEqual(await anomaliesDe(e.entrepriseId), []);
});

test('34.7 : une ancienne commande du même abonnement ne se paie plus après un paiement', async () => {
  const e = await recruteur('p34-7b@batir.sn');
  const ancienne = await commanderEntreprise(e.entrepriseId, BRONZE);
  await abonner(e);
  const avant = factures.size;
  const r = await appel('recruteur', e.recruteurId, 'payer', { commandeId: ancienne });
  assert.equal(r.statut, 409);
  assert.match(r.corps.erreur, /refaites votre commande/);
  assert.equal(factures.size, avant);
});

test('34.4 : l’avoir du double paiement ne recrédite pas une part d’avoir déjà utilisée ailleurs', async () => {
  const e = await recruteur('p34-4c@batir.sn');
  await un('select fn_admin_emettre_avoir((select id from utilisateurs_plateforme limit 1), null, $1, 4900, $2) as v', [e.entrepriseId, 'Avoir de test']);
  const [a, b] = await deuxPages(e, CERTIF); // la seconde commande reprend l'avoir de la première
  assert.deepEqual([factureDe(a).montant, factureDe(b).montant], [20000, 20000]);
  await encaisser(b);
  await encaisser(a);
  const encaisse = factureDe(a).montant + factureDe(b).montant;
  const utilise = await nombre('select montant - fn_solde_avoir(id) as v from avoirs where entreprise_id = $1 and origine = $2', [e.entrepriseId, 'geste_commercial']);
  const rendu = (await avoirsDe(e.entrepriseId)).slice(1).reduce((x, y) => x + y, 0);
  assert.equal(rendu, encaisse + utilise - 24900, 'rendu = tout ce qui a été versé, moins un seul service');
});

test('34.1 : page déjà ouverte à un autre montant : refus clair, ni renvoi vers le montant plus élevé, ni seconde page', async () => {
  const e = await recruteur('p34-1d@batir.sn');
  const c1 = await commanderEntreprise(e.entrepriseId, CERTIF);
  const page = await appel('recruteur', e.recruteurId, 'payer', { commandeId: c1 });
  await un('select fn_admin_emettre_avoir((select id from utilisateurs_plateforme limit 1), null, $1, 4900, $2) as v', [e.entrepriseId, 'Avoir de test']);
  const c2 = await commanderEntreprise(e.entrepriseId, CERTIF);
  const avant = factures.size;
  const r = await appel('recruteur', e.recruteurId, 'payer', { commandeId: c2 });
  assert.equal(r.statut, 409);
  assert.match(r.corps.erreur, /24\s?900/);
  assert.equal(factures.size, avant);
  // Page annulée par le client : la commande au bon montant se paie.
  factureDe(jetonDe(page.corps.urlPaiement)).statut = 'cancelled';
  const ok = await appel('recruteur', e.recruteurId, 'payer', { commandeId: c2 });
  assert.equal(factureDe(jetonDe(ok.corps.urlPaiement)).montant, 20000);
});

test('34.4 : palier dépassé, payé alors que son avoir a déjà servi : l’avoir rend l’argent reçu, pas plus', async () => {
  const c = await candidat();
  await un('select fn_admin_emettre_avoir((select id from utilisateurs_plateforme limit 1), $1, null, 2900, $2) as v', [c, 'Avoir de test']);
  const page = async (produit: string) => jetonDe((await appel('candidat', c, 'payer', { commandeId: await commanderCandidat(c, produit) })).corps.urlPaiement);
  const bronze = await page('bronze');
  const argent = await page('argent'); // reprend l'avoir du bronze
  assert.deepEqual([factureDe(bronze).montant, factureDe(argent).montant], [2000, 7000]);
  await encaisser(argent);
  await encaisser(bronze);
  const rendu = await nombre(`select coalesce(sum(montant), 0) as v from avoirs where candidat_id = $1 and origine <> 'geste_commercial'`, [c]);
  assert.equal(rendu, 2000);
});

test('34.4 : renvoyé vers l’ancienne page puis revenu sans payer : la nouvelle commande mène toujours à cette page', async () => {
  const e = await recruteur('p34-4d@batir.sn');
  await un('select fn_admin_emettre_avoir((select id from utilisateurs_plateforme limit 1), null, $1, 4900, $2) as v', [e.entrepriseId, 'Avoir de test']);
  const c1 = await commanderEntreprise(e.entrepriseId, CERTIF);
  const page = await appel('recruteur', e.recruteurId, 'payer', { commandeId: c1 });
  const c2 = await commanderEntreprise(e.entrepriseId, CERTIF);
  for (let i = 0; i < 3; i++) {
    const r = await appel('recruteur', e.recruteurId, 'payer', { commandeId: c2 });
    assert.equal(r.statut, 200, r.corps.erreur);
    assert.equal(r.corps.urlPaiement, page.corps.urlPaiement);
  }
  await encaisser(jetonDe(page.corps.urlPaiement));
  assert.deepEqual(await anomaliesDe(e.entrepriseId), []);
});

test('34.1 : ancienne commande chez un agrégateur retiré : la nouvelle se paie quand même', async () => {
  const e = await recruteur('p34-1e@batir.sn');
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('retire', 'Retiré', 'reel', true)`);
  await db.query(`update agregateurs_pays set agregateur = 'retire' where pays = 'SN'`);
  const c1 = await commanderEntreprise(e.entrepriseId, CERTIF);
  await db.query(`update agregateurs_pays set agregateur = 'paydunya' where pays = 'SN'`);
  assert.equal(await un('select agregateur as v from commandes where id = $1', [c1]), 'retire');
  await un(`select fn_enregistrer_ouverture_paiement($1, 'ancien', 'https://ancien.test/page') as v`, [c1]);
  const r = await appel('recruteur', e.recruteurId, 'payer', { commandeId: await commanderEntreprise(e.entrepriseId, CERTIF) });
  assert.equal(r.statut, 200, r.corps.erreur);
});

test('Avoir déplacé vers une autre commande, ancienne page payée : service non livré, argent reçu rendu en avoir', async () => {
  const e = await recruteur('avoir-1@batir.sn');
  await un('select fn_admin_emettre_avoir((select id from utilisateurs_plateforme limit 1), null, $1, 3000, $2) as v', [e.entrepriseId, 'Avoir de test']);
  const c1 = await commanderEntreprise(e.entrepriseId, CERTIF);
  const page = jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c1 })).corps.urlPaiement);
  assert.equal(factureDe(page).montant, 21900);
  const c2 = await commanderEntreprise(e.entrepriseId, BRONZE); // prend l'avoir, et le dépense
  await encaisser(jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c2 })).corps.urlPaiement));
  await encaisser(page);
  await encaisser(page);
  assert.equal(await fournituresDe(e.entrepriseId, 'certif_entreprise'), 0);
  assert.equal(await un('select fn_certification_entreprise_payee($1) as v', [e.entrepriseId]), false);
  assert.deepEqual(await anomaliesDe(e.entrepriseId), ['avoir_deja_utilise']);
  assert.deepEqual(await avoirsDe(e.entrepriseId), [3000, 21900]);
  const vu = await appel('recruteur', e.recruteurId, 'paiement-verifier', { commandeId: c1 });
  assert.deepEqual(vu.corps, { statut: 'reussi', renduEnAvoir: 21900 });
  // La liste des commandes le dit aussi, même si la confirmation arrive après le retour du client.
  for (const route of ['espace', 'historique']) {
    const r = (await appel('recruteur', e.recruteurId, route, { type: 'commandes' })).corps;
    const liste = (r.commandes ?? r.elements) as { id: string; renduEnAvoir?: number }[];
    assert.equal(liste.find((x) => x.id === c1)?.renduEnAvoir, 21900, route);
    assert.equal(liste.find((x) => x.id === c2)?.renduEnAvoir, undefined, route);
  }
  // La certification se rachète avec le nouvel avoir.
  const c3 = await commanderEntreprise(e.entrepriseId, CERTIF);
  assert.equal(await nombre('select montant_total as v from commandes where id = $1', [c3]), 3000);
  await encaisser(jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c3 })).corps.urlPaiement));
  assert.equal(await fournituresDe(e.entrepriseId, 'certif_entreprise'), 1);
  assert.deepEqual((await appel('recruteur', e.recruteurId, 'paiement-verifier', { commandeId: c3 })).corps, { statut: 'reussi' });
});

test('Avoir seulement réservé par une commande non payée : la première commande payée le garde et son service est livré', async () => {
  const e = await recruteur('avoir-2@batir.sn');
  await un('select fn_admin_emettre_avoir((select id from utilisateurs_plateforme limit 1), null, $1, 3000, $2) as v', [e.entrepriseId, 'Avoir de test']);
  const c1 = await commanderEntreprise(e.entrepriseId, CERTIF);
  const p1 = jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c1 })).corps.urlPaiement);
  const c2 = await commanderEntreprise(e.entrepriseId, BRONZE); // réserve l'avoir, page ouverte, non payée
  const p2 = jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: c2 })).corps.urlPaiement);
  await encaisser(p1);
  assert.equal(await fournituresDe(e.entrepriseId, 'certif_entreprise'), 1);
  assert.deepEqual(await anomaliesDe(e.entrepriseId), []);
  assert.equal(await nombre('select sum(fn_solde_avoir(id)) as v from avoirs where entreprise_id = $1', [e.entrepriseId]), 0, 'avoir dépensé une seule fois');
  // L'autre page, au prix réduit par le même avoir, ne livre plus rien : l'argent reçu est rendu.
  const recu = factureDe(p2).montant;
  await encaisser(p2);
  assert.deepEqual(await anomaliesDe(e.entrepriseId), ['avoir_deja_utilise']);
  assert.deepEqual(await avoirsDe(e.entrepriseId), [3000, recu]);
});

test('Avoir déplacé : dans un panier, seule la ligne que l’avoir payait n’est pas livrée', async () => {
  const c = await candidat();
  await un('select fn_admin_emettre_avoir((select id from utilisateurs_plateforme limit 1), $1, null, 1000, $2) as v', [c, 'Avoir de test']);
  const panier = await un<string>(`select fn_creer_commande($1, null, $2::jsonb) as v`, [c, JSON.stringify([{ produit: 'lettre_motivation' }, { produit: 'mail_recruteur' }])]);
  const page = jetonDe((await appel('candidat', c, 'payer', { commandeId: panier })).corps.urlPaiement);
  const autre = await commanderCandidat(c, 'cv_personnalise');
  await encaisser(jetonDe((await appel('candidat', c, 'payer', { commandeId: autre })).corps.urlPaiement));
  await encaisser(page);
  const lignes = (await db.query<{ avoir: string; du: string; livre: boolean }>(
    `select montant_avoir as avoir, montant_du as du, exists (select 1 from fournitures_service f where f.transaction_id = t.id) as livre
       from transactions t where commande_id = $1`, [panier])).rows;
  for (const l of lignes) assert.equal(l.livre, Number(l.avoir) === 0);
  assert.equal(lignes.filter((l) => l.livre).length, 1);
  assert.equal((await appel('candidat', c, 'paiement-verifier', { commandeId: panier })).corps.renduEnAvoir !== undefined, true, 'le client est prévenu, même sans argent à rendre');
  const rendu = lignes.filter((l) => !l.livre).reduce((s, l) => s + Number(l.du) - Number(l.avoir), 0);
  assert.equal(await nombre(`select sum(montant) as v from avoirs where candidat_id = $1 and origine = 'avoir_deja_utilise'`, [c]), rendu);
});

test('34.9 : deux paliers identiques d’un candidat : une seule page', async () => {
  const c = await candidat();
  const [c1, c2] = [await commanderCandidat(c, 'bronze'), await commanderCandidat(c, 'bronze')];
  const a = await appel('candidat', c, 'payer', { commandeId: c1 });
  assert.equal((await appel('candidat', c, 'payer', { commandeId: c2 })).corps.urlPaiement, a.corps.urlPaiement);
});

test('Lot 1 : certification d’entreprise déjà payée : une ancienne commande ne se paie plus', async () => {
  const e = await recruteur('certif@batir.sn');
  const ancienne = await commanderEntreprise(e.entrepriseId, { produit: 'certif_entreprise' });
  const nouvelle = await commanderEntreprise(e.entrepriseId, { produit: 'certif_entreprise' });
  await encaisser(jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: nouvelle })).corps.urlPaiement));
  const r = await appel('recruteur', e.recruteurId, 'payer', { commandeId: ancienne });
  assert.equal(r.statut, 409);
  assert.match(r.corps.erreur, /déjà/);
});

test('Lot 1 : un refus de la base garde son motif (inscription d’un candidat), au lieu de « service indisponible »', async () => {
  await assert.rejects(
    creerCompteCandidat({
      identite: {} as Parameters<typeof creerCompteCandidat>[0]['identite'],
      versionCguId: versionRecruteur, adresseIp: '10.0.0.1', appareil: null,
    } as Parameters<typeof creerCompteCandidat>[0]),
    (e: unknown) => e instanceof Error && /accepter la version des CGU en vigueur/.test(e.message)
  );
});

// ----------------------------------------------------------------------------- Lot 2 : console

async function appelConsole(action: string, corps: Json, jeton?: string, code = '123456'): Promise<{ statut: number; corps: Json }> {
  const r = await traiterRequeteConsole(new Request(`https://api.elitejob.test/api/console/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: JSON.stringify(corps),
  }), { envoyerCode: async () => undefined, genererCode: () => code });
  return { statut: r.status, corps: (await r.json()) as Json };
}

/** Code reçu par email, puis étape de l'application d'authentification. */
async function etapeConsole(code: string): Promise<Json> {
  assert.equal((await appelConsole('code', { email: 'f@t.local' }, undefined, code)).statut, 200);
  const r = await appelConsole('verifier', { email: 'f@t.local', code });
  assert.equal(r.statut, 200, JSON.stringify(r.corps));
  return r.corps;
}

const mauvaisCode = (cle: string, i: number) => {
  const bons = [-2, -1, 0, 1, 2].map((d) => codeTotp(cle, pasCourant(new Date()) + d));
  let n = 100000 + i;
  while (bons.includes(String(n))) n += 1000;
  return String(n);
};

test('C8 : console : après 5 codes faux, même le bon code est refusé ; une nouvelle connexion débloque', async () => {
  const premiere = await etapeConsole('111111');
  const cle = premiere.cle as string;
  for (let i = 0; i < 5; i++) {
    assert.equal((await appelConsole('authentifier', { code: mauvaisCode(cle, i) }, premiere.etape)).statut, 401);
  }
  const bloque = await appelConsole('authentifier', { code: codeTotp(cle, pasCourant(new Date())) }, premiere.etape);
  assert.equal(bloque.statut, 429);
  assert.match(bloque.corps.erreur, /depuis le début/);
  const seconde = await etapeConsole('222222');
  const cle2 = (seconde.cle ?? cle) as string;
  assert.equal((await appelConsole('authentifier', { code: codeTotp(cle2, pasCourant(new Date())) }, seconde.etape)).statut, 200);
});

test('C8 : console : 50 essais simultanés, 5 au plus sont examinés', async () => {
  await db.query('update utilisateurs_plateforme set totp_dernier_pas = null');
  const { etape } = await etapeConsole('333333');
  const r = await Promise.all(Array.from({ length: 50 }, (_, i) => appelConsole('authentifier', { code: String(500000 + i) }, etape)));
  assert.equal(r.filter((x) => x.statut === 401).length, 5);
  assert.equal(r.filter((x) => x.statut === 429).length, 45);
});

// ------------------------------------------------------------------------- Lot 3 : révélation

async function candidatVisible(): Promise<string> {
  const id = await candidat();
  await db.query(`update candidats set palier_paye = 'or' where id = $1`, [id]);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide'), ($1, 2, 'valide'), ($1, 3, 'valide')`, [id]);
  assert.equal(await un('select visible_recruteur as v from candidats where id = $1', [id]), true);
  return id;
}
let numeroIfu = 1000;
const certifier = (entrepriseId: string) =>
  db.query(`update entreprises set certifiee = true, ifu = $2, ifu_statut = 'actif' where id = $1`, [entrepriseId, `IFU${numeroIfu++}`]);
async function abonner(e: { recruteurId: string; entrepriseId: string }): Promise<void> {
  const commandeId = await commanderEntreprise(e.entrepriseId, { produit: 'abonnement_bronze' });
  await encaisser(jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId })).corps.urlPaiement));
}
const revelations = async (recruteurId: string): Promise<Json[]> =>
  (await un('select fn_espace_recruteur($1) as v', [recruteurId])).revelations;

test('C9 : entreprise jamais certifiée : aucune révélation, ni par abonnement ni à l’unité', async () => {
  const e = await recruteur('c9a@batir.sn');
  const c = await candidatVisible();
  await abonner(e);
  const r = await appel('recruteur', e.recruteurId, 'reveler', { candidatId: c });
  assert.equal(r.statut, 403, JSON.stringify(r.corps));
  assert.match(r.corps.erreur, /certifiée/);
  await assert.rejects(() => commanderEntreprise(e.entrepriseId, { produit: 'revelation_profil', cible_candidat_id: c }), /certifiée/);
  assert.deepEqual(await revelations(e.recruteurId), []);
});

for (const [cas, maj] of [
  ['certification retirée', 'certifiee = false'],
  ['IFU désactivé', `ifu_statut = 'desactive'`],
] as const) {
  test(`C9 : ${cas} après coup : plus de révélation, les profils déjà révélés restent`, async () => {
    const e = await recruteur(`c9-${cas.length}@batir.sn`);
    const [dejaVu, vise] = [await candidatVisible(), await candidatVisible()];
    await certifier(e.entrepriseId);
    await abonner(e);
    assert.equal((await appel('recruteur', e.recruteurId, 'reveler', { candidatId: dejaVu })).statut, 200);
    const aLUnite = await commanderEntreprise(e.entrepriseId, { produit: 'revelation_profil', cible_candidat_id: vise });
    const page = jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId: aLUnite })).corps.urlPaiement);
    await db.query(`update entreprises set ${maj} where id = $1`, [e.entrepriseId]);
    assert.equal((await appel('recruteur', e.recruteurId, 'reveler', { candidatId: vise })).statut, 403);
    assert.equal((await appel('recruteur', e.recruteurId, 'payer', { commandeId: aLUnite })).statut, 403);
    // Page déjà ouverte et réglée malgré tout : aucune identité, le montant devient un avoir.
    await encaisser(page);
    assert.deepEqual((await revelations(e.recruteurId)).map((x) => x.reference), [dejaVu]);
    assert.deepEqual((await db.query('select nature from anomalies_paiement where commande_id = $1', [aLUnite])).rows, [{ nature: 'entreprise_non_certifiee' }]);
    assert.equal(await nombre('select sum(montant) as v from avoirs where entreprise_id = $1', [e.entrepriseId]), 5000);
  });
}

test('C10 : entreprise certifiée et ONG certifiée (sans IFU) : la révélation marche toujours', async () => {
  for (const [email, ong] of [['c10a@batir.sn', false], ['c10b@ong.sn', true]] as const) {
    const e = await recruteur(email);
    if (ong) await db.query(`update entreprises set certifiee = true, type_organisation = 'association_ong' where id = $1`, [e.entrepriseId]);
    else await certifier(e.entrepriseId);
    await abonner(e);
    const [a, b] = [await candidatVisible(), await candidatVisible()];
    assert.equal((await appel('recruteur', e.recruteurId, 'reveler', { candidatId: a })).statut, 200, email);
    const commandeId = await commanderEntreprise(e.entrepriseId, { produit: 'revelation_profil', cible_candidat_id: b });
    await encaisser(jetonDe((await appel('recruteur', e.recruteurId, 'payer', { commandeId })).corps.urlPaiement));
    assert.equal((await revelations(e.recruteurId)).length, 2, email);
  }
});

test('Révélation hors quota : une entreprise certifiée sans abonnement reçoit la facture, pas une erreur', async () => {
  const e = await recruteur('horsquota@batir.sn');
  await certifier(e.entrepriseId);
  const r = await appel('recruteur', e.recruteurId, 'reveler', { candidatId: await candidatVisible() });
  assert.equal(r.statut, 200, JSON.stringify(r.corps));
  assert.equal(r.corps.facture.montantTotal, 5000);
});

// -------------------------------------------------------------------------------- Lot 4 : IFU

/** Vraie certification (#6 et base) ; seuls la lecture IA et le site officiel sont fictifs. */
function demanderCertification(entrepriseId: string, numero: string, options: { pays?: string; enLigne?: 'actif' | 'non_disponible' } = {}) {
  const lecture = { lisible: true, numero, denomination: 'Bâtir SA', statut: null, suspicionFalsification: false, motif: null };
  return certifierEtEnregistrerStructure({
    entrepriseId, denominationDeclaree: 'Bâtir SA', paysDeclare: options.pays ?? 'SN', type: 'entreprise', ifuUrl: 'https://stockage.test/ifu.jpg',
  }, { routeur: creerRouteurDeTest([lecture]).deps, ifuEnLigne: { verifier: async () => ({ statut: options.enLigne ?? 'actif' }) } });
}
const estCertifiee = (id: string) => un<boolean>('select certifiee as v from entreprises where id = $1', [id]);

test('C11 : un IFU déjà certifié est refusé à un autre compte, même écrit autrement', async () => {
  const [a, b] = [await recruteur('ifu-a@batir.sn'), await recruteur('ifu-b@batir.sn')];
  assert.equal((await demanderCertification(a.entrepriseId, '00456789 2G3')).statut, 'certifiee');
  const refus = await demanderCertification(b.entrepriseId, '00456789-2g3');
  assert.equal(refus.statut, 'a_corriger');
  assert.match(refus.motifs[0], /déjà utilisé par un autre compte/);
  assert.equal(await estCertifiee(b.entrepriseId), false);
  assert.equal(await estCertifiee(a.entrepriseId), true);
});

test('C11 : un numéro RCCM confirmé ne sert pas à deux comptes (Niger)', async () => {
  const demander = (entrepriseId: string, nif: string, rccm: string) => certifierEtEnregistrerStructure({
    entrepriseId, denominationDeclaree: 'Bâtir SA', paysDeclare: 'NE', type: 'entreprise', ifuUrl: 'https://stockage.test/ifu.jpg', rccm,
  }, {
    routeur: creerRouteurDeTest([{ lisible: true, numero: nif, denomination: 'Bâtir SA', statut: null, suspicionFalsification: false, motif: null }]).deps,
    ifuEnLigne: { verifier: async () => ({ statut: 'registre_actif' as const }) },
  });
  const [a, b] = [await recruteur('rccm-a@batir.sn'), await recruteur('rccm-b@batir.sn')];
  assert.equal((await demander(a.entrepriseId, '11111', 'NE-NIM-01-2021-B12-01617')).statut, 'certifiee');
  const refus = await demander(b.entrepriseId, '22222', 'NE NIM 01 2021 B12 01617');
  assert.equal(refus.statut, 'a_corriger');
  assert.match(refus.motifs[0], /déjà utilisé par un autre compte/);
  assert.equal(await estCertifiee(b.entrepriseId), false);
});

test('C11 : deux demandes simultanées avec le même IFU : un seul compte certifié', async () => {
  const comptes = await Promise.all([1, 2, 3].map((i) => recruteur(`ifu-sim${i}@batir.sn`)));
  const r = await Promise.all(comptes.map((c) => demanderCertification(c.entrepriseId, '777888999A')));
  assert.deepEqual(r.map((x) => x.statut).sort(), ['a_corriger', 'a_corriger', 'certifiee']);
});

test('C11 : un IFU envoyé mais non vérifié ne bloque pas son vrai titulaire', async () => {
  const [faux, vrai] = [await recruteur('ifu-faux@batir.sn'), await recruteur('ifu-vrai@batir.sn')];
  assert.equal((await demanderCertification(faux.entrepriseId, '555000111B', { enLigne: 'non_disponible' })).statut, 'en_attente');
  assert.equal((await demanderCertification(vrai.entrepriseId, '555000111B')).statut, 'certifiee');
});

test('C11 : le compte garde son IFU s’il perd sa certification, et peut se faire certifier à nouveau', async () => {
  const [a, b] = [await recruteur('ifu-perd@batir.sn'), await recruteur('ifu-guette@batir.sn')];
  await demanderCertification(a.entrepriseId, '321321321C');
  await db.query('update entreprises set certifiee = false where id = $1', [a.entrepriseId]);
  assert.equal((await demanderCertification(b.entrepriseId, '321321321C')).statut, 'a_corriger');
  assert.equal((await demanderCertification(a.entrepriseId, '321321321C')).statut, 'certifiee');
});

test('C11 : même suite de chiffres dans deux pays : deux numéros différents', async () => {
  const [sn, ci] = [await recruteur('ifu-sn@batir.sn', 'SN'), await recruteur('ifu-ci@batir.ci', 'CI')];
  assert.equal((await demanderCertification(sn.entrepriseId, '100200300')).statut, 'certifiee');
  assert.equal((await demanderCertification(ci.entrepriseId, '100200300', { pays: 'CI' })).statut, 'certifiee');
});

test('C12 : Mali, Burkina Faso et Niger inchangés', async () => {
  const etats = (await db.query<{ code: string; etat: string }>(`select code, etat from pays where code in ('BF', 'ML', 'NE') order by code`)).rows;
  assert.deepEqual(etats, ['BF', 'ML', 'NE'].map((code) => ({ code, etat: 'ouvert' })));
});

// ------------------------------------------------- Point 36 : aucune validation devenue obsolète

const face = (url: string) => ({ url, largeur: 1600, hauteur: 1000, format: 'jpeg' as const, octets: 500_000, empreinte: url, sourceCapture: 'camera_guidee' as const });
const PIECE = { typePiece: 'cni' as const, recto: face('https://stockage.test/r.jpg'), verso: face('https://stockage.test/v.jpg') };
const lue = (i: { nom: string; prenoms: string }) =>
  ({ lisible: true, confiance: 0.97, ...i, lieuNaissance: 'Dakar', sexe: 'F' as const, suspicionFalsification: false });
const identiteDe = (id: string) => un<boolean>('select identite_verifiee as v from comptes_recruteurs where id = $1', [id]);
const renommer = (id: string, nom: string) => db.query('update comptes_recruteurs set nom = $2 where id = $1', [id, nom]);

/** Lecture d'une pièce mise en pause : `repondre` rend la réponse de l'IA quand le test le décide. */
function lectureEnPause(recruteurId: string, nom = 'Ouédraogo', prenoms = 'Awa') {
  let commencee = (): void => {};
  let repondre: (lu: { nom: string; prenoms: string }) => void = () => {};
  const enCours = new Promise<void>((r) => { commencee = r; });
  const reponse = new Promise<{ nom: string; prenoms: string }>((r) => { repondre = r; });
  const resultat = verifierEtEnregistrerPieceResponsable(recruteurId, PIECE, { nom, prenoms }, {
    lire: async () => { commencee(); return lue(await reponse); },
  });
  return { enCours: Promise.race([enCours, resultat.then(() => undefined)]), repondre, resultat };
}

test('36.1, 36.3 : nom changé pendant la lecture, même remis ensuite : réponse refusée', async () => {
  for (const suite of [['Ndiaye'], ['Ndiaye', 'Ouédraogo']]) {
    const r = await recruteur(`p36-1-${suite.length}@batir.sn`);
    const l = lectureEnPause(r.recruteurId);
    await l.enCours;
    for (const nom of suite) await renommer(r.recruteurId, nom);
    l.repondre({ nom: 'Ouédraogo', prenoms: 'Awa' });
    assert.equal((await l.resultat).etat, 'depassee');
    assert.equal(await identiteDe(r.recruteurId), false);
  }
});

test('36.2 : une réponse négative en retard ne retire pas une identité vérifiée depuis', async () => {
  const r = await recruteur('p36-2@batir.sn');
  const ancienne = lectureEnPause(r.recruteurId);
  await ancienne.enCours;
  const nouvelle = lectureEnPause(r.recruteurId);
  nouvelle.repondre({ nom: 'Ouédraogo', prenoms: 'Awa' });
  assert.equal((await nouvelle.resultat).etat, 'conforme');
  ancienne.repondre({ nom: 'Traoré', prenoms: 'Issa' });
  assert.equal((await ancienne.resultat).etat, 'depassee');
  assert.equal(await identiteDe(r.recruteurId), true);
});

test('36.4 : nouvelle pièce envoyée pendant l’ancienne lecture : seule la dernière compte', async () => {
  const r = await recruteur('p36-4@batir.sn');
  const ancienne = lectureEnPause(r.recruteurId);
  await ancienne.enCours;
  const nouvelle = lectureEnPause(r.recruteurId);
  await nouvelle.enCours;
  ancienne.repondre({ nom: 'Ouédraogo', prenoms: 'Awa' });
  assert.equal((await ancienne.resultat).etat, 'depassee');
  assert.equal(await identiteDe(r.recruteurId), false);
  nouvelle.repondre({ nom: 'Traoré', prenoms: 'Issa' });
  assert.equal((await nouvelle.resultat).etat, 'incoherente');
  assert.equal(await identiteDe(r.recruteurId), false);
});

test('36.1 : profil déjà modifié avant la lecture : l’IA n’est pas appelée', async () => {
  const r = await recruteur('p36-1b@batir.sn');
  await renommer(r.recruteurId, 'Ndiaye');
  let lectures = 0;
  const res = await verifierEtEnregistrerPieceResponsable(r.recruteurId, PIECE, { nom: 'Ouédraogo', prenoms: 'Awa' }, {
    lire: async () => { lectures += 1; return lue({ nom: 'Ouédraogo', prenoms: 'Awa' }); },
  });
  assert.equal(res.etat, 'depassee');
  assert.equal(lectures, 0);
});

/** Recruteur dont le responsable est vérifié et la certification payée. */
async function pretACertifier(email: string): Promise<{ recruteurId: string; entrepriseId: string }> {
  const r = await recruteur(email);
  await db.query('update comptes_recruteurs set email_verifie = true, telephone_verifie = true, identite_verifiee = true where id = $1', [r.recruteurId]);
  const commandeId = await commanderEntreprise(r.entrepriseId, CERTIF);
  await encaisser(jetonDe((await appel('recruteur', r.recruteurId, 'payer', { commandeId })).corps.urlPaiement));
  return r;
}
let ifuP36 = 9000;
/** Demande complète (base, #6, décision) ; `pendant` se joue pendant la vérification en ligne. */
async function demande(r: { recruteurId: string; entrepriseId: string }, pendant: () => Promise<unknown> = async () => undefined, enLigne: 'actif' | 'desactive' | 'registre_actif' = 'actif', rccm: string | null = null, statutSite?: StatutSite) {
  const lecture = { lisible: true, numero: `P36X${ifuP36++}`, denomination: 'Bâtir SA', statut: null, suspicionFalsification: false, motif: null };
  return creerCertificationEntreprise({
    lirePiece: async () => undefined,
    documentPourLecture: async () => ({ url: 'https://stockage.test/ifu.jpg' }),
    certification: { routeur: creerRouteurDeTest([lecture]).deps, ifuEnLigne: { verifier: async () => { await pendant(); return { statut: enLigne, ...(statutSite ? { statutSite } : {}) }; } } },
  })({
    entrepriseId: r.entrepriseId, recruteurId: r.recruteurId, denomination: 'Bâtir SA', type: 'entreprise',
    cheminIfu: 'x', cheminAgrement: null, cheminStatuts: null, paysDeclare: 'SN', rccm,
  });
}

test('Un IFU ou un RCCM non confirmé, puis une certification sur papiers (ONG), ne bloque pas le vrai titulaire', async () => {
  const [x, y] = [await pretACertifier('squat-x@batir.sn'), await pretACertifier('squat-y@batir.sn')];
  const numero = 'NE-NIM-01-2023-B12-00077';
  const verifier = async (r: { entrepriseId: string; recruteurId: string }, type: string, v: Record<string, unknown>) => {
    const d = await un<string>(`select fn_ouvrir_demande_certification_structure($1, $2, $3, 'x', 'x', 'x') as v`, [r.entrepriseId, r.recruteurId, type]);
    return un<boolean>(`select fn_enregistrer_verification_demande($1, 'Bâtir SA', 'SN', $2::jsonb) as v`, [d, JSON.stringify(v)]);
  };
  await verifier(x, 'entreprise', { certifiee: false, ifu: 'SQUAT777', rccm: numero });
  await verifier(x, 'association_ong', { certifiee: true });
  assert.equal(await estCertifiee(x.entrepriseId), true);
  assert.equal(await verifier(y, 'entreprise', { certifiee: true, ifu: 'SQUAT777', rccm: numero, ifuStatut: 'actif' }), true);
  assert.equal(await estCertifiee(y.entrepriseId), true);
});

test('Numéro RCCM confirmé : gardé sur la fiche par la vraie demande, et réservé à ce compte', async () => {
  const [a, b] = [await pretACertifier('rccm-c@batir.sn'), await pretACertifier('rccm-d@batir.sn')];
  const numero = 'NE-NIM-01-2022-B12-00042';
  assert.equal((await demande(a, undefined, 'registre_actif', numero)).statut, 'certifiee');
  assert.equal(await un('select rccm as v from entreprises where id = $1', [a.entrepriseId]), numero);
  assert.equal((await demande(b, undefined, 'registre_actif', numero)).statut, 'a_corriger');
  assert.equal(await estCertifiee(b.entrepriseId), false);
});
test('DT-066 : statut affiché par le site : vu dans la console seulement ; « inactif » n’empêche ni certification ni révélation', async () => {
  const [a, b] = [await pretACertifier('statut-a@batir.sn'), await pretACertifier('statut-b@batir.sn')];
  await demande(a, undefined, 'desactive', null, { texte: 'Radiée', aVerifier: false, domaine: 'rccm.ohada.org' });
  assert.equal(await estCertifiee(a.entrepriseId), false);
  // Même entreprise, confirmée ensuite au registre : la fin d'activité notée avant est effacée.
  await demande(a, undefined, 'registre_actif', 'NE-NIM-01-2022-B12-00066', { texte: 'Inactif', aVerifier: false, domaine: 'dgi.bf' });
  assert.equal(await un('select fn_entreprise_certifiee_active($1) as v', [a.entrepriseId]), true);
  await demande(b, undefined, 'actif', null, { texte: 'En sommeil', aVerifier: true, domaine: 'dgi.bf' });

  const admin = await un<string>(`insert into utilisateurs_plateforme (email, nom) values ('statuts@elitejob.test', 'Statuts') returning id as v`);
  await db.query(`insert into utilisateurs_droits (utilisateur_id, droit_code, accorde_par) values ($1, 'console.lire', $1)`, [admin]);
  const liste = await un<Record<string, unknown>[]>('select fn_admin_statuts_entreprises($1, 100) as v', [admin]);
  assert.deepEqual(liste.map((x) => [x.statutSite, x.aVerifier, x.decision]), [['En sommeil', true, 'certifiee'], ['Inactif', false, 'certifiee'], ['Radiée', false, 'a_corriger']]);
  const membre = await un<string>(`insert into utilisateurs_plateforme (email, nom) values ('sans-droit@elitejob.test', 'Sans droit') returning id as v`);
  await assert.rejects(db.query('select fn_admin_statuts_entreprises($1, 100)', [membre]), /requis/);
  for (const r of [a, b]) {
    const vu = JSON.stringify(await un('select fn_espace_recruteur($1) as v', [r.recruteurId]));
    assert.ok(!/sommeil|Inactif|statutSite/i.test(vu), 'jamais montré au recruteur');
  }
});

test('DT-066 : statut non enregistré (panne) : la décision est quand même prise', async () => {
  const lecture = { lisible: true, numero: 'P66PANNE1', denomination: 'Bâtir SA', statut: null, suspicionFalsification: false, motif: null };
  const r = await pretACertifier('statut-c@batir.sn');
  const d = await creerCertificationEntreprise({
    lirePiece: async () => undefined, documentPourLecture: async () => ({ url: 'https://stockage.test/ifu.jpg' }),
    noterStatutSite: async () => { throw new Error('panne'); },
    certification: { routeur: creerRouteurDeTest([lecture]).deps, ifuEnLigne: { verifier: async () => ({ statut: 'actif', statutSite: { texte: 'Actif', aVerifier: false, domaine: 'dgi.bf' } }) } },
  })({ entrepriseId: r.entrepriseId, recruteurId: r.recruteurId, denomination: 'Bâtir SA', type: 'entreprise', cheminIfu: 'x', cheminAgrement: null, cheminStatuts: null, paysDeclare: 'SN', rccm: null });
  assert.equal(d.statut, 'certifiee');
  assert.equal(await estCertifiee(r.entrepriseId), true);
});

const statutsDemandes = async (entrepriseId: string) => (await db.query<{ statut: string }>(
  'select statut from demandes_certification_entreprise where entreprise_id = $1 order by rang', [entrepriseId])).rows.map((x) => x.statut);

test('36.5 : deux demandes : seule la dernière certifie ; une ancienne réponse négative ne retire rien', async () => {
  const e = await pretACertifier('p36-5@batir.sn');
  const ancienne = await demande(e, async () => { assert.equal((await demande(e)).statut, 'certifiee'); }, 'desactive');
  assert.equal(ancienne.statut, 'en_attente');
  assert.match(ancienne.motifs[0], /rien n'a été validé/);
  assert.equal(await estCertifiee(e.entrepriseId), true);
  assert.deepEqual(await statutsDemandes(e.entrepriseId), ['en_attente', 'certifiee']);

  const f = await pretACertifier('p36-5b@batir.sn');
  await demande(f, async () => { assert.equal((await demande(f, undefined, 'desactive')).statut, 'a_corriger'); });
  assert.equal(await estCertifiee(f.entrepriseId), false, 'la dernière demande a été refusée : l’ancienne ne certifie pas');
});

for (const [cas, sql] of [
  ['nom de l’entreprise changé', `update entreprises set nom = 'Autre SA' where id = $1`],
  ['responsable qui n’est plus vérifié', `update comptes_recruteurs set nom = 'Ndiaye' where entreprise_id = $1`],
]) {
  test(`36.6 : ${cas} pendant la lecture : aucune certification`, async () => {
    const e = await pretACertifier(`p36-6-${cas.length}@batir.sn`);
    const d = await demande(e, () => db.query(sql, [e.entrepriseId]));
    assert.equal(d.statut, 'en_attente');
    assert.equal(await estCertifiee(e.entrepriseId), false);
    assert.equal(await un('select ifu as v from entreprises where id = $1', [e.entrepriseId]), null);
  });
}

test('36.8 : cas normal : identité vérifiée puis entreprise certifiée', async () => {
  const r = await recruteur('p36-8@batir.sn');
  const l = lectureEnPause(r.recruteurId);
  l.repondre({ nom: 'Ouédraogo', prenoms: 'Awa' });
  assert.equal((await l.resultat).etat, 'conforme');
  assert.equal(await identiteDe(r.recruteurId), true);
  const e = await pretACertifier('p36-8b@batir.sn');
  assert.equal((await demande(e)).statut, 'certifiee');
  assert.equal(await estCertifiee(e.entrepriseId), true);
});
