import { getSupabaseClient } from './client';

// Déclenchements automatiques des agents #5, #11 et #25 (contrôle des agents du 20/12/2026,
// migration 20261220070000_declenchements_agents.sql).

// ---------------------------------------------------------------------------
// #5 : présence de l'employeur de l'attestation (indicateur, sans effet sur le niveau 3)
// ---------------------------------------------------------------------------

export type StatutPresenceEmployeur = 'certifiee_elitejob' | 'trouvee' | 'introuvable' | 'non_verifiee';
export type RaisonPresenceNonVerifiee = 'aucune_source' | 'recherche_indisponible' | 'ia_en_attente' | 'nom_absent' | 'nom_personnel';

export interface PresenceEmployeurEnregistree {
  employeur: string;
  pays: string | null;
  statut: StatutPresenceEmployeur;
  raison: RaisonPresenceNonVerifiee | null;
  sources: string[];
  verifieeLe: string;
}

/** Une nouvelle vérification de la même attestation remplace l'ancienne. */
export async function enregistrerPresenceEmployeur(p: {
  candidatId: string;
  cheminAttestation: string | null;
  employeur: string;
  pays: string | null;
  statut: StatutPresenceEmployeur;
  raison: RaisonPresenceNonVerifiee | null;
  sources: string[];
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc('fn_enregistrer_presence_employeur', {
    p_candidat: p.candidatId,
    p_chemin_attestation: p.cheminAttestation,
    p_employeur: p.employeur,
    p_pays: p.pays,
    p_statut: p.statut,
    p_raison: p.raison,
    p_sources: p.sources,
  });
  if (error) throw new Error(`fn_enregistrer_presence_employeur : ${error.message}`);
}

/** Dernière vérification de l'employeur du candidat ; null s'il n'y en a aucune. */
export async function lirePresenceEmployeur(candidatId: string): Promise<PresenceEmployeurEnregistree | null> {
  const { data, error } = await getSupabaseClient().rpc('fn_presence_employeur_courante', { p_candidat: candidatId });
  if (error) throw new Error(`fn_presence_employeur_courante : ${error.message}`);
  return (data as PresenceEmployeurEnregistree | null) ?? null;
}

// ---------------------------------------------------------------------------
// #11 : offres à recommander
// ---------------------------------------------------------------------------

export const TENTATIVES_RECOMMANDATION_MAX = 3;

/** Offres actives, non expirées, pas encore recommandées (les plus anciennes d'abord). */
export async function offresARecommander(limite = 20, tentativesMax = TENTATIVES_RECOMMANDATION_MAX): Promise<string[]> {
  const { data, error } = await getSupabaseClient().rpc('fn_offres_a_recommander', {
    p_limite: limite,
    p_tentatives_max: tentativesMax,
  });
  if (error) throw new Error(`fn_offres_a_recommander : ${error.message}`);
  return ((data as unknown[] | null) ?? []).map(identifiant);
}

/** Note une tentative : réussie = l'offre ne sera plus reprise ; échouée = retentée plus tard. */
export async function noterRecommandationOffre(offreId: string, reussie: boolean, deposes: number): Promise<void> {
  const { error } = await getSupabaseClient().rpc('fn_noter_recommandation_offre', {
    p_offre: offreId,
    p_reussie: reussie,
    p_deposes: deposes,
  });
  if (error) throw new Error(`fn_noter_recommandation_offre : ${error.message}`);
}

// ---------------------------------------------------------------------------
// #25 : campagnes validées à envoyer
// ---------------------------------------------------------------------------

export async function campagnesAEnvoyer(limite = 10): Promise<string[]> {
  const { data, error } = await getSupabaseClient().rpc('fn_campagnes_a_envoyer', { p_limite: limite });
  if (error) throw new Error(`fn_campagnes_a_envoyer : ${error.message}`);
  return ((data as unknown[] | null) ?? []).map(identifiant);
}

// Une fonction « returns setof uuid » rend des chaînes (PostgREST) ou des objets d'une colonne.
function identifiant(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') {
    const premier = Object.values(v as Record<string, unknown>)[0];
    if (typeof premier === 'string') return premier;
  }
  throw new Error('Identifiant illisible');
}
