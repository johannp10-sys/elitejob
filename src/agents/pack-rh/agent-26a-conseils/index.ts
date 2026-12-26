import { lireCompetencesProfil, type Offre } from '../../transversal/agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_CONSEILS_ENTRETIEN,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { normaliserTexte } from '../../../shared/normalisation';
import { resoudrePoste, type PosteVise } from '../poste';

// Agent #26a — Conseils d'entretien gratuits (DT-030), produit d'appel. Entrée : le poste visé
// et le profil déjà enregistré (secteurs, compétences ; ni identité ni CV). Tâche IA
// « conseils-entretien » (Flash), clause IA des CGU vérifiée. Rien n'est conservé. Une réponse vide,
// creuse ou répétée est relue une fois par le modèle fort, puis laissée en attente (DT-064).

export type IssueConseils =
  | { statut: 'ok'; conseils: string[]; questionsProbables: string[]; aPreparer: string[] }
  | { statut: 'en_attente' }
  | { statut: 'refuse'; motif: string };

export interface DependancesConseils {
  routeur?: DependancesRouteurIA;
  lireProfil?: typeof lireCompetencesProfil;
  lireOffre?: (id: string) => Promise<Offre | null>;
}

const LONGUEUR_MAX = 400;
const MAX = { conseils: 6, questionsProbables: 6, aPreparer: 4 };

// Réponses de remplissage, comparées sans accents, majuscules ni ponctuation.
const CREUX =
  /^(n ?a|neant|aucune?s?|rien|null|undefined|none|nil|string|texte?|test|todo|tbd|vide|idem|a (completer|definir|preciser|venir)|non (applicable|disponible|renseignee?s?|precisee?s?)|pas de (conseil|question|reponse)s?|lorem ipsum.*|(conseil|question|element|point|exemple)s?( n)?( ?\d+)?)$/;

// Phrases qui annoncent l'absence de contenu (DT-067) : « Aucune information disponible », « Réponse à venir »,
// « Conseil numéro un », « Je ne sais pas ». Le sujet doit être le contenu lui-même : « Demandez si une
// réponse est à venir » ou « Préparez un exemple de clôture » restent des conseils.
const SUJET = '(?:informations?|donnees?|reponses?|conseils?|questions?|elements?|points?|exemples?|contenus?|textes?|precisions?|details?)';
const CHIFFRE = '(?:\\d+|un|une|deux|trois|quatre|cinq|six|premier|premiere|deuxieme|troisieme)';
const ANNONCE = `(?:(?:${SUJET}|titre) )?(?:(?:n|no|numero) )?(?:${CHIFFRE} )?`;
const ABSENT =
  '(?:a (?:venir|completer|definir|preciser|determiner|fournir|remplir|renseigner)|(?:non|pas|in)(?: encore)? ?(?:disponibles?|fournie?s?|renseignee?s?|precisee?s?|definie?s?|applicables?|communiquee?s?|trouvee?s?)|indisponibles?|insuffisante?s?|manquante?s?|en attente|en cours(?: de [a-z]+)?|vides?)';
const PLUS_TARD = '(?: (?:ulterieurement|plus tard|bientot|prochainement|pour (?:le moment|l instant|ce poste)))?';
const SANS_CONTENU = [
  `(?:les |l |des |cette |ce )?${ANNONCE}(?:(?:n |ne )?(?:est|sont|sera|seront) )?${ABSENT}${PLUS_TARD}`,
  `(?:les |l |aucune? )?${SUJET} (?:(?:n |ne )?(?:est|sont|sera|seront) )?(?:(?:non |pas |in)disponibles?|insuffisante?s?)(?: pour .*)?`,
  `(?:aucune? ${SUJET} n est|(?:les |la |le )?${SUJET} (?:sera|seront)) disponibles?${PLUS_TARD}(?: pour .*)?`,
  `(?:conseil|question|element|point|exemple)s? (?:(?:n|no|numero) )?${CHIFFRE}`,
  `(?:il n y a |je n ai )?(?:pas d|pas de|aucune?|sans) (?:autres? )?${SUJET}(?: (?:particuli(?:er|ere)s?|specifiques?|supplementaires?|disponibles?|a (?:donner|fournir|signaler|ajouter|proposer)|fournie?s?|pertinente?s?|trouvee?s?))*(?: (?:pour|sur) (?:ce|cette|le moment|l instant)(?: [a-z]+)?)?`,
  '(?:sans|hors) (?:objet|contenu|sujet|reponse)',
  '(?:il n y a )?rien (?:a (?:signaler|ajouter|dire|preciser|preparer)|de (?:particulier|special))(?: (?:de plus|a (?:signaler|ajouter|dire|preciser|preparer)|pour (?:ce poste|le moment|l instant)))?',
  '(?:voir|cf|idem|comme|meme chose)(?: que)? (?:ci dessus|ci dessous|plus haut|precedemment|precedente?|le precedent)',
  '(?:(?:je suis |nous sommes )?desolee?s? )?(?:je|nous) (?:ne|n) (?:sais|savons|peux|pouvons|connais) pas(?: (?:vous )?(?:aider|repondre(?: a (?:cette|votre|la) (?:question|demande))?|(?:donner|fournir|generer|proposer)(?: (?:de |des |un )?(?:conseils?|informations?|reponses?|questions?|contenu))?)(?: (?:pour|sur) (?:ce|cette) [a-z]+)?)?',
  '(?:(?:je suis |nous sommes )?desolee?s? )?(?:je|nous) (?:ne|n) (?:dispose|disposons|ai|avons) pas (?:(?:assez|suffisamment) )?(?:d |de |des |les )(?:informations?|donnees?|elements?)(?: .{0,60})?',
  '(?:je suis |nous sommes )?desolee?s?',
  'en tant qu (?:ia|intelligence artificielle|assistant virtuel|assistant ia) (?:je|nous) (?:ne|n) .*|en tant que modele de langage(?: .*)?',
  'impossible de (?:generer|donner|fournir|proposer|repondre)(?: (?:de |des |un |une )?(?:conseils?|informations?|reponses?|questions?))?(?: (?:pour|sur|a) (?:ce|cette|la|votre) [a-z]+)?',
  '(?:veuillez |merci de )?re ?essaye[rz](?: (?:plus tard|ulterieurement|dans quelques (?:instants|minutes)))?',
  'to be (?:completed|defined|determined|confirmed)|no (?:data|information|advice)(?: available)?|not available',
].map((m) => new RegExp(`^(?:${m})$`));

/** Le texte ne dit rien ; un simple titre devant (« Conseil n° 1 : à définir ») n'y change rien. */
const sansContenu = (simple: string) => CREUX.test(simple) || SANS_CONTENU.some((m) => m.test(simple));

const simplifier = (t: string) => (normaliserTexte(t) ?? '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Éléments utiles d'une liste : ni vides, ni creux, ni répétés. `motsMin` : une phrase, pas un mot seul. */
function utiles(v: unknown, motsMin: number): string[] {
  const vus = new Set<string>();
  return (Array.isArray(v) ? v : []).flatMap((x: unknown) => {
    if (typeof x !== 'string') return [];
    const simple = simplifier(x);
    const mots = simple.split(' ').filter(Boolean);
    const repete = mots.length > 1 && new Set(mots).size === 1;
    if (mots.length < motsMin || !/[a-z]{3}|\bcv\b/.test(simple) || sansContenu(simple) || repete || vus.has(simple)) return [];
    vus.add(simple);
    return [x.trim().slice(0, LONGUEUR_MAX)];
  });
}

interface Conseils {
  conseils: string[];
  questionsProbables: string[];
  aPreparer: string[];
}

/** Conseils nettoyés, ou null si une liste obligatoire est vide ou à moitié (ou plus) sans contenu. */
function lireConseils(r: Record<string, unknown>): Conseils | null {
  const lire = (cle: keyof Conseils, motsMin: number, obligatoire: boolean): string[] | null => {
    const recus = Array.isArray(r[cle]) ? (r[cle] as unknown[]).length : 0;
    const gardes = utiles(r[cle], motsMin);
    if (obligatoire && gardes.length * 2 <= recus) return null;
    return gardes.slice(0, MAX[cle]);
  };
  const conseils = lire('conseils', 2, true);
  const questionsProbables = lire('questionsProbables', 2, true);
  const aPreparer = lire('aPreparer', 1, false);
  return conseils && questionsProbables && aPreparer ? { conseils, questionsProbables, aPreparer } : null;
}

export async function conseillerEntretien(
  candidatId: string,
  poste: PosteVise,
  deps: DependancesConseils = {}
): Promise<IssueConseils> {
  const p = await resoudrePoste(poste, deps.lireOffre);
  if (!p) return { statut: 'refuse', motif: 'Poste introuvable ou intitulé trop court' };
  const profil = await (deps.lireProfil ?? lireCompetencesProfil)(candidatId);
  const texteProfil = profil
    ? `Secteurs : ${profil.secteurs.join(', ') || 'non renseignés'}\nCompétences : ${profil.competences.join(', ') || 'non renseignées'}`
    : 'Profil non encore analysé.';
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'conseils-entretien',
        agent: '#26a',
        candidatId,
        prompt: PROMPT_CONSEILS_ENTRETIEN,
        contenu: { texte: `${p.texte}\n\nPROFIL DU CANDIDAT :\n${texteProfil}` },
        suffisant: (x) => lireConseils(x) !== null,
      },
      deps.routeur ?? dependancesRouteurIAParDefaut()
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'en_attente' };
    throw erreur;
  }
  const conseils = lireConseils(r);
  return conseils ? { statut: 'ok', ...conseils } : { statut: 'en_attente' };
}
