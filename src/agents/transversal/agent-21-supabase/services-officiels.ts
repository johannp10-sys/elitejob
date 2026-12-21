import { getSupabaseClient } from './client';

// Sites officiels de chaque pays (Agent #6, vérification de l'IFU en ligne, 17/12/2026).

// « registre_entreprises » (21/12/2026) : page publique de recherche d'une entreprise par son nom
// au registre du commerce (portail RCCM de l'OHADA), pour un pays sans page de vérification fiscale.
export type TypeServiceOfficiel = 'verification_ifu' | 'fiscal' | 'registre' | 'registre_entreprises';

export interface ServiceOfficiel {
  type: TypeServiceOfficiel;
  domaine: string;
  urlVerification: string | null;
}

export async function lireServicesOfficiels(pays: string): Promise<ServiceOfficiel[]> {
  const { data, error } = await getSupabaseClient()
    .from('services_officiels')
    .select('type, domaine, url_verification')
    .eq('pays', pays)
    .eq('actif', true)
    .order('decouverte')
    .returns<{ type: TypeServiceOfficiel; domaine: string; url_verification: string | null }[]>();
  if (error) throw error;
  return (data ?? []).map((r) => ({ type: r.type, domaine: r.domaine, urlVerification: r.url_verification }));
}

/** Page de vérification trouvée par l'orchestrateur ; rien si elle est déjà connue. */
export async function ajouterServiceOfficielDecouvert(pays: string, domaine: string, urlVerification: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('services_officiels')
    .insert({ pays, type: 'verification_ifu', domaine, url_verification: urlVerification, decouverte: 'automatique' });
  if (error && error.code !== '23505') throw error;
}

export async function lireNomPays(pays: string): Promise<string> {
  const { data, error } = await getSupabaseClient().from('pays').select('nom').eq('code', pays).maybeSingle<{ nom: string }>();
  if (error) throw error;
  return data?.nom ?? pays;
}
