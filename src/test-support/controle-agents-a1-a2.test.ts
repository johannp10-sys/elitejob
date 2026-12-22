import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';
import { clientRpcPglite } from './client-pglite';
import { remplacerClientSupabasePourTests } from '../agents/transversal/agent-21-supabase/client';
import { enregistrerDeclarationsCv } from '../agents/transversal/agent-21-supabase';
import {
  traiterUploadDocuments,
  type DependancesOrchestrateur,
} from '../agents/certification/agent-23-orchestrateur';
import {
  chiffreControle,
  type DossierPieceIdentite,
  type LectureVisuelle,
} from '../agents/certification/agent-1a-capture-identite';
import type { LectureCv } from '../agents/certification/agent-1-identite/cv';
import type { DocumentSoumis } from '../agents/certification/types';
import type { IssueAnalyseCv } from '../agents/analyse-cv/agent-8-analyse-cv';

// Contrôle des agents du 20/12/2026 (PR #9) :
// A1 : dans un dossier de certification, aucune lecture IA du CV (niveau 1 ou Agent #8) tant que
//      la pièce d'identité n'est pas conforme ; une pièce conforme débloque la lecture, même
//      quand le CV a été envoyé avant elle.
// A2 : les niveaux 2 et 3 ne se comparent qu'aux déclarations du CV courant ; un nouveau CV
//      illisible laisse les pièces en attente (jamais validées contre l'ancien CV), puis elles
//      sont relues quand ce CV devient lisible.
// A6 (partie orchestrateur) : l'état du CV est rendu à chaque envoi qui en contient un.

let db: PGlite;
let index = 9600;

function mrz(): string[] {
  const num = 'B1234567<';
  const dob = '900412';
  const exp = '400101';
  const l1 = 'P<BFAOUEDRAOGO<<SAFIATOU'.padEnd(44, '<');
  const partiel = num + chiffreControle(num) + 'BFA' + dob + chiffreControle(dob) + 'F' + exp + chiffreControle(exp) + '<'.repeat(14) + '<';
  const composite = chiffreControle(partiel.slice(0, 10) + partiel.slice(13, 20) + partiel.slice(21, 43));
  return [l1, partiel + composite];
}

const PASSEPORT: DossierPieceIdentite = {
  typePiece: 'passeport',
  recto: {
    url: 'https://signed.test/p.jpg', largeur: 1920, hauteur: 1080, format: 'jpeg', octets: 300_000,
    empreinte: 'a', sourceCapture: 'camera_guidee',
  },
};
const LECTURE: LectureVisuelle = {
  lisible: true, confiance: 0.95, lignesMrz: mrz(), nom: 'OUEDRAOGO', prenoms: 'Safiatou',
  dateNaissance: new Date('1990-04-12T00:00:00Z'), lieuNaissance: 'Ouagadougou', sexe: 'F', suspicionFalsification: false,
};

before(async () => {
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
});
after(async () => { await db.close(); });

async function candidat(telephoneVerifie: boolean): Promise<{ id: string; cv: (v: string) => DocumentSoumis; piece: (t: string) => DocumentSoumis }> {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(
    `update candidats set nom = 'Ouedraogo', prenoms = 'Safiatou', date_naissance = date '1990-04-12',
            lieu_naissance = 'Ouagadougou', nationalite = 'BF', civilite = 'mlle',
            pays_residence_declare = 'CI', telephone_verifie = $2 where id = $1`,
    [id, telephoneVerifie]
  );
  return {
    id,
    cv: (v) => ({ type: 'cv', url: `https://signed.test/${id}/cv/${v}.pdf`, chemin: `${id}/cv/${v}.pdf` }),
    piece: (t) => ({ type: t, url: `https://signed.test/${id}/${t}/1.jpeg`, chemin: `${id}/${t}/1.jpeg` }),
  };
}

/** Lecteurs simulés qui comptent les lectures IA du CV (niveau 1 et Agent #8). */
function dependances(id: string, options: {
  piece?: Partial<LectureVisuelle>;
  analyse?: (document: DocumentSoumis) => Promise<IssueAnalyseCv>;
} = {}) {
  const compte = { lecturesCvNiveau1: 0, analysesCv: 0, relus: [] as string[] };
  const suffixe = String(index).padStart(6, '0');
  const cvOk: LectureCv = { lisible: true, nomComplet: 'Safiatou Ouedraogo', email: `candidat${suffixe}@test.local`, telephones: [`+225${suffixe}`], fautes: [] };
  const deps: DependancesOrchestrateur = {
    presenceEmployeur: null, // #5 a ses propres tests (declenchements-agents) : aucune recherche web réelle ici
    lecteurPieceIdentite: () => ({ lire: async () => ({ ...LECTURE, ...options.piece }) }),
    lecteurCv: () => ({ lire: async () => { compte.lecturesCvNiveau1++; return cvOk; } }),
    analyseCv: async (_c, document) => {
      compte.analysesCv++;
      return options.analyse ? options.analyse(document) : { statut: 'en_attente' };
    },
    relirePiece: async (chemin, type) => {
      compte.relus.push(`${type}:${chemin}`);
      return { type, url: `https://signed.test/${chemin}`, chemin };
    },
    verificateurDiplome: () => ({
      verifier: async () => ({ valide: true, donnees: { dateDiplome: new Date('2017-06-01T00:00:00Z'), nomEtablissement: 'Institut Demo' } }),
    }),
    verificateurAttestation: () => ({
      verifier: async () => ({
        valide: true,
        donnees: { dateDebut: new Date('2018-01-01T00:00:00Z'), dateFin: new Date('2022-12-31T00:00:00Z'), nomEntreprise: 'Demo Audit' },
      }),
    }),
  };
  void id;
  return { deps, compte };
}

/** Lecture réussie par #8 : les déclarations du CV lu sont enregistrées pour ce chemin. */
function lectureReussie(id: string) {
  return async (document: DocumentSoumis): Promise<IssueAnalyseCv> => {
    await enregistrerDeclarationsCv(id, document.chemin as string,
      [{ intitule: 'Master', etablissement: 'Institut Demo', annee: 2017 }],
      [{ poste: 'Comptable', entreprise: 'Demo Audit', debut: '2018-01', fin: '2022-12', enCours: false }]);
    return { statut: 'ok', diagnostic: { score: 80 } as never };
  };
}

async function niveau(id: string, n: number): Promise<string | undefined> {
  return (await db.query<{ statut: string }>('select statut from certifications_niveaux where candidat_id = $1 and niveau = $2', [id, n])).rows[0]?.statut;
}

test('A1 : téléphone non vérifié, pièce + CV → aucune lecture IA du CV, CV en attente de la pièce', async () => {
  const c = await candidat(false);
  const { deps, compte } = dependances(c.id);
  const r = await traiterUploadDocuments({ candidatId: c.id, dossierPieceIdentite: PASSEPORT, documentCv: c.cv('A') }, deps);
  assert.equal(r.resultats[0].statut, 'en_attente');
  assert.equal(compte.lecturesCvNiveau1, 0, 'le niveau 1 ne lit pas le CV');
  assert.equal(compte.analysesCv, 0, "l'Agent #8 ne lit pas le CV");
  assert.deepEqual(r.cv, { statut: 'en_attente_piece' });
});

test('A1 : pièce illisible (téléphone vérifié) → aucune lecture IA du CV ; pièce conforme envoyée seule → le CV reçu plus tôt est lu', async () => {
  const c = await candidat(true);
  const illisible = dependances(c.id, { piece: { confiance: 0.3 } });
  const r1 = await traiterUploadDocuments({ candidatId: c.id, dossierPieceIdentite: PASSEPORT, documentCv: c.cv('A') }, illisible.deps);
  assert.equal(r1.resultats[0].statut, 'en_attente');
  assert.equal(r1.resultats[0].recaptureDemandee, true);
  assert.equal(illisible.compte.lecturesCvNiveau1 + illisible.compte.analysesCv, 0, 'aucune lecture IA du CV');
  assert.deepEqual(r1.cv, { statut: 'en_attente_piece' });

  // CV seul, pièce toujours pas conforme : toujours aucune lecture.
  const cvSeul = dependances(c.id);
  const r2 = await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('A') }, cvSeul.deps);
  assert.equal(cvSeul.compte.analysesCv, 0);
  assert.deepEqual(r2.cv, { statut: 'en_attente_piece' });

  // Pièce conforme envoyée seule : le CV courant est repris, confirmé par le niveau 1 puis lu par #8.
  const conforme = dependances(c.id, { analyse: lectureReussie(c.id) });
  const r3 = await traiterUploadDocuments({ candidatId: c.id, dossierPieceIdentite: PASSEPORT }, conforme.deps);
  assert.deepEqual(conforme.compte.relus, [`cv:${c.id}/cv/A.pdf`]);
  assert.equal(r3.resultats[0].statut, 'valide');
  assert.equal(conforme.compte.lecturesCvNiveau1, 1);
  assert.equal(conforme.compte.analysesCv, 1);
  assert.deepEqual(r3.cv, { statut: 'analyse' });
  assert.equal(await niveau(c.id, 1), 'valide');
});

test('A1 : niveau 1 déjà validé → un nouveau CV seul est lu par #8', async () => {
  const c = await candidat(true);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [c.id]);
  const { deps, compte } = dependances(c.id, { analyse: lectureReussie(c.id) });
  const r = await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('A') }, deps);
  assert.equal(compte.analysesCv, 1);
  assert.deepEqual(r.cv, { statut: 'analyse' });
});

test('A2 : nouveau CV illisible avec les pièces de l’ancien → niveaux 2 et 3 en attente, relus quand le nouveau CV est lisible', async () => {
  const c = await candidat(true);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [c.id]);
  // CV A lu : déclarations A.
  const lu = dependances(c.id, { analyse: lectureReussie(c.id) });
  await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('A') }, lu.deps);

  // CV B illisible, envoyé avec le diplôme et l'attestation qui correspondent à A.
  const illisible = dependances(c.id, { analyse: async () => ({ statut: 'illisible' }) });
  const r = await traiterUploadDocuments({
    candidatId: c.id, documentCv: c.cv('B'), documentDiplome: c.piece('diplome'), documentAttestationTravail: c.piece('attestation_travail'),
  }, illisible.deps);
  assert.deepEqual(r.cv, { statut: 'illisible' });
  const n2 = r.resultats.find((x) => x.niveau === 2);
  const n3 = r.resultats.find((x) => x.niveau === 3);
  assert.equal(n2?.statut, 'en_attente', 'jamais validé contre le CV A');
  assert.equal(n3?.statut, 'en_attente');
  assert.equal(await niveau(c.id, 2), 'en_attente');
  assert.equal(await niveau(c.id, 3), 'en_attente');

  // CV B renvoyé lisible : les pièces en attente sont relues et comparées à B.
  const reprise = dependances(c.id, { analyse: lectureReussie(c.id) });
  const r2 = await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('B') }, reprise.deps);
  assert.deepEqual(r2.cv, { statut: 'analyse' });
  assert.deepEqual(reprise.compte.relus.sort(), [`attestation_travail:${c.id}/attestation_travail/1.jpeg`, `diplome:${c.id}/diplome/1.jpeg`]);
  assert.equal(await niveau(c.id, 2), 'valide');
  assert.equal(await niveau(c.id, 3), 'valide');
});

test('A2 : pièce déposée seule pour le CV courant déjà lu → comparée à ce CV (inchangé)', async () => {
  const c = await candidat(true);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [c.id]);
  const lu = dependances(c.id, { analyse: lectureReussie(c.id) });
  await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('A') }, lu.deps);
  const r = await traiterUploadDocuments({ candidatId: c.id, documentDiplome: c.piece('diplome') }, dependances(c.id).deps);
  assert.equal(r.resultats.find((x) => x.niveau === 2)?.statut, 'valide');
  assert.equal(r.cv, undefined, 'aucun CV dans cet envoi');
});

test('A6 : CV seul, niveau 1 validé → « analysé » si la lecture réussit, « en attente de l’analyse » si l’IA manque', async () => {
  const c = await candidat(true);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [c.id]);
  const sansIa = await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('A') }, dependances(c.id).deps);
  assert.deepEqual(sansIa.cv, { statut: 'en_attente_analyse' });
  const courant = (await db.query<{ statut: string }>('select statut from cv_certification where candidat_id = $1', [c.id])).rows[0];
  assert.equal(courant.statut, 'en_attente_analyse', 'état gardé en base');
  const lu = await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('A') }, dependances(c.id, { analyse: lectureReussie(c.id) }).deps);
  assert.deepEqual(lu.cv, { statut: 'analyse' });
});

test('Relecture : CV illisible avec une pièce conforme, puis nouveau CV seul → confirmé par le niveau 1 et analysé', async () => {
  const c = await candidat(true);
  // Pièce conforme + CV illisible pour le niveau 1.
  const illisible = dependances(c.id, { analyse: async () => ({ statut: 'illisible' }) });
  illisible.deps.lecteurCv = () => ({ lire: async () => ({ lisible: false }) as LectureCv });
  const r1 = await traiterUploadDocuments({ candidatId: c.id, dossierPieceIdentite: PASSEPORT, documentCv: c.cv('A') }, illisible.deps);
  assert.equal(r1.resultats[0].cvIllisible, true);
  assert.deepEqual(r1.cv, { statut: 'illisible' });

  // Pièce renvoyée seule : le CV illisible n'est pas relu.
  const piece = dependances(c.id);
  await traiterUploadDocuments({ candidatId: c.id, dossierPieceIdentite: PASSEPORT }, piece.deps);
  assert.deepEqual(piece.compte.relus, [], 'CV illisible jamais relu');
  assert.equal(piece.compte.lecturesCvNiveau1, 0);

  // Nouveau CV seul : la pièce a déjà été jugée conforme, donc pas « en attente de la pièce ».
  const nouveau = dependances(c.id, { analyse: lectureReussie(c.id) });
  const r3 = await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('B') }, nouveau.deps);
  assert.equal(nouveau.compte.lecturesCvNiveau1, 1, 'confirmation du CV par le niveau 1');
  assert.deepEqual(r3.cv, { statut: 'analyse' });
  assert.equal(await niveau(c.id, 1), 'valide');
});

test('Relecture : CV lu sans emplacement dans l’espace privé → les pièces en attente ne sont pas relues contre l’ancien CV', async () => {
  const c = await candidat(true);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [c.id]);
  await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('A') }, dependances(c.id, { analyse: lectureReussie(c.id) }).deps);
  await traiterUploadDocuments({ candidatId: c.id, documentCv: c.cv('B') }, dependances(c.id, { analyse: async () => ({ statut: 'illisible' }) }).deps);
  await traiterUploadDocuments({ candidatId: c.id, documentDiplome: c.piece('diplome') }, dependances(c.id).deps);
  assert.equal(await niveau(c.id, 2), 'en_attente');
  const sansChemin = dependances(c.id, { analyse: async () => ({ statut: 'ok', diagnostic: {} as never }) });
  await traiterUploadDocuments({ candidatId: c.id, documentCv: { type: 'cv', url: 'https://signed.test/corrige.pdf' } }, sansChemin.deps);
  assert.deepEqual(sansChemin.compte.relus, [], 'aucune relecture contre le CV A');
  assert.equal(await niveau(c.id, 2), 'en_attente');
});
