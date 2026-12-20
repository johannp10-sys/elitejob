import { lireSanteIA, type SanteTacheIA } from '../agent-21-supabase';
import { plafondIAJourUsd } from '../../../shared/configuration';

// Agent #20 Supervision (DT-032) : état de santé des appels IA, plafond de
// dépense du jour et priorité des agents. Quand la plateforme est dégradée,
// les tâches de priorité basse attendent ; en surcharge, seules les tâches
// de priorité haute passent. Aucune IA ici.

export type Priorite = 'haute' | 'moyenne' | 'basse';
export type Hebergement = 'lambda' | 'oci';
export type EtatPlateforme = 'normal' | 'degrade' | 'surcharge';

// Certification, paiement, filtre des commentaires et notifications passent
// toujours en premier ; le marketing (#25), les conseils gratuits (#26a) et
// les statistiques (#18) peuvent attendre (BACKEND_SPEC, #20).
const PRIORITES: Record<string, Priorite> = {
  '#1': 'haute', '#1a': 'haute', '#2': 'haute', '#3': 'haute', '#4': 'haute', '#23': 'haute',
  '#6': 'haute', '#7': 'haute', '#16': 'haute', '#17': 'haute', '#19': 'haute', '#21': 'haute', '#22': 'haute',
  '#8': 'moyenne', '#8a': 'moyenne', '#8b': 'moyenne', '#9': 'moyenne', '#10': 'moyenne', '#11': 'moyenne',
  '#12': 'moyenne', '#13': 'moyenne', '#14': 'moyenne', '#15': 'moyenne', '#24': 'moyenne', '#26b': 'moyenne',
  '#5': 'basse', '#18': 'basse', '#25': 'basse', '#26a': 'basse',
};

/** Priorité d'un agent ; un agent inconnu est traité en priorité moyenne. */
export function prioriteAgent(agent: string): Priorite {
  return PRIORITES[agent] ?? 'moyenne';
}

/** Tout tourne sur Lambda (réglable à la demande), sauf #24 sur OCI (capacité fixe, DT-003). */
export function hebergementAgent(agent: string): Hebergement {
  return agent === '#24' ? 'oci' : 'lambda';
}

// Seuils retenus (hypothèses, DT-032) : une tâche est en alerte au-delà de
// 30 % d'échecs sur au moins 5 appels dans la dernière heure ; la plateforme
// est en surcharge au-delà de 50 % d'échecs sur au moins 10 appels, ou quand
// le plafond de dépense du jour est atteint.
export const SEUILS = {
  tauxEchecTache: 0.3,
  appelsMinTache: 5,
  tauxEchecGlobal: 0.5,
  appelsMinGlobal: 10,
} as const;

export interface EtatDeSante {
  etat: EtatPlateforme;
  tachesEnAlerte: string[];
  appelsDerniereHeure: number;
  echecsDerniereHeure: number;
  coutJourUsd: number;
  plafondJourUsd: number | null;
  raisons: string[];
}

export interface DependancesSupervision {
  lireSante?: (depuis: Date) => Promise<SanteTacheIA[]>;
  maintenant?: () => Date;
  plafondJourUsd?: number | null;
}

function debutDuJourUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function diagnostiquer(
  derniereHeure: SanteTacheIA[],
  jour: SanteTacheIA[],
  plafond: number | null
): EtatDeSante {
  const tachesEnAlerte = derniereHeure
    .filter((t) => t.appels >= SEUILS.appelsMinTache && t.echecs / t.appels > SEUILS.tauxEchecTache)
    .map((t) => t.tache);
  const appels = derniereHeure.reduce((s, t) => s + t.appels, 0);
  const echecs = derniereHeure.reduce((s, t) => s + t.echecs, 0);
  const coutJour = Math.round(jour.reduce((s, t) => s + t.coutEstimeUsd, 0) * 1e6) / 1e6;
  const raisons: string[] = [];
  let etat: EtatPlateforme = 'normal';
  if (tachesEnAlerte.length) {
    etat = 'degrade';
    raisons.push(`Échecs fréquents : ${tachesEnAlerte.join(', ')}`);
  }
  if (appels >= SEUILS.appelsMinGlobal && echecs / appels > SEUILS.tauxEchecGlobal) {
    etat = 'surcharge';
    raisons.push(`Plus de la moitié des appels IA échouent (${echecs}/${appels})`);
  }
  if (plafond !== null && coutJour >= plafond) {
    etat = 'surcharge';
    raisons.push(`Plafond de dépense IA du jour atteint (${coutJour} / ${plafond} USD)`);
  }
  return {
    etat,
    tachesEnAlerte,
    appelsDerniereHeure: appels,
    echecsDerniereHeure: echecs,
    coutJourUsd: coutJour,
    plafondJourUsd: plafond,
    raisons,
  };
}

export async function evaluerSante(deps: DependancesSupervision = {}): Promise<EtatDeSante> {
  const maintenant = (deps.maintenant ?? (() => new Date()))();
  const lire = deps.lireSante ?? lireSanteIA;
  const [heure, jour] = await Promise.all([
    lire(new Date(maintenant.getTime() - 3600 * 1000)),
    lire(debutDuJourUtc(maintenant)),
  ]);
  const plafond = deps.plafondJourUsd === undefined ? plafondIAJourUsd() : deps.plafondJourUsd;
  return diagnostiquer(heure, jour, plafond);
}

/** Une tâche de cet agent peut-elle partir maintenant ? Sinon, elle attend (« en attente »). */
export function admettre(agent: string, etat: EtatPlateforme): boolean {
  const p = prioriteAgent(agent);
  if (etat === 'normal') return true;
  if (etat === 'degrade') return p !== 'basse';
  return p === 'haute';
}

// État de santé gardé 5 minutes en mémoire : le journal n'est pas relu à chaque appel IA.
// Audit du 19/12/2026 (I1, DT-050) : si la supervision ne peut pas lire le journal, la dépense
// du jour est inconnue. L'état retenu est alors « dégradé » par prudence : la certification,
// le paiement, les notifications et les services payés continuent ; le marketing (#25), les
// statistiques (#18), les conseils gratuits (#26a) et la revérification (#5) attendent. La
// lecture est retentée au bout d'une minute.
const DUREE_CACHE_MS = 5 * 60 * 1000;
const DUREE_CACHE_ECHEC_MS = 60 * 1000;

export function creerAdmissionAvecCache(
  deps: DependancesSupervision = {},
  dureeMs = DUREE_CACHE_MS
): (agent: string) => Promise<boolean> {
  let cache: { etat: EtatPlateforme; lu: number; duree: number } | null = null;
  return async (agent) => {
    const maintenant = (deps.maintenant ?? (() => new Date()))().getTime();
    if (!cache || maintenant - cache.lu > cache.duree) {
      cache = await evaluerSante(deps).then(
        (s) => ({ etat: s.etat, lu: maintenant, duree: dureeMs }),
        () => ({ etat: 'degrade' as EtatPlateforme, lu: maintenant, duree: Math.min(dureeMs, DUREE_CACHE_ECHEC_MS) })
      );
    }
    return admettre(agent, cache.etat);
  };
}

/** Admission du routeur IA en production (lecture du journal au plus toutes les 5 minutes). */
export const admissionAvecCache = creerAdmissionAvecCache();
