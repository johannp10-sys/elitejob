import {
  lireFichesAideValidees,
  lirePrixParPalier,
  noterQuestionOuverte,
  type FicheAide,
  type PalierPays,
  type PublicAide,
} from '../../transversal/agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_REPONSE_FAQ,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { normaliserTexte } from '../../../shared/normalisation';

// Moteur commun des Agents #13 (candidats) et #14 (recruteurs), DT-029. Une réponse ne vient
// QUE des fiches d'aide validées par le fondateur :
//  1. question proche d'une fiche (mots en commun) : la fiche est rendue telle quelle, sans IA
//     (le « cache » : gratuit et instantané) ;
//  2. sinon, l'IA (tâche « reponse-faq », Flash) reformule à partir des 5 fiches les plus proches,
//     sans rien ajouter ; une réponse qui cite un montant, une fiche inconnue ou qui est peu sûre est
//     écartée ;
//  3. sinon, ou si l'IA est indisponible : réponse honnête « pas de réponse sûre », et la question
//     est notée (coordonnées masquées, sans identifiant) pour compléter l'aide.
// Les prix ne sont jamais écrits dans une fiche : le repère {{prix:<produit>}} est remplacé par le
// prix de la grille, celui du palier du visiteur s'il est connu, sinon les deux.

export type IssueAide =
  | { statut: 'repondu'; reponse: string; fiches: string[]; parIA: boolean }
  | { statut: 'sans_reponse'; reponse: string };

export interface DependancesAide {
  routeur?: DependancesRouteurIA;
  lireFiches?: (pub: PublicAide) => Promise<FicheAide[]>;
  noterQuestion?: (pub: PublicAide, question: string) => Promise<void>;
  lirePrix?: (produit: string) => Promise<Partial<Record<PalierPays, number>>>;
}

export const MESSAGE_SANS_REPONSE =
  "Je n'ai pas encore de réponse sûre à cette question. Elle est notée pour que l'équipe complète l'aide.";
const LONGUEUR_MAX = 500;
const SEUIL_DIRECT = 0.8;
const CONFIANCE_MIN = 0.7;

const MOTS_VIDES = new Set([
  'avec', 'dans', 'pour', 'mais', 'est', 'sont', 'quoi', 'quel', 'quelle', 'quels', 'quelles', 'comment',
  'combien', 'pourquoi', 'quand', 'vous', 'nous', 'votre', 'notre', 'mon', 'mes', 'une', 'des', 'les',
  'peut', 'peux', 'faut', 'que', 'qui', 'moi', 'suis', 'puis', 'pas', 'ton', 'tes', 'ses', 'son', 'aux', 'par', 'sur', 'est-ce', 'elite', 'job', 'plateforme', 'cette', 'ce', 'cela', 'faire', 'avoir', 'etre',
]);

// Coordonnées et identifiants masqués avant tout envoi à l'IA ou tout enregistrement.
export function masquerDonnees(texte: string): string {
  return texte
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[masqué]')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '[masqué]')
    .replace(/\+?\d(?:[\s.-]?\d){5,}/g, '[masqué]');
}

export function motsUtiles(texte: string): Set<string> {
  const n = normaliserTexte(texte) ?? '';
  return new Set(
    n
      .split(/[^a-z0-9]+/)
      .filter((m) => m.length >= 3 && !MOTS_VIDES.has(m))
      // Racine grossière : les 5 premières lettres (rembourser, remboursement -> « rembo »).
      .map((m) => m.slice(0, 5))
  );
}

// Part des mots de la question retrouvés dans la fiche (question + mots-clés).
export function proximite(question: Set<string>, fiche: FicheAide): number {
  if (question.size === 0) return 0;
  const cible = motsUtiles(`${fiche.question} ${fiche.motsCles.join(' ')}`);
  let communs = 0;
  for (const m of question) if (cible.has(m)) communs++;
  return communs / question.size;
}

function formaterPrix(n: number): string {
  return `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} F`;
}

export async function remplacerPrix(
  texte: string,
  palier: PalierPays | undefined,
  lirePrix: (produit: string) => Promise<Partial<Record<PalierPays, number>>>
): Promise<string> {
  const reperes = [...texte.matchAll(/\{\{prix:([a-z_]+)\}\}/g)];
  let sortie = texte;
  for (const [repere, produit] of reperes) {
    const prix = await lirePrix(produit);
    let valeur: string;
    if (palier && prix[palier] !== undefined) {
      valeur = formaterPrix(prix[palier] as number);
    } else if (!palier && prix.palier_1 !== undefined && prix.palier_2 !== undefined) {
      valeur =
        prix.palier_1 === prix.palier_2
          ? formaterPrix(prix.palier_1)
          : `${formaterPrix(prix.palier_1)} (Côte d'Ivoire, Sénégal) ou ${formaterPrix(prix.palier_2)} (Mali, Burkina Faso, Niger)`;
    } else {
      valeur = 'le prix affiché au moment du paiement';
    }
    sortie = sortie.replace(repere, valeur);
  }
  return sortie;
}

const MONTANT = /\d[\d\s.,]*\s*(?:f\b|fcfa|xof|francs?|€|\$)/i;

export async function repondreQuestion(
  demande: { public: PublicAide; question: string; palier?: PalierPays; sansIA?: boolean },
  deps: DependancesAide = {}
): Promise<IssueAide> {
  const question = masquerDonnees(demande.question.trim().slice(0, LONGUEUR_MAX));
  const lirePrix = deps.lirePrix ?? lirePrixParPalier;
  const sansReponse = async (): Promise<IssueAide> => {
    if (question !== '') await (deps.noterQuestion ?? noterQuestionOuverte)(demande.public, question);
    return { statut: 'sans_reponse', reponse: MESSAGE_SANS_REPONSE };
  };
  if (question === '') return sansReponse();

  const fiches = await (deps.lireFiches ?? lireFichesAideValidees)(demande.public);
  const mots = motsUtiles(question);
  const classees = fiches
    .map((f) => ({ f, score: proximite(mots, f) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (classees.length === 0) return sansReponse();

  const [premiere, seconde] = classees;
  if (premiere.score >= SEUIL_DIRECT && (!seconde || premiere.score - seconde.score >= 0.2)) {
    return {
      statut: 'repondu',
      reponse: await remplacerPrix(premiere.f.reponse, demande.palier, lirePrix),
      fiches: [premiere.f.id],
      parIA: false,
    };
  }

  // Visiteur non connecté : fiches seulement, jamais d'appel IA (aucune dépense sans compte).
  if (demande.sansIA) return sansReponse();
  const candidates = classees.slice(0, 5).map((x) => x.f);
  const contexte = candidates.map((f, i) => `Fiche ${i + 1}\nQuestion : ${f.question}\nRéponse : ${f.reponse}`).join('\n\n');
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'reponse-faq',
        agent: demande.public === 'candidat' ? '#13' : '#14',
        candidatId: null,
        prompt: PROMPT_REPONSE_FAQ,
        contenu: { texte: `QUESTION :\n${question}\n\nFICHES :\n${contexte}` },
        suffisant: (x) => typeof x.confiance === 'number' && Array.isArray(x.sources),
      },
      deps.routeur ?? dependancesRouteurIAParDefaut()
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return sansReponse();
    throw erreur;
  }

  const reponse = typeof r.reponse === 'string' ? r.reponse.trim().slice(0, 1500) : '';
  const sources = (r.sources as unknown[]).filter(
    (s): s is number => typeof s === 'number' && Number.isInteger(s) && s >= 1 && s <= candidates.length
  );
  const valide =
    reponse !== '' &&
    sources.length > 0 &&
    sources.length === (r.sources as unknown[]).length &&
    (r.confiance as number) >= CONFIANCE_MIN &&
    !MONTANT.test(reponse);
  if (!valide) return sansReponse();

  return {
    statut: 'repondu',
    reponse: await remplacerPrix(reponse, demande.palier, lirePrix),
    fiches: [...new Set(sources)].map((s) => candidates[s - 1].id),
    parIA: true,
  };
}
