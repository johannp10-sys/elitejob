import {
  enregistrerResultatAnalyseMultiCv,
  getOffre,
  lirePieceDeposee,
  PieceRefuseeError,
  preparerDepotPiece,
  stockagePiecesSupabase,
  type AnalyseMultiCv,
  type FormatPiece,
  type Offre,
  type StatutAnalyseMultiCv,
  type StockagePieces,
} from '../../transversal/agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  executerEnParallele,
  lisibiliteRenseignee,
  obtenirResultatTacheIA,
  PROMPT_ANALYSE_MULTI_CV,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { extraireTexteCv } from '../../certification/agent-1-identite/extracteur-cv';
import { resoudrePoste } from '../../pack-rh/poste';

// Analyse multi-CV des recruteurs (Agent #8, DT-041). Une analyse est créée et payée (ou incluse
// dans l'abonnement) par la base ; ici, le travail sur les fichiers :
//  - `preparerEnvoisMultiCv` : liens d'envoi direct des CV vers l'espace privé (le fichier ne passe
//    pas par le serveur), rangés sous l'identifiant de l'analyse ;
//  - `analyserLotMultiCv` : lit un petit lot de CV (texte du PDF ou du Word), demande à l'IA un
//    score et un avis par CV (tâche « analyse-multi-cv »), enregistre le résultat, puis SUPPRIME le
//    fichier. Un CV que l'IA ne peut pas juger maintenant reste en place et se relance plus tard.
// Les CV du recruteur ne sont pas des candidats de la plateforme : aucune identité n'est gardée
// (seulement le nom du fichier donné par le recruteur, le score et l'avis).

export const CV_PAR_ENVOI_MAX = 50;
export const CV_PAR_LOT_MAX = 10;
const PLAFOND_SIMULTANE = 5;
const DELAI_PAR_CV_MS = 100_000;

export interface CvAAnalyser {
  numero: number;
  nom: string;
  chemin: string;
}

export type IssueCvMulti =
  | { numero: number; statut: 'ok'; score: number; details: Record<string, unknown> }
  | { numero: number; statut: 'illisible' }
  | { numero: number; statut: 'en_attente' }
  | { numero: number; statut: 'refuse'; motif: string };

export interface DependancesMultiCv {
  stockage?: StockagePieces;
  routeur?: DependancesRouteurIA;
  lireOffre?: (id: string) => Promise<Offre | null>;
  enregistrer?: typeof enregistrerResultatAnalyseMultiCv;
  extraireTexte?: (octets: Uint8Array) => Promise<string>;
}

export class AnalyseNonPreteError extends Error {}

function verifierPrete(analyse: AnalyseMultiCv): void {
  if (analyse.statut === 'a_payer') throw new AnalyseNonPreteError("Réglez d'abord l'analyse");
}

function verifierNumero(analyse: AnalyseMultiCv, numero: number): void {
  if (!Number.isInteger(numero) || numero < 1 || numero > analyse.nbCv) {
    throw new PieceRefuseeError(`Numéro de CV hors de l'analyse (1 à ${analyse.nbCv})`);
  }
}

export async function preparerEnvoisMultiCv(
  analyse: AnalyseMultiCv,
  fichiers: { numero: number; format: FormatPiece }[],
  stockage: StockagePieces = stockagePiecesSupabase()
): Promise<{ numero: number; chemin: string; urlDepot: string; typeMime: string }[]> {
  verifierPrete(analyse);
  if (fichiers.length === 0 || fichiers.length > CV_PAR_ENVOI_MAX) {
    throw new PieceRefuseeError(`De 1 à ${CV_PAR_ENVOI_MAX} CV par envoi`);
  }
  const resultat = [];
  for (const f of fichiers) {
    verifierNumero(analyse, f.numero);
    // Les fichiers sont rangés sous l'identifiant de l'analyse (jamais sous un candidat).
    const d = await preparerDepotPiece({ candidatId: analyse.id, type: 'cv', format: f.format }, stockage);
    resultat.push({ numero: f.numero, chemin: d.chemin, urlDepot: d.urlDepot, typeMime: d.typeMime });
  }
  return resultat;
}

function texteCourt(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function liste(v: unknown, max: number): string[] {
  return Array.isArray(v) ? v.map((x) => texteCourt(x, 300)).filter(Boolean).slice(0, max) : [];
}

function borne(v: unknown, max: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null;
}

/** Lit la réponse de l'IA ; le score de classement est la moyenne des notes par critère quand il y en a. */
export function interpreterAvisMultiCv(
  r: Record<string, unknown>,
  analyse: Pick<AnalyseMultiCv, 'mode' | 'criteres'>
): { score: number; details: Record<string, unknown> } | null {
  const scoreIA = borne(r.score, 100);
  const bruts = Array.isArray(r.criteres) ? r.criteres : [];
  const criteres = analyse.mode === 'classement'
    ? analyse.criteres.map((critere, i) => {
        const x = (bruts[i] ?? {}) as Record<string, unknown>;
        return { critere, note: borne(x.note, 10), commentaire: texteCourt(x.commentaire, 300) };
      })
    : [];
  const notes = criteres.map((c) => c.note);
  let score: number | null;
  if (criteres.length > 0) {
    if (notes.some((n) => n === null)) return null;
    score = Math.round(((notes as number[]).reduce((a, b) => a + b, 0) / notes.length) * 10);
  } else {
    score = scoreIA === null ? null : Math.round(scoreIA);
  }
  if (score === null) return null;
  const annees = borne(r.anneesExperience, 60);
  return {
    score,
    details: {
      criteres,
      pointsForts: liste(r.pointsForts, 3),
      pointsFaibles: liste(r.pointsFaibles, 3),
      anneesExperience: annees === null ? null : Math.round(annees),
      resume: texteCourt(r.resume, 500),
    },
  };
}

async function texteDuPoste(analyse: AnalyseMultiCv, lireOffre?: (id: string) => Promise<Offre | null>): Promise<string> {
  if (analyse.mode === 'diagnostic' && !analyse.offreId && !analyse.poste) return 'MODE : diagnostic';
  const poste = analyse.offreId
    ? await resoudrePoste({ offreId: analyse.offreId }, lireOffre ?? getOffre)
    : analyse.poste
      ? await resoudrePoste({ titre: analyse.poste, description: analyse.description ?? undefined })
      : null;
  const criteres = analyse.criteres.length > 0
    ? `\nCRITERES :\n${analyse.criteres.map((c, i) => `${i + 1}. ${c}`).join('\n')}`
    : '';
  return `MODE : ${analyse.mode}\n${poste ? `POSTE :\n${poste.texte}` : ''}${criteres}`;
}

async function analyserUnCv(
  analyse: AnalyseMultiCv,
  cv: CvAAnalyser,
  poste: string,
  deps: DependancesMultiCv,
  stockage: StockagePieces
): Promise<IssueCvMulti> {
  let octets: Uint8Array;
  try {
    octets = (await lirePieceDeposee({ candidatId: analyse.id, type: 'cv', chemin: cv.chemin }, stockage)).octets;
  } catch (e) {
    if (e instanceof PieceRefuseeError) return { numero: cv.numero, statut: 'refuse', motif: e.message };
    throw e;
  }
  const enregistrer = deps.enregistrer ?? enregistrerResultatAnalyseMultiCv;
  const texte = (await (deps.extraireTexte ?? extraireTexteCv)(octets).catch(() => '')).trim();
  let issue: IssueCvMulti;
  if (texte === '') {
    issue = { numero: cv.numero, statut: 'illisible' };
  } else {
    let r: Record<string, unknown>;
    try {
      r = await obtenirResultatTacheIA(
        {
          tache: 'analyse-multi-cv',
          agent: '#8',
          candidatId: null,
          prompt: PROMPT_ANALYSE_MULTI_CV,
          contenu: { texte: `${poste}\n\nCV :\n${texte}` },
          suffisant: lisibiliteRenseignee,
        },
        deps.routeur ?? dependancesRouteurIAParDefaut()
      );
    } catch (e) {
      if (estAnalyseIAEnAttente(e)) return { numero: cv.numero, statut: 'en_attente' };
      throw e;
    }
    if (r.lisible !== true) {
      issue = { numero: cv.numero, statut: 'illisible' };
    } else {
      const avis = interpreterAvisMultiCv(r, analyse);
      if (!avis) return { numero: cv.numero, statut: 'en_attente' };
      issue = { numero: cv.numero, statut: 'ok', score: avis.score, details: avis.details };
    }
  }
  await enregistrer({
    analyseId: analyse.id,
    numero: cv.numero,
    nom: cv.nom,
    statut: issue.statut === 'ok' ? 'ok' : 'illisible',
    score: issue.statut === 'ok' ? issue.score : null,
    details: issue.statut === 'ok' ? issue.details : {},
  });
  // Le fichier n'est plus utile : il est supprimé (une erreur ici n'annule pas le résultat).
  await stockage.supprimer?.([cv.chemin]).catch(() => undefined);
  return issue;
}

export async function analyserLotMultiCv(
  analyse: AnalyseMultiCv,
  lot: CvAAnalyser[],
  deps: DependancesMultiCv = {}
): Promise<{ issues: IssueCvMulti[]; statut: StatutAnalyseMultiCv }> {
  verifierPrete(analyse);
  if (lot.length === 0 || lot.length > CV_PAR_LOT_MAX) throw new PieceRefuseeError(`De 1 à ${CV_PAR_LOT_MAX} CV par lot`);
  const deja = new Set(analyse.resultats.map((r) => r.numero));
  for (const cv of lot) verifierNumero(analyse, cv.numero);
  const stockage = deps.stockage ?? stockagePiecesSupabase();
  const poste = await texteDuPoste(analyse, deps.lireOffre);
  const resultats = await executerEnParallele(
    lot.map((cv) => async (): Promise<IssueCvMulti> =>
      deja.has(cv.numero) ? { numero: cv.numero, statut: 'refuse', motif: 'CV déjà analysé' } : analyserUnCv(analyse, cv, poste, deps, stockage)
    ),
    { plafond: PLAFOND_SIMULTANE, delaiMs: DELAI_PAR_CV_MS }
  );
  const issues = resultats.map((r, i): IssueCvMulti =>
    r.statut === 'ok' ? r.valeur : { numero: lot[i].numero, statut: 'en_attente' }
  );
  const nbFaits = deja.size + issues.filter((x) => x.statut === 'ok' || x.statut === 'illisible').length;
  return { issues, statut: nbFaits >= analyse.nbCv ? 'terminee' : 'prete' };
}
