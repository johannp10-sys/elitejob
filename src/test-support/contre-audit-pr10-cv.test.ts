import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';
import { clientRpcPglite } from './client-pglite';
import { remplacerClientSupabasePourTests } from '../agents/transversal/agent-21-supabase/client';
import { traiterUploadDocuments, type DependancesOrchestrateur } from '../agents/certification/agent-23-orchestrateur';
import { analyserCv } from '../agents/analyse-cv/agent-8-analyse-cv';
import { creerRouteurDeTest } from '../agents/transversal/agent-22-deepseek/routeur-de-test';
import type { DocumentSoumis } from '../agents/certification/types';
import { comparerExperience } from '../agents/certification/declarations';
import { lireDernieresDeclarationsCv } from '../agents/transversal/agent-21-supabase';

// Contre-audit de la PR n° 10, priorité haute : le résultat d'un CV précédent ne doit jamais
// remplacer le profil du CV courant. Tests de sortie demandés : A retardé, B terminé, A débloqué
// (données de B intactes, pièces comparées à B) ; deux dépôts sur le même chemin ; échec de B.
// Ce fichier n'utilise que des fonctions qui existaient déjà sur f9b0f1c, pour montrer l'échec
// avant correction.

let db: PGlite;
let index = 9900;

before(async () => {
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
});
after(async () => { await db.close(); });

async function candidat(): Promise<string> {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [id]);
  return id;
}

// Emplacements au format de l'espace privé (un identifiant par fichier) : A, B et X.
const FICHIERS: Record<string, string> = {
  A: '00000000-0000-4000-8000-00000000000a', B: '00000000-0000-4000-8000-00000000000b', X: '00000000-0000-4000-8000-00000000000c',
};
const chemin = (id: string, nom: string) => `${id}/cv/${FICHIERS[nom]}.pdf`;
const nomDuChemin = (c: string | undefined) => Object.keys(FICHIERS).find((n) => c?.endsWith(`${FICHIERS[n]}.pdf`)) ?? '';
const cv = (id: string, nom: string): DocumentSoumis => ({
  type: 'cv', url: `https://signed.test/${chemin(id, nom)}`, chemin: chemin(id, nom),
});
const attestation = (id: string): DocumentSoumis => ({
  type: 'attestation_travail', url: `https://signed.test/${id}/attestation_travail/1.jpeg`, chemin: `${id}/attestation_travail/1.jpeg`,
});

// Employeurs sans aucun mot commun d'un CV à l'autre (la comparaison ignore les mots d'une lettre).
const EMPLOYEURS: Record<string, string> = { A: 'Sahel Audit', B: 'Niger Conseil', X: 'Atlas Batiment', X2: 'Delta Transport' };

/** Réponse IA « analyse-cv » propre à chaque CV : secteur et employeur différents. */
function reponseCv(nom: string) {
  return {
    lisible: true,
    secteurs: [`Secteur ${nom}`],
    competences: [`Compétence ${nom}`],
    langues: ['Français'],
    experiences: [{ poste: 'Comptable', entreprise: EMPLOYEURS[nom], debut: '2018-01', fin: '2022-12', enCours: false }],
    diplomes: [{ intitule: 'Master', etablissement: 'Institut Demo', annee: 2017 }],
    professionnalisme: 'bon', presentation: [], fautes: [],
  };
}

/** Analyse réelle par #8 (écriture SQL réelle) ; un CV peut être retenu jusqu'à `liberer()`, ou échouer. */
function analyseurs(options: { retenir?: string; echec?: string } = {}) {
  let liberer: () => void = () => {};
  const barriere = new Promise<void>((r) => { liberer = r; });
  const analyseCv: DependancesOrchestrateur['analyseCv'] = async (c, d, o) => {
    const nom = nomDuChemin(d.chemin);
    if (nom === options.echec) return { statut: 'en_attente' };
    return analyserCv(c, d, {
      extracteur: { extraire: async () => { if (nom === options.retenir) await barriere; return `CV ${nom}`; } },
      deps: creerRouteurDeTest([reponseCv(nom)]).deps,
      identite: async () => [],
      versionCv: o?.versionCv,
    } as Parameters<typeof analyserCv>[2]);
  };
  return { analyseCv, liberer: () => liberer() };
}

function deps(analyseCv: DependancesOrchestrateur['analyseCv'], employeur = 'Niger Conseil'): DependancesOrchestrateur {
  return {
    analyseCv,
    presenceEmployeur: null,
    lecteurCv: () => ({ lire: async () => { throw new Error('niveau 1 déjà validé : pas de relecture'); } }),
    verificateurAttestation: () => ({
      verifier: async () => ({
        valide: true,
        donnees: { nomEntreprise: employeur, dateDebut: new Date('2018-01-01T00:00:00Z'), dateFin: new Date('2022-12-31T00:00:00Z') },
      }),
    }),
  };
}

async function secteurs(id: string): Promise<string[] | undefined> {
  return (await db.query<{ secteurs: string[] }>('select secteurs from profils_candidats where candidat_id = $1', [id])).rows[0]?.secteurs;
}
async function cheminsDeclares(id: string): Promise<string[]> {
  return (await db.query<{ chemin_cv: string }>('select chemin_cv from declarations_cv where candidat_id = $1 order by chemin_cv', [id]))
    .rows.map((r) => r.chemin_cv);
}
async function courant(id: string): Promise<string | undefined> {
  return (await db.query<{ v: { cheminCv: string } | null }>('select fn_cv_certification_courant($1) as v', [id])).rows[0].v?.cheminCv;
}
async function niveau3(id: string): Promise<string | undefined> {
  return (await db.query<{ statut: string }>('select statut from certifications_niveaux where candidat_id = $1 and niveau = 3', [id])).rows[0]?.statut;
}

test('CV dépassé : A retardé, B terminé, A débloqué → profil et déclarations de B intacts, pièces comparées à B', async () => {
  const id = await candidat();
  const a = analyseurs({ retenir: 'A' });
  const envoiA = traiterUploadDocuments({ candidatId: id, documentCv: cv(id, 'A') }, deps(a.analyseCv));
  await new Promise((r) => setTimeout(r, 20)); // A est déposé et attend sa lecture
  const rB = await traiterUploadDocuments({ candidatId: id, documentCv: cv(id, 'B') }, deps(a.analyseCv));
  assert.deepEqual(rB.cv, { statut: 'analyse' });
  a.liberer();
  const rA = await envoiA;

  assert.equal(await courant(id), chemin(id, 'B'));
  assert.deepEqual(await secteurs(id), ['Secteur B'], 'le résultat tardif de A ne remplace pas B');
  assert.deepEqual(await cheminsDeclares(id), [chemin(id, 'B')], 'aucune déclaration écrite pour A');
  assert.equal(rA.cv, undefined, 'A n’est plus le CV courant : aucun état rendu pour lui');
  const statutB = (await db.query<{ statut: string }>(
    'select statut from cv_certification where candidat_id = $1 and chemin_cv = $2', [id, chemin(id, 'B')])).rows[0].statut;
  assert.equal(statutB, 'analyse');

  // Les pièces se comparent à B : l'employeur de A n'apparaît pas sur B, celui de B oui.
  const decl = await lireDernieresDeclarationsCv(id);
  assert.equal(decl?.cheminCv, chemin(id, 'B'));
  const periode = { dateDebut: new Date('2018-01-01T00:00:00Z'), dateFin: new Date('2022-12-31T00:00:00Z') };
  const avecA = comparerExperience({ ...periode, nomEntreprise: 'Sahel Audit' }, { cvLu: true, experiences: decl?.experiences ?? [] });
  assert.equal(avecA.statut, 'suspendu', 'une attestation de l’employeur de A ne passe pas contre B');
  const r3 = await traiterUploadDocuments({ candidatId: id, documentAttestationTravail: attestation(id) }, deps(a.analyseCv, 'Niger Conseil'));
  assert.equal(r3.resultats.find((x) => x.niveau === 3)?.statut, 'valide');
  assert.equal(await niveau3(id), 'valide');
});

test('CV dépassé : deux dépôts sur le même chemin, le premier résultat arrivé en retard est refusé', async () => {
  const id = await candidat();
  const premier = analyseurs({ retenir: 'X' });
  const envoi1 = traiterUploadDocuments({ candidatId: id, documentCv: cv(id, 'X') }, deps(premier.analyseCv));
  await new Promise((r) => setTimeout(r, 20));
  // Second dépôt du même fichier, analysé normalement mais avec une autre réponse IA.
  const second: DependancesOrchestrateur['analyseCv'] = (c, d, o) => analyserCv(c, d, {
    extracteur: { extraire: async () => 'CV X bis' },
    deps: creerRouteurDeTest([reponseCv('X2')]).deps,
    identite: async () => [],
    versionCv: o?.versionCv,
  } as Parameters<typeof analyserCv>[2]);
  await traiterUploadDocuments({ candidatId: id, documentCv: cv(id, 'X') }, deps(second));
  premier.liberer();
  const r1 = await envoi1;
  assert.deepEqual(await secteurs(id), ['Secteur X2'], 'le second dépôt du même chemin garde son résultat');
  const decl = await lireDernieresDeclarationsCv(id);
  assert.equal(decl?.experiences[0]?.entreprise, 'Delta Transport', 'déclarations du second dépôt');
  assert.equal(r1.cv, undefined, 'le premier dépôt, dépassé, ne rend aucun état');
  const statut = (await db.query<{ statut: string; version: number }>(
    'select statut, version from cv_certification where candidat_id = $1', [id])).rows;
  assert.deepEqual(statut, [{ statut: 'analyse', version: 2 }]);
});

test('CV dépassé : un niveau 1 jugé avec un CV devenu ancien n’est pas écrit', async () => {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(`update candidats set telephone_verifie = true where id = $1`, [id]);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut, motif_blocage)
                  values ($1, 1, 'en_attente', 'CV illisible : renvoyez-le')`, [id]);
  const suffixe = String(index).padStart(6, '0');
  const lecteurCv = () => ({ lire: async () => ({
    lisible: true as const, nomComplet: 'Candidat Test', email: `candidat${suffixe}@test.local`, telephones: [`+225${suffixe}`], fautes: [],
  }) });
  const base = { ...deps(async () => ({ statut: 'en_attente' as const })), lecteurCv };
  const plusRecent = await traiterUploadDocuments({ candidatId: id, documentCv: cv(id, 'A') }, {
    ...base,
    cvCertification: {
      deposer: async () => 1,
      statut: async () => false,
      lireCourant: async () => null,
      versionCourante: async () => 2, // un CV plus récent a été déposé pendant la lecture
    },
  });
  assert.equal(plusRecent.resultats.find((r) => r.niveau === 1), undefined);
  const n1 = (await db.query<{ statut: string }>('select statut from certifications_niveaux where candidat_id = $1 and niveau = 1', [id])).rows[0].statut;
  assert.equal(n1, 'en_attente', 'niveau 1 inchangé');

  // Témoin : même envoi, CV toujours courant → le niveau 1 est validé.
  const courant = await traiterUploadDocuments({ candidatId: id, documentCv: cv(id, 'A') }, base);
  assert.equal(courant.resultats.find((r) => r.niveau === 1)?.statut, 'valide');
});

test('CV dépassé : échec de l’analyse de B, puis A débloqué → rien de A n’est écrit, pièces en attente du CV B', async () => {
  const id = await candidat();
  await db.query(`insert into profils_candidats (candidat_id, secteurs, competences, score_profil) values ($1, '{Ancien}', '{}', 40)`, [id]);
  const a = analyseurs({ retenir: 'A', echec: 'B' });
  const envoiA = traiterUploadDocuments({ candidatId: id, documentCv: cv(id, 'A') }, deps(a.analyseCv));
  await new Promise((r) => setTimeout(r, 20));
  const rB = await traiterUploadDocuments({ candidatId: id, documentCv: cv(id, 'B') }, deps(a.analyseCv));
  assert.deepEqual(rB.cv, { statut: 'en_attente_analyse' });
  a.liberer();
  await envoiA;

  assert.equal(await courant(id), chemin(id, 'B'));
  assert.deepEqual(await secteurs(id), ['Ancien'], 'ni A ni B n’ont écrit le profil');
  assert.deepEqual(await cheminsDeclares(id), []);
  const r3 = await traiterUploadDocuments({ candidatId: id, documentAttestationTravail: attestation(id) }, deps(a.analyseCv, 'Sahel Audit'));
  assert.equal(r3.resultats.find((x) => x.niveau === 3)?.statut, 'en_attente', 'jamais comparée au CV A');
});

test('CV dépassé (SQL) : reproduction du rapport, ancienne fonction et statut refusés pour un CV qui n’est plus le courant', async () => {
  const id = await candidat();
  const q = (sql: string, p: unknown[]) => db.query(sql, p);
  // Deux transactions successives : A puis B.
  await q('select fn_enregistrer_cv_certification($1, $2)', [id, chemin(id, 'A')]);
  await q('select fn_enregistrer_cv_certification($1, $2)', [id, chemin(id, 'B')]);
  const analyse = (chemin: string, secteur: string) => q(
    `select fn_enregistrer_analyse_cv($1, array[$3]::text[], '{}', '{}', '{}', '{}', 60, null, $2, '[]'::jsonb, '[]'::jsonb)`,
    [id, chemin, secteur]);
  await analyse(chemin(id, 'B'), 'B');
  await analyse(chemin(id, 'A'), 'A');
  assert.equal(await courant(id), chemin(id, 'B'));
  assert.deepEqual(await secteurs(id), ['B'], 'résultat de A arrivé après celui de B : refusé');

  await q(`select fn_statut_cv_certification($1, $2, 'illisible')`, [id, chemin(id, 'A')]);
  const statutA = (await db.query<{ statut: string }>(
    'select statut from cv_certification where candidat_id = $1 and chemin_cv = $2', [id, chemin(id, 'A')])).rows[0].statut;
  assert.equal(statutA, 'recu', 'statut d’un ancien CV non modifié');
});
