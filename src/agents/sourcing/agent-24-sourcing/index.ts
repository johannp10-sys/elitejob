import {
  ajouterSourceDecouverte,
  fermerSessionSourcing,
  insererOffreCollectee,
  liensDejaCollectes,
  lireReferentielOffres,
  lireSourcesOffres,
  noterVerificationRobots,
  ouvrirSessionSourcing,
  purgerOffresExpirees,
  type CompteursSession,
  type OffreCollectee,
  type ReferentielOffres,
  type SourceDecouverte,
  type SourceOffres,
} from '../../transversal/agent-21-supabase';
import { dependancesRouteurIAParDefaut, type DependancesRouteurIA } from '../../transversal/agent-22-deepseek';
import { domaineDe, rechercheWebParDefaut, type SourceRechercheWeb } from '../../transversal/recherche-web';
import { decouvrirSources, MIN_SOURCES_PAR_PAYS } from './decouverte';
import { lireFlux, telechargerFlux, telechargerPage, texteBrut, type OffreBrute, type Telecharger, type TelechargerPage } from './flux';
import { extraireOffresDePage, fluxDePage, liensDePage } from './page';
import { cheminDe, reglesDuSite, type ReglesRobots } from './robots';
import { trierOffre } from './tri';

export { lireFlux, texteBrut, telechargerFlux, telechargerPage, type OffreBrute } from './flux';
export { trierOffre, type IssueTri } from './tri';
export { lireRobots, reglesDuSite } from './robots';
export { liensDePage, fluxDePage, extraireOffresDePage } from './page';
export { decouvrirSources, codeDeDomaine } from './decouverte';

// Agent #24 — Sourcing d'offres (DT-034, DT-007). Service séparé (OCI), lancé le lundi et le
// jeudi à la même heure. Une session :
//  1) purge physique des offres expirées ;
//  2) découverte : pour chaque pays qui a moins de 5 sites, recherche web de nouveaux sites
//     d'offres (décision du fondateur, 17/12/2026), ajoutés « à vérifier » ;
//  3) robots.txt de chaque site lu à chaque session : un site qui l'interdit n'est pas lu ;
//  4) lecture : flux RSS/Atom, ou page d'offres (liens choisis par l'IA parmi ceux de la page,
//     puis page de chaque offre) ; offres déjà connues écartées avant tout appel IA ; tri par
//     l'IA ; enregistrement ;
//  5) journal de la session (nombres seulement).
// Un site en panne n'arrête pas les autres. Durée bornée : au-delà, la session s'arrête
// proprement (« interrompue ») et reprendra à la suivante.

export const DUREE_MAX_SESSION_MS = 3.5 * 3600 * 1000;
const REVERIFIER_REFUS_MS = 30 * 24 * 3600 * 1000;

export interface DependancesSourcing {
  sources?: () => Promise<SourceOffres[]>;
  referentiel?: () => Promise<ReferentielOffres>;
  dejaCollectes?: (liens: string[]) => Promise<Set<string>>;
  inserer?: (o: OffreCollectee) => Promise<'ajoutee' | 'doublon'>;
  ouvrir?: () => Promise<string>;
  fermer?: (id: string, statut: 'terminee' | 'interrompue', c: CompteursSession) => Promise<void>;
  purger?: () => Promise<number>;
  noterRobots?: (code: string, autorise: boolean, flux: string | null) => Promise<void>;
  ajouterSource?: (s: SourceDecouverte) => Promise<boolean>;
  /** Recherche web pour la découverte ; null : aucune découverte. */
  recherche?: SourceRechercheWeb | null;
  telecharger?: Telecharger;
  telechargerPage?: TelechargerPage;
  routeur?: DependancesRouteurIA;
  maintenant?: () => number;
  dureeMaxMs?: number;
}

export interface BilanSession extends CompteursSession {
  sessionId: string;
  statut: 'terminee' | 'interrompue';
  sourcesDecouvertes: number;
}

function aVerifier(s: SourceOffres, maintenant: number): boolean {
  if (s.statut === 'retiree') return false;
  if (s.statut === 'refusee_robots') {
    return !s.robotsVerifieLe || maintenant - new Date(s.robotsVerifieLe).getTime() > REVERIFIER_REFUS_MS;
  }
  return true;
}

export async function executerSessionSourcing(deps: DependancesSourcing = {}): Promise<BilanSession> {
  const maintenant = deps.maintenant ?? Date.now;
  const debut = maintenant();
  const dureeMax = deps.dureeMaxMs ?? DUREE_MAX_SESSION_MS;
  const routeur = deps.routeur ?? dependancesRouteurIAParDefaut();
  const inserer = deps.inserer ?? insererOffreCollectee;
  const telecharger = deps.telecharger ?? telechargerFlux;
  const page = deps.telechargerPage ?? telechargerPage;
  const noterRobots = deps.noterRobots ?? noterVerificationRobots;
  const dejaCollectes = deps.dejaCollectes ?? liensDejaCollectes;
  const recherche = deps.recherche === undefined ? rechercheWebParDefaut() : deps.recherche;

  const sessionId = await (deps.ouvrir ?? ouvrirSessionSourcing)();
  const c: CompteursSession = { offresLues: 0, ajoutees: 0, doublons: 0, rejetees: 0, enAttente: 0, purgees: 0, sourcesEnErreur: [] };
  let statut: 'terminee' | 'interrompue' = 'terminee';
  let sourcesDecouvertes = 0;
  const horsDelai = () => maintenant() - debut > dureeMax;

  // Une offre brute : déjà connue ? sinon tri IA puis enregistrement.
  const traiter = async (brute: OffreBrute, source: SourceOffres, referentiel: ReferentielOffres) => {
    const tri = await trierOffre(brute, referentiel, source.paysDefaut, routeur, new Date(maintenant()));
    if (tri.statut === 'en_attente') c.enAttente++;
    else if (tri.statut === 'rejetee') c.rejetees++;
    else if ((await inserer(tri.offre)) === 'ajoutee') c.ajoutees++;
    else c.doublons++;
  };

  try {
    c.purgees = await (deps.purger ?? purgerOffresExpirees)();
    const referentiel = await (deps.referentiel ?? lireReferentielOffres)();
    const sources = await (deps.sources ?? lireSourcesOffres)();

    // 2. Découverte des sites des pays qui en ont peu.
    if (recherche) {
      const domainesConnus = new Set(sources.map((s) => domaineDe(s.url)).filter((d): d is string => d !== null));
      for (const pays of referentiel.pays) {
        const enService = sources.filter((s) => s.paysDefaut === pays && (s.statut === 'active' || s.statut === 'a_verifier')).length;
        if (enService >= MIN_SOURCES_PAR_PAYS || horsDelai()) continue;
        let trouves: SourceDecouverte[] | 'en_attente';
        try {
          trouves = await decouvrirSources(pays, referentiel.nomsPays[pays] ?? pays, domainesConnus, recherche, routeur, MIN_SOURCES_PAR_PAYS - enService);
        } catch {
          continue;
        }
        if (trouves === 'en_attente') continue;
        for (const t of trouves) {
          if (!(await (deps.ajouterSource ?? ajouterSourceDecouverte)(t))) continue;
          sourcesDecouvertes++;
          const d = domaineDe(t.url);
          if (d) domainesConnus.add(d);
          sources.push({ code: t.code, nom: t.nom, url: t.url, typeSource: 'page', paysDefaut: t.pays, statut: 'a_verifier', robotsVerifieLe: null, maxOffresParSession: 200 });
        }
      }
    }

    sources: for (const source of sources) {
      if (!aVerifier(source, maintenant())) continue;
      if (horsDelai()) {
        statut = 'interrompue';
        break;
      }
      // 3. robots.txt
      const regles: ReglesRobots | null = await reglesDuSite(source.url, page);
      if (!regles) {
        if (source.statut === 'active') c.sourcesEnErreur.push(source.code);
        continue;
      }
      if (!regles.autorise(cheminDe(source.url))) {
        await noterRobots(source.code, false, null);
        continue;
      }

      // 4. Lecture
      let brutes: OffreBrute[];
      try {
        if (source.typeSource === 'rss') {
          await noterRobots(source.code, true, null);
          brutes = lireFlux(await telecharger(source.url));
        } else {
          const p = await page(source.url);
          if (p.status >= 400 || domaineDe(p.url) !== domaineDe(source.url)) throw new Error('Page indisponible');
          const flux = fluxDePage(p.texte, p.url);
          if (flux && regles.autorise(cheminDe(flux))) {
            await noterRobots(source.code, true, flux);
            brutes = lireFlux(await telecharger(flux));
          } else {
            await noterRobots(source.code, true, null);
            const liens = liensDePage(p.texte, p.url).filter((l) => regles.autorise(cheminDe(l.url)));
            const connusPage = await dejaCollectes(liens.map((l) => l.url));
            const nouveaux = liens.filter((l) => !connusPage.has(l.url));
            const extraction = await extraireOffresDePage(nouveaux, p.texte, routeur);
            if (extraction.statut === 'en_attente') {
              c.enAttente++;
              continue;
            }
            brutes = [];
            for (const o of extraction.offres.slice(0, source.maxOffresParSession)) {
              if (horsDelai()) {
                statut = 'interrompue';
                break sources;
              }
              try {
                const detail = await page(o.url);
                if (detail.status >= 400 || domaineDe(detail.url) !== domaineDe(source.url)) continue;
                brutes.push({ titre: o.texte, lien: o.url, description: texteBrut(detail.texte).slice(0, 8000), publieeLe: null });
              } catch {
                continue;
              }
            }
          }
        }
      } catch {
        c.sourcesEnErreur.push(source.code);
        continue;
      }
      brutes = brutes.slice(0, source.maxOffresParSession);
      c.offresLues += brutes.length;
      const connues = await dejaCollectes(brutes.map((b) => b.lien));
      const vues = new Set<string>();
      for (const brute of brutes) {
        if (horsDelai()) {
          statut = 'interrompue';
          break sources;
        }
        if (connues.has(brute.lien) || vues.has(brute.lien)) {
          c.doublons++;
          continue;
        }
        vues.add(brute.lien);
        await traiter(brute, source, referentiel);
      }
    }
  } catch (erreur) {
    await (deps.fermer ?? fermerSessionSourcing)(sessionId, 'interrompue', c);
    throw erreur;
  }

  await (deps.fermer ?? fermerSessionSourcing)(sessionId, statut, c);
  return { ...c, sessionId, statut, sourcesDecouvertes };
}
