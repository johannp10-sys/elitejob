import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appelerChatCompletion,
  chargerConfigDeepSeek,
  AnalyseIAIndisponibleError,
  DeepSeekNonConfigureError,
  type ConfigDeepSeek,
  type ParametresAppel,
} from './client';

const CLE = 'sk-secret-TEST-123';
const CONFIG: ConfigDeepSeek = {
  apiKey: CLE,
  baseUrl: 'https://api.deepseek.com',
  timeoutMs: 1000,
  maxRetries: 2,
};
const SANS_ATTENTE = { attenteAvantRetentative: () => 0 };

function reponseOk(contenu: string): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: contenu } }],
      usage: { prompt_tokens: 12, completion_tokens: 3 },
    }),
    { status: 200 }
  );
}

const PARAMS: ParametresAppel = {
  model: 'm',
  messages: [{ role: 'user', content: 'x' }],
  jsonMode: true,
};

test('client : requête correcte (URL, Bearer, modèle, JSON mode, sans réflexion, image)', async () => {
  const appels: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    appels.push({ url, init });
    return reponseOk('{"ok":true}');
  }) as unknown as typeof fetch;

  const r = await appelerChatCompletion(
    {
      model: 'deepseek-flash',
      jsonMode: true,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Analyse' },
            { type: 'image_url', image_url: { url: 'https://signed.test/doc.jpg' } },
          ],
        },
      ],
    },
    { config: CONFIG, fetchImpl, ...SANS_ATTENTE }
  );

  assert.equal(appels.length, 1);
  assert.equal(appels[0].url, 'https://api.deepseek.com/chat/completions');
  assert.equal(appels[0].init.method, 'POST');
  assert.equal((appels[0].init.headers as Record<string, string>).Authorization, `Bearer ${CLE}`);
  const corps = JSON.parse(appels[0].init.body as string);
  assert.equal(corps.model, 'deepseek-flash');
  assert.deepEqual(corps.response_format, { type: 'json_object' });
  assert.equal(corps.temperature, 0);
  assert.deepEqual(corps.thinking, { type: 'disabled' }, 'mode réflexion désactivé (activé par défaut sur deepseek-flash)');
  assert.equal(corps.messages[0].content[1].type, 'image_url');
  assert.deepEqual(r, { contenu: '{"ok":true}', usage: { promptTokens: 12, completionTokens: 3 } });
});

test('client : un 429 puis un succès — une nouvelle tentative suffit', async () => {
  let n = 0;
  const fetchImpl = (async () => (++n === 1 ? new Response('', { status: 429 }) : reponseOk('{}'))) as unknown as typeof fetch;
  const r = await appelerChatCompletion(PARAMS, { config: CONFIG, fetchImpl, ...SANS_ATTENTE });
  assert.equal(n, 2);
  assert.equal(r.contenu, '{}');
});

test('client : erreur réseau retentée puis succès', async () => {
  let n = 0;
  const fetchImpl = (async () => {
    if (++n === 1) throw new TypeError('fetch failed');
    return reponseOk('{}');
  }) as unknown as typeof fetch;
  await appelerChatCompletion(PARAMS, { config: CONFIG, fetchImpl, ...SANS_ATTENTE });
  assert.equal(n, 2);
});

test('client : indisponible après les tentatives — erreur explicite, sans la clé', async () => {
  let n = 0;
  const fetchImpl = (async () => { n++; return new Response('', { status: 503 }); }) as unknown as typeof fetch;

  await assert.rejects(
    () => appelerChatCompletion(PARAMS, { config: CONFIG, fetchImpl, ...SANS_ATTENTE }),
    (e: Error) => e instanceof AnalyseIAIndisponibleError && !e.message.includes(CLE)
  );
  assert.equal(n, 3, '1 essai + 2 nouvelles tentatives, pas plus');
});

test('client : statut non retentable (401) — échec immédiat, sans la clé', async () => {
  let n = 0;
  const fetchImpl = (async () => { n++; return new Response('', { status: 401 }); }) as unknown as typeof fetch;

  await assert.rejects(
    () => appelerChatCompletion(PARAMS, { config: CONFIG, fetchImpl, ...SANS_ATTENTE }),
    (e: Error) => e instanceof AnalyseIAIndisponibleError && /401/.test(e.message) && !e.message.includes(CLE)
  );
  assert.equal(n, 1);
});

test('client : clé absente — erreur explicite, aucun appel réseau', async () => {
  assert.throws(() => chargerConfigDeepSeek({}), DeepSeekNonConfigureError);
  assert.throws(() => chargerConfigDeepSeek({ DEEPSEEK_API_KEY: '   ' }), DeepSeekNonConfigureError);
  const config = chargerConfigDeepSeek({ DEEPSEEK_API_KEY: CLE, DEEPSEEK_BASE_URL: 'https://x.test/' });
  assert.equal(config.baseUrl, 'https://x.test');
});
