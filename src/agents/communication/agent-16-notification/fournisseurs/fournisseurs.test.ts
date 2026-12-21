import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  creerEnvoyeurSmsOrange,
  creerEnvoyeurEmailBrevo,
  envoyeurEmailParDefaut,
  envoyeurCodeTelephoneParDefaut,
  envoyeurWhatsAppSimule,
  envoyeurSmsParDefaut,
  envoyeurSmsSimule,
  EnvoiEmailEchoueError,
  EnvoiSmsEchoueError,
  SmsPaysNonCouvertError,
  texteVersHtml,
} from './index';
import { envoyeurEmailSimule } from '../email';
import { ConfigurationManquanteError, urlPubliqueElitejob } from '../../../../shared/configuration';

interface Appel {
  url: string;
  init: RequestInit;
}

function faussesReponses(reponses: Array<{ statut: number; corps?: unknown }>) {
  const appels: Appel[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    const r = reponses.shift();
    if (!r) throw new Error('appel inattendu');
    return new Response(r.corps === undefined ? null : JSON.stringify(r.corps), { status: r.statut });
  }) as typeof fetch;
  return { appels, fetchImpl };
}

const JETON = { statut: 200, corps: { access_token: 'jeton-1', expires_in: 3600 } };
const CONFIG = { clientId: 'id', clientSecret: 'secret', indicatifs: ['226', '225'] };

test('Orange : se connecte puis envoie le SMS au bon format', async () => {
  const { appels, fetchImpl } = faussesReponses([JETON, { statut: 201, corps: {} }]);
  const sms = creerEnvoyeurSmsOrange({ ...CONFIG, nomExpediteur: 'EliteJob' }, fetchImpl);
  await sms.envoyer('+22670000000', 'Code 12345');

  assert.equal(appels[0].url, 'https://api.orange.com/oauth/v3/token');
  assert.equal(
    (appels[0].init.headers as Record<string, string>).Authorization,
    `Basic ${Buffer.from('id:secret').toString('base64')}`
  );
  assert.equal(appels[0].init.body, 'grant_type=client_credentials');

  assert.equal(appels[1].url, 'https://api.orange.com/smsmessaging/v1/outbound/tel%3A%2B2260000/requests');
  assert.equal((appels[1].init.headers as Record<string, string>).Authorization, 'Bearer jeton-1');
  assert.deepEqual(JSON.parse(String(appels[1].init.body)), {
    outboundSMSMessageRequest: {
      address: 'tel:+22670000000',
      senderAddress: 'tel:+2260000',
      senderName: 'EliteJob',
      outboundSMSTextMessage: { message: 'Code 12345' },
    },
  });
});

test('Orange : garde le jeton tant qu’il est valable, le renouvelle ensuite', async () => {
  let horloge = 0;
  const { appels, fetchImpl } = faussesReponses([
    JETON,
    { statut: 201 },
    { statut: 201 },
    { statut: 200, corps: { access_token: 'jeton-2', expires_in: 3600 } },
    { statut: 201 },
  ]);
  const sms = creerEnvoyeurSmsOrange(CONFIG, fetchImpl, () => horloge);
  await sms.envoyer('22670000000', 'a');
  await sms.envoyer('22570000000', 'b');
  assert.equal(appels.length, 3);
  assert.equal(appels[2].url, 'https://api.orange.com/smsmessaging/v1/outbound/tel%3A%2B2250000/requests');
  horloge = 3600_000;
  await sms.envoyer('22670000000', 'c');
  assert.equal(appels.length, 5);
  assert.equal((appels[4].init.headers as Record<string, string>).Authorization, 'Bearer jeton-2');
});

test('Orange : jeton refusé (401) → reconnexion puis nouvel essai, une seule fois', async () => {
  const { appels, fetchImpl } = faussesReponses([
    JETON,
    { statut: 401 },
    { statut: 200, corps: { access_token: 'jeton-2', expires_in: 3600 } },
    { statut: 201 },
  ]);
  await creerEnvoyeurSmsOrange(CONFIG, fetchImpl).envoyer('+22670000000', 'x');
  assert.equal(appels.length, 4);
  assert.equal((appels[3].init.headers as Record<string, string>).Authorization, 'Bearer jeton-2');
});

test('Orange : pays non souscrit ou numéro mal formé → aucun appel', async () => {
  const { appels, fetchImpl } = faussesReponses([]);
  const sms = creerEnvoyeurSmsOrange(CONFIG, fetchImpl);
  await assert.rejects(sms.envoyer('+22770000000', 'x'), SmsPaysNonCouvertError);
  await assert.rejects(sms.envoyer('70 00 00 00', 'x'), SmsPaysNonCouvertError);
  assert.equal(appels.length, 0);
});

test('Orange : un refus donne une erreur sans le numéro ni le message', async () => {
  const { fetchImpl } = faussesReponses([JETON, { statut: 403, corps: { error: 'x' } }]);
  const erreur = await creerEnvoyeurSmsOrange(CONFIG, fetchImpl)
    .envoyer('+22670000000', 'Code 12345')
    .catch((e: unknown) => e);
  assert.ok(erreur instanceof EnvoiSmsEchoueError);
  assert.equal(erreur.statut, 403);
  assert.ok(!erreur.message.includes('70000000'));
  assert.ok(!erreur.message.includes('12345'));
});

test('Orange : identifiants refusés à la connexion', async () => {
  const { fetchImpl } = faussesReponses([{ statut: 401 }]);
  await assert.rejects(creerEnvoyeurSmsOrange(CONFIG, fetchImpl).envoyer('+22670000000', 'x'), EnvoiSmsEchoueError);
});

test('Orange : configuration invalide refusée', () => {
  assert.throws(() => creerEnvoyeurSmsOrange({ ...CONFIG, clientSecret: '' }));
  assert.throws(() => creerEnvoyeurSmsOrange({ ...CONFIG, indicatifs: [] }));
  assert.throws(() => creerEnvoyeurSmsOrange({ ...CONFIG, nomExpediteur: 'Nom beaucoup trop long' }));
});

test('Brevo : envoie l’email au bon format', async () => {
  const { appels, fetchImpl } = faussesReponses([{ statut: 201, corps: { messageId: 'm' } }]);
  const email = creerEnvoyeurEmailBrevo(
    { cleApi: 'cle', expediteurEmail: 'contact@elitejob.example', expediteurNom: 'Elite Job' },
    fetchImpl
  );
  await email.envoyer('candidat@exemple.com', 'Sujet', 'Bonjour <toi>\n\nLigne 1\nLigne 2');
  assert.equal(appels[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal((appels[0].init.headers as Record<string, string>)['api-key'], 'cle');
  assert.deepEqual(JSON.parse(String(appels[0].init.body)), {
    sender: { name: 'Elite Job', email: 'contact@elitejob.example' },
    to: [{ email: 'candidat@exemple.com' }],
    subject: 'Sujet',
    textContent: 'Bonjour <toi>\n\nLigne 1\nLigne 2',
    htmlContent: '<p>Bonjour &lt;toi&gt;</p><p>Ligne 1<br>Ligne 2</p>',
  });
});

test('Brevo : adresse invalide, clé refusée, quota atteint', async () => {
  const config = { cleApi: 'cle', expediteurEmail: 'contact@elitejob.example', expediteurNom: 'Elite Job' };
  const vide = faussesReponses([]);
  await assert.rejects(creerEnvoyeurEmailBrevo(config, vide.fetchImpl).envoyer('pas-une-adresse', 's', 'm'), EnvoiEmailEchoueError);
  assert.equal(vide.appels.length, 0);
  for (const statut of [401, 402, 500]) {
    const { fetchImpl } = faussesReponses([{ statut }]);
    const erreur = await creerEnvoyeurEmailBrevo(config, fetchImpl)
      .envoyer('candidat@exemple.com', 's', 'm')
      .catch((e: unknown) => e);
    assert.ok(erreur instanceof EnvoiEmailEchoueError);
    assert.equal(erreur.statut, statut);
  }
  assert.throws(() => creerEnvoyeurEmailBrevo({ ...config, expediteurEmail: 'x' }));
});

test('texteVersHtml échappe le texte', () => {
  assert.equal(texteVersHtml('a & "b"'), '<p>a &amp; &quot;b&quot;</p>');
});

// --- Choix du fournisseur selon l'environnement ---

const VARIABLES = [
  'NODE_ENV',
  'ORANGE_SMS_CLIENT_ID',
  'ORANGE_SMS_CLIENT_SECRET',
  'ORANGE_SMS_INDICATIFS',
  'ORANGE_SMS_NOM_EXPEDITEUR',
  'BREVO_API_KEY',
  'BREVO_EXPEDITEUR_EMAIL',
  'BREVO_EXPEDITEUR_NOM',
  'ELITEJOB_URL_PUBLIQUE',
];
const sauvegarde = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
function viderEnvironnement() {
  for (const v of VARIABLES) delete process.env[v];
}
afterEach(() => {
  for (const v of VARIABLES) {
    if (sauvegarde[v] === undefined) delete process.env[v];
    else process.env[v] = sauvegarde[v];
  }
});

test('Sans réglage : simulation en développement, refus net en production', () => {
  viderEnvironnement();
  assert.equal(envoyeurSmsParDefaut(), envoyeurSmsSimule);
  assert.equal(envoyeurEmailParDefaut(), envoyeurEmailSimule);
  process.env.NODE_ENV = 'production';
  assert.throws(() => envoyeurSmsParDefaut(), ConfigurationManquanteError);
  assert.throws(() => envoyeurEmailParDefaut(), ConfigurationManquanteError);
});

test('Code du téléphone : WhatsApp par défaut, jamais le SMS Orange, même réglé (21/12/2026)', () => {
  viderEnvironnement();
  process.env.ORANGE_SMS_CLIENT_ID = 'id';
  process.env.ORANGE_SMS_CLIENT_SECRET = 'secret';
  process.env.ORANGE_SMS_INDICATIFS = '221,225';
  // Développement : WhatsApp simulé (aucun fournisseur Meta branché), pas le SMS réglé.
  assert.equal(envoyeurCodeTelephoneParDefaut(), envoyeurWhatsAppSimule);
  // Production : refus net tant que WhatsApp (Meta) n'est pas branché.
  process.env.NODE_ENV = 'production';
  assert.throws(() => envoyeurCodeTelephoneParDefaut(), ConfigurationManquanteError);
});

test('Avec réglage : les vrais fournisseurs sont utilisés', async () => {
  viderEnvironnement();
  process.env.NODE_ENV = 'production';
  process.env.ORANGE_SMS_CLIENT_ID = 'id';
  process.env.ORANGE_SMS_CLIENT_SECRET = 'secret';
  process.env.ORANGE_SMS_INDICATIFS = '226, 225';
  process.env.BREVO_API_KEY = 'cle';
  process.env.BREVO_EXPEDITEUR_EMAIL = 'contact@elitejob.example';

  const sms = faussesReponses([JETON, { statut: 201 }]);
  await envoyeurSmsParDefaut(sms.fetchImpl).envoyer('+22570000000', 'x');
  assert.match(sms.appels[1].url, /tel%3A%2B2250000/);

  const email = faussesReponses([{ statut: 201 }]);
  await envoyeurEmailParDefaut(email.fetchImpl).envoyer('a@b.co', 's', 'm');
  assert.equal(JSON.parse(String(email.appels[0].init.body)).sender.name, 'Elite Job');
});

test('Adresse publique : défaut en développement, https exigé, obligatoire en production', () => {
  viderEnvironnement();
  assert.equal(urlPubliqueElitejob(), 'https://elitejob.example');
  process.env.ELITEJOB_URL_PUBLIQUE = 'https://elitejob.africa/chemin/';
  assert.equal(urlPubliqueElitejob(), 'https://elitejob.africa');
  process.env.ELITEJOB_URL_PUBLIQUE = 'http://elitejob.africa';
  assert.throws(() => urlPubliqueElitejob(), ConfigurationManquanteError);
  delete process.env.ELITEJOB_URL_PUBLIQUE;
  process.env.NODE_ENV = 'production';
  assert.throws(() => urlPubliqueElitejob(), ConfigurationManquanteError);
});
