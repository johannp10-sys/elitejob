import {
  ajouterReponseSimulation,
  candidatDeLaPiece,
  creerSimulation,
  fournitureSimulationDisponible,
  lireSimulation,
  PieceRefuseeError,
  terminerSimulation,
  type Offre,
  type QuestionSimulation,
  type Simulation,
} from '../../transversal/agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  lisibiliteRenseignee,
  obtenirResultatTacheIA,
  PROMPT_SIMULATION_EVALUATION,
  PROMPT_SIMULATION_QUESTIONS,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { creerExtracteurTexteCv } from '../../certification/agent-1-identite/extracteur-cv';
import type { ExtracteurTexteCv } from '../../certification/agent-1-identite/cv';
import type { DocumentSoumis } from '../../certification/types';
import { resoudrePoste, type PosteVise } from '../poste';

// Agent #26b — Simulation d'entretien payante (DT-030).
//  - `demarrerSimulation` : seulement contre une fourniture « simulation_entretien » payée et
//    non encore utilisée ; 6 questions générées d'après le poste et le CV (tâche
//    « simulation-entretien », Pro) ; la session est alors créée et la fourniture consommée.
//    Panne ou réponse peu sûre : rien n'est créé, rien n'est consommé.
//  - `repondreQuestion` : ajoute la réponse (atomique en base) et rend la question suivante ; à la
//    dernière, l'évaluation est lancée.
//  - `evaluerSimulation` : notes, retours, réponse conseillée et synthèse ; si l'IA est
//    indisponible, la session reste en cours avec toutes ses réponses et s'évalue plus tard.

export type IssueDemarrage =
  | { statut: 'demarree'; simulationId: string; question: string; numero: number; total: number }
  | { statut: 'non_paye' }
  | { statut: 'en_attente' }
  | { statut: 'illisible' }
  | { statut: 'refuse'; motif: string };

export type IssueReponse =
  | { statut: 'question'; question: string; numero: number; total: number }
  | { statut: 'terminee'; evaluation: EvaluationSimulation }
  | { statut: 'evaluation_en_attente' };

export interface RetourQuestion {
  note: number;
  pointsForts: string;
  aAmeliorer: string;
  reponseConseillee: string;
}

export interface EvaluationSimulation {
  retours: RetourQuestion[];
  noteGlobale: number;
  synthese: string;
  priorites: string[];
}

export interface DependancesSimulation {
  routeur?: DependancesRouteurIA;
  extracteur?: ExtracteurTexteCv;
  lireOffre?: (id: string) => Promise<Offre | null>;
  fournitureDisponible?: typeof fournitureSimulationDisponible;
  creer?: typeof creerSimulation;
  lire?: (id: string) => Promise<Simulation | null>;
  ajouterReponse?: typeof ajouterReponseSimulation;
  terminer?: typeof terminerSimulation;
}

function chaine(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function interpreterQuestions(r: Record<string, unknown>): QuestionSimulation[] {
  if (!Array.isArray(r.questions)) return [];
  return r.questions
    .filter((q): q is Record<string, unknown> => typeof q === 'object' && q !== null)
    .map((q) => ({ question: chaine(q.question, 600), attendu: chaine(q.attendu, 800) }))
    .filter((q) => q.question !== '')
    .slice(0, 8);
}

function note(v: unknown, max: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : null;
}

export function interpreterEvaluation(r: Record<string, unknown>, nbQuestions: number): EvaluationSimulation | null {
  const retours = Array.isArray(r.retours)
    ? r.retours.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
    : [];
  const noteGlobale = note(r.noteGlobale, 100);
  const synthese = chaine(r.synthese, 1500);
  if (retours.length !== nbQuestions || noteGlobale === null || synthese === '') return null;
  const lus: RetourQuestion[] = [];
  for (const x of retours) {
    const n = note(x.note, 10);
    if (n === null) return null;
    lus.push({
      note: n,
      pointsForts: chaine(x.pointsForts, 800),
      aAmeliorer: chaine(x.aAmeliorer, 800),
      reponseConseillee: chaine(x.reponseConseillee, 1200),
    });
  }
  const priorites = Array.isArray(r.priorites)
    ? r.priorites.map((p) => chaine(p, 300)).filter(Boolean).slice(0, 3)
    : [];
  return { retours: lus, noteGlobale, synthese, priorites };
}

export async function demarrerSimulation(
  demande: { candidatId: string; cv: DocumentSoumis; poste: PosteVise },
  deps: DependancesSimulation = {}
): Promise<IssueDemarrage> {
  const { candidatId } = demande;
  if (demande.cv.chemin && candidatDeLaPiece(demande.cv.chemin) !== candidatId) {
    throw new PieceRefuseeError("Ce CV n'appartient pas à ce candidat");
  }
  const poste = await resoudrePoste(demande.poste, deps.lireOffre);
  if (!poste) return { statut: 'refuse', motif: 'Poste introuvable ou intitulé trop court' };

  const fourniture = await (deps.fournitureDisponible ?? fournitureSimulationDisponible)(candidatId);
  if (!fourniture) return { statut: 'non_paye' };

  let cv: string;
  let r: Record<string, unknown>;
  try {
    cv = (await (deps.extracteur ?? creerExtracteurTexteCv()).extraire(demande.cv)).trim();
    if (cv === '') return { statut: 'illisible' };
    r = await obtenirResultatTacheIA(
      {
        tache: 'simulation-entretien',
        agent: '#26b',
        candidatId,
        prompt: PROMPT_SIMULATION_QUESTIONS,
        contenu: { texte: `${poste.texte}\n\nCV DU CANDIDAT :\n${cv}` },
        suffisant: lisibiliteRenseignee,
      },
      deps.routeur ?? dependancesRouteurIAParDefaut()
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'en_attente' };
    throw erreur;
  }
  if (r.lisible !== true) return { statut: 'illisible' };
  const questions = interpreterQuestions(r);
  if (questions.length < 3) return { statut: 'en_attente' };

  const simulationId = await (deps.creer ?? creerSimulation)({
    candidatId,
    fournitureId: fourniture,
    offreId: poste.offreId,
    poste: poste.titre,
    questions,
  });
  return { statut: 'demarree', simulationId, question: questions[0].question, numero: 1, total: questions.length };
}

export async function evaluerSimulation(
  simulationId: string,
  candidatId: string,
  deps: DependancesSimulation = {}
): Promise<IssueReponse> {
  const s = await (deps.lire ?? lireSimulation)(simulationId);
  if (!s || s.candidatId !== candidatId) throw new Error('Simulation introuvable pour ce candidat');
  if (s.statut === 'terminee' && s.evaluation) {
    return { statut: 'terminee', evaluation: s.evaluation as unknown as EvaluationSimulation };
  }
  if (s.reponses.length < s.questions.length) {
    const i = s.reponses.length;
    return { statut: 'question', question: s.questions[i].question, numero: i + 1, total: s.questions.length };
  }
  const deroule = s.questions
    .map((q, i) => `Question ${i + 1} : ${q.question}\nAttendu : ${q.attendu}\nRéponse du candidat : ${s.reponses[i].reponse}`)
    .join('\n\n');
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'simulation-entretien',
        agent: '#26b',
        candidatId,
        prompt: PROMPT_SIMULATION_EVALUATION,
        contenu: { texte: `Poste : ${s.poste}\n\n${deroule}` },
        suffisant: (x) => Array.isArray(x.retours) && typeof x.noteGlobale === 'number',
      },
      deps.routeur ?? dependancesRouteurIAParDefaut()
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'evaluation_en_attente' };
    throw erreur;
  }
  const evaluation = interpreterEvaluation(r, s.questions.length);
  if (!evaluation) return { statut: 'evaluation_en_attente' };
  await (deps.terminer ?? terminerSimulation)(simulationId, evaluation as unknown as Record<string, unknown>);
  return { statut: 'terminee', evaluation };
}

export async function repondreQuestion(
  simulationId: string,
  candidatId: string,
  reponse: string,
  deps: DependancesSimulation = {}
): Promise<IssueReponse> {
  await (deps.ajouterReponse ?? ajouterReponseSimulation)(simulationId, candidatId, reponse);
  return evaluerSimulation(simulationId, candidatId, deps);
}
