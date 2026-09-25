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
import {
  analyserDocumentIA,
  interrogerTexteIA,
  dependancesAgent22ParDefaut,
  ConsentementAnalyseIAAbsentError,
  PROMPT_CNI,
  PROMPT_COMPATIBILITE,
  type DependancesAgent22,
  type UsageIA,
} from './index';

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

test('client : requête correcte (URL, Bearer, modèle, JSON mode, image)', async () => {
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

function depsDeTest(consent: boolean, contenu: string): {
  deps: DependancesAgent22;
  appels: ParametresAppel[];
  usages: UsageIA[];
} {
  const appels: ParametresAppel[] = [];
  const usages: UsageIA[] = [];
  return {
    appels,
    usages,
    deps: {
      ...dependancesAgent22ParDefaut({ DEEPSEEK_MODEL_TEXTE: 'modele-texte', DEEPSEEK_MODEL_VISION: 'modele-vision' }),
      consentement: { analyseIAAutorisee: async () => consent },
      appeler: async (p) => {
        appels.push(p);
        return { contenu, usage: { promptTokens: 10, completionTokens: 5 } };
      },
      journal: { enregistrer: (u) => usages.push(u) },
    },
  };
}

test('REFUS PAR DÉFAUT : sans consentement branché, aucun appel IA n\'est émis', async () => {
  const { deps, appels } = depsDeTest(false, '{}');
  const defaut: DependancesAgent22 = {
    ...dependancesAgent22ParDefaut({}),
    appeler: deps.appeler,
    journal: deps.journal,
  };

  await assert.rejects(
    () => analyserDocumentIA({ candidatId: 'c1', prompt: PROMPT_CNI, imageUrl: 'https://s.test/a.jpg' }, defaut),
    ConsentementAnalyseIAAbsentError
  );
  await assert.rejects(
    () => interrogerTexteIA({ candidatId: 'c1', prompt: PROMPT_COMPATIBILITE, texte: 't' }, defaut),
    ConsentementAnalyseIAAbsentError
  );
  assert.equal(appels.length, 0);
});

test('consentement accordé : appel émis avec le bon modèle et une image', async () => {
  const { deps, appels } = depsDeTest(true, '{"lisible":true}');
  const r = await analyserDocumentIA({ candidatId: 'c1', prompt: PROMPT_CNI, imageUrl: 'https://s.test/a.jpg' }, deps);
  assert.deepEqual(r, { lisible: true });
  assert.equal(appels[0].model, 'modele-vision');
  assert.equal(appels[0].messages[0].role, 'system');

  await interrogerTexteIA({ candidatId: 'c1', prompt: PROMPT_COMPATIBILITE, texte: 't' }, deps);
  assert.equal(appels[1].model, 'modele-texte');
});

test('journal d\'usage : tokens et prompt versionné, aucune donnée personnelle ni contenu', async () => {
  const { deps, usages } = depsDeTest(true, '{}');
  await analyserDocumentIA({ candidatId: 'candidat-secret', prompt: PROMPT_CNI, imageUrl: 'https://s.test/secret.jpg' }, deps);

  assert.equal(usages.length, 1);
  assert.deepEqual(Object.keys(usages[0]).sort(), [
    'completionTokens', 'dureeMs', 'modele', 'promptId', 'promptTokens', 'promptVersion',
  ]);
  assert.equal(usages[0].promptId, 'analyse-cni');
  assert.equal(usages[0].promptVersion, 1);
  const brut = JSON.stringify(usages);
  assert.ok(!brut.includes('candidat-secret') && !brut.includes('secret.jpg'));
});

test('réponse IA inexploitable (non JSON, tableau) : erreur explicite', async () => {
  for (const contenu of ['pas du json', '[1,2]', '"texte"']) {
    const { deps } = depsDeTest(true, contenu);
    await assert.rejects(
      () => analyserDocumentIA({ candidatId: 'c', prompt: PROMPT_CNI, imageUrl: 'https://s.test/a.jpg' }, deps),
      AnalyseIAIndisponibleError
    );
  }
});
