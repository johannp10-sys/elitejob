import {
  ajouterServiceOfficielDecouvert,
  lireNomPays,
  lireServicesOfficiels,
  type ServiceOfficiel,
} from '../../transversal/agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_VERIFICATION_IFU,
  PROMPT_VERIFICATION_REGISTRE,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { domaineDe, rechercheWebParDefaut, surDomaine, type SourceRechercheWeb } from '../../transversal/recherche-web';
import { normaliserTexte } from '../../../shared/normalisation';
import type { PaysCode } from '../../../shared/types';
import { champIdu, champRccm, formulaireDeVerification, NUMERO_INCONNU, requeteurParDefaut, soumettreNumero, type Requeteur } from './formulaire';
import { ficheOfficielle, nettoyer, nomSimplifie, type FicheLue } from './fiche-officielle';
import { classerStatut, mentionneFinActivite } from './statut-affiche';
import { texteBrut } from '../../sourcing/agent-24-sourcing/flux';

// Vérification de l'IFU en ligne, par pays (Agent #6 ; décision du fondateur du 17/12/2026 : la
// vérification du numéro IFU existe en ligne dans l'espace francophone). Ordre :
//  1. lien de vérification imprimé sur l'attestation (ou dans son code QR), s'il mène à la page de
//     vérification déjà connue du pays (jamais une autre page, même gouvernementale : l'entreprise
//     écrit elle-même l'attestation, et une page de recherche peut répéter ce qu'on lui envoie) ;
//  2. page de vérification de l'administration du pays (table services_officiels) : le numéro y
//     est saisi et la fiche affichée est lue ;
//  3. pays sans page connue : l'orchestrateur la cherche (recherche web), en n'acceptant qu'un
//     domaine gouvernemental du pays ou un site officiel déjà connu, qui a bien un formulaire.
//  4. si le site fiscal n'a rien pu dire (absent, en panne, test anti-robot), registre officiel des
//     entreprises du pays (RCCM de l'OHADA, fichier national du Burkina Faso, annuaire IDU) : le numéro
//     donné par l'entreprise y est cherché ; affiché à son nom = « registre_actif » (le numéro fiscal
//     reste contrôlé sur l'attestation seulement).
// Règle du fondateur (25/12/2026) : une entreprise se vérifie par son NUMÉRO officiel, confirmé par
// le site officiel. Le nom est un contrôle en plus ; seul, il ne certifie jamais (DT-065).
// L'IA lit la page de résultat ; le code vérifie que le numéro et la dénomination y figurent
// réellement et que ce sont ceux de l'entreprise : cela suffit (décision du fondateur, 25/12/2026,
// DT-066). Le statut affiché ne bloque que s'il dit clairement la fin d'activité (statut-affiche.ts) ;
// il est rapporté pour l'administrateur. Seul le numéro fiscal de l'entreprise part : jamais
// une donnée de candidat.

export type StatutIfuEnLigne =
  | 'actif'
  | 'desactive'
  | 'non_confirme'
  | 'sans_service'
  | 'non_disponible'
  | 'registre_actif'
  | 'registre_introuvable'
  | 'rccm_manquant';

/** Statut de l'entreprise tel qu'affiché par le site officiel (vu de l'administrateur seulement). */
export interface StatutSite {
  texte: string;
  /** Terme inconnu : à regarder par l'administrateur. */
  aVerifier: boolean;
  domaine: string;
}

export interface ResultatEnLigne {
  statut: StatutIfuEnLigne;
  statutSite?: StatutSite;
  /** Rien de sûr, mais la page parle d'une fin d'activité : ne pas se contenter d'une autre confirmation. */
  finPossible?: boolean;
  /** « actif » seulement : le registre officiel a confirmé lui aussi le numéro donné. */
  registreConfirme?: boolean;
}

export interface ContexteIfu {
  /** Dénomination déclarée par l'entreprise. */
  denomination?: string;
  /** Lien de vérification lu sur l'attestation. */
  lienVerification?: string;
  /** Numéro donné par l'entreprise pour le registre officiel du pays (RCCM, ou IDU en Côte d'Ivoire). */
  rccm?: string;
}

export interface VerificateurIfuEnLigne {
  verifier(pays: PaysCode, ifu: string, contexte?: ContexteIfu): Promise<ResultatEnLigne>;
}

/** Aucune vérification en ligne (tests) : le dossier reste en attente. */
export const verificateurIfuNonBranche: VerificateurIfuEnLigne = {
  async verifier() {
    return { statut: 'non_disponible' };
  },
};

export function denominationsConcordent(a: string | undefined, b: string | undefined): boolean {
  // Sans espaces : « A.B. Conseil » et « A B Conseil » sont le même nom.
  const x = nomSimplifie(a).replace(/ /g, '');
  const y = nomSimplifie(b).replace(/ /g, '');
  return x !== '' && x === y;
}

const alnum = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Le texte rapporté par l'IA figure réellement sur la page (accents, casse et ponctuation ignorés). */
function figureSur(page: string, valeur: string): boolean {
  const v = alnum(normaliserTexte(valeur) ?? '');
  return v !== '' && alnum(normaliserTexte(page) ?? '').includes(v);
}

/**
 * Sites officiels communs à plusieurs pays, acceptés bien qu'ils ne soient pas en .gouv ou .gov :
 * le portail RCCM de l'OHADA (Fichier régional tenu par la CCJA, 17 États membres).
 */
export const DOMAINES_OFFICIELS_REGIONAUX = ['rccm.ohada.org'];

/** Domaine gouvernemental du pays (ex. « dgi.gouv.ci », « dgi.gouv.ml »), ou site officiel régional. */
export function domaineGouvernemental(domaine: string, pays: string): boolean {
  const cc = pays.toLowerCase();
  return domaine.endsWith(`.gouv.${cc}`) || domaine.endsWith(`.gov.${cc}`) || DOMAINES_OFFICIELS_REGIONAUX.includes(domaine);
}

type JugementRegistre = 'registre_actif' | 'registre_introuvable' | 'desactive' | 'non_disponible';

/** Ce que la page a permis de conclure, avec le statut qu'elle affiche. */
interface Conclusion<J extends StatutIfuEnLigne> {
  statut: J;
  statutLu?: { texte: string; aVerifier: boolean };
  finPossible?: boolean;
}

/**
 * Entreprise trouvée (numéro et nom contrôlés) : seul un terme clair de fin d'activité bloque. L'IA est
 * contrôlée par la page dans les deux sens : fin d'activité inventée, ou oubliée = en attente, sans
 * chercher ailleurs une confirmation que cette page met en doute.
 */
function conclure<J extends StatutIfuEnLigne>(
  trouvee: J,
  statutRapporte: unknown,
  page: string,
  fiche: FicheLue,
  passages: string[],
  nom: string
): Conclusion<J | 'desactive' | 'non_disponible'> {
  const texte = typeof statutRapporte === 'string' ? statutRapporte.trim().slice(0, 200) : '';
  const surPage = texte !== '' && figureSur(page, texte);
  const classe = texte === '' ? null : classerStatut(texte);
  if (classe === 'fin_activite') return figureSur(fiche.texte, texte) ? { statut: 'desactive', statutLu: { texte, aVerifier: false } } : { statut: 'non_disponible', finPossible: true };
  // Fiche sur une ligne : les lignes voisines sont celles d'autres entreprises.
  if (parleDeFin([fiche.texte, ...(fiche.surUneLigne ? [] : passages)], nom)) return { statut: 'non_disponible', finPossible: true };
  return surPage ? { statut: trouvee, statutLu: { texte, aVerifier: classe === 'inconnu' } } : { statut: trouvee };
}

/** Une fin d'activité est écrite, ailleurs que dans le nom de l'entreprise. */
const parleDeFin = (textes: string[], nom: string) =>
  textes.some((t) => mentionneFinActivite(nettoyer(t).split(nettoyer(nom) || '\n').join(' ')));

/** Fiche non reconnue : on cherche ailleurs, sauf si l'IA ou la page parle d'une fin d'activité. */
function sansFiche(statutRapporte: unknown, passages: string[], nom: string): Conclusion<'non_disponible'> | null {
  const dite = typeof statutRapporte === 'string' && classerStatut(statutRapporte) === 'fin_activite';
  return dite || parleDeFin(passages, nom) ? { statut: 'non_disponible', finPossible: true } : null;
}

async function jugerRegistre(
  page: string,
  pays: string,
  rccm: string,
  denomination: string,
  routeur: DependancesRouteurIA
): Promise<Conclusion<JugementRegistre> | null> {
  const texte = texteBrut(page).slice(0, 15_000);
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'verification-registre',
        agent: '#6',
        candidatId: null,
        prompt: PROMPT_VERIFICATION_REGISTRE,
        contenu: { texte: `NUMÉRO RECHERCHÉ : ${rccm}\nPAYS : ${pays}\n\nPAGE DU REGISTRE\n${texte}` },
        suffisant: (x) => x.trouve === true || x.trouve === false || x.trouve === null,
      },
      routeur
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return null;
    throw erreur;
  }
  if (r.trouve === false) return { statut: 'registre_introuvable' };
  if (r.trouve !== true || typeof r.denomination !== 'string' || typeof r.numeroRccm !== 'string') return null;
  // Le code contrôle ce que l'IA rapporte : le numéro donné par l'entreprise, du pays, sur la page ;
  // puis le nom, pour qu'on ne se serve pas du numéro d'une autre entreprise.
  const numero = alnum(rccm);
  if (alnum(r.numeroRccm) !== numero) return null;
  if (!codesRccm(pays).some((c) => numero.startsWith(c)) || numero.length < 8) return null;
  const lignes = autourDuNumero(texte, numero);
  if (lignes.length === 0) return null;
  if (!denominationsConcordent(r.denomination, denomination)) return { statut: 'registre_introuvable' };
  const nom = r.denomination;
  // Point 35 (DT-067) : numéro exact et nom complet sur la même fiche.
  const fiche = ficheOfficielle(page, numero, nom);
  if (fiche === null) return sansFiche(r.statut, lignes, nom);
  return conclure('registre_actif', r.statut, texte, fiche, lignes, nom);
}

export interface DependancesIfuEnLigne {
  services?: (pays: string) => Promise<ServiceOfficiel[]>;
  ajouterService?: (pays: string, domaine: string, url: string) => Promise<void>;
  nomPays?: (pays: string) => Promise<string>;
  /** Recherche web pour trouver la page d'un pays ; null : aucune recherche. */
  recherche?: SourceRechercheWeb | null;
  requeteur?: Requeteur;
  routeur?: DependancesRouteurIA;
}

/** Numéro IDU de Côte d'Ivoire, tel que l'annuaire l'affiche : « CI-2002-0000094 T ». */
export function estNumeroIdu(numero: string): boolean {
  return /^CI-\d{4}-\d{7} [A-Z]$/.test(numero);
}

function contientLeNom(url: string, denomination: string | undefined): boolean {
  const nom = nomSimplifie(denomination);
  if (nom === '') return true;
  try {
    return figureSur(decodeURIComponent(url.replace(/\+/g, ' ')), nom);
  } catch {
    return true;
  }
}

/** Codes du pays en tête d'un numéro RCCM : les numéros anciens du Niger commencent par « NI ». */
export function codesRccm(pays: string): string[] {
  const p = pays.toUpperCase();
  return p === 'NE' ? ['NE', 'NI'] : [p];
}

/** Passages de la page autour de ce numéro exact (jamais un numéro plus long qui le contient). */
function autourDuNumero(page: string, numero: string): string[] {
  const t = page.toUpperCase();
  const motif = new RegExp(`(?<![A-Z0-9])${[...numero].join('[^A-Z0-9]*')}(?![0-9])`, 'g');
  return [...t.matchAll(motif)].map((m) => page.slice(Math.max(0, m.index - 300), m.index + m[0].length + 300));
}

/**
 * L'adresse est la page de vérification connue, ou une page rangée dessous (référence, numéro).
 * Quand la page connue est l'accueil du site, tout le site serait « dessous » : seul l'accueil passe.
 * Quand elle est choisie par un paramètre (index.php?page=…), le lien doit porter le même.
 */
function sousPageConnue(url: string, pageConnue: string): boolean {
  try {
    const [u, p] = [new URL(url), new URL(pageConnue)];
    const base = p.pathname.replace(/\/+$/, '');
    if (/%2f|%5c/i.test(u.pathname) || (base === '' && (u.pathname !== '/' || u.search !== ''))) return false;
    if ([...new Set(p.searchParams.keys())].some((k) => u.searchParams.getAll(k).join('\n') !== p.searchParams.getAll(k).join('\n'))) return false;
    return domaineDe(url) !== null && domaineDe(url) === domaineDe(pageConnue) && u.port === p.port &&
      u.username === '' && (u.pathname === base || u.pathname.startsWith(`${base}/`));
  } catch {
    return false;
  }
}

type Jugement = 'actif' | 'desactive' | 'non_confirme' | 'non_disponible';

/** Numéro à chercher et à garder : au Niger, la lettre du régime (« 94/R ») ne fait pas partie du NIF. */
export function numeroFiscal(ifu: string, pays: string): string {
  return (pays === 'NE' && /^\s*(\d{1,7})\s*[/-]?\s*[A-Z]?\s*$/i.exec(ifu)?.[1]) || ifu;
}

async function juger(page: string, ifu: string, contexte: ContexteIfu, routeur: DependancesRouteurIA): Promise<Conclusion<Jugement> | null> {
  const texte = texteBrut(page).slice(0, 15_000);
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'verification-ifu',
        agent: '#6',
        candidatId: null,
        prompt: PROMPT_VERIFICATION_IFU,
        contenu: { texte: `NUMÉRO RECHERCHÉ : ${ifu}\n\nPAGE DU SITE OFFICIEL\n${texte}` },
        suffisant: (x) => x.trouve === true || x.trouve === false || x.trouve === null,
      },
      routeur
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return null;
    throw erreur;
  }
  if (r.trouve === false) return { statut: 'non_confirme' };
  if (r.trouve !== true) return null;
  // Le numéro doit réellement figurer sur la page et sur la fiche lue.
  const numero = alnum(ifu);
  const passages = autourDuNumero(texte, numero);
  if (numero === '' || passages.length === 0) return null;
  if (typeof r.numeroAffiche !== 'string' || alnum(r.numeroAffiche) !== numero) return null;
  const nomAffiche = typeof r.denomination === 'string' ? r.denomination.trim() : '';
  if (contexte.denomination && nomAffiche && !denominationsConcordent(nomAffiche, contexte.denomination)) return { statut: 'non_confirme' };
  // Point 35 (DT-067) : numéro exact et nom complet sur la même fiche.
  if (!contexte.denomination) return null;
  const fiche = ficheOfficielle(page, numero, nomAffiche);
  if (fiche === null) return sansFiche(r.statut, passages, nomAffiche);
  return conclure('actif', r.statut, texte, fiche, passages, nomAffiche);
}

export function creerVerificateurIfuOfficiel(deps: DependancesIfuEnLigne = {}): VerificateurIfuEnLigne {
  const requeteur = deps.requeteur ?? requeteurParDefaut;
  return {
    async verifier(pays, ifuLu, contexte = {}) {
      const ifu = numeroFiscal(ifuLu, pays);
      const routeur = deps.routeur ?? dependancesRouteurIAParDefaut();
      let services: ServiceOfficiel[];
      try {
        services = await (deps.services ?? lireServicesOfficiels)(pays);
      } catch {
        return { statut: 'non_disponible' };
      }
      const domainesConnus = services.map((s) => s.domaine);
      const officiel = (url: string) => {
        const d = domaineDe(url);
        return d !== null && (surDomaine(url, domainesConnus) || domaineGouvernemental(d, pays));
      };

      let pages = services.filter((s) => s.type === 'verification_ifu' && s.urlVerification).map((s) => s.urlVerification as string);
      const pageDeVerification = (url: string) => pages.some((p) => sousPageConnue(url, p));

      const resultat = <J extends StatutIfuEnLigne>(c: Conclusion<J>, url: string): ResultatEnLigne => ({
        statut: c.statut,
        ...(c.finPossible ? { finPossible: true } : {}),
        ...(c.statutLu ? { statutSite: { ...c.statutLu, domaine: domaineDe(url) ?? '' } } : {}),
      });

      const registres = services
        .filter((s) => s.type === 'registre_entreprises' && s.urlVerification)
        .map((s) => s.urlVerification as string);
      const chercherAuRegistre = async (rccm: string, denomination: string): Promise<ResultatEnLigne> => {
        // Le fichier national du Burkina Faso écrit ses numéros sans tirets, et ne trouve qu'ainsi.
        const saisie = pays === 'BF' ? alnum(rccm) : rccm;
        for (const url of registres) {
          try {
            const reponse = await soumettreNumero(url, saisie, officiel, requeteur, estNumeroIdu(rccm) ? champIdu : champRccm);
            if (reponse === null) continue;
            if (reponse === NUMERO_INCONNU) return { statut: 'registre_introuvable' };
            const j = await jugerRegistre(reponse, pays, rccm, denomination, routeur);
            if (j) return resultat(j, url);
          } catch {
            continue;
          }
        }
        return { statut: 'non_disponible' };
      };
      // Confirmée par les impôts : cela suffit. Le numéro du registre, s'il est donné, est contrôlé aussi :
      // confirmé, il est gardé (un seul compte par entreprise) ; une fin d'activité affichée bloque.
      const completer = async (fiscal: ResultatEnLigne): Promise<ResultatEnLigne> => {
        if (fiscal.statut !== 'actif' || !contexte.rccm || !contexte.denomination) return fiscal;
        const registre = await chercherAuRegistre(contexte.rccm, contexte.denomination);
        if (registre.statut === 'desactive' || registre.finPossible) return registre;
        return registre.statut === 'registre_actif' ? { ...fiscal, registreConfirme: true } : fiscal;
      };

      // 1. Lien imprimé sur l'attestation. Une page de recherche répète ce qu'on lui envoie : un lien
      //    qui contient déjà le nom de l'entreprise ne prouverait rien.
      if (contexte.lienVerification && pageDeVerification(contexte.lienVerification) && !contientLeNom(contexte.lienVerification, contexte.denomination)) {
        try {
          const page = await requeteur(contexte.lienVerification);
          if (page.status < 400 && pageDeVerification(page.url)) {
            const j = await juger(page.texte, ifu, contexte, routeur);
            if (j && j.statut !== 'non_confirme') return await completer(resultat(j, page.url));
          }
        } catch {
          // on passe à la page de vérification du pays
        }
      }

      // 2. Page de vérification du pays (ou 3. trouvée par recherche).
      if (pages.length === 0 && registres.length === 0) {
        const recherche = deps.recherche === undefined ? rechercheWebParDefaut() : deps.recherche;
        if (!recherche) return { statut: 'sans_service' };
        try {
          const trouvee = await chercherPageVerification(pays, await (deps.nomPays ?? lireNomPays)(pays), officiel, recherche, requeteur);
          if (!trouvee) return { statut: 'sans_service' };
          await (deps.ajouterService ?? ajouterServiceOfficielDecouvert)(pays, domaineDe(trouvee) ?? '', trouvee);
          pages = [trouvee];
        } catch {
          return { statut: 'non_disponible' };
        }
      }
      for (const url of pages) {
        try {
          const reponse = await soumettreNumero(url, ifu, officiel, requeteur);
          if (reponse === null) continue;
          if (reponse === NUMERO_INCONNU) return { statut: 'non_confirme' };
          const j = await juger(reponse, ifu, contexte, routeur);
          if (j) return await completer(resultat(j, url));
        } catch {
          continue;
        }
      }

      // 4. Registre officiel des entreprises, quand le site fiscal n'a rien pu dire.
      if (registres.length === 0) return { statut: 'non_disponible' };
      if (!contexte.rccm) return { statut: 'rccm_manquant' };
      if (!contexte.denomination) return { statut: 'non_disponible' };
      return chercherAuRegistre(contexte.rccm, contexte.denomination);
    },
  };
}

/** Page officielle de vérification d'un numéro fiscal, trouvée par recherche web, ou null. */
export async function chercherPageVerification(
  pays: string,
  nomPays: string,
  officiel: (url: string) => boolean,
  recherche: SourceRechercheWeb,
  requeteur: Requeteur
): Promise<string | null> {
  const resultats = await recherche.rechercher(`vérification numéro IFU NIF contribuable en ligne impôts ${nomPays}`, { maxResultats: 10 });
  for (const r of resultats) {
    if (!officiel(r.url)) continue;
    const t = `${r.titre} ${r.extrait}`;
    if (!/v[ée]rifi/i.test(t) || !/(ifu|nif|ncc|ninea|contribuable|identifiant fiscal|immatriculation)/i.test(t)) continue;
    try {
      const page = await requeteur(r.url);
      if (page.status < 400 && officiel(page.url) && formulaireDeVerification(page.texte, page.url)) return page.url;
    } catch {
      continue;
    }
  }
  return null;
}
