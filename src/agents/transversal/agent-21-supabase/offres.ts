import { getSupabaseClient } from './client';
import type { PaysCode } from '../../../shared/types';

export type StatutOffre = 'active' | 'expiree' | 'purgee';

export interface Offre {
  id: string;
  source: 'plateforme' | 'agent_24';
  entrepriseId: string | null;
  nomEntrepriseExterne: string | null;
  titre: string;
  secteur: string;
  typeContrat: string;
  pays: PaysCode;
  localisation: string | null;
  description: string;
  statut: StatutOffre;
  lienExterne: string | null;
  // null = aucune date limite indiquée (l'offre n'expire jamais par ce champ).
  dateLimiteSoumission: Date | null;
}

interface OffreRow {
  id: string;
  source: 'plateforme' | 'agent_24';
  entreprise_id: string | null;
  nom_entreprise_externe: string | null;
  titre: string;
  secteur: string;
  type_contrat: string;
  pays: PaysCode;
  localisation: string | null;
  description: string;
  statut: StatutOffre;
  lien_externe: string | null;
  date_limite_soumission: string | null;
}

export function mapOffreRow(row: OffreRow): Offre {
  return {
    id: row.id,
    source: row.source,
    entrepriseId: row.entreprise_id,
    nomEntrepriseExterne: row.nom_entreprise_externe,
    titre: row.titre,
    secteur: row.secteur,
    typeContrat: row.type_contrat,
    pays: row.pays,
    localisation: row.localisation,
    description: row.description,
    statut: row.statut,
    lienExterne: row.lien_externe,
    dateLimiteSoumission: row.date_limite_soumission
      ? new Date(`${row.date_limite_soumission}T00:00:00Z`)
      : null,
  };
}

export async function getOffre(offreId: string): Promise<Offre | null> {
  const { data, error } = await getSupabaseClient()
    .from('offres')
    .select('*')
    .eq('id', offreId)
    .returns<OffreRow[]>()
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data ? mapOffreRow(data) : null;
}

// Candidat pré-filtré : uniquement des champs non identifiants (ni nom, ni
// téléphone, ni email) — la fonction SQL n'en renvoie pas.
export interface CandidatPreFiltre {
  candidatId: string;
  competences: string[];
  niveauSeniorite: string | null;
  scoreProfil: number | null;
}

export interface OptionsPreFiltrage {
  visibleRecruteurUniquement?: boolean;
  limite?: number;
}

interface CandidatPreFiltreRow {
  candidat_id: string;
  competences: string[];
  niveau_seniorite: string | null;
  score_profil: number | null;
}

export function mapCandidatPreFiltreRow(row: CandidatPreFiltreRow): CandidatPreFiltre {
  return {
    candidatId: row.candidat_id,
    competences: row.competences,
    niveauSeniorite: row.niveau_seniorite,
    scoreProfil: row.score_profil,
  };
}

// DT-001 : seule porte d'entrée vers la liste de candidats à scorer. Appelle
// la fonction SQL prefiltrer_candidats_pour_offre (secteur, contrat, pays,
// localisation, statut actif, date limite non dépassée, plafond de résultats).
export async function prefiltrerCandidatsPourOffre(
  offreId: string,
  options: OptionsPreFiltrage = {}
): Promise<CandidatPreFiltre[]> {
  const { data, error } = await getSupabaseClient().rpc('prefiltrer_candidats_pour_offre', {
    p_offre_id: offreId,
    p_visible_recruteur_uniquement: options.visibleRecruteurUniquement ?? false,
    p_limite: options.limite ?? 50,
  });

  if (error) {
    throw error;
  }

  // Client non typé à partir du schéma : on affirme la forme des lignes.
  const lignes = (data ?? []) as unknown as CandidatPreFiltreRow[];
  return lignes.map(mapCandidatPreFiltreRow);
}

// ----------------------------------------------------------------------------
// Offres publiques (page d'accueil, site et application, sans connexion)

/** Offre visible d'un visiteur : l'entreprise et le lien ne sont donnés que pour une offre
 *  collectée par l'Agent #24 (déjà publique ailleurs) ; une offre de la plateforme reste anonyme. */
export interface OffrePublique {
  id: string;
  titre: string;
  secteur: string;
  typeContrat: string;
  pays: string;
  localisation: string | null;
  dateLimite: string | null;
  publieeLe: string | null;
  source: 'plateforme' | 'agent_24';
  entreprise: string | null;
  lien: string | null;
}

export interface FiltresOffresPubliques {
  recherche?: string | null;
  pays?: string | null;
  secteur?: string | null;
  typeContrat?: string | null;
  limite?: number;
}

interface OffrePubliqueRow {
  id: string;
  titre: string;
  secteur: string;
  type_contrat: string;
  pays: string;
  localisation: string | null;
  date_limite_soumission: string | null;
  date_publication: string | null;
  source: 'plateforme' | 'agent_24';
  nom_entreprise_externe: string | null;
  lien_externe: string | null;
}

/** Échappe % _ et \ pour une recherche « contient » (ilike). */
export function motifContient(texte: string): string {
  return `%${texte.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export function mapOffrePubliqueRow(r: OffrePubliqueRow): OffrePublique {
  const externe = r.source === 'agent_24';
  return {
    id: r.id,
    titre: r.titre,
    secteur: r.secteur,
    typeContrat: r.type_contrat,
    pays: r.pays,
    localisation: r.localisation,
    dateLimite: r.date_limite_soumission,
    publieeLe: r.date_publication,
    source: r.source,
    entreprise: externe ? r.nom_entreprise_externe : null,
    lien: externe ? r.lien_externe : null,
  };
}

/** Offres actives et non échues, les plus récentes d'abord (50 au plus), avec leur nombre total. */
export async function lireOffresPubliques(
  f: FiltresOffresPubliques,
  aujourdHui: string = new Date().toISOString().slice(0, 10),
): Promise<{ offres: OffrePublique[]; total: number }> {
  const limite = Math.min(Math.max(f.limite ?? 24, 1), 50);
  let requete = getSupabaseClient()
    .from('offres')
    .select(
      'id,titre,secteur,type_contrat,pays,localisation,date_limite_soumission,date_publication,source,nom_entreprise_externe,lien_externe',
      { count: 'exact' },
    )
    .eq('statut', 'active')
    .or(`date_limite_soumission.is.null,date_limite_soumission.gte.${aujourdHui}`);
  if (f.pays) requete = requete.eq('pays', f.pays);
  if (f.secteur) requete = requete.eq('secteur', f.secteur);
  if (f.typeContrat) requete = requete.eq('type_contrat', f.typeContrat);
  if (f.recherche) requete = requete.ilike('titre', motifContient(f.recherche));
  const { data, error, count } = await requete
    .order('date_publication', { ascending: false })
    .limit(limite)
    .returns<OffrePubliqueRow[]>();
  if (error) throw error;
  return { offres: (data ?? []).map(mapOffrePubliqueRow), total: count ?? (data ?? []).length };
}
