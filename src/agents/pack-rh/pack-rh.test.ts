import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerRouteurDeTest, routeDeTest } from '../transversal/agent-22-deepseek/routeur-de-test';
import { creerBaseDeTest, insererCandidat } from '../../test-support/base-de-test';
import type { Offre, Simulation } from '../transversal/agent-21-supabase';
import { conseillerEntretien } from './agent-26a-conseils';
import { demarrerSimulation, repondreQuestion, type DependancesSimulation } from './agent-26b-simulation';

const CANDIDAT = '11111111-1111-4111-8111-111111111111';
const CV = { type: 'cv', url: 'https://exemple.test/cv.pdf' };
const QUESTIONS = {
  lisible: true,
  questions: [
    { question: 'Présentez-vous.', attendu: 'Parcours en deux minutes' },
    { question: 'Pourquoi ce poste ?', attendu: 'Lien avec le projet' },
    { question: 'Comment suivez-vous un budget de chantier ?', attendu: 'Outils, exemples' },
  ],
};
const EVALUATION = {
  retours: [0, 1, 2].map((i) => ({ note: 6 + i, pointsForts: 'Clair', aAmeliorer: 'Chiffrer', reponseConseillee: 'Exemple.' })),
  noteGlobale: 72,
  synthese: 'Bon entretien.',
  priorites: ['Chiffrer ses résultats'],
};

// Base en mémoire qui imite les fonctions de #21.
function memoire(reponses: unknown[], fourniture: string | null = 'f-1') {
  const routeur = creerRouteurDeTest(reponses as never);
  const sessions = new Map<string, Simulation>();
  const d: DependancesSimulation = {
    routeur: routeur.deps,
    extracteur: { extraire: async () => 'Chef de chantier chez Colas depuis 2018.' },
    lireOffre: async () => null,
    fournitureDisponible: async () => fourniture,
    creer: async (s) => {
      sessions.set('s-1', { id: 's-1', candidatId: s.candidatId, poste: s.poste, questions: s.questions, reponses: [], evaluation: null, statut: 'en_cours' });
      return 's-1';
    },
    lire: async (id) => sessions.get(id) ?? null,
    ajouterReponse: async (id, _c, reponse) => {
      const s = sessions.get(id)!;
      s.reponses.push({ reponse, le: 'maintenant' });
      return s.reponses.length;
    },
    terminer: async (id, evaluation) => {
      const s = sessions.get(id)!;
      s.evaluation = evaluation;
      s.statut = 'terminee';
    },
  };
  return { d, routeur, sessions };
}

test('#26b : simulation complète, du paiement à l\'évaluation', async () => {
  const { d, routeur, sessions } = memoire([QUESTIONS, EVALUATION]);
  const depart = await demarrerSimulation({ candidatId: CANDIDAT, cv: CV, poste: { titre: 'Chef de chantier' } }, d);
  assert.deepEqual(depart, { statut: 'demarree', simulationId: 's-1', question: 'Présentez-vous.', numero: 1, total: 3 });
  assert.deepEqual(await repondreQuestion('s-1', CANDIDAT, 'Je suis chef de chantier.', d), {
    statut: 'question', question: 'Pourquoi ce poste ?', numero: 2, total: 3,
  });
  await repondreQuestion('s-1', CANDIDAT, 'Pour le défi.', d);
  const fin = await repondreQuestion('s-1', CANDIDAT, 'Avec un tableau de suivi.', d);
  assert.equal(fin.statut, 'terminee');
  assert.equal(fin.statut === 'terminee' && fin.evaluation.noteGlobale, 72);
  assert.equal(sessions.get('s-1')?.statut, 'terminee');
  assert.deepEqual(routeur.taches, ['simulation-entretien', 'simulation-entretien']);
  assert.deepEqual(routeur.consentementsLus, [CANDIDAT, CANDIDAT]);
});

test('#26b : sans paiement rien ; panne au départ rien de consommé ; panne à l\'évaluation, on reprend plus tard', async () => {
  const nonPaye = memoire([QUESTIONS], null);
  assert.deepEqual(await demarrerSimulation({ candidatId: CANDIDAT, cv: CV, poste: { titre: 'Chef' } }, nonPaye.d), { statut: 'non_paye' });
  assert.deepEqual(nonPaye.routeur.taches, []);

  const panne = memoire([new Error('panne')]);
  assert.deepEqual(await demarrerSimulation({ candidatId: CANDIDAT, cv: CV, poste: { titre: 'Chef' } }, panne.d), { statut: 'en_attente' });
  assert.equal(panne.sessions.size, 0);

  const evalPanne = memoire([QUESTIONS, new Error('panne'), EVALUATION]);
  await demarrerSimulation({ candidatId: CANDIDAT, cv: CV, poste: { titre: 'Chef' } }, evalPanne.d);
  await repondreQuestion('s-1', CANDIDAT, 'a', evalPanne.d);
  await repondreQuestion('s-1', CANDIDAT, 'b', evalPanne.d);
  assert.deepEqual(await repondreQuestion('s-1', CANDIDAT, 'c', evalPanne.d), { statut: 'evaluation_en_attente' });
  assert.equal(evalPanne.sessions.get('s-1')?.statut, 'en_cours');
  const { evaluerSimulation } = await import('./agent-26b-simulation');
  assert.equal((await evaluerSimulation('s-1', CANDIDAT, evalPanne.d)).statut, 'terminee');
});

test('#26b : évaluation incomplète écartée ; poste d\'une offre ; poste introuvable refusé', async () => {
  const incomplete = memoire([QUESTIONS, { ...EVALUATION, retours: EVALUATION.retours.slice(0, 2) }]);
  await demarrerSimulation({ candidatId: CANDIDAT, cv: CV, poste: { titre: 'Chef' } }, incomplete.d);
  for (const x of ['a', 'b']) await repondreQuestion('s-1', CANDIDAT, x, incomplete.d);
  assert.equal((await repondreQuestion('s-1', CANDIDAT, 'c', incomplete.d)).statut, 'evaluation_en_attente');

  const offre = { id: 'o-1', titre: 'Conducteur de travaux', secteur: 'BTP', typeContrat: 'CDI', description: 'Routes' } as Offre;
  const avecOffre = memoire([QUESTIONS]);
  avecOffre.d.lireOffre = async () => offre;
  await demarrerSimulation({ candidatId: CANDIDAT, cv: CV, poste: { offreId: 'o-1' } }, avecOffre.d);
  assert.equal(avecOffre.sessions.get('s-1')?.poste, 'Conducteur de travaux');

  const sansOffre = memoire([QUESTIONS]);
  assert.equal((await demarrerSimulation({ candidatId: CANDIDAT, cv: CV, poste: { offreId: 'x' } }, sansOffre.d)).statut, 'refuse');
});

test('#26a : conseils gratuits à partir du profil, sans CV ni identité ; panne -> en attente', async () => {
  const routeur = creerRouteurDeTest([{ conseils: ['Arriver tôt'], questionsProbables: ['Parlez de vous'], aPreparer: ['Diplômes'] }] as never);
  const r = await conseillerEntretien(CANDIDAT, { titre: 'Comptable' }, {
    routeur: routeur.deps,
    lireProfil: async () => ({ secteurs: ['Finance'], competences: ['Sage'] }),
  });
  assert.deepEqual(r, { statut: 'ok', conseils: ['Arriver tôt'], questionsProbables: ['Parlez de vous'], aPreparer: ['Diplômes'] });
  assert.deepEqual(routeur.taches, ['conseils-entretien']);
  assert.equal(routeur.journal[0].agent, '#26a');
  assert.deepEqual(routeur.consentementsLus, [CANDIDAT]);

  const panne = creerRouteurDeTest([new Error('panne')] as never);
  assert.deepEqual(await conseillerEntretien(CANDIDAT, { titre: 'Comptable' }, { routeur: panne.deps, lireProfil: async () => null }), { statut: 'en_attente' });
  assert.equal((await conseillerEntretien(CANDIDAT, { titre: ' ' }, { routeur: panne.deps })).statut, 'refuse');
});

// Renforcement demandé le 25/12/2026 (DT-064) : une réponse vide, répétée ou sans contenu est refusée.
const BONS = { conseils: ['Arrivez dix minutes avant', 'Citez un chantier livré'], questionsProbables: ['Parlez de vous', 'Pourquoi ce poste ?'], aPreparer: ['Diplômes'] };
const avecEscalade = (tache: string) => ({ ...routeDeTest(tache), modele_escalade: 'modele-fort', escalade_lit_images: true });
async function conseils(...reponses: unknown[]) {
  const routeur = creerRouteurDeTest(reponses, { route: avecEscalade });
  const r = await conseillerEntretien(CANDIDAT, { titre: 'Comptable' }, { routeur: routeur.deps, lireProfil: async () => null });
  return { r, appels: routeur.appels.length };
}

for (const [cas, mauvais] of [
  ['26a.1 : vide, espaces, points', ['', '   ', '...']],
  ['26a.2 : formules creuses', ['N/A', 'Néant', 'À compléter']],
  ['26a.2 : textes de remplissage', ['Conseil 1', 'string', 'Lorem ipsum dolor']],
  ['26a.3 : même conseil répété', ['Préparez vos chiffres', 'préparez vos chiffres.', 'PREPAREZ VOS CHIFFRES !']],
  ['26a.3 : même mot répété', ['conseil conseil conseil', 'bien bien']],
  ['26a.4 : moitié de la liste sans contenu', ['Arrivez dix minutes avant', 'N/A']],
] as [string, string[]][]) {
  test(`${cas} : une seconde lecture, puis en attente si elle ne vaut pas mieux`, async () => {
    assert.deepEqual(await conseils({ ...BONS, conseils: mauvais }, BONS), { r: { statut: 'ok', ...BONS }, appels: 2 });
    assert.deepEqual(await conseils({ ...BONS, conseils: mauvais }, { ...BONS, conseils: mauvais }), { r: { statut: 'en_attente' }, appels: 2 });
    assert.equal((await conseils({ ...BONS, questionsProbables: mauvais }, BONS)).appels, 2, 'les questions aussi');
  });
}

test('26a.5 : conseils courts mais utiles acceptés ; un seul élément creux est simplement retiré', async () => {
  assert.deepEqual(await conseils(BONS), { r: { statut: 'ok', ...BONS }, appels: 1 });
  const r = await conseils({ ...BONS, conseils: [...BONS.conseils, 'N/A', 'Citez un chantier livré.', 'Chiffrez vos résultats', 'Apportez votre CV'] });
  assert.equal(r.appels, 1);
  assert.deepEqual(r.r, { statut: 'ok', ...BONS, conseils: [...BONS.conseils, 'Chiffrez vos résultats', 'Apportez votre CV'] });
});

test('26a.6 : liste facultative « à préparer » : « CV » est utile, le creux est retiré sans tout refuser', async () => {
  assert.deepEqual(await conseils({ ...BONS, aPreparer: ['CV', 'Diplômes'] }), { r: { statut: 'ok', ...BONS, aPreparer: ['CV', 'Diplômes'] }, appels: 1 });
  assert.deepEqual(await conseils({ ...BONS, aPreparer: ['N/A', '...'] }), { r: { statut: 'ok', ...BONS, aPreparer: [] }, appels: 1 });
});

test('#26b (base) : une session par paiement, réponses ajoutées une à une, session terminée figée', async () => {
  const db = await creerBaseDeTest();
  try {
    const candidat = await insererCandidat(db, 1);
    const autre = await insererCandidat(db, 2);
    await db.query(`update candidats set consentement_non_remboursement = true where id in ($1, $2)`, [candidat, autre]);
    await db.query(`insert into agregateurs (code, nom, mode) values ('agg', 'Test', 'reel')`);
    const fournir = async (produit: string, ref: string) => {
      const tx = (await db.query<{ id: string }>(
        `insert into transactions (candidat_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
         values ($1, fn_type_transaction($2), 1000, 'reussi', 'agg', $3, 'CI', $2) returning id`, [candidat, produit, ref])).rows[0].id;
      return (await db.query<{ id: string }>(
        `insert into fournitures_service (produit, candidat_id, transaction_id) values ($1, $2, $3) returning id`, [produit, candidat, tx])).rows[0].id;
    };
    const questions = JSON.stringify(QUESTIONS.questions);
    const creer = (f: string, qui = candidat) => db.query<{ id: string }>(
      `insert into simulations_entretien (candidat_id, fourniture_id, poste, questions) values ($1, $2, 'Chef', $3::jsonb) returning id`, [qui, f, questions]);

    const cv = await fournir('cv_personnalise', 'R-1');
    await assert.rejects(() => creer(cv), /concerne le produit cv_personnalise/);
    const sim = await fournir('simulation_entretien', 'R-2');
    await assert.rejects(() => creer(sim, autre), /n'appartient pas à ce candidat/);
    const id = (await creer(sim)).rows[0].id;
    await assert.rejects(() => creer(sim), /duplicate|unique/);

    const repondre = (texte: string, qui = candidat) =>
      db.query<{ n: number }>(`select fn_ajouter_reponse_simulation($1, $2, $3) as n`, [id, qui, texte]);
    await assert.rejects(() => repondre('a', autre), /introuvable pour ce candidat/);
    await assert.rejects(() => repondre('  '), /vide/);
    for (const [i, t] of ['a', 'b', 'c'].entries()) assert.equal((await repondre(t)).rows[0].n, i + 1);
    await assert.rejects(() => repondre('d'), /déjà une réponse/);
    await assert.rejects(() => db.query(`update simulations_entretien set poste = 'x' where id = $1`, [id]), /seules les réponses/);
    await assert.rejects(() => db.query(`update simulations_entretien set statut = 'terminee' where id = $1`, [id]), /chk_simulation_terminee/);
    await db.query(`update simulations_entretien set statut = 'terminee', evaluation = '{}'::jsonb, terminee_le = now() where id = $1`, [id]);
    await assert.rejects(() => repondre('e'), /terminée/);
    await assert.rejects(() => db.query(`update simulations_entretien set evaluation = '{"x":1}'::jsonb where id = $1`, [id]), /plus de modification/);
    await db.query(`delete from simulations_entretien where id = $1`, [id]);

    const route = await db.query<{ modele_principal: string }>(`select modele_principal from routes_ia where tache = 'conseils-entretien'`);
    assert.equal(route.rows[0]?.modele_principal, 'deepseek-flash');
    const escalade = await db.query<{ v: string }>(`select modele_escalade as v from routes_ia where tache = 'conseils-entretien'`);
    assert.equal(escalade.rows[0]?.v, 'deepseek-v4-pro', 'seconde lecture par le modèle fort');
  } finally {
    await db.close();
  }
});

test('#26a (contre-audit du 26/12/2026) : conseil sans contenu -> en attente ; conseil court mais utile gardé', async () => {
  const statut = async (conseil: string) => (await conseillerEntretien(CANDIDAT, { titre: 'Comptable' }, {
    routeur: creerRouteurDeTest([{ conseils: [conseil], questionsProbables: ['Comment établissez-vous un bilan ?'], aPreparer: [] }]).deps,
    lireProfil: async () => null,
  })).statut;
  for (const c of ['Aucune information disponible', 'Réponse à venir', 'Conseil numéro un', 'Sans objet', 'Pas de conseil particulier', 'Information non disponible',
    'Données insuffisantes', 'Voir ci-dessus', 'Je ne sais pas', 'Je ne peux pas donner de conseil pour ce poste', 'Contenu à compléter ultérieurement', 'Conseil n° 1 : à définir', 'Aucune information n’est disponible', 'Pas de conseil disponible pour ce métier',
    'Information non disponible pour ce poste de comptable', 'Les informations sont insuffisantes pour répondre', 'Je suis désolé, je ne peux pas', 'Contenu en cours de génération',
    'Impossible de générer des conseils', 'Aucun conseil à proposer', 'Les conseils seront disponibles prochainement', 'Veuillez réessayer plus tard', 'To be completed']) {
    assert.equal(await statut(c), 'en_attente', c);
  }
  for (const c of ['Préparez un exemple de clôture comptable.', 'Soyez ponctuel', 'Relisez votre CV', 'Préparez vos questions sur le poste', 'Renseignez-vous sur l’entreprise',
    'En tant qu’assistant comptable, maîtrisez la clôture mensuelle', 'Je ne sais pas est une réponse à éviter : reformulez la question', 'Désolé n’est pas un mot à dire en entretien',
    'Je n’ai pas d’expérience : comment répondre ?', 'Rien à préparer à la dernière minute, anticipez', 'Rien de particulier à apporter sauf votre CV',
    'Je n’ai pas assez d’expérience est une phrase à éviter', 'Je ne sais pas répondre à une question : que faire ?', 'Impossible de donner un prix ? Expliquez votre méthode',
    'Réessayez de reformuler la question si elle est floue', 'En tant qu’IA engineer, présentez vos modèles']) {
    assert.equal(await statut(c), 'ok', c);
  }
});
