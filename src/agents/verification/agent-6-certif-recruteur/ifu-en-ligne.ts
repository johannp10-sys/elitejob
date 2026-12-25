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
import { champRccm, formulaireDeVerification, requeteurParDefaut, soumettreNumero, type Requeteur } from './formulaire';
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
//  4. pays sans page de vérification fiscale mais avec une page publique du registre du commerce
//     (portail RCCM de l'OHADA, demande du fondateur) : le numéro RCCM donné par l'entreprise y est
//     cherché ; ce numéro affiché, à son nom et immatriculé = « registre_actif » (le numéro fiscal
//     reste contrôlé sur l'attestation seulement).
// Règle du fondateur (25/12/2026) : une entreprise se vérifie par son NUMÉRO officiel, confirmé par
// le site officiel. Le nom est un contrôle en plus ; seul, il ne certifie jamais (DT-065).
// L'IA lit la page de résultat ; le code vérifie que le numéro et la dénomination y figurent
// réellement, que ce sont ceux de l'entreprise et que l'activité est affirmée. S'il manque une de
// ces preuves, rien n'est confirmé (point 35, DT-064). Seul le numéro fiscal de l'entreprise part : jamais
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

export interface ContexteIfu {
  /** Dénomination déclarée par l'entreprise. */
  denomination?: string;
  /** Lien de vérification lu sur l'attestation. */
  lienVerification?: string;
  /** Numéro RCCM donné par l'entreprise (pays vérifiés au registre du commerce). */
  rccm?: string;
}

export interface VerificateurIfuEnLigne {
  verifier(pays: PaysCode, ifu: string, contexte?: ContexteIfu): Promise<StatutIfuEnLigne>;
}

/** Aucune vérification en ligne (tests) : le dossier reste en attente. */
export const verificateurIfuNonBranche: VerificateurIfuEnLigne = {
  async verifier() {
    return 'non_disponible';
  },
};

const MOTS_FORME = /\b(sarl|sa|sas|sasu|suarl|snc|scs|gie|ets|etablissements?|societe|ste|groupe|cie|compagnie|et)\b/g;

export function denominationsConcordent(a: string | undefined, b: string | undefined): boolean {
  const simplifier = (t: string | undefined) =>
    (normaliserTexte((t ?? '').replace(/[.,'’&()-]/g, ' ')) ?? '').replace(MOTS_FORME, ' ').replace(/\s+/g, ' ').trim();
  const x = simplifier(a);
  const y = simplifier(b);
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

type JugementRegistre = 'registre_actif' | 'registre_introuvable' | 'desactive' | null;

async function jugerRegistre(
  page: string,
  pays: string,
  rccm: string,
  denomination: string,
  routeur: DependancesRouteurIA
): Promise<JugementRegistre> {
  const texte = texteBrut(page).slice(0, 15_000);
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'verification-registre',
        agent: '#6',
        candidatId: null,
        prompt: PROMPT_VERIFICATION_REGISTRE,
        contenu: { texte: `NUMÉRO RCCM RECHERCHÉ : ${rccm}\nPAYS : ${pays}\n\nPAGE DU REGISTRE\n${texte}` },
        suffisant: (x) => x.trouve === true || x.trouve === false || x.trouve === null,
      },
      routeur
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return null;
    throw erreur;
  }
  if (r.trouve === false) return 'registre_introuvable';
  if (r.trouve !== true || typeof r.denomination !== 'string' || typeof r.numeroRccm !== 'string') return null;
  // Le code contrôle ce que l'IA rapporte : le numéro donné par l'entreprise, du pays, sur la page ;
  // puis le nom, pour qu'on ne se serve pas du numéro d'une autre entreprise.
  const numero = alnum(rccm);
  if (alnum(r.numeroRccm) !== numero) return null;
  if (!codesRccm(pays).some((c) => numero.startsWith(c)) || numero.length < 8) return null;
  const lignes = autourDuNumero(texte, numero);
  if (lignes.length === 0) return null;
  if (!denominationsConcordent(r.denomination, denomination)) return 'registre_introuvable';
  const nom = r.denomination;
  if (!lignes.some((l) => figureSur(l, nom))) return null;
  if (r.actif === false) return 'desactive';
  // Point 35 : une immatriculation que la page ne dit pas en cours n'est pas une preuve.
  return r.actif === true ? 'registre_actif' : null;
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

type Jugement = 'actif' | 'desactive' | 'non_confirme' | null;

async function juger(page: string, ifu: string, contexte: ContexteIfu, routeur: DependancesRouteurIA): Promise<Jugement> {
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
  if (r.trouve === false) return 'non_confirme';
  if (r.trouve !== true) return null;
  // Le numéro doit réellement figurer sur la page et sur la fiche lue.
  const numero = alnum(ifu);
  if (numero.length < 5 || !alnum(texte).includes(numero)) return null;
  if (typeof r.numeroAffiche !== 'string' || alnum(r.numeroAffiche) !== numero) return null;
  const nomAffiche = typeof r.denomination === 'string' ? r.denomination.trim() : '';
  if (contexte.denomination && nomAffiche && !denominationsConcordent(nomAffiche, contexte.denomination)) return 'non_confirme';
  if (r.actif === false) return 'desactive';
  // Point 35 : « actif » exige le nom de l'entreprise, lu sur la page, et une activité affirmée.
  if (!contexte.denomination || !figureSur(texte, nomAffiche)) return null;
  return r.actif === true ? 'actif' : null;
}

export function creerVerificateurIfuOfficiel(deps: DependancesIfuEnLigne = {}): VerificateurIfuEnLigne {
  const requeteur = deps.requeteur ?? requeteurParDefaut;
  return {
    async verifier(pays, ifu, contexte = {}) {
      const routeur = deps.routeur ?? dependancesRouteurIAParDefaut();
      let services: ServiceOfficiel[];
      try {
        services = await (deps.services ?? lireServicesOfficiels)(pays);
      } catch {
        return 'non_disponible';
      }
      const domainesConnus = services.map((s) => s.domaine);
      const officiel = (url: string) => {
        const d = domaineDe(url);
        return d !== null && (surDomaine(url, domainesConnus) || domaineGouvernemental(d, pays));
      };

      let pages = services.filter((s) => s.type === 'verification_ifu' && s.urlVerification).map((s) => s.urlVerification as string);
      const pageDeVerification = (url: string) => pages.some((p) => sousPageConnue(url, p));

      // 1. Lien imprimé sur l'attestation.
      if (contexte.lienVerification && pageDeVerification(contexte.lienVerification)) {
        try {
          const page = await requeteur(contexte.lienVerification);
          if (page.status < 400 && pageDeVerification(page.url)) {
            const j = await juger(page.texte, ifu, contexte, routeur);
            if (j === 'actif' || j === 'desactive') return j;
          }
        } catch {
          // on passe à la page de vérification du pays
        }
      }

      // 2. Page de vérification du pays (ou 3. trouvée par recherche, ou 4. registre du commerce).
      const registres = services
        .filter((s) => s.type === 'registre_entreprises' && s.urlVerification)
        .map((s) => s.urlVerification as string);
      if (pages.length === 0 && registres.length > 0) {
        if (!contexte.rccm) return 'rccm_manquant';
        if (!contexte.denomination) return 'non_disponible';
        for (const url of registres) {
          try {
            const reponse = await soumettreNumero(url, contexte.rccm, officiel, requeteur, champRccm);
            if (reponse === null) continue;
            const j = await jugerRegistre(reponse, pays, contexte.rccm, contexte.denomination, routeur);
            if (j) return j;
          } catch {
            continue;
          }
        }
        return 'non_disponible';
      }
      if (pages.length === 0) {
        const recherche = deps.recherche === undefined ? rechercheWebParDefaut() : deps.recherche;
        if (!recherche) return 'sans_service';
        try {
          const trouvee = await chercherPageVerification(pays, await (deps.nomPays ?? lireNomPays)(pays), officiel, recherche, requeteur);
          if (!trouvee) return 'sans_service';
          await (deps.ajouterService ?? ajouterServiceOfficielDecouvert)(pays, domaineDe(trouvee) ?? '', trouvee);
          pages = [trouvee];
        } catch {
          return 'non_disponible';
        }
      }
      for (const url of pages) {
        try {
          const reponse = await soumettreNumero(url, ifu, officiel, requeteur);
          if (reponse === null) continue;
          const j = await juger(reponse, ifu, contexte, routeur);
          if (j) return j;
        } catch {
          continue;
        }
      }
      return 'non_disponible';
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
