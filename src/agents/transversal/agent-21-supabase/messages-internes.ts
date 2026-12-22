import { getSupabaseClient } from './client';

// Messagerie interne (contrôle des agents du 20/12/2026, A5) : un message déposé dans la boîte
// du candidat est une ligne de `messages_internes`, lue depuis son espace. Une recommandation
// d'offre n'est déposée qu'une fois par candidat et par offre.

export type OrigineMessageInterne = 'recommandation_offre' | 'activation' | 'plateforme';
export type IssueDepotMessage = 'depose' | 'deja_depose';

export interface MessageInterne {
  id: string;
  sujet: string;
  message: string;
  deposeLe: string;
  luLe: string | null;
}

export interface CurseurMessages {
  deposeLe: string;
  id: string;
}

export interface BoiteMessages {
  nonLus: number;
  messages: MessageInterne[];
  /** Curseur de la page précédente (messages plus anciens) ; null : plus rien avant. */
  suite: CurseurMessages | null;
}

export async function deposerMessageInterne(
  candidatId: string,
  origine: OrigineMessageInterne,
  sujet: string,
  message: string,
  offreId?: string
): Promise<IssueDepotMessage> {
  const { data, error } = await getSupabaseClient().rpc('fn_deposer_message_interne', {
    p_candidat: candidatId,
    p_origine: origine,
    p_sujet: sujet,
    p_message: message,
    p_offre: offreId ?? null,
  });
  if (error) throw new Error(`fn_deposer_message_interne : ${error.message}`);
  return data === 'deja_depose' ? 'deja_depose' : 'depose';
}

/**
 * Une page de la boîte, du plus récent au plus ancien (contre-audit de la PR n° 10) : avec `avant`,
 * les messages strictement plus anciens que ce curseur (date de dépôt, identifiant).
 */
export async function lireMessagesCandidat(candidatId: string, limite = 50, avant?: CurseurMessages): Promise<BoiteMessages> {
  const { data, error } = await getSupabaseClient().rpc('fn_messages_candidat_page', {
    p_candidat: candidatId,
    p_limite: limite,
    p_avant_depose: avant?.deposeLe ?? null,
    p_avant_id: avant?.id ?? null,
  });
  if (error) throw new Error(`fn_messages_candidat_page : ${error.message}`);
  const b = (data ?? {}) as Partial<BoiteMessages>;
  const suite = b.suite && typeof b.suite.deposeLe === 'string' && typeof b.suite.id === 'string' ? b.suite : null;
  return { nonLus: Number(b.nonLus ?? 0), messages: b.messages ?? [], suite };
}

/** Faux si le message n'existe pas ou n'appartient pas à ce candidat. */
export async function marquerMessageLu(candidatId: string, messageId: string): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc('fn_marquer_message_lu', { p_candidat: candidatId, p_message: messageId });
  if (error) throw new Error(`fn_marquer_message_lu : ${error.message}`);
  return data === true;
}
