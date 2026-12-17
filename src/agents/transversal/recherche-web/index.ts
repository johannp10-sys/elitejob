// Recherche web et lecture de pages publiques (décision du fondateur, 17/12/2026 : « une simple
// recherche suffit »). Point de passage unique vers le fournisseur de recherche (Tavily) : seul
// ce module connaît son adresse et le nom de sa clé. Sans clé, l'accès libre de Tavily est
// utilisé (gratuit, sans compte, débit limité) ; avec la variable TAVILY_API_KEY, définie par le
// fondateur sur le serveur, le compte gratuit (1 000 recherches par mois) prend le relais.
// Seuls des textes publics partent (nom d'entreprise, numéro fiscal, pays) : jamais une donnée
// de candidat. Utilisé par #5 (employeurs), #6 (IFU) et #24 (sites d'offres).

export interface ResultatRecherche {
  titre: string;
  url: string;
  extrait: string;
}

export interface OptionsRecherche {
  /** Domaines autorisés (ex. sites officiels d'un pays). */
  domaines?: string[];
  /** Domaines exclus (ex. réseaux sociaux). */
  domainesExclus?: string[];
  maxResultats?: number;
}

export interface PageLue {
  url: string;
  texte: string;
}

export interface SourceRechercheWeb {
  rechercher(requete: string, options?: OptionsRecherche): Promise<ResultatRecherche[]>;
}

export interface LecteurPages {
  /** Texte des pages (20 au plus par appel) ; une page illisible est simplement absente. */
  lire(urls: string[]): Promise<PageLue[]>;
}

const API = 'https://api.tavily.com';
const DELAI_MS = 30_000;
const TAILLE_MAX_PAGE = 60_000;

type Fetch = typeof fetch;

function entetes(): Record<string, string> {
  const cle = process.env['TAVILY_API_KEY']?.trim();
  return cle
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${cle}` }
    : { 'Content-Type': 'application/json', 'X-Tavily-Access-Mode': 'keyless' };
}

function httpsSeulement(u: unknown): u is string {
  return typeof u === 'string' && /^https:\/\/[^\s]+$/i.test(u) && u.length <= 1000;
}

async function appeler(chemin: string, corps: Record<string, unknown>, f: Fetch): Promise<Record<string, unknown>> {
  const reponse = await f(`${API}${chemin}`, {
    method: 'POST',
    headers: entetes(),
    body: JSON.stringify(corps),
    signal: AbortSignal.timeout(DELAI_MS),
  });
  // Message d'erreur sans le contenu de la requête ni la clé.
  if (!reponse.ok) throw new Error(`Recherche web indisponible (${reponse.status})`);
  const json = (await reponse.json()) as unknown;
  return typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
}

export function creerRechercheWeb(f: Fetch = fetch): SourceRechercheWeb & LecteurPages {
  return {
    async rechercher(requete, options = {}) {
      const corps: Record<string, unknown> = {
        query: requete.slice(0, 400),
        search_depth: 'basic',
        max_results: Math.min(Math.max(options.maxResultats ?? 8, 1), 20),
      };
      if (options.domaines?.length) corps.include_domains = options.domaines.slice(0, 50);
      if (options.domainesExclus?.length) corps.exclude_domains = options.domainesExclus.slice(0, 50);
      const json = await appeler('/search', corps, f);
      const resultats = Array.isArray(json.results) ? json.results : [];
      return resultats
        .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
        .filter((r) => httpsSeulement(r.url))
        .map((r) => ({
          titre: typeof r.title === 'string' ? r.title.slice(0, 300) : '',
          url: r.url as string,
          extrait: typeof r.content === 'string' ? r.content.slice(0, 1500) : '',
        }));
    },
    async lire(urls) {
      const valides = [...new Set(urls.filter(httpsSeulement))].slice(0, 20);
      if (valides.length === 0) return [];
      const json = await appeler('/extract', { urls: valides, extract_depth: 'basic', format: 'text' }, f);
      const resultats = Array.isArray(json.results) ? json.results : [];
      const demandees = new Set(valides);
      return resultats
        .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
        .filter((r) => httpsSeulement(r.url) && demandees.has(r.url) && typeof r.raw_content === 'string')
        .map((r) => ({ url: r.url as string, texte: (r.raw_content as string).slice(0, TAILLE_MAX_PAGE) }));
    },
  };
}

let parDefaut: (SourceRechercheWeb & LecteurPages) | null = null;

/** Recherche web du serveur (accès libre sans clé, compte gratuit avec TAVILY_API_KEY). */
export function rechercheWebParDefaut(): SourceRechercheWeb & LecteurPages {
  parDefaut ??= creerRechercheWeb();
  return parDefaut;
}

/** Domaine d'une adresse https, en minuscules, sans « www. » ; null si l'adresse est invalide. */
export function domaineDe(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Vrai si l'adresse est sur l'un des domaines (ou un de leurs sous-domaines). */
export function surDomaine(url: string, domaines: string[]): boolean {
  const d = domaineDe(url);
  if (!d) return false;
  return domaines.some((x) => {
    const y = x.toLowerCase().replace(/^www\./, '');
    return d === y || d.endsWith(`.${y}`);
  });
}

/** Réseaux sociaux : jamais lus (conditions d'utilisation). */
export const RESEAUX_SOCIAUX = [
  'facebook.com', 'linkedin.com', 'twitter.com', 'x.com', 'instagram.com', 'tiktok.com', 'youtube.com', 'whatsapp.com', 'telegram.org', 't.me',
];
