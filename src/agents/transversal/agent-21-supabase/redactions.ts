import { getSupabaseClient } from './client';

// Rédaction payante (Agent #15, DT-028). Un document se rédige contre une fourniture de service
// (payée ou offerte) du produit lui-même ou du pack complet, une seule fois par document :
// la contrainte unique (fourniture_id, produit) et le trigger fn_check_redaction l'imposent.

export type ProduitRedaction = 'cv_personnalise' | 'lettre_motivation' | 'mail_recruteur';

export interface Redaction {
  id: string;
  produit: ProduitRedaction;
  offreId: string | null;
  contenu: string;
  creeLe: Date;
}

interface RedactionRow {
  id: string;
  produit: ProduitRedaction;
  offre_id: string | null;
  contenu: string;
  created_at: string;
}

// Fourniture encore inutilisée pour ce document, la plus ancienne d'abord ; null si le candidat
// n'a pas payé (ou a déjà reçu tous les documents payés).
export async function fournitureRedactionDisponible(
  candidatId: string,
  produit: ProduitRedaction
): Promise<string | null> {
  const client = getSupabaseClient();
  const { data: fournitures, error } = await client
    .from('fournitures_service')
    .select('id')
    .eq('candidat_id', candidatId)
    .in('produit', [produit, 'pack_complet'])
    .order('created_at', { ascending: true })
    .returns<{ id: string }[]>();
  if (error) throw error;
  if (!fournitures || fournitures.length === 0) return null;

  const { data: utilisees, error: erreurUtilisees } = await client
    .from('redactions')
    .select('fourniture_id')
    .eq('candidat_id', candidatId)
    .eq('produit', produit)
    .returns<{ fourniture_id: string }[]>();
  if (erreurUtilisees) throw erreurUtilisees;
  const prises = new Set((utilisees ?? []).map((u) => u.fourniture_id));
  return fournitures.find((f) => !prises.has(f.id))?.id ?? null;
}

export async function enregistrerRedaction(r: {
  candidatId: string;
  fournitureId: string;
  produit: ProduitRedaction;
  offreId?: string;
  contenu: string;
}): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('redactions')
    .insert({
      candidat_id: r.candidatId,
      fourniture_id: r.fournitureId,
      produit: r.produit,
      offre_id: r.offreId ?? null,
      contenu: r.contenu,
    })
    .select('id')
    .single<{ id: string }>();
  if (error) throw error;
  return data.id;
}

export async function lireRedactionsCandidat(candidatId: string): Promise<Redaction[]> {
  const { data, error } = await getSupabaseClient()
    .from('redactions')
    .select('id, produit, offre_id, contenu, created_at')
    .eq('candidat_id', candidatId)
    .order('created_at', { ascending: false })
    .returns<RedactionRow[]>();
  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: r.id,
    produit: r.produit,
    offreId: r.offre_id,
    contenu: r.contenu,
    creeLe: new Date(r.created_at),
  }));
}

// --- Audit du 19/12/2026, lot 4 (S1, DT-049) : restitution des documents rédigés ---

export interface DocumentRedige {
  id: string;
  produit: ProduitRedaction;
  offre: string | null;
  contenu: string;
  le: string;
}

/** Dernier CV lu du candidat (écran des pièces) : source des rédactions ; null s'il n'en a pas. */
export async function dernierCvCandidat(candidatId: string): Promise<string | null> {
  const { data, error } = await getSupabaseClient().rpc('fn_dernier_cv_candidat', { p_candidat: candidatId });
  if (error) throw error;
  return (data as string | null) ?? null;
}

/** Document rédigé du candidat (jamais celui d'un autre) ; null s'il n'existe pas. */
export async function lireDocumentCandidat(candidatId: string, documentId: string): Promise<DocumentRedige | null> {
  const { data, error } = await getSupabaseClient().rpc('fn_document_candidat', { p_candidat: candidatId, p_document: documentId });
  if (error) throw error;
  return (data as DocumentRedige | null) ?? null;
}
