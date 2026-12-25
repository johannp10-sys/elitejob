import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { AgregateurPayDunya, agregateursDuServeur, lireFormulaire } from './adaptateur-paydunya';
import type { ConfigurationPayDunya } from './adaptateur-paydunya';
import { NotificationRejetee, StatutIndisponible, ouvrirPaiement, recevoirNotification, relancerPaiementsEnAttente, relancerStatut } from '.';
import type { DependancesPaiement } from '.';

// Adaptateur PayDunya : facture, notification (hash puis relecture du statut), réglages du serveur.
// Aucune clé réelle : des valeurs factices et un faux réseau.

const CONFIG: ConfigurationPayDunya = {
  cleMaitre: 'cle-maitre-factice',
  clePrivee: 'cle-privee-factice',
  jeton: 'jeton-factice',
  mode: 'test',
  urlPublique: 'https://elitejob.example',
  urlApi: 'https://api.elitejob.example',
};
const HASH = createHash('sha512').update(CONFIG.cleMaitre).digest('hex');

interface Appel { url: string; init?: RequestInit }
function fauxReseau(reponses: ((a: Appel) => Response)[]): { fetch: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const a = { url: String(url), init };
    appels.push(a);
    const r = reponses.shift();
    if (!r) throw new Error('appel inattendu');
    return r(a);
  }) as typeof fetch;
  return { fetch: f, appels };
}
const json = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });

test('PayDunya : la facture est créée dans le bac à sable avec la référence et les adresses de retour', async () => {
  const reseau = fauxReseau([() => json({ response_code: '00', response_text: 'https://paydunya.com/sandbox-checkout/invoice/test_abc', token: 'test_abc' })]);
  const pd = new AgregateurPayDunya(CONFIG, reseau.fetch);
  const ouvert = await pd.ouvrirPaiement({ reference: 'EJ-1', montant: 4900, devise: 'XOF', description: 'palier_bronze', espace: 'recruteur' });
  assert.equal(ouvert.urlPaiement, 'https://paydunya.com/sandbox-checkout/invoice/test_abc');
  const a = reseau.appels[0];
  assert.equal(a.url, 'https://app.paydunya.com/sandbox-api/v1/checkout-invoice/create');
  const entetes = a.init?.headers as Record<string, string>;
  assert.equal(entetes['PAYDUNYA-MASTER-KEY'], CONFIG.cleMaitre);
  const corps = JSON.parse(String(a.init?.body));
  assert.equal(corps.invoice.total_amount, 4900);
  assert.deepEqual(corps.custom_data, { reference: 'EJ-1' });
  assert.equal(corps.actions.callback_url, 'https://api.elitejob.example/api/paiement/notification/paydunya');
  assert.equal(corps.actions.return_url, 'https://elitejob.example/espace-recruteur.html?paiement=retour');
});

test('PayDunya : refus de PayDunya, autre devise ou adresse de paiement étrangère = erreur', async () => {
  let pd = new AgregateurPayDunya(CONFIG, fauxReseau([() => json({ response_code: '1001', response_text: 'Clés invalides' })]).fetch);
  await assert.rejects(pd.ouvrirPaiement({ reference: 'EJ-1', montant: 4900, devise: 'XOF', description: 'x' }), /refusé la facture/);
  await assert.rejects(pd.ouvrirPaiement({ reference: 'EJ-1', montant: 4900, devise: 'EUR', description: 'x' }), /Devise EUR/);
  pd = new AgregateurPayDunya(CONFIG, fauxReseau([() => json({ response_code: '00', response_text: 'https://paydunya.com.exemple.net/payer' })]).fetch);
  await assert.rejects(pd.ouvrirPaiement({ reference: 'EJ-1', montant: 4900, devise: 'XOF', description: 'x' }), /inattendue/);
});

test('PayDunya : notification acceptée seulement avec le bon hash (formulaire ou JSON), sans statut', () => {
  const pd = new AgregateurPayDunya(CONFIG, fauxReseau([]).fetch);
  const formulaire = new URLSearchParams({
    'data[hash]': HASH, 'data[status]': 'completed', 'data[invoice][token]': 'test_abc', 'data[custom_data][reference]': 'EJ-1',
  }).toString();
  assert.deepEqual(pd.verifierNotification(formulaire, { 'content-type': 'application/x-www-form-urlencoded' }), { reference: 'EJ-1', jeton: 'test_abc' });
  const enJson = JSON.stringify({ data: { hash: HASH.toUpperCase(), status: 'completed', invoice: { token: 'test_abc' }, custom_data: { reference: 'EJ-1' } } });
  assert.deepEqual(pd.verifierNotification(enJson, { 'content-type': 'application/json' }), { reference: 'EJ-1', jeton: 'test_abc' });
  const faux = formulaire.replace(HASH, 'a'.repeat(128));
  assert.equal(pd.verifierNotification(faux, { 'content-type': 'application/x-www-form-urlencoded' }), null);
  assert.equal(pd.verifierNotification('data[hash]=' + HASH, {}), null);
});

test('PayDunya : le formulaire imbriqué ignore les clés dangereuses', () => {
  const o = lireFormulaire('data[__proto__][x]=1&data[invoice][token]=t') as Record<string, Record<string, unknown>>;
  assert.deepEqual(o.data, { invoice: { token: 't' } });
  assert.equal(({} as Record<string, unknown>).x, undefined);
});

test('PayDunya : le statut est relu par l’API (confirm) et doit porter la même référence', async () => {
  const reseau = fauxReseau([
    () => json({ response_code: '00', status: 'completed', invoice: { total_amount: '4900' }, custom_data: { reference: 'EJ-1' } }),
    () => json({ response_code: '00', status: 'completed', invoice: { total_amount: 4900 }, custom_data: { reference: 'AUTRE' } }),
    () => json({ response_code: '00', status: 'cancelled', invoice: { total_amount: 4900 }, custom_data: { reference: 'EJ-1' } }),
    () => new Response('panne', { status: 502 }),
  ]);
  const pd = new AgregateurPayDunya(CONFIG, reseau.fetch);
  assert.deepEqual(await pd.lireStatut('EJ-1', 'test_abc'), { reference: 'EJ-1', statut: 'reussi', montant: 4900, devise: 'XOF' });
  assert.equal(reseau.appels[0].url, 'https://app.paydunya.com/sandbox-api/v1/checkout-invoice/confirm/test_abc');
  assert.equal(await pd.lireStatut('EJ-1', 'test_abc'), null);
  assert.equal((await pd.lireStatut('EJ-1', 'test_abc'))?.statut, 'echoue');
  await assert.rejects(pd.lireStatut('EJ-1', 'test_abc'), /indisponible/);
  assert.equal(await pd.lireStatut('EJ-1'), null, 'sans jeton, rien n’est lu');
  assert.equal(await pd.lireStatut('EJ-1', '../autre'), null);
});

test('PayDunya de bout en bout : notification → relecture → confirmation par la base', async () => {
  const confirmations: unknown[] = [];
  const reseau = fauxReseau([
    () => json({ response_code: '00', status: 'completed', invoice: { total_amount: 4900 }, custom_data: { reference: 'EJ-1' } }),
    () => new Response('panne', { status: 503 }),
  ]);
  const deps: DependancesPaiement = {
    depot: {
      creerCommande: async () => 'c',
      lireCommande: async () => { throw new Error('inutile'); },
      confirmerPaiement: async (input) => { confirmations.push(input); return 'reussi'; },
    },
    agregateurs: { paydunya: new AgregateurPayDunya(CONFIG, reseau.fetch) },
  };
  const corps = new URLSearchParams({ 'data[hash]': HASH, 'data[status]': 'completed', 'data[invoice][token]': 'test_abc', 'data[custom_data][reference]': 'EJ-1' }).toString();
  const entetes = { 'content-type': 'application/x-www-form-urlencoded' };
  assert.equal(await recevoirNotification(deps, 'paydunya', corps, entetes), 'reussi');
  assert.deepEqual(confirmations, [{ agregateur: 'paydunya', reference: 'EJ-1', statut: 'reussi', montant: 4900, devise: 'XOF', moyenPaiement: undefined, jeton: 'test_abc' }]);
  await assert.rejects(recevoirNotification(deps, 'paydunya', corps, entetes), StatutIndisponible);
  await assert.rejects(recevoirNotification(deps, 'paydunya', corps.replace(HASH, 'b'.repeat(128)), entetes), NotificationRejetee);
});

test('PayDunya : branché seulement avec ses clés et l’adresse de l’API ; jamais en bac à sable en production', () => {
  const env = {
    PAYDUNYA_MASTER_KEY: 'm', PAYDUNYA_PRIVATE_KEY: 'p', PAYDUNYA_TOKEN: 't', ELITEJOB_URL_API: 'https://api.elitejob.example/',
  };
  assert.deepEqual(Object.keys(agregateursDuServeur({})), []);
  assert.deepEqual(Object.keys(agregateursDuServeur({ ...env, ELITEJOB_URL_API: undefined })), []);
  assert.deepEqual(Object.keys(agregateursDuServeur(env)), ['paydunya']);
  const avant = process.env.NODE_ENV;
  const urlAvant = process.env.ELITEJOB_URL_PUBLIQUE;
  process.env.NODE_ENV = 'production';
  process.env.ELITEJOB_URL_PUBLIQUE = 'https://elitejob.example';
  try {
    assert.deepEqual(Object.keys(agregateursDuServeur(env)), [], 'mode test refusé en production');
    assert.deepEqual(Object.keys(agregateursDuServeur({ ...env, PAYDUNYA_MODE: 'live' })), ['paydunya']);
  } finally {
    process.env.NODE_ENV = avant;
    if (urlAvant === undefined) delete process.env.ELITEJOB_URL_PUBLIQUE;
    else process.env.ELITEJOB_URL_PUBLIQUE = urlAvant;
  }
});

// F2 (audit du 19/12/2026, DT-049) : le rattrapage n'avait que la référence et ne relisait rien.
test('F2 : jeton gardé à l’ouverture ; notification perdue rattrapée, répétée ou tardive = une seule confirmation', async () => {
  const confirm = (statut: string) => () => json({ response_code: '00', status: statut, custom_data: { reference: 'EJ-7' }, invoice: { total_amount: 4900 } });
  const reseau = fauxReseau([
    () => json({ response_code: '00', response_text: 'https://paydunya.com/sandbox-checkout/invoice/tok_7', token: 'tok_7' }),
    confirm('pending'),
    confirm('completed'),
    confirm('completed'),
  ]);
  const ouvertures: unknown[][] = [];
  const confirmations: unknown[] = [];
  let statutBase: 'en_attente' | 'reussi' = 'en_attente';
  const facture = () => ({
    commandeId: 'c7', referencePaiement: 'EJ-7', agregateur: 'paydunya', pays: 'CI', devise: 'XOF', montantTotal: 4900,
    montantAvoir: 0, statut: statutBase, lignes: [{ produit: 'bronze', montant: 4900, montantAvoir: 0, palierAvant: null, cibleCandidatId: null }],
  });
  const deps: DependancesPaiement = {
    depot: {
      creerCommande: async () => 'c7',
      lireCommande: async () => facture(),
      confirmerPaiement: async (x) => { confirmations.push(x); statutBase = 'reussi'; return 'reussi'; },
      enregistrerOuverture: async (...a) => { ouvertures.push(a); },
      jetonsPaiement: async () => ouvertures.map((o) => o[1] as string),
    },
    agregateurs: { paydunya: new AgregateurPayDunya(CONFIG, reseau.fetch) },
  };
  await ouvrirPaiement(deps, facture(), undefined, 'candidat');
  assert.deepEqual(ouvertures, [['c7', 'tok_7', 'https://paydunya.com/sandbox-checkout/invoice/tok_7']]);
  // Notification perdue : la tâche relit avec le jeton (encore en attente, puis réglée).
  const relances = { commandesARelancer: async () => ['c7'], noterRelance: async () => undefined, libererReservationsEchues: async () => 0 };
  assert.deepEqual(await relancerPaiementsEnAttente(deps, relances), { relancees: 1, reglees: 0, erreurs: 0, avoirsRendus: 0 });
  assert.deepEqual(await relancerPaiementsEnAttente(deps, relances), { relancees: 1, reglees: 1, erreurs: 0, avoirsRendus: 0 });
  assert.equal(reseau.appels[2].url, 'https://app.paydunya.com/sandbox-api/v1/checkout-invoice/confirm/tok_7');
  // Notification tardive puis répétée : la base reçoit la confirmation (idempotente) ; une
  // commande déjà réglée n'est plus relancée.
  const corps = JSON.stringify({ data: { hash: HASH, custom_data: { reference: 'EJ-7' }, invoice: { token: 'tok_7' } } });
  await recevoirNotification(deps, 'paydunya', corps, { 'content-type': 'application/json' });
  assert.equal(await relancerStatut(deps, facture()), 'reussi');
  assert.equal(reseau.appels.length, 4, 'aucune relecture pour une commande déjà réglée');
  assert.equal(confirmations.length, 2, 'la base tranche : une seule fourniture (idempotence vérifiée en SQL)');
});
