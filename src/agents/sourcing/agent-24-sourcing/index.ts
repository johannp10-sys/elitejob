import {
  fermerSessionSourcing,
  insererOffreCollectee,
  liensDejaCollectes,
  lireReferentielOffres,
  lireSourcesActives,
  ouvrirSessionSourcing,
  purgerOffresExpirees,
  type CompteursSession,
  type OffreCollectee,
  type ReferentielOffres,
  type SourceOffres,
} from '../../transversal/agent-21-supabase';
import { dependancesRouteurIAParDefaut, type DependancesRouteurIA } from '../../transversal/agent-22-deepseek';
import { lireFlux, telechargerFlux, type Telecharger } from './flux';
import { trierOffre } from './tri';

export { lireFlux, texteBrut, telechargerFlux, type OffreBrute } from './flux';
export { trierOffre, type IssueTri } from './tri';

// Agent #24 — Sourcing d'offres (DT-034, DT-007). Service séparé (OCI), lancé le lundi et le
// jeudi à la même heure. Une session : 1) purge physique des offres expirées ; 2) pour chaque
// source active (conditions d'utilisation vérifiées), lecture de son flux RSS/Atom, offres déjà
// connues écartées avant tout appel IA, tri par l'IA, enregistrement ; 3) journal de la session
// (nombres seulement). Une source en panne n'arrête pas les autres. Durée bornée : au-delà,
// la session s'arrête proprement (« interrompue ») et reprendra à la suivante.

export const DUREE_MAX_SESSION_MS = 3.5 * 3600 * 1000;

export interface DependancesSourcing {
  sources?: () => Promise<SourceOffres[]>;
  referentiel?: () => Promise<ReferentielOffres>;
  dejaCollectes?: (liens: string[]) => Promise<Set<string>>;
  inserer?: (o: OffreCollectee) => Promise<'ajoutee' | 'doublon'>;
  ouvrir?: () => Promise<string>;
  fermer?: (id: string, statut: 'terminee' | 'interrompue', c: CompteursSession) => Promise<void>;
  purger?: () => Promise<number>;
  telecharger?: Telecharger;
  routeur?: DependancesRouteurIA;
  maintenant?: () => number;
  dureeMaxMs?: number;
}

export interface BilanSession extends CompteursSession {
  sessionId: string;
  statut: 'terminee' | 'interrompue';
}

export async function executerSessionSourcing(deps: DependancesSourcing = {}): Promise<BilanSession> {
  const maintenant = deps.maintenant ?? Date.now;
  const debut = maintenant();
  const dureeMax = deps.dureeMaxMs ?? DUREE_MAX_SESSION_MS;
  const routeur = deps.routeur ?? dependancesRouteurIAParDefaut();
  const inserer = deps.inserer ?? insererOffreCollectee;
  const telecharger = deps.telecharger ?? telechargerFlux;

  const sessionId = await (deps.ouvrir ?? ouvrirSessionSourcing)();
  const c: CompteursSession = { offresLues: 0, ajoutees: 0, doublons: 0, rejetees: 0, enAttente: 0, purgees: 0, sourcesEnErreur: [] };
  let statut: 'terminee' | 'interrompue' = 'terminee';

  try {
    c.purgees = await (deps.purger ?? purgerOffresExpirees)();
    const referentiel = await (deps.referentiel ?? lireReferentielOffres)();
    const sources = await (deps.sources ?? lireSourcesActives)();

    sources: for (const source of sources) {
      let brutes;
      try {
        brutes = lireFlux(await telecharger(source.urlFlux)).slice(0, source.maxOffresParSession);
      } catch {
        c.sourcesEnErreur.push(source.code);
        continue;
      }
      c.offresLues += brutes.length;
      const connues = await (deps.dejaCollectes ?? liensDejaCollectes)(brutes.map((b) => b.lien));
      const vues = new Set<string>();
      for (const brute of brutes) {
        if (maintenant() - debut > dureeMax) {
          statut = 'interrompue';
          break sources;
        }
        if (connues.has(brute.lien) || vues.has(brute.lien)) {
          c.doublons++;
          continue;
        }
        vues.add(brute.lien);
        const tri = await trierOffre(brute, referentiel, source.paysDefaut, routeur, new Date(maintenant()));
        if (tri.statut === 'en_attente') c.enAttente++;
        else if (tri.statut === 'rejetee') c.rejetees++;
        else if ((await inserer(tri.offre)) === 'ajoutee') c.ajoutees++;
        else c.doublons++;
      }
    }
  } catch (erreur) {
    await (deps.fermer ?? fermerSessionSourcing)(sessionId, 'interrompue', c);
    throw erreur;
  }

  await (deps.fermer ?? fermerSessionSourcing)(sessionId, statut, c);
  return { ...c, sessionId, statut };
}
