import { getSupabaseClient } from './client';

// Sourcing d'offres (Agent #24, DT-034) : base des sites d'offres de chaque pays.

export type TypeSourceOffres = 'rss' | 'page';
export type StatutSourceOffres = 'a_verifier' | 'active' | 'refusee_robots' | 'retiree';

export interface SourceOffres {
  code: string;
  nom: string;
  url: string;
  typeSource: TypeSourceOffres;
  paysDefaut: string | null;
  statut: StatutSourceOffres;
  robotsVerifieLe: string | null;
  maxOffresParSession: number;
}

export interface ReferentielOffres {
  secteurs: string[];
  typesContrat: string[];
  pays: string[];
  /** Nom de chaque pays ouvert ou en préparation (recherche des sites d'offres). */
  nomsPays: Record<string, string>;
}

export interface SourceDecouverte {
  code: string;
  nom: string;
  url: string;
  pays: string;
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

interface LigneSource {
  code: string;
  nom: string;
  url: string;
  type_source: TypeSourceOffres;
  pays_defaut: string | null;
  statut: StatutSourceOffres;
  robots_verifie_le: string | null;
  max_offres_par_session: number;
}

/** Toutes les sources connues (tous statuts) : les retirées et refusées ne sont jamais lues. */
export async function lireSourcesOffres(): Promise<SourceOffres[]> {
  const { data, error } = await getSupabaseClient()
    .from('sources_offres')
    .select('code, nom, url, type_source, pays_defaut, statut, robots_verifie_le, max_offres_par_session')
    .order('code')
    .returns<LigneSource[]>();
  if (error) throw error;
  return (data ?? []).map((r) => ({
    code: r.code,
    nom: r.nom,
    url: r.url,
    typeSource: r.type_source,
    paysDefaut: r.pays_defaut,
    statut: r.statut,
    robotsVerifieLe: r.robots_verifie_le,
    maxOffresParSession: r.max_offres_par_session,
  }));
}

/**
 * Résultat de la lecture du robots.txt : la source est mise en service ou refusée. Si le site
 * publie un flux RSS/Atom, la source passe à ce flux (sauf s'il est déjà enregistré ailleurs).
 */
export async function noterVerificationRobots(code: string, autorise: boolean, flux: string | null = null): Promise<void> {
  const client = getSupabaseClient();
  const maj = { statut: autorise ? 'active' : 'refusee_robots', robots_verifie_le: new Date().toISOString() };
  if (autorise && flux) {
    const { error } = await client.from('sources_offres').update({ ...maj, url: flux, type_source: 'rss' }).eq('code', code);
    if (!error) return;
    if (error.code !== '23505') throw error;
  }
  const { error } = await client.from('sources_offres').update(maj).eq('code', code);
  if (error) throw error;
}

/** Ajoute un site trouvé par l'orchestrateur ; rien si l'adresse ou le code existe déjà. */
export async function ajouterSourceDecouverte(s: SourceDecouverte): Promise<boolean> {
  const { error } = await getSupabaseClient()
    .from('sources_offres')
    .insert({ code: s.code, nom: s.nom, url: s.url, type_source: 'page', pays_defaut: s.pays, decouverte: 'automatique' });
  if (error) {
    if (error.code === '23505') return false;
    throw error;
  }
  return true;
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
    .select('code, nom')
    .neq('etat', 'ferme')
    .returns<{ code: string; nom: string }[]>();
  if (e2) throw e2;
  return {
    secteurs: (data ?? []).filter((r) => r.type === 'secteur').map((r) => r.libelle),
    typesContrat: (data ?? []).filter((r) => r.type === 'type_contrat').map((r) => r.libelle),
    pays: (pays ?? []).map((p) => p.code),
    nomsPays: Object.fromEntries((pays ?? []).map((p) => [p.code, p.nom])),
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
