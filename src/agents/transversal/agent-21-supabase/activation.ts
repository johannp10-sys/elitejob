import { getSupabaseClient } from './client';

// Activation des candidats (Agent #25, DT-036) : accords, campagnes, sollicitations.

export type SegmentActivation = 'profil_incomplet' | 'sans_palier' | 'certification_inachevee' | 'non_visible';
export type CanalActivation = 'email' | 'sms' | 'interne';

export interface CampagneActivation {
  id: string;
  segment: SegmentActivation;
  canal: CanalActivation;
  sujet: string | null;
  message: string;
  statut: 'brouillon' | 'validee' | 'envoyee' | 'annulee';
}

export interface CibleActivation {
  candidatId: string;
  email: string;
  telephone: string;
}

export async function noterConsentementMarketing(
  candidatId: string,
  accepte: boolean,
  source: 'inscription' | 'espace_candidat' | 'lien_desabonnement' | 'administration'
): Promise<void> {
  const { error } = await getSupabaseClient()
    .rpc('fn_noter_consentement_marketing', { p_candidat: candidatId, p_accepte: accepte, p_source: source });
  if (error) throw error;
}

export async function creerCampagneActivation(c: Omit<CampagneActivation, 'id' | 'statut'>): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('campagnes_activation')
    .insert({ segment: c.segment, canal: c.canal, sujet: c.sujet, message: c.message })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function lireCampagneActivation(id: string): Promise<CampagneActivation | null> {
  const { data, error } = await getSupabaseClient()
    .from('campagnes_activation')
    .select('id, segment, canal, sujet, message, statut')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return (data as CampagneActivation | null) ?? null;
}

export async function validerCampagneActivation(id: string, adminId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('fn_valider_campagne', { p_campagne: id, p_admin: adminId });
  if (error) throw error;
}

export async function ciblesActivation(
  segment: SegmentActivation,
  canal: CanalActivation,
  delaiJours: number,
  limite: number
): Promise<CibleActivation[]> {
  const { data, error } = await getSupabaseClient().rpc('fn_cibles_activation', {
    p_segment: segment, p_canal: canal, p_delai_jours: delaiJours, p_limite: limite,
  });
  if (error) throw error;
  return ((data as { candidat_id: string; email: string; telephone: string }[] | null) ?? [])
    .map((r) => ({ candidatId: r.candidat_id, email: r.email, telephone: r.telephone }));
}

export async function noterSollicitation(campagneId: string, candidatId: string, delaiJours: number): Promise<boolean> {
  const { data, error } = await getSupabaseClient()
    .rpc('fn_noter_sollicitation', { p_campagne: campagneId, p_candidat: candidatId, p_delai_jours: delaiJours });
  if (error) throw error;
  return data === true;
}

export async function cloturerCampagneActivation(id: string, envoyes: number, echecs: number, simulations = 0): Promise<void> {
  const { error } = await getSupabaseClient().rpc('fn_cloturer_campagne', {
    p_campagne: id, p_envoyes: envoyes, p_echecs: echecs, p_simulations: simulations,
  });
  if (error) throw error;
}

/**
 * Issue d'une sollicitation après l'envoi (A5, contrôle des agents du 20/12/2026) : seule une
 * sollicitation livrée écarte le candidat des relances pendant 14 jours.
 */
export async function issueSollicitation(campagneId: string, candidatId: string, issue: 'livree' | 'simulee' | 'echec'): Promise<void> {
  const { error } = await getSupabaseClient()
    .rpc('fn_issue_sollicitation', { p_campagne: campagneId, p_candidat: candidatId, p_issue: issue });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Contre-audit de la PR n° 10 : reprise des destinataires en échec (3 essais au plus) et
// résultat de la campagne (réussie, partielle, échec, simulée, sans cible).
// ---------------------------------------------------------------------------

export type ResultatCampagne = 'reussie' | 'partielle' | 'echec' | 'simulee' | 'aucune_cible';

export interface EtatCampagne {
  destinataires: number;
  livrees: number;
  echecs: number;
  simulations: number;
  enCours: number;
  /** Envois commencés depuis moins d'une heure sans issue notée (un autre passage envoie peut-être). */
  enCoursRecents: number;
  aReprendre: number;
}

/** Cibles de la campagne : nouveaux destinataires du segment et destinataires à reprendre. */
export async function ciblesCampagne(campagneId: string, delaiJours: number, limite: number): Promise<CibleActivation[]> {
  const { data, error } = await getSupabaseClient().rpc('fn_cibles_campagne', {
    p_campagne: campagneId, p_delai_jours: delaiJours, p_limite: limite,
  });
  if (error) throw error;
  return ((data as { candidat_id: string; email: string; telephone: string }[] | null) ?? [])
    .map((r) => ({ candidatId: r.candidat_id, email: r.email, telephone: r.telephone }));
}

export async function etatCampagne(campagneId: string): Promise<EtatCampagne> {
  const { data, error } = await getSupabaseClient().rpc('fn_bilan_campagne', { p_campagne: campagneId });
  if (error) throw error;
  const b = (data ?? {}) as Record<string, unknown>;
  const n = (k: string) => Number(b[k] ?? 0);
  return {
    destinataires: n('destinataires'), livrees: n('livrees'), echecs: n('echecs'),
    simulations: n('simulations'), enCours: n('enCours'), enCoursRecents: n('enCoursRecents'), aReprendre: n('aReprendre'),
  };
}

/** Clôt la campagne ; compteurs recalculés en base ; rend son résultat. */
export async function cloturerCampagneBilan(campagneId: string): Promise<ResultatCampagne> {
  const { data, error } = await getSupabaseClient().rpc('fn_cloturer_campagne_bilan', { p_campagne: campagneId });
  if (error) throw error;
  return data as ResultatCampagne;
}
