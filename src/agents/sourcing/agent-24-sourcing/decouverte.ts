import type { SourceDecouverte } from '../../transversal/agent-21-supabase';
import {
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_DECOUVERTE_SOURCES,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { domaineDe, RESEAUX_SOCIAUX, type SourceRechercheWeb } from '../../transversal/recherche-web';

// Découverte des sites d'offres d'un pays (Agent #24, décision du fondateur du 17/12/2026 :
// « l'orchestrateur doit pouvoir trouver des sites pour chaque pays »). Recherche web publique
// (nom du pays seulement), puis l'IA choisit parmi les résultats numérotés : elle ne peut proposer
// qu'une adresse réellement trouvée. Les sites retenus entrent « à vérifier » : ils ne sont lus
// qu'une fois leur robots.txt favorable.

export const MIN_SOURCES_PAR_PAYS = 5;
export const MAX_AJOUTS_PAR_PAYS = 5;

const REQUETES = [
  (pays: string) => `offres d'emploi ${pays} site de recrutement`,
  (pays: string) => `recrutement emploi ${pays} agence nationale pour l'emploi`,
  (pays: string) => `avis de recrutement ${pays} carrières`,
];

/** Code de source tiré du domaine (« www.emploi-x.com » → « emploi-x-com »). */
export function codeDeDomaine(domaine: string): string {
  return domaine.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export async function decouvrirSources(
  pays: string,
  nomPays: string,
  domainesConnus: Set<string>,
  recherche: SourceRechercheWeb,
  routeur: DependancesRouteurIA,
  maxAjouts = MAX_AJOUTS_PAR_PAYS
): Promise<SourceDecouverte[] | 'en_attente'> {
  const resultats: { titre: string; url: string; extrait: string; domaine: string }[] = [];
  const domainesVus = new Set<string>();
  for (const requete of REQUETES) {
    const trouves = await recherche.rechercher(requete(nomPays), { domainesExclus: RESEAUX_SOCIAUX, maxResultats: 10 });
    for (const r of trouves) {
      const domaine = domaineDe(r.url);
      if (!domaine || domainesConnus.has(domaine) || domainesVus.has(domaine)) continue;
      domainesVus.add(domaine);
      resultats.push({ ...r, domaine });
    }
  }
  if (resultats.length === 0) return [];
  const texte =
    `PAYS : ${nomPays} (${pays})\n\nRÉSULTATS\n` +
    resultats.map((r, i) => `${i + 1}. ${r.titre.slice(0, 200)} | ${r.url} | ${r.extrait.slice(0, 300)}`).join('\n');
  let reponse: Record<string, unknown>;
  try {
    reponse = await obtenirResultatTacheIA(
      {
        tache: 'decouverte-sources-offres',
        agent: '#24',
        candidatId: null,
        prompt: PROMPT_DECOUVERTE_SOURCES,
        contenu: { texte },
        suffisant: (x) => Array.isArray(x.sites),
      },
      routeur
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return 'en_attente';
    throw erreur;
  }
  const retenus: SourceDecouverte[] = [];
  for (const s of Array.isArray(reponse.sites) ? reponse.sites : []) {
    if (retenus.length >= maxAjouts) break;
    if (typeof s !== 'object' || s === null) continue;
    const n = (s as Record<string, unknown>).resultat;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > resultats.length) continue;
    const r = resultats[n - 1];
    if (retenus.some((x) => domaineDe(x.url) === r.domaine)) continue;
    const nom = (s as Record<string, unknown>).nom;
    retenus.push({
      code: codeDeDomaine(r.domaine),
      nom: typeof nom === 'string' && nom.trim().length >= 2 ? nom.trim().slice(0, 120) : r.domaine,
      url: r.url,
      pays,
    });
  }
  return retenus;
}
