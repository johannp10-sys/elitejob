import { createHash } from 'node:crypto';
import {
  chercherArticlesJuridiques,
  classerArticlesJuridiques,
  enregistrerBrouillonJuridique,
  importerSourceJuridique,
  lireArticlesDeSource,
  lireReglesRelues,
  noterVerificationJuridique,
  type ArticleJuridique,
  type RegleJuridique,
  type TypeDocumentJuridique,
} from '../agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_ANALYSE_JURIDIQUE,
  PROMPT_CLASSEMENT_ARTICLES,
  PROMPT_REDACTION_JURIDIQUE,
  type DependancesRouteurIA,
} from '../agent-22-deepseek';
import { decouperEnArticles } from './decoupage';

export { decouperEnArticles, type ArticleDecoupe } from './decoupage';
export {
  developperClassement,
  importerLois,
  lireTexteOfficiel,
  normaliserTexteDeLoi,
  type BilanLoi,
  type LoiDuManifeste,
} from './lois';

// Agent #19 — Juridique & Conformité (DT-011, DT-035). Sa petite base (schéma `juridique`) :
// textes officiels découpés en articles, règles validées par le fondateur, brouillons de CGU et de
// politique de confidentialité, questions des autres agents. Toute réponse et tout document
// cite ses articles ; rien n'est inventé ; tout texte produit reste un brouillon jusqu'à la
// validation du fondateur (décision du 17/12/2026). Aucune donnée de candidat n'est envoyée à l'IA.

export const DOMAINES = [
  'definitions', 'consentement', 'information_personnes', 'droits_personnes', 'donnees_sensibles',
  'transfert', 'conservation', 'securite', 'sous_traitance', 'declaration_autorite', 'sanctions', 'autre',
] as const;
export type Domaine = (typeof DOMAINES)[number];

const TAILLE_LOT_CLASSEMENT = 15;

export interface DependancesJuridique {
  routeur?: DependancesRouteurIA;
  importer?: typeof importerSourceJuridique;
  articlesDeSource?: typeof lireArticlesDeSource;
  classer?: typeof classerArticlesJuridiques;
  chercher?: typeof chercherArticlesJuridiques;
  regles?: typeof lireReglesRelues;
  noter?: typeof noterVerificationJuridique;
  enregistrer?: typeof enregistrerBrouillonJuridique;
}

const COORDONNEES = [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, /\+?\d(?:[\s.-]?\d){7,}/g];
function sansCoordonnees(t: string): string {
  return COORDONNEES.reduce((s, r) => s.replace(r, '[coordonnée retirée]'), t);
}

function domainesValides(v: unknown): Domaine[] {
  if (!Array.isArray(v)) return [];
  const ok = v.filter((d): d is Domaine => typeof d === 'string' && (DOMAINES as readonly string[]).includes(d));
  return [...new Set(ok)].slice(0, 3);
}

async function ia(
  tache: string,
  prompt: typeof PROMPT_ANALYSE_JURIDIQUE,
  texte: string,
  suffisant: (r: Record<string, unknown>) => boolean,
  routeur: DependancesRouteurIA
): Promise<Record<string, unknown> | null> {
  try {
    return await obtenirResultatTacheIA({ tache, agent: '#19', candidatId: null, prompt, contenu: { texte }, suffisant }, routeur);
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return null;
    throw erreur;
  }
}

// ---------------------------------------------------------------------------
// 1. Importer un texte officiel
// ---------------------------------------------------------------------------

export interface TexteDeLoi {
  pays: string;
  autorite: string;
  titre: string;
  /** Ex. « Loi n°2008-12 ». Une nouvelle version d'un même texte garde la même référence. */
  reference: string;
  datePublication: string | null;
  /** Adresse https du texte officiel, ou « fichier:nom » pour un fichier fourni. */
  origine: string;
  texte: string;
  /** Domaines déjà connus, par numéro d'article (« 1 », « 12 bis »). Fourni : aucun appel IA. */
  classement?: Record<string, Domaine[]>;
  /** Nombre d'articles du texte officiel : un découpage différent arrête l'import (texte mal lu). */
  articlesAttendus?: number;
}

export interface BilanImport {
  sourceId: string;
  version: number;
  nouveau: boolean;
  articles: number;
  nonClasses: number;
}

export async function importerTexteDeLoi(t: TexteDeLoi, deps: DependancesJuridique = {}): Promise<BilanImport> {
  if (!/^https:\/\/\S+$/.test(t.origine) && !/^fichier:\S+$/.test(t.origine)) {
    throw new Error('Origine du texte : adresse https ou « fichier:nom » attendue');
  }
  const texte = t.texte.replace(/\r\n?/g, '\n').trim();
  const articles = decouperEnArticles(texte);
  if (articles.length === 0) throw new Error('Aucun article trouvé dans le texte');
  if (t.articlesAttendus !== undefined && articles.length !== t.articlesAttendus) {
    throw new Error(`${articles.length} articles lus au lieu de ${t.articlesAttendus} : texte mal lu, rien n'est importé`);
  }
  const classement = t.classement;
  const empreinte = createHash('sha256').update(texte, 'utf8').digest('hex');

  const r = await (deps.importer ?? importerSourceJuridique)(
    { pays: t.pays, autorite: t.autorite, titre: t.titre, reference: t.reference, datePublication: t.datePublication, origine: t.origine, empreinteSha256: empreinte },
    articles.map((a) => ({ ...a, domaines: classement ? domainesValides(classement[a.numero]) : [] }))
  );
  if (!r.nouveau) return { ...r, articles: articles.length, nonClasses: 0 };
  if (classement) {
    // Classement fourni avec le texte : pas d'IA ; un article sans domaine pourra être reclassé plus tard.
    const nonClasses = articles.filter((a) => domainesValides(classement[a.numero]).length === 0).length;
    return { ...r, articles: articles.length, nonClasses };
  }

  const enBase = await (deps.articlesDeSource ?? lireArticlesDeSource)(r.sourceId);
  const nonClasses = await classerArticles(enBase, deps);
  return { ...r, articles: enBase.length, nonClasses };
}

/** Classe les articles par domaines, par lots ; un lot que l'IA ne peut pas classer reste sans domaine. */
export async function classerArticles(
  articles: { id: string; numero: string; texte: string }[],
  deps: DependancesJuridique = {}
): Promise<number> {
  const routeur = deps.routeur ?? dependancesRouteurIAParDefaut();
  let nonClasses = 0;
  for (let i = 0; i < articles.length; i += TAILLE_LOT_CLASSEMENT) {
    const lot = articles.slice(i, i + TAILLE_LOT_CLASSEMENT);
    const texte = lot.map((a, n) => `[${n + 1}] Article ${a.numero}\n${a.texte.slice(0, 2500)}`).join('\n\n');
    const r = await ia('classement-articles', PROMPT_CLASSEMENT_ARTICLES, texte,
      (x) => Array.isArray(x.classement) && typeof x.confiance === 'number' && x.confiance >= 0.6, routeur);
    const parN = new Map<number, Domaine[]>();
    if (r && Array.isArray(r.classement)) {
      for (const c of r.classement as Record<string, unknown>[]) {
        if (typeof c?.n === 'number') parN.set(c.n, domainesValides(c.domaines));
      }
    }
    const classement = lot
      .map((a, n) => ({ id: a.id, domaines: parN.get(n + 1) ?? [] }))
      .filter((c) => c.domaines.length > 0);
    nonClasses += lot.length - classement.length;
    if (classement.length) await (deps.classer ?? classerArticlesJuridiques)(classement);
  }
  return nonClasses;
}

// ---------------------------------------------------------------------------
// 2. Répondre à la question d'un autre agent
// ---------------------------------------------------------------------------

export interface QuestionJuridique {
  /** Agent qui demande, ex. « #22 ». */
  demandeur: string;
  pays: string;
  question: string;
  domaines?: Domaine[];
}

export type ReponseJuridique =
  | {
      statut: 'repondue';
      couvert: 'oui' | 'non' | 'incertain';
      reponse: string;
      articles: { reference: string; numero: string }[];
      /** Vrai tant qu'aucune règle validée par le fondateur ne fonde la réponse. */
      aValiderParLeFondateur: boolean;
      verificationId: string;
    }
  | { statut: 'sans_reponse'; raison: 'aucun_texte' | 'sans_citation'; verificationId: string }
  | { statut: 'en_attente' };

function repere(prefixe: 'A' | 'R', v: unknown, max: number): number | null {
  const m = typeof v === 'string' ? new RegExp(`^\\[?${prefixe}(\\d{1,3})\\]?$`).exec(v.trim()) : null;
  const n = m ? Number(m[1]) : NaN;
  return n >= 1 && n <= max ? n - 1 : null;
}

function reperes<T>(prefixe: 'A' | 'R', v: unknown, liste: T[]): T[] {
  if (!Array.isArray(v)) return [];
  const idx = v.map((x) => repere(prefixe, x, liste.length)).filter((n): n is number => n !== null);
  return [...new Set(idx)].map((i) => liste[i]);
}

function blocTextes(articles: ArticleJuridique[], regles: RegleJuridique[]): string {
  const a = articles.map((x, i) => `[A${i + 1}] ${x.reference}, article ${x.numero}\n${x.texte.slice(0, 3000)}`).join('\n\n');
  const r = regles.map((x, i) => `[R${i + 1}] (${x.domaine}) ${x.enonce}`).join('\n');
  return `ARTICLES\n${a}\n\nRÈGLES VALIDÉES PAR LE FONDATEUR\n${r || '(aucune)'}`;
}

export async function repondreQuestionJuridique(q: QuestionJuridique, deps: DependancesJuridique = {}): Promise<ReponseJuridique> {
  const question = sansCoordonnees(q.question.trim()).slice(0, 4000);
  const domaines = q.domaines ?? [];
  const noter = deps.noter ?? noterVerificationJuridique;
  const articles = await (deps.chercher ?? chercherArticlesJuridiques)(q.pays, question, domaines, 12);
  if (articles.length === 0) {
    const id = await noter({ demandeur: q.demandeur, pays: q.pays, question, statut: 'sans_reponse', reponse: null, articles: [], regles: [], modele: null });
    return { statut: 'sans_reponse', raison: 'aucun_texte', verificationId: id };
  }
  const regles = await (deps.regles ?? lireReglesRelues)(q.pays, domaines);

  const r = await ia('analyse-juridique', PROMPT_ANALYSE_JURIDIQUE, `PAYS : ${q.pays}\nQUESTION : ${question}\n\n${blocTextes(articles, regles)}`,
    (x) => typeof x.reponse === 'string' && Array.isArray(x.articles) && typeof x.confiance === 'number' && x.confiance >= 0.7,
    deps.routeur ?? dependancesRouteurIAParDefaut());
  if (!r) return { statut: 'en_attente' };

  const cites = reperes('A', r.articles, articles);
  const reglesCitees = reperes('R', r.regles, regles);
  const reponse = typeof r.reponse === 'string' ? r.reponse.trim().slice(0, 8000) : '';
  if (cites.length === 0 || !reponse) {
    const id = await noter({ demandeur: q.demandeur, pays: q.pays, question, statut: 'sans_reponse', reponse: null, articles: [], regles: [], modele: null });
    return { statut: 'sans_reponse', raison: 'sans_citation', verificationId: id };
  }
  const couvert = r.couvert === 'oui' || r.couvert === 'non' ? r.couvert : 'incertain';
  const id = await noter({
    demandeur: q.demandeur, pays: q.pays, question, statut: 'repondue', reponse,
    articles: cites.map((a) => a.id), regles: reglesCitees.map((x) => x.id), modele: null,
  });
  return {
    statut: 'repondue',
    couvert,
    reponse,
    articles: cites.map((a) => ({ reference: a.reference, numero: a.numero })),
    aValiderParLeFondateur: reglesCitees.length === 0,
    verificationId: id,
  };
}

// ---------------------------------------------------------------------------
// 3. Rédiger un brouillon de CGU ou de politique de confidentialité
// ---------------------------------------------------------------------------

const PLAN_DOCUMENT: Record<TypeDocumentJuridique, { titre: string; domaines: Domaine[]; requete: string }> = {
  cgu_candidat: {
    titre: "Conditions générales d'utilisation — candidats",
    domaines: ['consentement', 'information_personnes', 'droits_personnes', 'donnees_sensibles', 'transfert', 'conservation', 'securite', 'sous_traitance'],
    requete: 'consentement personne concernee donnees sensibles transfert pays tiers duree conservation droits acces rectification opposition',
  },
  cgu_recruteur: {
    titre: "Conditions générales d'utilisation — recruteurs",
    domaines: ['consentement', 'securite', 'sous_traitance', 'conservation', 'droits_personnes', 'sanctions', 'transfert'],
    requete: 'responsable du traitement sous-traitant securite confidentialite finalite conservation sanctions',
  },
  confidentialite: {
    titre: 'Politique de confidentialité',
    domaines: ['information_personnes', 'droits_personnes', 'conservation', 'transfert', 'securite', 'donnees_sensibles', 'declaration_autorite'],
    requete: 'information personne concernee droits acces rectification suppression conservation transfert autorite declaration',
  },
};

// Décisions du fondateur que tout document doit refléter (DT-011, DT-017, CLAUDE.md §2).
const EXIGENCES_COMMUNES = [
  "Les présentes conditions sont acceptées à l'inscription ; sans acceptation, aucun compte n'est créé.",
  "Les documents et le CV peuvent être analysés par des fournisseurs d'intelligence artificielle situés hors du pays (transfert de données), selon la clause d'analyse IA acceptée.",
  "Tout paiement est non remboursable ; une anomalie de paiement donne un avoir de 12 mois, jamais un remboursement.",
  "Les prix sont ceux de la grille tarifaire publiée, modifiables par la plateforme ; aucun montant n'est écrit dans ce document.",
  "La plateforme ne garantit pas l'embauche ; le recruteur reste seul décisionnaire.",
];
const EXIGENCES: Record<TypeDocumentJuridique, string[]> = {
  cgu_candidat: [
    ...EXIGENCES_COMMUNES,
    "Le CV et les pièces sont conservés au plus 2 ans.",
    "Le profil reste anonyme pour les recruteurs jusqu'à sa révélation ; le candidat ne contacte jamais un recruteur en premier.",
    "La pièce d'identité et le casier judiciaire sont des données sensibles, traitées seulement pour la certification.",
    "En s'inscrivant, le candidat accepte de recevoir des messages de la plateforme (rappels pour compléter son profil ou sa certification, conseils) au plus une fois toutes les deux semaines ; il peut les refuser à tout moment par le lien présent dans chaque message, sans effet sur son compte.",
  ],
  cgu_recruteur: [
    ...EXIGENCES_COMMUNES,
    "Le recruteur s'engage à n'utiliser les données des candidats révélés que pour le recrutement visé, à ne pas les céder, à les garder en sécurité et à les supprimer à la fin du recrutement.",
    "Le recruteur ne contourne pas l'anonymat et ne publie aucune coordonnée dans ses commentaires, filtrés avant livraison.",
    "L'entreprise est certifiée après confirmation de son identifiant fiscal ou de son registre du commerce sur le site officiel de son pays, et revérifiée régulièrement ; sans cette confirmation, sa demande reste en attente. Une ONG ou une association est certifiée sur son agrément (ou procès-verbal) et ses statuts.",
  ],
  confidentialite: [
    ...EXIGENCES_COMMUNES,
    "Le CV et les pièces sont conservés au plus 2 ans.",
    "Les personnes peuvent exercer leurs droits par le contact [À COMPLÉTER].",
  ],
};

const MONTANT = /\d[\d\s.]*\s?(?:F\s?CFA|FCFA|XOF|francs?\s+CFA|F)\b/gi;

export type IssueRedaction =
  | { statut: 'brouillon'; id: string; version: number; sections: number; sectionsSansCitation: number }
  | { statut: 'sans_source' }
  | { statut: 'en_attente' };

export async function redigerBrouillonDocument(
  type: TypeDocumentJuridique,
  pays: string,
  deps: DependancesJuridique = {}
): Promise<IssueRedaction> {
  const plan = PLAN_DOCUMENT[type];
  const articles = await (deps.chercher ?? chercherArticlesJuridiques)(pays, plan.requete, plan.domaines, 40);
  if (articles.length === 0) return { statut: 'sans_source' };
  const regles = await (deps.regles ?? lireReglesRelues)(pays, plan.domaines);

  const r = await ia('redaction-juridique', PROMPT_REDACTION_JURIDIQUE,
    `DOCUMENT : ${plan.titre}\nPAYS : ${pays}\n\nEXIGENCES DE LA PLATEFORME\n${EXIGENCES[type].map((e) => `- ${e}`).join('\n')}\n\n${blocTextes(articles, regles)}`,
    (x) => Array.isArray(x.sections) && x.sections.length > 0 && typeof x.confiance === 'number' && x.confiance >= 0.7,
    deps.routeur ?? dependancesRouteurIAParDefaut());
  if (!r) return { statut: 'en_attente' };

  const sections = (r.sections as Record<string, unknown>[])
    .filter((s) => typeof s?.titre === 'string' && typeof s?.texte === 'string' && s.texte.trim())
    .slice(0, 40)
    .map((s) => ({
      titre: (s.titre as string).trim().slice(0, 200),
      texte: (s.texte as string).trim().slice(0, 8000).replace(MONTANT, '[montant : voir la grille tarifaire]'),
      articles: reperes('A', s.articles, articles),
      regles: reperes('R', s.regles, regles),
    }));
  if (!sections.some((s) => s.articles.length > 0)) return { statut: 'en_attente' };

  const corps = sections.map((s, i) => {
    const fondements = s.articles.length
      ? `Fondements : ${s.articles.map((a) => `${a.reference}, art. ${a.numero}`).join(' ; ')}`
      : 'Fondements : aucun article cité (clause pratique, à vérifier par le fondateur)';
    return `## ${i + 1}. ${s.titre}\n\n${s.texte}\n\n_${fondements}_`;
  });
  const texte = [
    `# ${plan.titre} (${pays})`,
    'BROUILLON produit automatiquement — à valider par le fondateur avant toute publication.',
    ...corps,
  ].join('\n\n');

  const tousArticles = [...new Set(sections.flatMap((s) => s.articles.map((a) => a.id)))];
  const toutesRegles = [...new Set(sections.flatMap((s) => s.regles.map((x) => x.id)))];
  const d = await (deps.enregistrer ?? enregistrerBrouillonJuridique)({ type, pays, texte, articles: tousArticles, regles: toutesRegles, modele: null });
  return {
    statut: 'brouillon',
    id: d.id,
    version: d.version,
    sections: sections.length,
    sectionsSansCitation: sections.filter((s) => s.articles.length === 0).length,
  };
}
