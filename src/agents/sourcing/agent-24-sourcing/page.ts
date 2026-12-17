import {
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_EXTRACTION_OFFRES_PAGE,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { domaineDe } from '../../transversal/recherche-web';
import { texteBrut } from './flux';

// Lecture de la page d'un site d'offres qui ne publie pas de flux (Agent #24, 17/12/2026).
// Le code relève les liens de la page (même site, https) ; l'IA désigne, par leur numéro, ceux
// qui mènent à une offre : elle ne peut donc pas inventer d'adresse ni envoyer vers un autre site.

export interface LienPage {
  url: string;
  texte: string;
}

export const MAX_LIENS_PAGE = 300;

function memeSite(a: string, b: string): boolean {
  const x = domaineDe(a);
  const y = domaineDe(b);
  return x !== null && x === y;
}

/** Liens https du même site, dédoublonnés, sans ancre, avec leur texte. */
export function liensDePage(html: string, base: string): LienPage[] {
  const vus = new Set<string>();
  const liens: LienPage[] = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(m[1])?.[1];
    if (!href) continue;
    let url: URL;
    try {
      url = new URL(texteBrut(href), base);
    } catch {
      continue;
    }
    url.hash = '';
    const s = url.toString();
    if (url.protocol !== 'https:' || !memeSite(s, base) || vus.has(s)) continue;
    const texte = texteBrut(m[2]).replace(/\s+/g, ' ').slice(0, 160);
    if (texte.length < 3) continue;
    vus.add(s);
    liens.push({ url: s, texte });
    if (liens.length >= MAX_LIENS_PAGE) break;
  }
  return liens;
}

/** Flux RSS/Atom annoncé par la page (même site), s'il existe. */
export function fluxDePage(html: string, base: string): string | null {
  for (const m of html.matchAll(/<link\b([^>]*)>/gi)) {
    const a = m[1];
    if (!/rel\s*=\s*["']?alternate/i.test(a) || !/type\s*=\s*["']application\/(rss|atom)\+xml/i.test(a)) continue;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(a)?.[1];
    if (!href) continue;
    try {
      const u = new URL(texteBrut(href), base);
      if (u.protocol === 'https:' && memeSite(u.toString(), base)) return u.toString();
    } catch {
      continue;
    }
  }
  return null;
}

export type IssueExtraction = { statut: 'ok'; offres: LienPage[] } | { statut: 'en_attente' };

export async function extraireOffresDePage(
  liens: LienPage[],
  html: string,
  routeur: DependancesRouteurIA
): Promise<IssueExtraction> {
  if (liens.length === 0) return { statut: 'ok', offres: [] };
  const liste = liens.map((l, i) => `${i + 1}. ${l.texte}`).join('\n');
  const texte = `LIENS DE LA PAGE\n${liste}\n\nEXTRAIT DU TEXTE DE LA PAGE\n${texteBrut(html).slice(0, 4000)}`;
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'extraction-offres-page',
        agent: '#24',
        candidatId: null,
        prompt: PROMPT_EXTRACTION_OFFRES_PAGE,
        contenu: { texte },
        suffisant: (x) => Array.isArray(x.offres),
      },
      routeur
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'en_attente' };
    throw erreur;
  }
  const offres: LienPage[] = [];
  const pris = new Set<number>();
  for (const o of Array.isArray(r.offres) ? r.offres : []) {
    if (typeof o !== 'object' || o === null) continue;
    const n = (o as Record<string, unknown>).lien;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > liens.length || pris.has(n)) continue;
    pris.add(n);
    const titre = (o as Record<string, unknown>).titre;
    offres.push({ url: liens[n - 1].url, texte: typeof titre === 'string' && titre.trim() ? titre.trim().slice(0, 300) : liens[n - 1].texte });
  }
  return { statut: 'ok', offres };
}
