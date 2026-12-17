// Lecture d'un flux d'offres RSS 2.0 ou Atom (Agent #24, DT-034). Pas de
// navigateur ni d'exécution de script : seul le flux publié par le site est lu.

export interface OffreBrute {
  titre: string;
  lien: string;
  description: string;
  publieeLe: string | null;
}

export const TAILLE_MAX_FLUX = 2 * 1024 * 1024;
const DELAI_MS = 20_000;

const ENTITES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decoderEntites(t: string): string {
  return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
    }
    return ENTITES[e.toLowerCase()] ?? m;
  });
}

/** Texte brut : CDATA ouvert, balises HTML retirées, entités décodées, espaces resserrés. */
export function texteBrut(t: string): string {
  const sansCdata = t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const decode = decoderEntites(sansCdata);
  return decoderEntites(
    decode
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

function balise(bloc: string, nom: string): string | null {
  const m = new RegExp(`<${nom}(?:\\s[^>]*)?>([\\s\\S]*?)</${nom}>`, 'i').exec(bloc);
  return m ? m[1] : null;
}

function lienAtom(bloc: string): string | null {
  const liens = [...bloc.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]);
  const choisi = liens.find((a) => !/rel\s*=\s*["'](?!alternate)/i.test(a)) ?? liens[0];
  const href = choisi ? /href\s*=\s*["']([^"']+)["']/i.exec(choisi)?.[1] : null;
  return href ? decoderEntites(href) : null;
}

function dateIso(t: string | null): string | null {
  if (!t) return null;
  const d = new Date(texteBrut(t));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function lienHttps(l: string | null): string | null {
  if (!l) return null;
  try {
    const u = new URL(texteBrut(l));
    if (u.protocol !== 'https:') return null;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

/** Offres d'un flux RSS ou Atom ; les éléments sans titre ou sans lien https sont ignorés. */
export function lireFlux(xml: string): OffreBrute[] {
  const blocs = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi), ...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((m) => m[0]);
  const offres: OffreBrute[] = [];
  for (const bloc of blocs) {
    const atom = /^<entry/i.test(bloc);
    const titre = texteBrut(balise(bloc, 'title') ?? '').slice(0, 300);
    const lien = lienHttps(atom ? lienAtom(bloc) : balise(bloc, 'link') ?? balise(bloc, 'guid'));
    if (!titre || !lien) continue;
    const description = texteBrut(
      balise(bloc, 'content:encoded') ?? balise(bloc, 'content') ?? balise(bloc, 'description') ?? balise(bloc, 'summary') ?? ''
    ).slice(0, 8000);
    const publieeLe = dateIso(balise(bloc, 'pubDate') ?? balise(bloc, 'published') ?? balise(bloc, 'updated'));
    offres.push({ titre, lien, description, publieeLe });
  }
  return offres;
}

export type Telecharger = (url: string) => Promise<string>;

export interface PageTelechargee {
  status: number;
  /** Adresse finale, après redirections. */
  url: string;
  texte: string;
}

export type TelechargerPage = (url: string) => Promise<PageTelechargee>;

async function lireCorpsLimite(reponse: Response): Promise<string> {
  const lecteur = reponse.body?.getReader();
  if (!lecteur) return '';
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > TAILLE_MAX_FLUX) {
      await lecteur.cancel();
      throw new Error('Page trop volumineuse');
    }
    morceaux.push(value);
  }
  return new TextDecoder('utf-8').decode(Buffer.concat(morceaux));
}

/** Téléchargement d'une page publique (robots.txt, page d'offres, offre) : https seulement, 20 s et 2 Mo au plus. */
export const telechargerPage: TelechargerPage = async (url) => {
  if (!/^https:\/\//i.test(url)) throw new Error('Page refusée : adresse non https');
  const reponse = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(DELAI_MS),
    headers: { 'User-Agent': 'EliteJob-Sourcing/1.0', Accept: 'text/html, text/plain, application/xhtml+xml, application/xml;q=0.9' },
  });
  if (!reponse.url.startsWith('https://')) throw new Error('Page refusée : redirection hors https');
  const texte = reponse.ok ? await lireCorpsLimite(reponse) : '';
  if (!reponse.ok) await reponse.body?.cancel();
  return { status: reponse.status, url: reponse.url, texte };
};

/** Téléchargement d'un flux : https seulement, 20 s et 2 Mo au plus. */
export const telechargerFlux: Telecharger = async (url) => {
  if (!/^https:\/\//i.test(url)) throw new Error('Flux refusé : adresse non https');
  const reponse = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(DELAI_MS),
    headers: { 'User-Agent': 'EliteJob-Sourcing/1.0', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
  });
  if (!reponse.ok) throw new Error(`Flux indisponible (${reponse.status})`);
  if (!reponse.url.startsWith('https://')) throw new Error('Flux refusé : redirection hors https');
  return lireCorpsLimite(reponse);
};
