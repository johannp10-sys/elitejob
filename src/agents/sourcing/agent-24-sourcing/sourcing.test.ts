import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerBaseDeTest, insererCandidat } from '../../../test-support/base-de-test';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import type { OffreCollectee, ReferentielOffres, SourceDecouverte, SourceOffres } from '../../transversal/agent-21-supabase';
import type { ResultatRecherche, SourceRechercheWeb } from '../../transversal/recherche-web';
import { codeDeDomaine, executerSessionSourcing, fluxDePage, liensDePage, lireFlux, lireRobots, trierOffre, type OffreBrute } from '.';

const REF: ReferentielOffres = {
  secteurs: ['BTP et génie civil', 'Mines et carrières', 'Autre'],
  typesContrat: ['CDI', 'CDD', 'Autre'],
  pays: ['CI', 'SN', 'ML', 'BF', 'NE'],
  nomsPays: { CI: "Côte d'Ivoire", SN: 'Sénégal', ML: 'Mali', BF: 'Burkina Faso', NE: 'Niger' },
};
const SANS_ROBOTS = async (url: string) => ({ status: 404, url, texte: '' });
const source = (code: string, url: string, paysDefaut: string | null, typeSource: 'rss' | 'page' = 'rss'): SourceOffres => ({
  code, nom: code.toUpperCase(), url, typeSource, paysDefaut, statut: 'active', robotsVerifieLe: '2026-12-14T08:00:00Z', maxOffresParSession: 50,
});
const AUJOURDHUI = new Date('2026-12-17T08:00:00Z');

const RSS = `<?xml version="1.0"?><rss><channel><title>Emplois</title>
<item><title><![CDATA[Ingénieur génie civil &amp; VRD]]></title>
<link>https://emplois.test/offres/123#haut</link>
<description>&lt;p&gt;Chantier à &lt;b&gt;Ouagadougou&lt;/b&gt;.&lt;/p&gt;&lt;script&gt;x()&lt;/script&gt;Contact : rh@btp.test</description>
<pubDate>Mon, 14 Dec 2026 09:00:00 GMT</pubDate></item>
<item><title>Lien non sécurisé</title><link>http://emplois.test/offres/9</link><description>x</description></item>
<item><title></title><link>https://emplois.test/offres/10</link></item>
</channel></rss>`;

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Géologue H/F</title>
<link rel="self" href="https://mines.test/api/1"/><link rel="alternate" href="https://mines.test/offres/1"/>
<summary type="html">Mine d&#39;or au Mali</summary><published>2026-12-15T10:00:00Z</published></entry></feed>`;

const TRI_OK = {
  estOffre: true, titre: 'Ingénieur génie civil', secteur: 'btp et génie civil', typeContrat: 'CDI', pays: null,
  localisation: 'Ouagadougou', dateLimite: '2027-01-15', nomEntreprise: 'BTP SA',
  resume: 'Suivi de chantier de voirie. Appeler le +226 70 00 00 00 ou écrire à rh@btp.test.', confiance: 0.9,
};

const brute = (lien = 'https://emplois.test/offres/123'): OffreBrute =>
  ({ titre: 'Ingénieur génie civil', lien, description: 'Chantier de voirie à Ouagadougou, 5 ans d\'expérience.', publieeLe: null });

test('#24 : lecture des flux RSS et Atom', () => {
  const rss = lireFlux(RSS);
  assert.equal(rss.length, 1);
  assert.equal(rss[0].titre, 'Ingénieur génie civil & VRD');
  assert.equal(rss[0].lien, 'https://emplois.test/offres/123');
  assert.equal(rss[0].publieeLe, '2026-12-14T09:00:00.000Z');
  assert.match(rss[0].description, /Chantier à Ouagadougou/);
  assert.ok(!rss[0].description.includes('<') && !rss[0].description.includes('x()'));

  const atom = lireFlux(ATOM);
  assert.deepEqual(atom.map((a) => [a.titre, a.lien, a.description]), [['Géologue H/F', 'https://mines.test/offres/1', "Mine d'or au Mali"]]);
  assert.deepEqual(lireFlux('<html>pas un flux</html>'), []);
});

test('#24 : tri d\'une annonce, contrôlé par le code', async () => {
  const ok = creerRouteurDeTest([TRI_OK]);
  const r = await trierOffre(brute(), REF, 'BF', ok.deps, AUJOURDHUI);
  assert.equal(r.statut, 'offre');
  if (r.statut !== 'offre') return;
  assert.equal(r.offre.secteur, 'BTP et génie civil');
  assert.equal(r.offre.pays, 'BF');
  assert.equal(r.offre.dateLimite, '2027-01-15');
  assert.ok(!/rh@btp|70 00/.test(r.offre.description));
  assert.deepEqual(ok.consentementsLus, []);
  assert.equal(ok.journal[0].agent, '#24');

  const cas: [Record<string, unknown>, string][] = [
    [{ ...TRI_OK, estOffre: false }, 'pas une offre'],
    [{ ...TRI_OK, pays: 'FR' }, 'pays hors zone'],
    [{ ...TRI_OK, dateLimite: '2026-12-01' }, 'date limite passée'],
  ];
  for (const [reponse, motif] of cas) {
    const x = await trierOffre(brute(), REF, 'BF', creerRouteurDeTest([reponse]).deps, AUJOURDHUI);
    assert.ok(x.statut === 'rejetee' && x.motif.startsWith(motif), motif);
  }
  // Sans pays dans l'annonce ni pays par défaut de la source : rejetée.
  const sansPays = await trierOffre(brute(), REF, null, creerRouteurDeTest([TRI_OK]).deps, AUJOURDHUI);
  assert.equal(sansPays.statut, 'rejetee');
  // Secteur inconnu → « Autre » ; date inventée ou absurde → aucune date.
  const autre = await trierOffre(brute(), REF, 'BF',
    creerRouteurDeTest([{ ...TRI_OK, secteur: 'Aéronautique', dateLimite: '2026-02-30' }]).deps, AUJOURDHUI);
  assert.ok(autre.statut === 'offre' && autre.offre.secteur === 'Autre' && autre.offre.dateLimite === null);
  // IA peu sûre : en attente, rien n'est enregistré.
  const doute = await trierOffre(brute(), REF, 'BF', creerRouteurDeTest([{ ...TRI_OK, confiance: 0.2 }]).deps, AUJOURDHUI);
  assert.equal(doute.statut, 'en_attente');
});

test('#24 : session — purge, doublons écartés avant l\'IA, source en panne, durée bornée', async () => {
  const flux: Record<string, string> = {
    'https://a.test/rss': RSS.replace('</channel>', `<item><title>Chef de chantier</title><link>https://emplois.test/offres/200</link><description>Poste à Bobo-Dioulasso, CDD de 12 mois.</description></item>
      <item><title>Doublon</title><link>https://emplois.test/offres/200</link><description>même lien</description></item></channel>`),
    'https://b.test/rss': '',
  };
  const routeur = creerRouteurDeTest([TRI_OK, { ...TRI_OK, estOffre: false }]);
  const inserees: OffreCollectee[] = [];
  let fermeture: [string, unknown] | null = null;
  const bilan = await executerSessionSourcing({
    ouvrir: async () => 's-1',
    fermer: async (_id, statut, c) => { fermeture = [statut, c]; },
    purger: async () => 3,
    referentiel: async () => REF,
    sources: async () => [source('a', 'https://a.test/rss', 'BF'), source('panne', 'https://panne.test/rss', null)],
    telechargerPage: SANS_ROBOTS,
    noterRobots: async () => {},
    recherche: null,
    telecharger: async (url) => { if (!(url in flux)) throw new Error('réseau'); return flux[url]; },
    dejaCollectes: async (liens) => new Set(liens.filter((l) => l.endsWith('/123'))),
    inserer: async (o) => { inserees.push(o); return 'ajoutee'; },
    routeur: routeur.deps,
    maintenant: () => AUJOURDHUI.getTime(),
  });
  assert.equal(bilan.statut, 'terminee');
  assert.equal(bilan.purgees, 3);
  assert.equal(bilan.offresLues, 3);
  assert.equal(bilan.doublons, 2); // déjà en base + même lien deux fois
  assert.equal(routeur.appels.length, 1); // seule l'offre nouvelle passe par l'IA
  assert.equal(bilan.ajoutees, 1);
  assert.deepEqual(bilan.sourcesEnErreur, ['panne']);
  assert.equal(inserees[0].lien, 'https://emplois.test/offres/200');
  assert.equal(fermeture?.[0], 'terminee');

  let t = AUJOURDHUI.getTime();
  const longue = await executerSessionSourcing({
    ouvrir: async () => 's-2', fermer: async () => {}, purger: async () => 0, referentiel: async () => REF,
    sources: async () => [source('a', 'https://a.test/rss', 'BF')],
    telechargerPage: SANS_ROBOTS, noterRobots: async () => {}, recherche: null,
    telecharger: async () => flux['https://a.test/rss'],
    dejaCollectes: async () => new Set(),
    inserer: async () => 'ajoutee',
    routeur: creerRouteurDeTest([TRI_OK, TRI_OK]).deps,
    maintenant: () => (t += 1000),
    dureeMaxMs: 2500,
  });
  assert.equal(longue.statut, 'interrompue');
  assert.ok(longue.ajoutees < 2);
});

test('#24 (base) : référentiel, sources, dédoublonnage, purge et liens des rédactions effacés', async () => {
  const db = await creerBaseDeTest();
  try {
    const ref = await db.query<{ type: string; n: string }>(`select type, count(*) as n from referentiel_offres group by type order by type`);
    assert.deepEqual(ref.rows.map((r) => [r.type, Number(r.n)]), [['secteur', 25], ['type_contrat', 13]]);

    const bf = await db.query<{ code: string; statut: string }>(`select code, statut from sources_offres where pays_defaut = 'BF' order by code`);
    assert.deepEqual(bf.rows.map((r) => [r.code, r.statut]), [['emploiburkina-com', 'a_verifier'], ['emploisburkina-bf', 'a_verifier']]);
    await assert.rejects(() => db.query(`insert into sources_offres (code, nom, url, statut) values ('source-x', 'Source X', 'https://x.test/rss', 'active')`), /chk_source_active_robots/);
    await assert.rejects(() => db.query(`insert into sources_offres (code, nom, url) values ('source-y', 'Source Y', 'http://y.test/rss')`), /check/);
    await db.query(`insert into sources_offres (code, nom, url, type_source, statut, robots_verifie_le) values ('source-z', 'Source Z', 'https://z.test/rss', 'rss', 'active', now())`);

    const offre = (lien: string, limite: string | null, publiee = 'now()') => db.query<{ id: string }>(
      `insert into offres (source, titre, secteur, type_contrat, pays, description, lien_externe, date_limite_soumission, date_publication)
       values ('agent_24', 'Poste', 'Autre', 'CDI', 'BF', 'Description', $1, $2, ${publiee}) returning id`, [lien, limite]);
    const garde = (await offre('https://e.test/1', '2099-01-01')).rows[0].id;
    await assert.rejects(() => offre('https://e.test/1', null), /uq_offres_lien_collecte/);
    const expiree = (await offre('https://e.test/2', '2020-01-01')).rows[0].id;
    await offre('https://e.test/3', null, `now() - interval '100 days'`);
    const recenteSansDate = (await offre('https://e.test/4', null)).rows[0].id;

    // Une rédaction et une simulation terminée pointent vers l'offre expirée : le lien est effacé.
    const candidat = await insererCandidat(db, 1);
    await db.query(`update candidats set consentement_non_remboursement = true where id = $1`, [candidat]);
    await db.query(`insert into agregateurs (code, nom, mode) values ('agg', 'Test', 'reel')`);
    const fournir = async (produit: string, ref: string) => {
      const tx = (await db.query<{ id: string }>(
        `insert into transactions (candidat_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
         values ($1, fn_type_transaction($2), 1000, 'reussi', 'agg', $3, 'CI', $2) returning id`, [candidat, produit, ref])).rows[0].id;
      return (await db.query<{ id: string }>(
        `insert into fournitures_service (produit, candidat_id, transaction_id) values ($1, $2, $3) returning id`, [produit, candidat, tx])).rows[0].id;
    };
    const red = (await db.query<{ id: string }>(
      `insert into redactions (candidat_id, fourniture_id, produit, offre_id, contenu) values ($1, $2, 'cv_personnalise', $3, 'CV') returning id`,
      [candidat, await fournir('cv_personnalise', 'R-1'), expiree])).rows[0].id;
    const sim = (await db.query<{ id: string }>(
      `insert into simulations_entretien (candidat_id, fourniture_id, offre_id, poste, questions) values ($1, $2, $3, 'Chef', $4::jsonb) returning id`,
      [candidat, await fournir('simulation_entretien', 'R-2'), expiree, JSON.stringify([{ q: 1 }, { q: 2 }, { q: 3 }])])).rows[0].id;
    await db.query(`update simulations_entretien set evaluation = '{}'::jsonb, statut = 'terminee', terminee_le = now() where id = $1`, [sim]);

    const purgees = (await db.query<{ n: number }>(`select fn_purger_offres() as n`)).rows[0].n;
    assert.equal(purgees, 2);
    const restantes = (await db.query<{ id: string }>(`select id from offres order by id`)).rows.map((r) => r.id).sort();
    assert.deepEqual(restantes, [garde, recenteSansDate].sort());
    assert.equal((await db.query<{ offre_id: string | null }>(`select offre_id from redactions where id = $1`, [red])).rows[0].offre_id, null);
    assert.equal((await db.query<{ offre_id: string | null }>(`select offre_id from simulations_entretien where id = $1`, [sim])).rows[0].offre_id, null);
    // L'effacement du lien reste le seul changement permis.
    await assert.rejects(() => db.query(`update redactions set contenu = 'x' where id = $1`, [red]), /ajout seul/);
    await assert.rejects(() => db.query(`update simulations_entretien set poste = 'X' where id = $1`, [sim]), /terminée/);

    const s = (await db.query<{ id: string }>(`insert into sessions_sourcing default values returning id`)).rows[0].id;
    await assert.rejects(() => db.query(`update sessions_sourcing set statut = 'terminee' where id = $1`, [s]), /chk_session_fin/);
    await db.query(`update sessions_sourcing set statut = 'terminee', fin = now(), ajoutees = 4 where id = $1`, [s]);
    const route = await db.query(`select 1 from routes_ia where tache = 'tri-offre'`);
    assert.equal(route.rows.length, 1);
  } finally {
    await db.close();
  }
});

test('#24 : robots.txt (groupe propre, règle la plus longue, joker)', () => {
  const r = lireRobots(`User-agent: *\nDisallow: /admin\nAllow: /admin/offres\nDisallow: /*.pdf$\n\nUser-agent: AutreRobot\nDisallow: /`);
  assert.equal(r.autorise('/offres/12'), true);
  assert.equal(r.autorise('/admin/compte'), false);
  assert.equal(r.autorise('/admin/offres/3'), true);
  assert.equal(r.autorise('/doc.pdf'), false);
  assert.equal(lireRobots(`User-agent: EliteJob\nDisallow: /\n\nUser-agent: *\nAllow: /`).autorise('/x'), false);
  assert.equal(lireRobots('').autorise('/x'), true);
});

test('#24 : liens et flux d\'une page (même site, https seulement)', () => {
  const html = `<link rel="alternate" type="application/rss+xml" href="/feed/">
    <a href="/offre/1-ingenieur">Ingénieur BTP</a><a href="https://autre.test/x">Ailleurs</a>
    <a href="http://emploi.test/y">Non sécurisé</a><a href="/offre/1-ingenieur#top">Ingénieur BTP</a><a href="/">Accueil</a>`;
  assert.deepEqual(liensDePage(html, 'https://emploi.test/offres'), [
    { url: 'https://emploi.test/offre/1-ingenieur', texte: 'Ingénieur BTP' },
    { url: 'https://emploi.test/', texte: 'Accueil' },
  ]);
  assert.equal(fluxDePage(html, 'https://emploi.test/offres'), 'https://emploi.test/feed/');
  assert.equal(fluxDePage('<link rel="alternate" type="application/rss+xml" href="https://pirate.test/f">', 'https://emploi.test/'), null);
  assert.equal(codeDeDomaine('emploisburkina.bf'), 'emploisburkina-bf');
});

test('#24 : site sans flux lu par sa page, l\'IA choisit parmi les liens, robots respecté', async () => {
  const pages: Record<string, { status: number; texte: string }> = {
    'https://emploi.test/robots.txt': { status: 200, texte: 'User-agent: *\nDisallow: /prive' },
    'https://emploi.test/offres': { status: 200, texte: '<a href="/offre/1">Ingénieur génie civil</a><a href="/offre/2">Chef de chantier</a><a href="/prive/3">Secret</a><a href="/blog">Blog</a>' },
    'https://emploi.test/offre/1': { status: 200, texte: '<p>Chantier à Ouagadougou, CDI.</p>' },
    'https://emploi.test/offre/2': { status: 200, texte: '<p>Bobo-Dioulasso, CDD.</p>' },
    'https://interdit.test/robots.txt': { status: 200, texte: 'User-agent: *\nDisallow: /' },
  };
  const lues: string[] = [];
  const robots: [string, boolean][] = [];
  const inserees: OffreCollectee[] = [];
  // IA : 1) repérage des offres (numéros 1 et 2 ; 9 n'existe pas) ; 2-3) tri des deux offres.
  const routeur = creerRouteurDeTest([{ offres: [{ lien: 1, titre: 'Ingénieur génie civil' }, { lien: 2, titre: 'Chef de chantier' }, { lien: 9, titre: 'Inventée' }] }, TRI_OK, { ...TRI_OK, titre: 'Chef de chantier' }]);
  const bilan = await executerSessionSourcing({
    ouvrir: async () => 's', fermer: async () => {}, purger: async () => 0, referentiel: async () => REF,
    sources: async () => [source('emploi', 'https://emploi.test/offres', 'BF', 'page'), source('interdit', 'https://interdit.test/', 'BF', 'page')],
    telechargerPage: async (url) => { lues.push(url); const p = pages[url]; if (!p) throw new Error('réseau'); return { ...p, url }; },
    telecharger: async () => { throw new Error('pas de flux'); },
    noterRobots: async (code, ok) => { robots.push([code, ok]); },
    dejaCollectes: async () => new Set(),
    inserer: async (o) => { inserees.push(o); return 'ajoutee'; },
    routeur: routeur.deps,
    recherche: null,
    maintenant: () => AUJOURDHUI.getTime(),
  });
  assert.deepEqual(robots, [['emploi', true], ['interdit', false]]);
  assert.equal(bilan.ajoutees, 2);
  assert.deepEqual(inserees.map((o) => o.lien), ['https://emploi.test/offre/1', 'https://emploi.test/offre/2']);
  assert.ok(!lues.includes('https://emploi.test/prive/3'));
  assert.ok(!JSON.stringify(routeur.appels[0]?.messages ?? []).includes('. Secret')); // lien interdit par robots jamais proposé
  assert.ok(!lues.some((u) => u.startsWith('https://interdit.test/') && !u.endsWith('robots.txt')));
});

test('#24 : découverte des sites d\'un pays qui en a peu (adresses réellement trouvées seulement)', async () => {
  const requetes: string[] = [];
  const recherche: SourceRechercheWeb = {
    async rechercher(q: string): Promise<ResultatRecherche[]> {
      requetes.push(q);
      return [
        { titre: 'Emplois Niger', url: 'https://www.emplois-niger.test/offres', extrait: 'Offres au Niger' },
        { titre: 'EmploiBurkina', url: 'https://www.emploiburkina.com/x', extrait: 'déjà connu' },
        { titre: 'Presse', url: 'https://journal.test/article', extrait: 'article' },
      ];
    },
  };
  const ajoutees: SourceDecouverte[] = [];
  const routeur = creerRouteurDeTest([{ sites: [{ resultat: 1, nom: 'Emplois Niger' }, { resultat: 7, nom: 'Inventé' }] }]);
  const bilan = await executerSessionSourcing({
    ouvrir: async () => 's', fermer: async () => {}, purger: async () => 0,
    referentiel: async () => ({ ...REF, pays: ['NE'] }),
    sources: async () => [source('emploiburkina-com', 'https://www.emploiburkina.com', 'BF', 'page')],
    ajouterSource: async (s) => { ajoutees.push(s); return true; },
    recherche,
    routeur: routeur.deps,
    telechargerPage: async () => { throw new Error('réseau'); },
    noterRobots: async () => {}, dejaCollectes: async () => new Set(), inserer: async () => 'ajoutee',
    maintenant: () => AUJOURDHUI.getTime(),
  });
  assert.ok(requetes.every((q) => q.includes('Niger')));
  assert.deepEqual(ajoutees, [{ code: 'emplois-niger-test', nom: 'Emplois Niger', url: 'https://www.emplois-niger.test/offres', pays: 'NE' }]);
  assert.equal(bilan.sourcesDecouvertes, 1);
  assert.ok(!JSON.stringify(routeur.appels[0]?.messages ?? []).includes('emploiburkina'));
});
