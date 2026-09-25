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
