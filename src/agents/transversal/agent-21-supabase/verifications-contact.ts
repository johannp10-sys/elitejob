import { getSupabaseClient } from './client';

export type CanalVerification = 'telephone' | 'email' | 'whatsapp';

export interface VerificationContact {
  id: string;
  candidatId: string;
  canal: CanalVerification;
  valeur: string;
  // Le contact que ce code/lien permet de vérifier (le NOUVEAU numéro/email en cas de changement).
  cible: string;
  expireLe: Date;
  consomme: boolean;
  tentatives: number;
}

function mapRow(row: Record<string, unknown>): VerificationContact {
  return {
    id: row.id as string,
    candidatId: row.candidat_id as string,
    canal: row.canal as CanalVerification,
    valeur: row.valeur as string,
    cible: row.cible as string,
    expireLe: new Date(row.expire_le as string),
    consomme: row.consomme as boolean,
    tentatives: row.tentatives as number,
  };
}

export async function creerVerificationContact(input: {
  candidatId: string;
  canal: CanalVerification;
  valeur: string;
  cible: string;
  expireLe: Date;
}): Promise<void> {
  const { error } = await getSupabaseClient().from('verifications_contact').insert({
    candidat_id: input.candidatId,
    canal: input.canal,
    valeur: input.valeur,
    cible: input.cible,
    expire_le: input.expireLe.toISOString(),
  });

  if (error) {
    throw error;
  }
}

// Invalide (soft) toute vérification non consommée précédente pour ce canal,
// pour qu'un nouveau code/lien envoyé rende les précédents caducs.
export async function invaliderVerificationsPrecedentes(
  candidatId: string,
  canal: CanalVerification
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('verifications_contact')
    .update({ consomme: true })
    .eq('candidat_id', candidatId)
    .eq('canal', canal)
    .eq('consomme', false);

  if (error) {
    throw error;
  }
}

export async function getVerificationActive(
  candidatId: string,
  canal: CanalVerification
): Promise<VerificationContact | null> {
  const { data, error } = await getSupabaseClient()
    .from('verifications_contact')
    .select('*')
    .eq('candidat_id', candidatId)
    .eq('canal', canal)
    .eq('consomme', false)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data ? mapRow(data) : null;
}

// Pour le lien email : on ne connaît que le token, pas le candidat_id.
export async function getVerificationParValeur(
  canal: CanalVerification,
  valeur: string
): Promise<VerificationContact | null> {
  const { data, error } = await getSupabaseClient()
    .from('verifications_contact')
    .select('*')
    .eq('canal', canal)
    .eq('valeur', valeur)
    .eq('consomme', false)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data ? mapRow(data) : null;
}

// Enregistre que le code/lien a été confirmé : le contact visé (cible) est vérifié.
// Une modification de contact n'est acceptée par la base qu'après cette étape.
export async function marquerVerificationVerifiee(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('verifications_contact')
    .update({ verifie_le: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    throw error;
  }
}

export async function marquerVerificationConsommee(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('verifications_contact')
    .update({ consomme: true })
    .eq('id', id);

  if (error) {
    throw error;
  }
}

// Non-atomique (lecture puis écriture) : suffisant au volume d'un OTP par
// candidat ; à revoir via une fonction RPC Postgres si la concurrence sur une
// même ligne devient un problème réel.
export async function incrementerTentativesVerification(id: string): Promise<void> {
  const client = getSupabaseClient();

  const { data, error: selectError } = await client
    .from('verifications_contact')
    .select('tentatives')
    .eq('id', id)
    .single();

  if (selectError) {
    throw selectError;
  }

  const { error: updateError } = await client
    .from('verifications_contact')
    .update({ tentatives: (data?.tentatives ?? 0) + 1 })
    .eq('id', id);

  if (updateError) {
    throw updateError;
  }
}

/** Nombre de vérifications créées pour ce candidat depuis une date (limite de fréquence, DT-054). */
export async function compterVerificationsDepuis(
  candidatId: string,
  depuis: Date,
  canal?: CanalVerification
): Promise<number> {
  let requete = getSupabaseClient()
    .from('verifications_contact')
    .select('id', { count: 'exact', head: true })
    .eq('candidat_id', candidatId)
    .gte('created_at', depuis.toISOString());
  if (canal) requete = requete.eq('canal', canal);
  const { count, error } = await requete;
  if (error) throw error;
  return count ?? 0;
}
