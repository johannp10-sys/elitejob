import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerRouteurDeTest } from '../transversal/agent-22-deepseek/routeur-de-test';
import { PieceRefuseeError } from '../transversal/agent-21-supabase';
import { creerBaseDeTest } from '../../test-support/base-de-test';
import type { ExtracteurTexteCv } from '../certification/agent-1-identite/cv';
import {
  calculerNiveauSeniorite,
  interpreterAnalyseCv,
  lireCvStructure,
  moisExperience,
  moisIso,
} from './agent-8a-extraction';
import { diagnostiquerCv, incoherencesDeDates } from './agent-8b-diagnostic';
import { analyserCv, diagnosticCvGratuit } from './agent-8-analyse-cv';
import type { ProfilNormalise } from '../matching/agent-9-scoring';
import type { NiveauSeniorite } from '../../shared/types';

const CANDIDAT = '11111111-1111-4111-8111-111111111111';
const MAINTENANT = new Date('2026-12-17T10:00:00Z');
const DOCUMENT = { type: 'cv', url: 'https://exemple.test/cv.pdf' };
// Aucune base dans ces tests : le nom du candidat à masquer est fourni (vide).
const sansNom = async (): Promise<(string | null)[]> => [];
const extracteur = (texte = 'Ingénieur génie civil, 10 ans de BTP'): ExtracteurTexteCv => ({
  extraire: async () => texte,
});

const REPONSE = {
  lisible: true,
  secteurs: ['BTP', 'btp', 'Mines'],
  competences: ['AutoCAD', 'Gestion de chantier', ''],
  langues: ['Français', 'Anglais'],
  experiences: [
    { poste: 'Conducteur de travaux', entreprise: 'Sogea', debut: '2015-01', fin: '2019-12', enCours: false },
    { poste: 'Chef de projet', entreprise: 'Colas', debut: '2020-01', fin: null, enCours: true },
  ],
  diplomes: [{ intitule: 'Ingénieur génie civil', etablissement: '2iE', annee: 2014 }],
  professionnalisme: 'bon',
  presentation: ['Ajoutez une section compétences.'],
  fautes: ['« chantié » : écrire « chantier ».'],
  nom: 'Ne doit pas sortir',
};

test('#8a : mois au format YYYY-MM, années tolérées, valeurs absurdes rejetées', () => {
  assert.deepEqual(moisIso('2019-03'), new Date(Date.UTC(2019, 2, 1)));
  assert.deepEqual(moisIso('2019'), new Date(Date.UTC(2019, 0, 1)));
  assert.deepEqual(moisIso('2019-03-15'), new Date(Date.UTC(2019, 2, 1)));
  assert.equal(moisIso('2019-13'), undefined);
  assert.equal(moisIso('mars 2019'), undefined);
  assert.equal(moisIso(null), undefined);
});

test('#8a : la réponse IA est nettoyée (doublons, vides) et aucune donnée d\'identité n\'est gardée', () => {
  const l = interpreterAnalyseCv(REPONSE);
  assert.equal(l.lisible, true);
  if (!l.lisible) return;
  assert.deepEqual(l.profil.secteurs, ['BTP', 'Mines']);
  assert.deepEqual(l.profil.competences, ['AutoCAD', 'Gestion de chantier']);
  assert.equal(l.profil.experiences[1].enCours, true);
  assert.equal(l.profil.experiences[1].fin, undefined);
  assert.equal(l.profil.diplomes[0].annee, 2014);
  assert.equal(l.qualite.professionnalisme, 'bon');
  assert.ok(!JSON.stringify(l).includes('Ne doit pas sortir'));
  assert.deepEqual(interpreterAnalyseCv({ lisible: false }), { lisible: false });
});

test('#8a : séniorité calculée sur les mois cumulés, chevauchements comptés une fois', () => {
  const exp = (debut: string, fin: string | null, enCours = false) => ({
    debut: moisIso(debut),
    fin: fin ? moisIso(fin) : undefined,
    enCours,
  });
  assert.equal(moisExperience([exp('2019-01', '2019-12')], MAINTENANT), 12);
  // Deux postes qui se chevauchent de 2020-01 à 2020-06 : 18 mois, pas 24.
  assert.equal(moisExperience([exp('2019-07', '2020-06'), exp('2020-01', '2020-12')], MAINTENANT), 18);
  assert.equal(calculerNiveauSeniorite([exp('2024-01', '2025-12')], MAINTENANT), 'junior');
  assert.equal(calculerNiveauSeniorite([exp('2020-01', '2024-12')], MAINTENANT), 'confirme');
  assert.equal(calculerNiveauSeniorite([exp('2015-01', null, true)], MAINTENANT), 'senior');
  // Dates incohérentes ou absentes : ignorées, jamais de séniorité inventée.
  assert.equal(calculerNiveauSeniorite([exp('2022-01', '2020-01')], MAINTENANT), undefined);
  assert.equal(calculerNiveauSeniorite([{ enCours: false }], MAINTENANT), undefined);
});

test('#8a : lecture par la tâche « analyse-cv » du routeur, texte seul, consentement vérifié', async () => {
  const routeur = creerRouteurDeTest([REPONSE]);
  const l = await lireCvStructure(CANDIDAT, DOCUMENT, { identite: sansNom, extracteur: extracteur(), deps: routeur.deps });
  assert.equal(l.lisible, true);
  assert.deepEqual(routeur.taches, ['analyse-cv']);
  assert.deepEqual(routeur.consentementsLus, [CANDIDAT]);
  assert.equal(routeur.journal[0].agent, '#8a');
});

test('#8a : CV d\'un autre candidat refusé, CV vide illisible sans appel IA', async () => {
  const routeur = creerRouteurDeTest([REPONSE]);
  const autre = { ...DOCUMENT, chemin: '22222222-2222-4222-8222-222222222222/cv/a.pdf' };
  await assert.rejects(() => lireCvStructure(CANDIDAT, autre, { identite: sansNom, extracteur: extracteur(), deps: routeur.deps }), PieceRefuseeError);
  const vide = await lireCvStructure(CANDIDAT, DOCUMENT, { identite: sansNom, extracteur: extracteur('   '), deps: routeur.deps });
  assert.deepEqual(vide, { lisible: false });
  assert.equal(routeur.appels.length, 0);
});

test('#8b : incohérences de dates des expériences et des diplômes', () => {
  const constats = incoherencesDeDates(
    {
      secteurs: [],
      competences: [],
      langues: [],
      experiences: [
        { poste: 'Comptable', debut: moisIso('2021-06'), fin: moisIso('2020-01'), enCours: false },
        { entreprise: 'Orange', debut: moisIso('2027-03'), enCours: false },
        { enCours: true },
      ],
      diplomes: [{ intitule: 'Master', annee: 2028 }, { etablissement: 'UJKZ' }],
    },
    MAINTENANT
  );
  assert.deepEqual(constats, [
    'Pour « Comptable », la date de fin est avant la date de début.',
    "Pour l'expérience chez Orange, la date de début est dans le futur.",
    "Pour l'expérience chez Orange, la date de fin manque (indiquez « en cours » si c'est votre poste actuel).",
    "Pour l'expérience n° 3, la date de début manque.",
    'Pour le diplôme « Master », l\'année d\'obtention est dans le futur.',
    "Pour le diplôme obtenu à UJKZ, l'année d'obtention manque.",
  ]);
});

test('#8b : un CV propre n\'a aucun point à revoir', () => {
  const l = interpreterAnalyseCv({ ...REPONSE, presentation: [], fautes: [] });
  if (!l.lisible) throw new Error('lisible attendu');
  const d = diagnostiquerCv(l.profil, l.qualite, MAINTENANT);
  assert.equal(d.pointsARevoir, 0);
  assert.deepEqual(d.incoherencesDates, []);
});

test('#8 : analyse complète, profil et séniorité enregistrés, préférences du candidat gardées', async () => {
  const routeur = creerRouteurDeTest([REPONSE]);
  const enregistres: ProfilNormalise[] = [];
  const seniorites: NiveauSeniorite[] = [];
  const issue = await analyserCv(CANDIDAT, DOCUMENT, {
    identite: sansNom, extracteur: extracteur(),
    deps: routeur.deps,
    maintenant: MAINTENANT,
    lirePreferences: async () => ({ typesContrat: ['CDI'], localisations: ['Abidjan'], paysCibles: ['CI'] }),
    enregistrerProfil: async (_id, profil) => {
      enregistres.push(profil);
      return 88;
    },
    enregistrerSeniorite: async (_id, n) => {
      seniorites.push(n);
    },
  });
  assert.equal(issue.statut, 'ok');
  if (issue.statut !== 'ok') return;
  assert.equal(issue.niveauSeniorite, 'senior');
  assert.equal(issue.scoreProfil, 88);
  assert.deepEqual(seniorites, ['senior']);
  assert.deepEqual(enregistres[0].typesContrat, ['CDI']);
  assert.deepEqual(enregistres[0].paysCibles, ['CI']);
  assert.deepEqual(enregistres[0].competences, ['AutoCAD', 'Gestion de chantier']);
  assert.equal(issue.diagnostic.pointsARevoir, 2);
});

test('#8 : sans clause IA acceptée ou en panne, rien n\'est enregistré et l\'analyse reste en attente', async () => {
  let ecritures = 0;
  const ecrire = {
    lirePreferences: async () => null,
    enregistrerProfil: async () => {
      ecritures++;
      return 0;
    },
    enregistrerSeniorite: async () => {
      ecritures++;
    },
  };
  const sansClause = creerRouteurDeTest([REPONSE], { autorise: false });
  assert.deepEqual(
    await analyserCv(CANDIDAT, DOCUMENT, { identite: sansNom, extracteur: extracteur(), deps: sansClause.deps, ...ecrire }),
    { statut: 'en_attente' }
  );
  assert.equal(sansClause.appels.length, 0);

  const panne = creerRouteurDeTest([new Error('panne'), new Error('panne')]);
  assert.deepEqual(
    await analyserCv(CANDIDAT, DOCUMENT, { identite: sansNom, extracteur: extracteur(), deps: panne.deps, ...ecrire }),
    { statut: 'en_attente' }
  );

  const illisible = creerRouteurDeTest([{ lisible: false }]);
  assert.deepEqual(
    await analyserCv(CANDIDAT, DOCUMENT, { identite: sansNom, extracteur: extracteur(), deps: illisible.deps, ...ecrire }),
    { statut: 'illisible' }
  );
  assert.equal(ecritures, 0);
});

test('#8b : diagnostic gratuit sans rien enregistrer', async () => {
  const routeur = creerRouteurDeTest([REPONSE]);
  const issue = await diagnosticCvGratuit(CANDIDAT, DOCUMENT, { identite: sansNom, extracteur: extracteur(), deps: routeur.deps, maintenant: MAINTENANT });
  assert.equal(issue.statut, 'ok');
  if (issue.statut === 'ok') {
    assert.deepEqual(issue.diagnostic.fautes, ['« chantié » : écrire « chantier ».']);
    assert.equal(issue.niveauSeniorite, undefined);
  }
});

test('migration : routes « analyse-cv » et « filtre-commentaire » en texte seul, Flash puis Pro', async () => {
  const db = await creerBaseDeTest();
  try {
    const r = await db.query<{ difficulte: string; avec_image: boolean; modele_principal: string; modele_escalade: string }>(
      `select difficulte, avec_image, modele_principal, modele_escalade from routes_ia
        where tache in ('analyse-cv', 'filtre-commentaire') order by tache`
    );
    assert.equal(r.rows.length, 2);
    for (const ligne of r.rows) {
      assert.deepEqual(ligne, {
        difficulte: 'moyen',
        avec_image: false,
        modele_principal: 'deepseek-flash',
        modele_escalade: 'deepseek-v4-pro',
      });
    }
    const images = await db.query<{ tache: string; avec_image: boolean; modele_escalade: string | null }>(
      `select tache, avec_image, modele_escalade from routes_ia where tache in ('analyse-rccm', 'analyse-ifu') order by tache`
    );
    assert.deepEqual(images.rows, [
      { tache: 'analyse-ifu', avec_image: true, modele_escalade: null },
      { tache: 'analyse-rccm', avec_image: true, modele_escalade: null },
    ]);
  } finally {
    await db.close();
  }
});

test('#8 (C2, DT-046) : CV rangé dans l\'espace privé = études et expériences déclarées enregistrées pour cette version', async () => {
  const routeur = creerRouteurDeTest([REPONSE]);
  const declarations: unknown[][] = [];
  const issue = await analyserCv(CANDIDAT, { ...DOCUMENT, chemin: `${CANDIDAT}/cv/33333333-3333-4333-8333-333333333333.pdf` }, {
    identite: sansNom, extracteur: extracteur(),
    deps: routeur.deps,
    maintenant: MAINTENANT,
    lirePreferences: async () => null,
    enregistrerProfil: async () => 50,
    enregistrerSeniorite: async () => {},
    enregistrerDeclarations: async (...args) => {
      declarations.push(args);
    },
  });
  assert.equal(issue.statut, 'ok');
  assert.equal(declarations.length, 1);
  const [candidat, chemin, diplomes, experiences] = declarations[0] as [string, string, { etablissement?: string }[], { debut?: string }[]];
  assert.equal(candidat, CANDIDAT);
  assert.equal(chemin, `${CANDIDAT}/cv/33333333-3333-4333-8333-333333333333.pdf`);
  assert.ok(diplomes.length > 0);
  assert.ok(experiences.every((e) => e.debut === undefined || /^\d{4}-\d{2}$/.test(e.debut)));
});
