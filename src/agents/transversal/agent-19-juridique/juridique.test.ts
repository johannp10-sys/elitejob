import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerBaseDeTest } from '../../../test-support/base-de-test';
import { creerRouteurDeTest } from '../agent-22-deepseek/routeur-de-test';
import type { ArticleJuridique, RegleJuridique } from '../agent-21-supabase';
import {
  decouperEnArticles,
  importerTexteDeLoi,
  redigerBrouillonDocument,
  repondreQuestionJuridique,
  type DependancesJuridique,
} from '.';

const LOI = `LOI N°2008-12 PORTANT SUR LA PROTECTION DES DONNÉES À CARACTÈRE PERSONNEL
L'Assemblée nationale a adopté…

CHAPITRE PREMIER — DÉFINITIONS
Article premier. – La présente loi a pour objet de protéger les données personnelles.
Art. 2 : Au sens de la présente loi, on entend par donnée sensible toute donnée relative à la santé.

Article 12 bis
Le transfert de données vers un pays tiers n'est autorisé que si ce pays assure un niveau de protection suffisant.
ARTICLE 13 - Le consentement de la personne concernée est exprès.
`;

const ART = (id: string, numero: string, texte = 'Texte.'): ArticleJuridique =>
  ({ id, reference: 'Loi n°2008-12', titre: 'Loi', autorite: 'CDP', numero, texte, domaines: [] });
const REGLE: RegleJuridique = { id: 'r-1', domaine: 'transfert', enonce: 'Transfert permis avec clause acceptée.', articles: ['a-2'], reluPar: 'Me X', reluLe: '2026-12-17' };

function fauxDepot(articles: ArticleJuridique[], regles: RegleJuridique[] = []) {
  const notes: Record<string, unknown>[] = [];
  const brouillons: Record<string, unknown>[] = [];
  const deps: DependancesJuridique = {
    chercher: async () => articles,
    regles: async () => regles,
    noter: async (v) => { notes.push(v); return `v-${notes.length}`; },
    enregistrer: async (d) => { brouillons.push(d); return { id: 'doc-1', version: 1 }; },
  };
  return { deps, notes, brouillons };
}

test('#19 : découpage d\'un texte de loi en articles', () => {
  const a = decouperEnArticles(LOI);
  assert.deepEqual(a.map((x) => x.numero), ['1', '2', '12 bis', '13']);
  assert.deepEqual(a.map((x) => x.ordre), [1, 2, 3, 4]);
  assert.match(a[0].texte, /^La présente loi a pour objet/);
  assert.match(a[2].texte, /^Le transfert de données vers un pays tiers/);
  assert.ok(!a[1].texte.includes('Article 12'));
  assert.deepEqual(decouperEnArticles('Aucun article ici.'), []);
});

test('#19 : import — classement par domaines, lot non classé gardé sans domaine, doublon sans IA', async () => {
  const classe: { id: string; domaines: string[] }[] = [];
  const routeur = creerRouteurDeTest([{ classement: [{ n: 1, domaines: ['definitions', 'inventé'] }, { n: 3, domaines: ['transfert'] }], confiance: 0.9 }]);
  const enBase = decouperEnArticles(LOI).map((a, i) => ({ ...a, id: `a-${i + 1}`, domaines: [] }));
  let importe: unknown[] = [];
  const bilan = await importerTexteDeLoi(
    { pays: 'SN', autorite: 'CDP', titre: 'Loi données', reference: 'Loi n°2008-12', datePublication: '2008-01-25', origine: 'fichier:loi-2008-12.txt', texte: LOI },
    {
      routeur: routeur.deps,
      importer: async (_s, articles) => { importe = articles; return { sourceId: 's-1', version: 1, nouveau: true }; },
      articlesDeSource: async () => enBase,
      classer: async (c) => { classe.push(...c); return c.length; },
    });
  assert.equal(importe.length, 4);
  assert.deepEqual(bilan, { sourceId: 's-1', version: 1, nouveau: true, articles: 4, nonClasses: 2 });
  assert.deepEqual(classe, [{ id: 'a-1', domaines: ['definitions'] }, { id: 'a-3', domaines: ['transfert'] }]);
  assert.deepEqual(routeur.consentementsLus, []);

  const sansIA = creerRouteurDeTest([]);
  const doublon = await importerTexteDeLoi(
    { pays: 'SN', autorite: 'CDP', titre: 'Loi', reference: 'Loi n°2008-12', datePublication: null, origine: 'https://www.cdp.sn/loi.pdf', texte: LOI },
    { routeur: sansIA.deps, importer: async () => ({ sourceId: 's-1', version: 1, nouveau: false }) });
  assert.equal(doublon.nouveau, false);
  assert.equal(sansIA.appels.length, 0);
  await assert.rejects(() => importerTexteDeLoi(
    { pays: 'SN', autorite: 'CDP', titre: 'Loi', reference: 'L', datePublication: null, origine: 'http://x.test', texte: LOI }), /Origine/);
});

test('#19 : réponse à un agent — citations vérifiées, sinon pas de réponse ; coordonnées retirées', async () => {
  const articles = [ART('a-1', '1'), ART('a-2', '12 bis', 'Transfert vers un pays tiers…')];
  const ok = fauxDepot(articles, [REGLE]);
  const routeur = creerRouteurDeTest([{ couvert: 'oui', reponse: 'Le transfert est permis.', articles: ['A2', '[A9]', 'A2'], regles: ['R1'], confiance: 0.9 }]);
  const r = await repondreQuestionJuridique(
    { demandeur: '#22', pays: 'SN', question: 'Envoyer un CV à DeepSeek est-il permis ? Contact : x@y.test', domaines: ['transfert'] },
    { ...ok.deps, routeur: routeur.deps });
  assert.equal(r.statut, 'repondue');
  if (r.statut !== 'repondue') return;
  assert.deepEqual(r.articles, [{ reference: 'Loi n°2008-12', numero: '12 bis' }]);
  assert.equal(r.aValiderParLeFondateur, false);
  assert.deepEqual(ok.notes[0].articles, ['a-2']);
  assert.ok(!String(ok.notes[0].question).includes('x@y.test'));
  assert.ok(!JSON.stringify(routeur.appels).includes('x@y.test'));

  const sansCitation = fauxDepot(articles);
  const r2 = await repondreQuestionJuridique({ demandeur: '#15', pays: 'SN', question: 'Question sans fondement ?' },
    { ...sansCitation.deps, routeur: creerRouteurDeTest([{ couvert: 'oui', reponse: 'Oui.', articles: ['A7'], regles: [], confiance: 0.9 }]).deps });
  assert.ok(r2.statut === 'sans_reponse' && r2.raison === 'sans_citation');
  assert.equal(sansCitation.notes[0].statut, 'sans_reponse');

  const vide = fauxDepot([]);
  const r3 = await repondreQuestionJuridique({ demandeur: '#6', pays: 'NE', question: 'Que dit la loi ?' }, { ...vide.deps, routeur: creerRouteurDeTest([]).deps });
  assert.ok(r3.statut === 'sans_reponse' && r3.raison === 'aucun_texte');

  const doute = await repondreQuestionJuridique({ demandeur: '#6', pays: 'SN', question: 'Question floue ?' },
    { ...fauxDepot(articles).deps, routeur: creerRouteurDeTest([{ couvert: 'incertain', reponse: 'Peut-être.', articles: ['A1'], regles: [], confiance: 0.3 }]).deps });
  assert.equal(doute.statut, 'en_attente');
});

test('#19 : brouillon de CGU — fondements cités, aucun montant, marqué brouillon', async () => {
  const depot = fauxDepot([ART('a-1', '1'), ART('a-2', '12 bis')], [REGLE]);
  const r = await redigerBrouillonDocument('cgu_candidat', 'SN', {
    ...depot.deps,
    routeur: creerRouteurDeTest([{
      sections: [
        { titre: 'Analyse par IA', texte: 'Vos documents sont analysés hors du pays.', articles: ['A2'], regles: ['R1'] },
        { titre: 'Prix', texte: 'La certification coûte 4 900 F CFA et le pack 9 900 FCFA.', articles: [] },
      ],
      confiance: 0.85,
    }]).deps,
  });
  assert.deepEqual(r, { statut: 'brouillon', id: 'doc-1', version: 1, sections: 2, sectionsSansCitation: 1 });
  const texte = String(depot.brouillons[0].texte);
  assert.match(texte, /^# Conditions générales d'utilisation — candidats \(SN\)\n\nBROUILLON/);
  assert.match(texte, /Fondements : Loi n°2008-12, art\. 12 bis/);
  assert.ok(!/4 900|9 900/.test(texte));
  assert.deepEqual(depot.brouillons[0].articles, ['a-2']);
  assert.deepEqual(depot.brouillons[0].regles, ['r-1']);

  assert.deepEqual(await redigerBrouillonDocument('confidentialite', 'ML', { ...fauxDepot([]).deps, routeur: creerRouteurDeTest([]).deps }), { statut: 'sans_source' });
  // Aucune section fondée sur un article : rien n'est enregistré.
  const vide = fauxDepot([ART('a-1', '1')]);
  const r2 = await redigerBrouillonDocument('cgu_recruteur', 'SN', {
    ...vide.deps,
    routeur: creerRouteurDeTest([{ sections: [{ titre: 'Objet', texte: 'Texte.', articles: [] }], confiance: 0.9 }]).deps,
  });
  assert.equal(r2.statut, 'en_attente');
  assert.equal(vide.brouillons.length, 0);
});

test('#19 (base) : import versionné, recherche plein texte, règles, documents et journal protégés', async () => {
  const db = await creerBaseDeTest();
  try {
    const importer = async (texte: string, empreinte: string, articles: unknown[]) => (await db.query<{ source_id: string; version: number; nouveau: boolean }>(
      `select * from fn_juridique_importer_source($1::jsonb, $2::jsonb)`,
      [JSON.stringify({ pays: 'SN', autorite: 'CDP', titre: 'Loi données', reference: 'Loi n°2008-12', date_publication: '2008-01-25', origine: 'fichier:loi.txt', empreinte_sha256: empreinte }),
        JSON.stringify(articles)])).rows[0];
    const v1 = await importer('', 'a'.repeat(64), [
      { ordre: 1, numero: '1', texte: 'Objet de la loi.', domaines: ['definitions'] },
      { ordre: 2, numero: '12', texte: 'Le transfert de données vers un pays tiers exige un niveau de protection suffisant.', domaines: [] },
    ]);
    assert.equal(v1.version, 1);
    assert.equal((await importer('', 'a'.repeat(64), [{ ordre: 1, numero: '1', texte: 'x', domaines: [] }])).nouveau, false);
    const v2 = await importer('', 'b'.repeat(64), [
      { ordre: 1, numero: '12', texte: 'Les transferts vers un État tiers sont autorisés par la Commission.', domaines: ['transfert'] },
    ]);
    assert.deepEqual([v2.version, v2.nouveau], [2, true]);
    await assert.rejects(() => importer('', 'c'.repeat(64), [{ ordre: 1, numero: '1', texte: 'x', domaines: ['inconnu'] }]), /check/);

    // Recherche : dernière version seulement, sans accents, « ou » entre les mots.
    const trouves = await db.query<{ numero: string; texte: string }>(`select * from fn_juridique_chercher_articles('SN', 'Transférer vers un état tiers ?', '{}', 10)`);
    assert.deepEqual(trouves.rows.map((r) => r.texte), ['Les transferts vers un État tiers sont autorisés par la Commission.']);
    assert.equal((await db.query(`select * from fn_juridique_chercher_articles('BF', 'transfert', '{}', 10)`)).rows.length, 0);
    assert.equal((await db.query(`select * from fn_juridique_chercher_articles('SN', 'zzz', '{transfert}', 10)`)).rows.length, 1);

    const art = (await db.query<{ id: string }>(`select id from fn_juridique_articles_de_source($1)`, [v2.source_id])).rows[0].id;
    await assert.rejects(() => db.query(`update juridique.articles set texte = 'autre' where id = $1`, [art]), /ne change plus/);
    assert.equal((await db.query<{ n: number }>(`select fn_juridique_classer_articles($1::jsonb) as n`, [JSON.stringify([{ id: art, domaines: ['transfert', 'consentement'] }])])).rows[0].n, 1);
    await assert.rejects(() => db.query(`delete from juridique.sources`), /ajout seul/);

    // Règles : article d'un autre pays refusé ; relue = figée ; seules les relues sont lues.
    await assert.rejects(() => db.query(`select fn_juridique_proposer_regle('BF', 'transfert', 'Règle sur les transferts.', array[$1]::uuid[])`, [art]), /autre pays/);
    const regle = (await db.query<{ id: string }>(`select fn_juridique_proposer_regle('SN', 'transfert', 'Transfert permis avec clause acceptée.', array[$1]::uuid[]) as id`, [art])).rows[0].id;
    assert.equal((await db.query(`select * from fn_juridique_regles_relues('SN', '{}')`)).rows.length, 0);
    await db.query(`select fn_juridique_relire_regle($1, 'validee', 'Fondateur')`, [regle]);
    assert.equal((await db.query(`select * from fn_juridique_regles_relues('SN', '{transfert}')`)).rows.length, 1);
    await assert.rejects(() => db.query(`update juridique.regles set enonce = 'Autre énoncé de règle.' where id = $1`, [regle]), /relue ne change plus/);

    // Documents : brouillon → relu → publié ; une nouvelle publication retire l'ancienne.
    const doc = async () => (await db.query<{ id: string; version: number }>(
      `select * from fn_juridique_enregistrer_brouillon('cgu_candidat', 'SN', 'Texte', array[$1]::uuid[], '{}', null)`, [art])).rows[0];
    const d1 = await doc();
    const d2 = await doc();
    assert.deepEqual([d1.version, d2.version], [1, 2]);
    await assert.rejects(() => db.query(`select fn_juridique_changer_statut_document($1, 'publie')`, [d1.id]), /interdit/);
    await assert.rejects(() => db.query(`select fn_juridique_changer_statut_document($1, 'relu', null)`, [d1.id]), /chk_modele_relu/);
    await db.query(`select fn_juridique_changer_statut_document($1, 'relu', 'Fondateur')`, [d1.id]);
    await assert.rejects(() => db.query(`update juridique.modeles_documents set texte = 'x' where id = $1`, [d1.id]), /ne change plus/);
    await db.query(`select fn_juridique_changer_statut_document($1, 'publie')`, [d1.id]);
    await db.query(`select fn_juridique_changer_statut_document($1, 'relu', 'Fondateur')`, [d2.id]);
    await db.query(`select fn_juridique_changer_statut_document($1, 'publie')`, [d2.id]);
    const statuts = await db.query<{ version: number; statut: string }>(`select version, statut from juridique.modeles_documents order by version`);
    assert.deepEqual(statuts.rows.map((r) => [r.version, r.statut]), [[1, 'retire'], [2, 'publie']]);
    await assert.rejects(() => db.query(`delete from juridique.modeles_documents where id = $1`, [d2.id]), /brouillon/);

    // Journal des questions : réponse exige une citation ; ajout seul.
    await assert.rejects(() => db.query(`select fn_juridique_noter_verification('#22', 'SN', 'Question ?', 'repondue', 'Oui.', '{}', '{}', null)`), /chk_verification_reponse/);
    await db.query(`select fn_juridique_noter_verification('#22', 'SN', 'Question ?', 'repondue', 'Oui.', array[$1]::uuid[], '{}', null)`, [art]);
    await assert.rejects(() => db.query(`delete from juridique.verifications`), /ajout seul/);
    assert.equal((await db.query(`select 1 from routes_ia where tache in ('classement-articles', 'redaction-juridique', 'analyse-juridique')`)).rows.length, 3);
  } finally {
    await db.close();
  }
});

test('#19 : manifeste des lois — chaque loi lisible est classée article par article, sans domaine inconnu', async () => {
  const { readFileSync } = await import('node:fs');
  const { developperClassement } = await import('.');
  const m = JSON.parse(readFileSync('juridique/lois/manifeste.json', 'utf8')) as { lois: import('.').LoiDuManifeste[] };
  assert.deepEqual(m.lois.map((l) => l.pays).sort(), ['BF', 'CI', 'ML', 'NE', 'SN']);
  for (const loi of m.lois) {
    if (loi.classement && loi.articlesAttendus) {
      const c = developperClassement(loi.classement, loi.articlesAttendus);
      assert.equal(Object.keys(c).length, loi.articlesAttendus, loi.pays);
    }
    if (loi.lisible) assert.match(loi.url ?? '', /^https:\/\//);
    else assert.ok(loi.remarque, `${loi.pays} : raison attendue`);
  }
  assert.throws(() => developperClassement({ '1-2': ['autre'] }, 3), /Article 3 sans classement/);
  assert.throws(() => developperClassement({ '1': ['inventé'] }, 1), /Domaines invalides/);
  assert.throws(() => developperClassement({ '1-2': ['autre'], '2': ['transfert'] }, 2), /classé deux fois/);
});

test('#19 : chargement des lois — intitulés recollés, nombre d\'articles vérifié, scan non chargé, fichier fourni', async () => {
  const { importerLois, normaliserTexteDeLoi } = await import('.');
  assert.equal(normaliserTexteDeLoi('fin du texte. Article 2 : Objet. Voir l\'article 3 de la loi.'),
    'fin du texte.\nArticle 2 : Objet. Voir l\'article 3 de la loi.');
  const texte = 'LOI\nArticle premier : Objet de la loi. Article 2 : Au sens de la présente loi, on entend par donnée sensible…\nArticle 3 : Le transfert est encadré.';
  const lire = (async () => new Response(texte)) as typeof fetch;
  const importes: { pays: string; domaines: string[][] }[] = [];
  const deps = {
    lire,
    importer: async (s: { pays: string }, a: { domaines: string[] }[]) => {
      importes.push({ pays: s.pays, domaines: a.map((x) => x.domaines) });
      return { sourceId: `s-${s.pays}`, version: 1, nouveau: true };
    },
  };
  const loi = (pays: string, attendus: number, lisible = true) => ({
    pays, autorite: 'X', titre: 'Loi', reference: `Loi ${pays}`, datePublication: null,
    url: 'https://officiel.test/loi.pdf', lisible, remarque: lisible ? undefined : 'scan', articlesAttendus: attendus,
    classement: { '1': ['autre'], '2': ['definitions', 'donnees_sensibles'], ...(attendus >= 3 ? { '3': ['transfert'] } : {}) },
  });
  const bilans = await importerLois(
    [loi('SN', 3), loi('BF', 2), loi('CI', 3, false), loi('ML', 3, false)],
    { ML: { texte, nom: 'loi mali.txt' } },
    deps);
  assert.deepEqual(bilans.map((b) => b.statut), ['importee', 'non_importee', 'non_importee', 'importee']);
  assert.match((bilans[1] as { raison: string }).raison, /3 articles lus au lieu de 2/);
  assert.equal((bilans[2] as { raison: string }).raison, 'scan');
  assert.deepEqual(importes.map((i) => i.pays), ['SN', 'ML']);
  assert.deepEqual(importes[0].domaines, [['autre'], ['definitions', 'donnees_sensibles'], ['transfert']]);
  const sn = bilans[0];
  assert.ok(sn.statut === 'importee' && sn.nonClasses === 0 && sn.articles === 3);
});
