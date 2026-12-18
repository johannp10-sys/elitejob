import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import { creerBaseDeTest } from '../../../test-support/base-de-test';
import type { FicheAide } from '../../transversal/agent-21-supabase';
import { masquerDonnees, MESSAGE_SANS_REPONSE, remplacerPrix, repondreQuestion, type DependancesAide } from '.';
import { repondreCandidat, repondreVisiteur } from '../agent-13-aide-candidats';
import { repondreRecruteur } from '../agent-14-aide-recruteurs';

const FICHES: FicheAide[] = [
  {
    id: 'f-rembourse',
    question: 'Puis-je être remboursé ?',
    reponse: 'Non : tout paiement est définitif, comme le prévoient les CGU acceptées à l\'inscription.',
    motsCles: ['remboursement', 'rembourser', 'annuler'],
  },
  {
    id: 'f-bronze',
    question: 'Combien coûte le palier Bronze ?',
    reponse: 'Le palier Bronze coûte {{prix:bronze}}.',
    motsCles: ['prix', 'tarif', 'bronze', 'niveau 1'],
  },
  {
    id: 'f-visible',
    question: 'Quand les recruteurs voient-ils mon profil ?',
    reponse: 'Votre profil anonyme est visible des recruteurs à partir du palier Or validé.',
    motsCles: ['visible', 'visibilite', 'recruteurs', 'profil'],
  },
];
const PRIX = { bronze: { palier_1: 4900, palier_2: 2900 } } as Record<string, { palier_1?: number; palier_2?: number }>;

function deps(reponses: unknown[] = [], fiches = FICHES) {
  const routeur = creerRouteurDeTest(reponses as never);
  const notees: string[] = [];
  const d: DependancesAide = {
    routeur: routeur.deps,
    lireFiches: async () => fiches,
    noterQuestion: async (_p, q) => { notees.push(q); },
    lirePrix: async (p) => PRIX[p] ?? {},
  };
  return { d, routeur, notees };
}

test('#13 : question proche d\'une fiche -> la fiche, sans IA ; prix lu dans la grille', async () => {
  const { d, routeur } = deps();
  const r = await repondreCandidat('Est-ce que je peux me faire rembourser ?', undefined, d);
  assert.equal(r.statut, 'repondu');
  assert.deepEqual(r.statut === 'repondu' && [r.fiches, r.parIA], [['f-rembourse'], false]);
  assert.deepEqual(routeur.taches, []);

  const prix = await repondreCandidat('Quel est le prix du Bronze ?', 'palier_2', d);
  assert.equal(prix.statut === 'repondu' && prix.reponse, 'Le palier Bronze coûte 2 900 F.');
  const sansPays = await repondreCandidat('Quel est le prix du Bronze ?', undefined, d);
  assert.equal(
    sansPays.statut === 'repondu' && sansPays.reponse,
    "Le palier Bronze coûte 4 900 F (Côte d'Ivoire, Sénégal) ou 2 900 F (Mali, Burkina Faso, Niger)."
  );
});

test('#13 : question ambiguë -> l\'IA reformule à partir des fiches seulement', async () => {
  const { d, routeur } = deps([{ reponse: 'Votre profil est visible à partir du palier Or, et un paiement est définitif.', sources: [1, 2], confiance: 0.9 }]);
  const r = await repondreCandidat('Profil visible recruteurs et remboursement si pas visible ?', undefined, d);
  assert.equal(r.statut, 'repondu');
  assert.equal(r.statut === 'repondu' && r.parIA, true);
  assert.deepEqual(routeur.taches, ['reponse-faq']);
  assert.equal(routeur.journal[0].agent, '#13');
  assert.deepEqual(routeur.consentementsLus, []);
});

test('#13/#14 : montant inventé, fiche inconnue, IA peu sûre ou en panne -> pas de réponse, question notée et masquée', async () => {
  const cas = [
    { reponse: 'Cela coûte 5 000 F.', sources: [1], confiance: 0.95 },
    { reponse: 'Oui.', sources: [9], confiance: 0.95 },
    { reponse: 'Oui.', sources: [1], confiance: 0.4 },
    new Error('panne'),
  ];
  for (const reponse of cas) {
    const { d, notees } = deps([reponse, reponse]);
    const r = await repondreRecruteur('Profil visible recruteurs remboursement ? Appelez le 70 12 34 56', undefined, d);
    assert.deepEqual(r, { statut: 'sans_reponse', reponse: MESSAGE_SANS_REPONSE });
    assert.equal(notees.length, 1);
    assert.doesNotMatch(notees[0], /70 12 34 56/);
  }
  const aucune = deps();
  assert.equal((await repondreCandidat('Comment cuisiner le riz ?', undefined, aucune.d)).statut, 'sans_reponse');
  assert.deepEqual(aucune.routeur.taches, [], 'aucune fiche proche : pas d\'appel IA');
});

test('aide : coordonnées masquées ; prix absent de la grille -> pas de montant inventé', async () => {
  assert.equal(masquerDonnees('mail a.b@x.com ou +226 70 00 00 00 ou https://x.y'), 'mail [masqué] ou [masqué] ou [masqué]');
  assert.equal(await remplacerPrix('Coût : {{prix:or}}.', 'palier_1', async () => ({})), 'Coût : le prix affiché au moment du paiement.');
});

test('aide (base) : seules les fiches validées et signées sont publiées ; questions ouvertes enregistrables', async () => {
  const db = await creerBaseDeTest();
  try {
    const fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
    await assert.rejects(
      () => db.query(`insert into faq_entrees (public, question, reponse, statut) values ('candidat', 'Question ?', 'Réponse.', 'valide')`),
      /chk_faq_validee/
    );
    await db.query(
      `insert into faq_entrees (public, question, reponse, statut, valide_par, valide_le) values ('tous', 'Question ?', 'Réponse.', 'valide', $1, now())`,
      [fondateur]
    );
    await db.query(`insert into faq_questions_ouvertes (public, question) values ('recruteur', 'Comment ?')`);
    await assert.rejects(() => db.query(`insert into faq_questions_ouvertes (public, question) values ('tous', 'x')`), /check/);
    const route = await db.query<{ modele_principal: string }>(`select modele_principal from routes_ia where tache = 'reponse-faq'`);
    assert.equal(route.rows[0]?.modele_principal, 'deepseek-flash');
  } finally {
    await db.close();
  }
});

test('aide : repondreQuestion refuse une question vide sans appel', async () => {
  const { d, notees, routeur } = deps();
  assert.equal((await repondreQuestion({ public: 'candidat', question: '   ' }, d)).statut, 'sans_reponse');
  assert.deepEqual([notees, routeur.taches], [[], []]);
});

test('visiteur sans compte : fiche directe seulement, jamais d\'appel IA', async () => {
  const proche = deps();
  const r = await repondreVisiteur('Est-ce que je peux me faire rembourser ?', proche.d);
  assert.equal(r.statut, 'repondu');
  const ambigu = deps([{ reponse: 'x', sources: [1], confiance: 0.9 }]);
  const s = await repondreVisiteur('Mon profil et le prix du bronze, comment ça marche ?', ambigu.d);
  assert.equal(s.statut, 'sans_reponse');
  assert.deepEqual(ambigu.routeur.taches, []);
});
