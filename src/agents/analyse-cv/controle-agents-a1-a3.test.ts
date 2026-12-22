import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerRouteurDeTest, routeDeTest } from '../transversal/agent-22-deepseek/routeur-de-test';
import { analyseCvComplete } from '../transversal/agent-22-deepseek';
import { creerBaseDeTest, insererCandidat } from '../../test-support/base-de-test';
import { clientRpcPglite } from '../../test-support/client-pglite';
import { remplacerClientSupabasePourTests } from '../transversal/agent-21-supabase/client';
import type { ExtracteurTexteCv } from '../certification/agent-1-identite/cv';
import { lireCvStructure } from './agent-8a-extraction';
import { analyserCv } from './agent-8-analyse-cv';

// Contrôle des agents du 20/12/2026 (PR #9) :
// A1 (suite) : les coordonnées du CV ne partent pas à l'extraction des compétences (#8a).
// A3 : une réponse « lisible » mais incomplète ou peu sûre n'efface jamais le profil : escalade
//      vers le modèle supérieur si la route le prévoit, sinon attente ; le dernier profil valide
//      reste. Profil, score, séniorité et déclarations s'écrivent ensemble ou pas du tout.

const COMPLET = {
  lisible: true,
  secteurs: ['Finance'],
  competences: ['Excel', 'Comptabilité'],
  langues: ['Français'],
  experiences: [{ poste: 'Comptable', entreprise: 'Demo Audit', debut: '2018-01', fin: '2022-12', enCours: false }],
  diplomes: [{ intitule: 'Master', etablissement: 'Institut Demo', annee: 2017 }],
  professionnalisme: 'bon', presentation: [], fautes: [],
};
const INCOMPLET = { lisible: true, confiance: 0.1 };
const extracteur = (texte: string): ExtracteurTexteCv => ({ extraire: async () => texte });

let db: PGlite;
const chemin = (id: string, n: number) => `${id}/cv/00000000-0000-4000-8000-${String(n).padStart(12, '0')}.pdf`;
let index = 9700;
before(async () => {
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
});
after(async () => { await db.close(); });

async function profil(id: string) {
  return (await db.query<{ secteurs: string[]; competences: string[]; score_profil: number }>(
    'select secteurs, competences, score_profil from profils_candidats where candidat_id = $1', [id])).rows[0];
}

test('A1 : #8a envoie le CV sans courriel, téléphone ni lien', async () => {
  const routeur = creerRouteurDeTest([COMPLET]);
  index += 1;
  const idA1 = await insererCandidat(db, index);
  await lireCvStructure(idA1, { type: 'cv', url: 'https://x.test/cv.pdf' }, {
    extracteur: extracteur('Candidat Test c@test.local +226 70 12 34 56 linkedin.com/in/test Comptable 2018-01 à 2022-12'),
    deps: routeur.deps,
  });
  const envoye = JSON.stringify(routeur.appels[0].messages);
  assert.ok(!envoye.includes('c@test.local'));
  assert.ok(!envoye.includes('70 12 34 56'));
  assert.ok(!envoye.includes('linkedin.com/in/test'));
  assert.ok(envoye.includes('2018-01'), 'les dates restent');
});

test('A3 : règle de suffisance de « analyse-cv »', () => {
  assert.equal(analyseCvComplete(COMPLET), true);
  assert.equal(analyseCvComplete({ ...COMPLET, competences: [] }), true, 'liste vide explicite : une réponse');
  assert.equal(analyseCvComplete(INCOMPLET), false);
  assert.equal(analyseCvComplete({ lisible: true }), false, 'listes absentes');
  assert.equal(analyseCvComplete({ ...COMPLET, confiance: 0.5 }), false, 'confiance trop basse');
  assert.equal(analyseCvComplete({ ...COMPLET, confiance: 'haute' }), false);
  assert.equal(analyseCvComplete({ ...COMPLET, confiance: 0.9 }), true);
  assert.equal(analyseCvComplete({ lisible: false }), true);
  assert.equal(analyseCvComplete({}), false);
});

test('A3 : réponse incomplète → profil Or inchangé (score, secteurs, compétences)', async () => {
  index += 1;
  const id = await insererCandidat(db, index);
  const doc = { type: 'cv', url: 'https://x.test/a.pdf', chemin: chemin(id, 1) };
  const ok = await analyserCv(id, doc, { extracteur: extracteur('CV A'), deps: creerRouteurDeTest([COMPLET]).deps });
  assert.equal(ok.statut, 'ok');
  const avant = await profil(id);
  assert.deepEqual(avant.competences, ['Excel', 'Comptabilité']);

  const docB = { type: 'cv', url: 'https://x.test/b.pdf', chemin: chemin(id, 2) };
  const r = await analyserCv(id, docB, { extracteur: extracteur('CV B'), deps: creerRouteurDeTest([INCOMPLET]).deps });
  assert.equal(r.statut, 'en_attente', 'rien de lisible ni de sûr : en attente');
  assert.deepEqual(await profil(id), avant, 'dernier profil valide gardé');
  const decl = (await db.query<{ chemin_cv: string }>('select chemin_cv from declarations_cv where candidat_id = $1', [id])).rows;
  assert.deepEqual(decl.map((d) => d.chemin_cv), [chemin(id, 1)], 'aucune déclaration pour le CV B');
});

test('A3 : réponse incomplète du premier modèle → seconde lecture par le modèle supérieur', async () => {
  index += 1;
  const id = await insererCandidat(db, index);
  const routeur = creerRouteurDeTest([INCOMPLET, COMPLET], {
    route: (t) => ({ ...routeDeTest(t), modele_escalade: 'modele-pro', escalade_lit_images: true }),
  });
  const r = await analyserCv(id, { type: 'cv', url: 'https://x.test/c.pdf', chemin: chemin(id, 3) },
    { extracteur: extracteur('CV C'), deps: routeur.deps });
  assert.equal(r.statut, 'ok');
  assert.deepEqual(routeur.appels.map((a) => a.model), ['modele-test', 'modele-pro']);
  assert.deepEqual((await profil(id)).competences, ['Excel', 'Comptabilité']);
});

test('A3 : profil, séniorité et déclarations écrits ensemble ; une écriture en échec ne change rien', async () => {
  index += 1;
  const id = await insererCandidat(db, index);
  await analyserCv(id, { type: 'cv', url: 'https://x.test/a.pdf', chemin: chemin(id, 1) },
    { extracteur: extracteur('CV A'), deps: creerRouteurDeTest([COMPLET]).deps });
  const avant = await profil(id);
  const seniorite = async () => (await db.query<{ niveau_seniorite: string | null }>(
    'select niveau_seniorite from candidats where id = $1', [id])).rows[0].niveau_seniorite;
  assert.equal(await seniorite(), 'confirme');
  // Déclarations refusées par la base (pas une liste) : le profil et la séniorité ne bougent pas.
  await assert.rejects(() => db.query(
    `select fn_enregistrer_analyse_cv($1, '{Informatique}', '{}', '{}', '{}', '{}', 10, 'junior', $2, '"pas une liste"'::jsonb, '[]'::jsonb)`,
    [id, chemin(id, 9)]));
  assert.deepEqual(await profil(id), avant);
  assert.equal(await seniorite(), 'confirme');
});

test('Relecture : confiance NaN refusée ; séniorité effacée si le nouveau CV n’a aucune expérience datée', async () => {
  assert.equal(analyseCvComplete({ ...COMPLET, confiance: Number.NaN }), false);
  index += 1;
  const id = await insererCandidat(db, index);
  await analyserCv(id, { type: 'cv', url: 'https://x.test/a.pdf', chemin: chemin(id, 1) },
    { extracteur: extracteur('CV A'), deps: creerRouteurDeTest([COMPLET]).deps });
  const sansDates = { ...COMPLET, experiences: [{ poste: 'Stagiaire', entreprise: 'X', debut: null, fin: null, enCours: false }] };
  await analyserCv(id, { type: 'cv', url: 'https://x.test/b.pdf', chemin: chemin(id, 2) },
    { extracteur: extracteur('CV B'), deps: creerRouteurDeTest([sansDates]).deps });
  const r = (await db.query<{ niveau_seniorite: string | null }>('select niveau_seniorite from candidats where id = $1', [id])).rows[0];
  assert.equal(r.niveau_seniorite, null, 'jamais la séniorité de l’ancien CV');
});

// Contrôle des agents du 20/12/2026, relecture : le nom inscrit et les lignes d'adresse ne
// partent pas à l'IA, et l'extraction des compétences fonctionne toujours (profil enregistré).
test('#8a : nom et adresse masqués avant l\'IA, compétences toujours extraites et enregistrées', async () => {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query("update candidats set nom = 'Konaté', prenoms = 'Awa Mariam' where id = $1", [id]);
  const cv = [
    'KONATÉ Awa Mariam',
    'Adresse : Cocody Riviera 2, villa 14',
    '01 BP 1234 Abidjan 01',
    'Compétences : Excel, Comptabilité, SAP',
    'Comptable chez Demo Audit de 2018-01 à 2022-12',
    'Master, Institut Demo, 2017',
  ].join('\n');
  const routeur = creerRouteurDeTest([COMPLET]);
  const r = await analyserCv(id, { type: 'cv', url: 'https://x.test/n.pdf', chemin: chemin(id, 40) },
    { extracteur: extracteur(cv), deps: routeur.deps });
  assert.equal(r.statut, 'ok');
  const envoye = JSON.stringify(routeur.appels[0].messages);
  for (const absent of ['KONAT', 'Konat', 'Awa', 'Mariam', 'Cocody', 'villa 14', '1234']) {
    assert.ok(!envoye.includes(absent), `${absent} ne doit pas partir`);
  }
  for (const present of ['Excel, Comptabilité, SAP', 'Demo Audit', '2018-01', 'Institut Demo', 'Abidjan 01']) {
    assert.ok(envoye.includes(present), `${present} doit partir`);
  }
  assert.deepEqual((await profil(id)).competences, ['Excel', 'Comptabilité']);
});

test('#8a : employeur au nom du candidat remis après l\'IA ; nom d\'épouse masqué aussi', async () => {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query("update candidats set nom = 'Traoré', prenoms = 'Aminata', civilite = 'mme', nom_complet = 'Aminata Traoré epse Diallo', nom_epoux = 'Diallo' where id = $1", [id]);
  const cv = 'Aminata DIALLO née TRAORÉ\nComptable aux Établissements Traoré, 2018-01 à 2022-12\nCompétences : Excel';
  const reponse = {
    ...COMPLET,
    experiences: [{ poste: 'Comptable', entreprise: 'Établissements [nom masqué 3]', debut: '2018-01', fin: '2022-12', enCours: false }],
  };
  const routeur = creerRouteurDeTest([reponse]);
  const r = await analyserCv(id, { type: 'cv', url: 'https://x.test/t.pdf', chemin: chemin(id, 41) },
    { extracteur: extracteur(cv), deps: routeur.deps });
  assert.equal(r.statut, 'ok');
  const envoye = JSON.stringify(routeur.appels[0].messages);
  for (const absent of ['Aminata', 'DIALLO', 'Diallo', 'TRAOR', 'Traor']) assert.ok(!envoye.includes(absent), `${absent} ne doit pas partir`);
  assert.ok(envoye.includes('[nom masqué 3]'), 'Traoré est le troisième mot masqué');
  const decl = (await db.query<{ experiences: { entreprise: string }[] }>(
    'select experiences from declarations_cv where candidat_id = $1', [id])).rows[0];
  // Le mot remis garde la graphie de sa première apparition (ici « TRAORÉ ») ; la comparaison ignore la casse.
  assert.equal(decl.experiences[0].entreprise.toLowerCase(), 'établissements traoré', 'employeur remis pour la comparaison avec l\'attestation');
});
