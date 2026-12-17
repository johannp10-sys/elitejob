import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerRechercheWeb, domaineDe, surDomaine } from './index';

function fauxFetch(reponse: unknown, appels: { url: string; corps: Record<string, unknown>; entetes: Record<string, string> }[], status = 200): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({
      url: String(url),
      corps: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      entetes: (init?.headers ?? {}) as Record<string, string>,
    });
    return new Response(JSON.stringify(reponse), { status });
  }) as typeof fetch;
}

test('recherche web : accès libre sans clé, seules les adresses https sont gardées', async () => {
  const avant = process.env['TAVILY_API_KEY'];
  delete process.env['TAVILY_API_KEY'];
  try {
    const appels: { url: string; corps: Record<string, unknown>; entetes: Record<string, string> }[] = [];
    const web = creerRechercheWeb(fauxFetch({ results: [
      { title: 'Sogea Satom', url: 'https://sogea-satom.com', content: 'BTP' },
      { title: 'Piège', url: 'http://exemple.com', content: 'x' },
      { title: 'Piège', url: 'javascript:alert(1)', content: 'x' },
    ] }, appels));
    const r = await web.rechercher('"Sogea Satom" Burkina Faso', { domainesExclus: ['facebook.com'], maxResultats: 50 });
    assert.deepEqual(r, [{ titre: 'Sogea Satom', url: 'https://sogea-satom.com', extrait: 'BTP' }]);
    assert.equal(appels[0]?.entetes['X-Tavily-Access-Mode'], 'keyless');
    assert.equal(appels[0]?.corps.max_results, 20);
    assert.deepEqual(appels[0]?.corps.exclude_domains, ['facebook.com']);
  } finally {
    if (avant !== undefined) process.env['TAVILY_API_KEY'] = avant;
  }
});

test('lecture de pages : seulement les adresses demandées, texte limité', async () => {
  const appels: { url: string; corps: Record<string, unknown>; entetes: Record<string, string> }[] = [];
  const web = creerRechercheWeb(fauxFetch({ results: [
    { url: 'https://emploiburkina.com', raw_content: 'Offres' },
    { url: 'https://autre.com', raw_content: 'Non demandée' },
  ] }, appels));
  const pages = await web.lire(['https://emploiburkina.com', 'http://non-https.com', 'https://emploiburkina.com']);
  assert.deepEqual(pages, [{ url: 'https://emploiburkina.com', texte: 'Offres' }]);
  assert.deepEqual(appels[0]?.corps.urls, ['https://emploiburkina.com']);
  assert.deepEqual(await web.lire([]), []);
});

test('erreur du fournisseur : message sans la requête', async () => {
  const web = creerRechercheWeb(fauxFetch({}, [], 500));
  await assert.rejects(web.rechercher('numéro secret 123'), (e: Error) => !e.message.includes('123'));
});

test('domaines', () => {
  assert.equal(domaineDe('https://www.E-Impots.gouv.ci/index'), 'e-impots.gouv.ci');
  assert.equal(domaineDe('http://dgi.bf'), null);
  assert.equal(surDomaine('https://services.esintax.bf/x', ['esintax.bf']), true);
  assert.equal(surDomaine('https://esintax.bf.pirate.com/x', ['esintax.bf']), false);
  assert.equal(surDomaine('https://fauxesintax.bf/x', ['esintax.bf']), false);
});
