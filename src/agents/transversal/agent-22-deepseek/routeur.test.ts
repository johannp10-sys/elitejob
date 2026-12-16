import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executerTacheIA, type DependancesRouteurIA, type RouteIARouteur, type AppelJournalise } from './routeur';
import { creerVerificateurConsentementCgu } from './consentement-cgu';
import { AnalyseIAIndisponibleError, type ParametresAppel } from './client';
import { PROMPT_CV, PROMPT_DIPLOME } from './prompts';

const ROUTE_TEXTE: RouteIARouteur = {
  tache: 'analyse-cv-niveau1',
  difficulte: 'moyen',
  avec_image: false,
  active: true,
  max_jetons_sortie: 1500,
  delai_ms: 90000,
  modele_principal: 'deepseek-flash',
  principal_lit_images: true,
  modele_escalade: 'deepseek-v4-pro',
  escalade_lit_images: false,
  modele_secours: null,
  secours_lit_images: null,
};

function fabrique(options: {
  route?: RouteIARouteur | null;
  autorise?: boolean;
  reponses: Record<string, Array<string | Error>>;
}) {
  const appels: ParametresAppel[] = [];
  const journal: AppelJournalise[] = [];
  const consentementsLus: string[] = [];
  const deps: DependancesRouteurIA = {
    lireRoute: async () => (options.route === undefined ? ROUTE_TEXTE : options.route),
    consentement: creerVerificateurConsentementCgu(async (id) => {
      consentementsLus.push(id);
      return options.autorise ?? true;
    }),
    appeler: async (p) => {
      appels.push(p);
      const suite = options.reponses[p.model];
      const r = suite?.shift();
      if (r === undefined) throw new Error(`aucune réponse prévue pour ${p.model}`);
      if (r instanceof Error) throw r;
      return { contenu: r, usage: { promptTokens: 100, completionTokens: 20 } };
    },
    journaliser: async (a) => {
      journal.push(a);
    },
  };
  return { deps, appels, journal, consentementsLus };
}

const DEMANDE_CV = {
  tache: 'analyse-cv-niveau1',
  agent: '#1',
  candidatId: 'cand-1',
  prompt: PROMPT_CV,
  contenu: { texte: 'CV de test' },
};

test('route Flash suffisante : un seul appel, plafond de jetons et délai de la route', async () => {
  const { deps, appels, journal } = fabrique({ reponses: { 'deepseek-flash': ['{"lisible":true,"confiance":0.95}'] } });
  const r = await executerTacheIA(DEMANDE_CV, deps);
  assert.equal(r.statut, 'ok');
  assert.equal(r.statut === 'ok' && r.modele, 'deepseek-flash');
  assert.equal(appels.length, 1);
  assert.equal(appels[0].maxJetons, 1500);
  assert.equal(appels[0].delaiMs, 90000);
  assert.equal(appels[0].jsonMode, true);
  assert.deepEqual(
    journal.map((j) => [j.modele, j.role, j.resultat]),
    [['deepseek-flash', 'principal', 'ok']]
  );
});

test('réponse peu sûre : une seule escalade vers Pro', async () => {
  const { deps, appels, journal } = fabrique({
    reponses: {
      'deepseek-flash': ['{"confiance":0.4}'],
      'deepseek-v4-pro': ['{"confiance":0.9}'],
    },
  });
  const r = await executerTacheIA(DEMANDE_CV, deps);
  assert.equal(r.statut, 'ok');
  assert.equal(r.statut === 'ok' && r.modele, 'deepseek-v4-pro');
  assert.equal(appels.length, 2);
  assert.deepEqual(
    journal.map((j) => [j.role, j.resultat]),
    [
      ['principal', 'insuffisant'],
      ['escalade', 'ok'],
    ]
  );
});

test('escalade encore peu sûre : en attente (jamais une validation par défaut)', async () => {
  const { deps, appels } = fabrique({
    reponses: { 'deepseek-flash': ['{"confiance":0.4}'], 'deepseek-v4-pro': ['{"confiance":0.5}'] },
  });
  const r = await executerTacheIA(DEMANDE_CV, deps);
  assert.equal(r.statut, 'en_attente');
  assert.equal(r.statut === 'en_attente' && r.raison, 'reponse_insuffisante');
  assert.equal(appels.length, 2);
});

test('règle de suffisance propre à la tâche', async () => {
  const { deps } = fabrique({
    reponses: { 'deepseek-flash': ['{"score":55}'], 'deepseek-v4-pro': ['{"score":80,"justification":"ok"}'] },
  });
  const r = await executerTacheIA(
    { ...DEMANDE_CV, suffisant: (res: Record<string, unknown>) => typeof res.justification === 'string' },
    deps
  );
  assert.equal(r.statut === 'ok' && r.modele, 'deepseek-v4-pro');
});

test('panne du modèle principal : modèle de secours, puis en attente si tout échoue', async () => {
  const route = { ...ROUTE_TEXTE, modele_escalade: null, modele_secours: 'autre-modele', secours_lit_images: false };
  const ok = fabrique({
    route,
    reponses: { 'deepseek-flash': [new AnalyseIAIndisponibleError('503')], 'autre-modele': ['{"confiance":0.9}'] },
  });
  const r1 = await executerTacheIA(DEMANDE_CV, ok.deps);
  assert.equal(r1.statut === 'ok' && r1.modele, 'autre-modele');
  assert.deepEqual(
    ok.journal.map((j) => [j.role, j.resultat]),
    [
      ['principal', 'erreur'],
      ['secours', 'ok'],
    ]
  );

  const ko = fabrique({
    route,
    reponses: { 'deepseek-flash': [new Error('réseau')], 'autre-modele': [new Error('réseau')] },
  });
  const r2 = await executerTacheIA(DEMANDE_CV, ko.deps);
  assert.equal(r2.statut === 'en_attente' && r2.raison, 'ia_indisponible');
});

test('réponse non JSON : comptée comme insuffisante, donc escalade', async () => {
  const { deps, journal } = fabrique({
    reponses: { 'deepseek-flash': ['pas du json'], 'deepseek-v4-pro': ['{"confiance":0.99}'] },
  });
  const r = await executerTacheIA(DEMANDE_CV, deps);
  assert.equal(r.statut, 'ok');
  assert.equal(journal[0].resultat, 'insuffisant');
});

test('image : aucun modèle qui ne lit pas les images, même en escalade ou en secours', async () => {
  const route: RouteIARouteur = {
    ...ROUTE_TEXTE,
    tache: 'analyse-diplome',
    avec_image: true,
    modele_escalade: 'deepseek-v4-pro',
    escalade_lit_images: false,
    modele_secours: 'deepseek-v4-pro',
    secours_lit_images: false,
  };
  const { deps, appels } = fabrique({ route, reponses: { 'deepseek-flash': ['{"confiance":0.2}'] } });
  const r = await executerTacheIA(
    {
      tache: 'analyse-diplome',
      agent: '#2',
      candidatId: 'cand-1',
      prompt: PROMPT_DIPLOME,
      contenu: { imageUrl: 'https://exemple.test/signee' },
    },
    deps
  );
  assert.equal(r.statut, 'en_attente');
  assert.deepEqual(
    appels.map((a) => a.model),
    ['deepseek-flash']
  );
  const message = appels[0].messages[1].content;
  assert.ok(Array.isArray(message) && message.some((p) => p.type === 'image_url'));
});

test('consentement CGU absent : aucun appel, en attente', async () => {
  const { deps, appels, consentementsLus } = fabrique({ autorise: false, reponses: {} });
  const r = await executerTacheIA(DEMANDE_CV, deps);
  assert.equal(r.statut === 'en_attente' && r.raison, 'consentement_absent');
  assert.equal(appels.length, 0);
  assert.deepEqual(consentementsLus, ['cand-1']);
});

test('route absente ou désactivée : aucun appel, en attente', async () => {
  const absente = fabrique({ route: null, reponses: {} });
  const r1 = await executerTacheIA(DEMANDE_CV, absente.deps);
  assert.equal(r1.statut === 'en_attente' && r1.raison, 'route_absente');
  const inactive = fabrique({ route: { ...ROUTE_TEXTE, active: false }, reponses: {} });
  const r2 = await executerTacheIA(DEMANDE_CV, inactive.deps);
  assert.equal(r2.statut === 'en_attente' && r2.raison, 'route_inactive');
  assert.equal(absente.appels.length + inactive.appels.length, 0);
});

test('journal sans contenu, et une panne du journal ne bloque pas la réponse', async () => {
  const { deps, journal } = fabrique({ reponses: { 'deepseek-flash': ['{"confiance":0.9,"nom":"SECRET"}'] } });
  await executerTacheIA(DEMANDE_CV, deps);
  const texte = JSON.stringify(journal);
  assert.ok(!texte.includes('SECRET'));
  assert.ok(!texte.includes('CV de test'));
  assert.ok(!texte.includes('cand-1'));

  const enPanne = fabrique({ reponses: { 'deepseek-flash': ['{"confiance":0.9}'] } });
  enPanne.deps.journaliser = async () => {
    throw new Error('base indisponible');
  };
  const r = await executerTacheIA(DEMANDE_CV, enPanne.deps);
  assert.equal(r.statut, 'ok');
});
