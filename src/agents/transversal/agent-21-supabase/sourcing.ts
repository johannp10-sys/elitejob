import { getSupabaseClient } from './client';

// Sourcing d'offres (Agent #24, DT-034).

export interface SourceOffres {
  code: string;
  nom: string;
  urlFlux: string;
  paysDefaut: string | null;
  maxOffresParSession: number;
}

export interface ReferentielOffres {
  secteurs: string[];
  typesContrat: string[];
  pays: string[];
}

export interface OffreCollectee {
  titre: string;
  secteur: string;
  typeContrat: string;
  pays: string;
  localisation: string | null;
  description: string;
  nomEntreprise: string | null;
  lien: string;
  dateLimite: string | null;
  publieeLe: string | null;
}

export interface CompteursSession {
  offresLues: number;
  ajoutees: number;
  doublons: number;
  rejetees: number;
  enAttente: number;
  purgees: number;
  sourcesEnErreur: string[];
}

export async function lireSourcesActives(): Promise<SourceOffres[]> {
  const { data, error } = await getSupabaseClient()
    .from('sources_offres')
    .select('code, nom, url_flux, pays_defaut, max_offres_par_session')
    .eq('active', true)
    .order('code')
    .returns<{ code: string; nom: string; url_flux: string; pays_defaut: string | null; max_offres_par_session: number }[]>();
  if (error) throw error;
  return (data ?? []).map((r) => ({
    code: r.code,
    nom: r.nom,
    urlFlux: r.url_flux,
    paysDefaut: r.pays_defaut,
    maxOffresParSession: r.max_offres_par_session,
  }));
}

export async function lireReferentielOffres(): Promise<ReferentielOffres> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('referentiel_offres')
    .select('type, libelle')
    .eq('actif', true)
    .order('ordre')
    .returns<{ type: 'secteur' | 'type_contrat'; libelle: string }[]>();
  if (error) throw error;
  const { data: pays, error: e2 } = await client
    .from('pays')
    .select('code')
    .neq('etat', 'ferme')
    .returns<{ code: string }[]>();
  if (e2) throw e2;
  return {
    secteurs: (data ?? []).filter((r) => r.type === 'secteur').map((r) => r.libelle),
    typesContrat: (data ?? []).filter((r) => r.type === 'type_contrat').map((r) => r.libelle),
    pays: (pays ?? []).map((p) => p.code),
  };
}

/** Liens déjà collectés parmi ceux donnés (dédoublonnage avant tout appel IA). */
export async function liensDejaCollectes(liens: string[]): Promise<Set<string>> {
  if (liens.length === 0) return new Set();
  const { data, error } = await getSupabaseClient()
    .from('offres')
    .select('lien_externe')
    .eq('source', 'agent_24')
    .in('lien_externe', liens)
    .returns<{ lien_externe: string }[]>();
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.lien_externe));
}

/** Enregistre une offre collectée ; « doublon » si son lien existe déjà (index unique). */
export async function insererOffreCollectee(o: OffreCollectee): Promise<'ajoutee' | 'doublon'> {
  const { error } = await getSupabaseClient()
    .from('offres')
    .insert({
      source: 'agent_24',
      titre: o.titre,
      secteur: o.secteur,
      type_contrat: o.typeContrat,
      pays: o.pays,
      localisation: o.localisation,
      description: o.description,
      nom_entreprise_externe: o.nomEntreprise,
      lien_externe: o.lien,
      date_limite_soumission: o.dateLimite,
      ...(o.publieeLe ? { date_publication: o.publieeLe } : {}),
    });
  if (error) {
    if (error.code === '23505') return 'doublon';
    throw error;
  }
  return 'ajoutee';
}

export async function ouvrirSessionSourcing(): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('sessions_sourcing')
    .insert({})
    .select('id')
    .single<{ id: string }>();
  if (error) throw error;
  return data.id;
}

export async function fermerSessionSourcing(
  id: string,
  statut: 'terminee' | 'interrompue',
  c: CompteursSession
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('sessions_sourcing')
    .update({
      statut,
      fin: new Date().toISOString(),
      offres_lues: c.offresLues,
      ajoutees: c.ajoutees,
      doublons: c.doublons,
      rejetees: c.rejetees,
      en_attente: c.enAttente,
      purgees: c.purgees,
      sources_en_erreur: c.sourcesEnErreur,
    })
    .eq('id', id);
  if (error) throw error;
}

export async function purgerOffresExpirees(): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('fn_purger_offres');
  if (error) throw error;
  return Number(data ?? 0);
}
