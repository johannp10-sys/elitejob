import {
  enregistrerResultatAnalyseMultiCv,
  etatAnalyseMultiCv,
  fichiersAnalyseAPurger,
  libererPositionAnalyse,
  marquerFichierAnalyseSupprime,
  preparerFichierAnalyse,
  reserverPositionAnalyse,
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

// Audit du 19/12/2026, lot 3 (DT-048) : chaque fichier est rattaché à un numéro dès sa
// préparation ; un numéro est réservé avant l'appel IA (deux envois du même numéro ne font
// qu'une lecture) ; l'état rendu est lu en base ; les coordonnées sont masquées avant l'IA ;
// chaque suppression est tracée, et la purge reprend les fichiers lus, échoués ou abandonnés.
// Délai de conservation des fichiers non lus : provisoire, à confirmer par le fondateur (I3).
export const CONSERVATION_FICHIERS_JOURS = 7;
// Une position réservée reste prise ce temps-là (lecture en cours) ; au-delà, elle se relance.
const DUREE_RESERVATION_S = 300;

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
  reserver?: typeof reserverPositionAnalyse;
  liberer?: typeof libererPositionAnalyse;
  etat?: typeof etatAnalyseMultiCv;
  marquerSupprime?: typeof marquerFichierAnalyseSupprime;
}

/** Coordonnées d'une personne extérieure masquées avant l'IA (I3) ; les dates restent lisibles. */
export function masquerCoordonneesCv(texte: string): string {
  return texte
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[coordonnée masquée]')
    .replace(/https?:\/\/\S+|www\.\S+|(?:linkedin|facebook|twitter|instagram)\.com\/\S*/gi, '[coordonnée masquée]')
    .replace(/(?:\+|\b00)\d{1,3}[\s.-]?(?:\d[\s.-]?){7,12}\d/g, '[coordonnée masquée]')
    .replace(/\b\d{2}(?:[\s.-]\d{2}){3,4}\b/g, '[coordonnée masquée]')
    .replace(/\b0\d{9}\b/g, '[coordonnée masquée]');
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
  fichiers: { numero: number; format: FormatPiece; nom?: string | null }[],
  stockage: StockagePieces = stockagePiecesSupabase(),
  enregistrerFichier: typeof preparerFichierAnalyse = preparerFichierAnalyse
): Promise<{ numero: number; chemin: string; urlDepot: string; typeMime: string }[]> {
  verifierPrete(analyse);
  if (fichiers.length === 0 || fichiers.length > CV_PAR_ENVOI_MAX) {
    throw new PieceRefuseeError(`De 1 à ${CV_PAR_ENVOI_MAX} CV par envoi`);
  }
  // M3 : un numéro une seule fois par envoi.
  const numeros = new Set<number>();
  for (const f of fichiers) {
    verifierNumero(analyse, f.numero);
    if (numeros.has(f.numero)) throw new PieceRefuseeError(`Le CV n°${f.numero} figure deux fois dans l'envoi`);
    numeros.add(f.numero);
  }
  const resultat = [];
  for (const f of fichiers) {
    // Les fichiers sont rangés sous l'identifiant de l'analyse (jamais sous un candidat), et
    // rattachés à leur numéro en base (M2) : la lecture vérifiera ce rattachement.
    const d = await preparerDepotPiece({ candidatId: analyse.id, type: 'cv', format: f.format }, stockage);
    await enregistrerFichier(analyse.id, f.numero, d.chemin, f.nom ?? null);
    resultat.push({ numero: f.numero, chemin: d.chemin, urlDepot: d.urlDepot, typeMime: d.typeMime });
  }
  return resultat;
}

/** Supprime un fichier lu et trace la suppression ; un échec est compté et repris par la purge. */
async function supprimerFichier(chemin: string, stockage: StockagePieces, marquer: typeof marquerFichierAnalyseSupprime): Promise<void> {
  if (!stockage.supprimer) return;
  let reussi = true;
  try {
    await stockage.supprimer([chemin]);
  } catch {
    reussi = false;
  }
  await marquer(chemin, reussi).catch(() => undefined);
}

/** Purge planifiée (I3) : fichiers lus, échoués ou abandonnés au-delà du délai de conservation. */
export async function purgerFichiersAnalyses(
  stockage: StockagePieces = stockagePiecesSupabase(),
  deps: { lister?: typeof fichiersAnalyseAPurger; marquer?: typeof marquerFichierAnalyseSupprime } = {}
): Promise<{ supprimes: number; echecs: number }> {
  const chemins = await (deps.lister ?? fichiersAnalyseAPurger)(CONSERVATION_FICHIERS_JOURS);
  const marquer = deps.marquer ?? marquerFichierAnalyseSupprime;
  let supprimes = 0;
  let echecs = 0;
  for (const chemin of chemins) {
    try {
      await stockage.supprimer?.([chemin]);
      await marquer(chemin, true);
      supprimes++;
    } catch {
      await marquer(chemin, false).catch(() => undefined);
      echecs++;
    }
  }
  return { supprimes, echecs };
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
  stockage: StockagePieces,
  signal?: AbortSignal
): Promise<IssueCvMulti> {
  // M2/M3 : position réservée avant toute lecture ; fichier non préparé pour ce numéro, numéro
  // déjà lu ou lecture en cours = refusé, sans appel IA.
  if (!(await (deps.reserver ?? reserverPositionAnalyse)(analyse.id, cv.numero, cv.chemin, DUREE_RESERVATION_S))) {
    return { numero: cv.numero, statut: 'refuse', motif: 'CV déjà lu, en cours de lecture, ou fichier non rattaché à ce numéro' };
  }
  const liberer = () => (deps.liberer ?? libererPositionAnalyse)(analyse.id, cv.chemin).catch(() => undefined);
  let octets: Uint8Array;
  try {
    octets = (await lirePieceDeposee({ candidatId: analyse.id, type: 'cv', chemin: cv.chemin }, stockage)).octets;
  } catch (e) {
    await liberer();
    if (e instanceof PieceRefuseeError) return { numero: cv.numero, statut: 'refuse', motif: e.message };
    throw e;
  }
  // I2 : annulé avant l'appel IA (délai dépassé) = rien n'est envoyé, la position se relance.
  if (signal?.aborted) {
    await liberer();
    return { numero: cv.numero, statut: 'en_attente' };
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
          contenu: { texte: `${poste}\n\nCV :\n${masquerCoordonneesCv(texte)}` },
          suffisant: lisibiliteRenseignee,
        },
        deps.routeur ?? dependancesRouteurIAParDefaut()
      );
    } catch (e) {
      await liberer();
      if (estAnalyseIAEnAttente(e)) return { numero: cv.numero, statut: 'en_attente' };
      throw e;
    }
    if (r.lisible !== true) {
      issue = { numero: cv.numero, statut: 'illisible' };
    } else {
      const avis = interpreterAvisMultiCv(r, analyse);
      if (!avis) {
        await liberer();
        return { numero: cv.numero, statut: 'en_attente' };
      }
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
  // Le fichier n'est plus utile : il est supprimé ; la suppression est tracée (I3), un échec
  // est repris par la purge et n'annule pas le résultat.
  await supprimerFichier(cv.chemin, stockage, deps.marquerSupprime ?? marquerFichierAnalyseSupprime);
  return issue;
}

export async function analyserLotMultiCv(
  analyse: AnalyseMultiCv,
  lot: CvAAnalyser[],
  deps: DependancesMultiCv = {}
): Promise<{ issues: IssueCvMulti[]; statut: StatutAnalyseMultiCv; faits: number; manquants: { numero: number; nom: string | null }[] }> {
  verifierPrete(analyse);
  if (lot.length === 0 || lot.length > CV_PAR_LOT_MAX) throw new PieceRefuseeError(`De 1 à ${CV_PAR_LOT_MAX} CV par lot`);
  const deja = new Set(analyse.resultats.map((r) => r.numero));
  for (const cv of lot) verifierNumero(analyse, cv.numero);
  // M3 : un numéro (ou un fichier) présent deux fois dans le lot n'est lu qu'une fois.
  const vus = new Set<string>();
  const doublon = lot.map((cv) => {
    const cles = [`n${cv.numero}`, `c${cv.chemin}`];
    const d = cles.some((c) => vus.has(c));
    cles.forEach((c) => vus.add(c));
    return d;
  });
  const stockage = deps.stockage ?? stockagePiecesSupabase();
  const poste = await texteDuPoste(analyse, deps.lireOffre);
  const resultats = await executerEnParallele(
    lot.map((cv, i) => async (signal: AbortSignal): Promise<IssueCvMulti> =>
      doublon[i]
        ? { numero: cv.numero, statut: 'refuse', motif: 'CV présent deux fois dans le lot' }
        : deja.has(cv.numero)
          ? { numero: cv.numero, statut: 'refuse', motif: 'CV déjà analysé' }
          : analyserUnCv(analyse, cv, poste, deps, stockage, signal)
    ),
    { plafond: PLAFOND_SIMULTANE, delaiMs: DELAI_PAR_CV_MS }
  );
  const issues = resultats.map((r, i): IssueCvMulti =>
    r.statut === 'ok' ? r.valeur : { numero: lot[i].numero, statut: 'en_attente' }
  );
  // Statut établi sur les lignes réellement enregistrées (jamais sur ce que ce lot croit avoir fait).
  const etat = await (deps.etat ?? etatAnalyseMultiCv)(analyse.id);
  return { issues, statut: etat.statut, faits: etat.faits, manquants: etat.manquants };
}
