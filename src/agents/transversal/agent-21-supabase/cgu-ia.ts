import { getSupabaseClient } from './client';

// CGU et routeur IA (étape 1 du plan de relance, DT-017 et DT-022). Toute la logique
// (version en vigueur, acceptation liée à la création du compte, garde des images,
// historique des routes, coût estimé) est dans la base (fonctions fn_*), jamais ici.

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) throw new Error(`${fonction} : ${error.message}`);
  return data as T;
}

export type PublicCgu = 'candidat' | 'recruteur';

export interface VersionCgu {
  id: string;
  public: PublicCgu;
  pays: string | null;
  version: string;
  empreinte_texte: string;
  clause_analyse_ia: boolean;
  en_vigueur_le: string;
}

/** Version des CGU à présenter à l'inscription (celle du pays, sinon la commune). */
export async function lireVersionCguEnVigueur(publicCgu: PublicCgu, pays: string | null): Promise<VersionCgu | null> {
  const ligne = await appeler<VersionCgu | null>('fn_version_cgu_en_vigueur', { p_public: publicCgu, p_pays: pays });
  return ligne && ligne.id ? ligne : null;
}

export async function publierVersionCgu(input: {
  acteurId: string;
  public: PublicCgu;
  pays: string | null;
  version: string;
  /** SHA-256 du texte exact publié, en hexadécimal. */
  empreinteTexte: string;
  clauseAnalyseIA: boolean;
  enVigueurLe?: string;
}): Promise<string> {
  return appeler<string>('fn_admin_publier_version_cgu', {
    p_acteur: input.acteurId,
    p_public: input.public,
    p_pays: input.pays,
    p_version: input.version,
    p_empreinte: input.empreinteTexte,
    p_clause_ia: input.clauseAnalyseIA,
    p_en_vigueur_le: input.enVigueurLe ?? null,
  });
}

export interface InscriptionCandidat {
  telephone: string;
  numero_whatsapp: string;
  email: string;
  civilite: 'mr' | 'mlle' | 'mme';
  nom: string;
  prenoms: string;
  date_naissance: string;
  lieu_naissance: string;
  nationalite: string;
  statut_matrimonial: 'celibataire' | 'marie' | 'veuf' | 'divorce';
  pays_residence_declare: string;
  nom_complet?: string | null;
  nom_epoux?: string | null;
}

/**
 * Crée le candidat ET enregistre son acceptation des CGU, ensemble ou rien.
 * Refusé si la version acceptée n'est pas celle en vigueur pour son pays.
 */
export async function creerCompteCandidat(input: {
  identite: InscriptionCandidat;
  versionCguId: string;
  adresseIp: string;
  appareil: string | null;
}): Promise<string> {
  return appeler<string>('fn_creer_compte_candidat', {
    p_identite: input.identite,
    p_version_cgu: input.versionCguId,
    p_adresse_ip: input.adresseIp,
    p_appareil: input.appareil,
  });
}

/** Vrai si la dernière version des CGU acceptée par le candidat contient la clause d'analyse IA. */
export async function analyseIAAutorisee(candidatId: string): Promise<boolean> {
  return (await appeler<boolean | null>('fn_analyse_ia_autorisee', { p_candidat: candidatId })) === true;
}

export type DifficulteIA = 'simple' | 'moyen' | 'difficile';
export type RoleAppelIA = 'principal' | 'escalade' | 'secours';
export type ResultatAppelIA = 'ok' | 'insuffisant' | 'erreur';

export interface RouteIA {
  tache: string;
  difficulte: DifficulteIA;
  avec_image: boolean;
  active: boolean;
  max_jetons_sortie: number;
  delai_ms: number;
  /** null si le modèle est désactivé. */
  modele_principal: string | null;
  principal_lit_images: boolean;
  modele_escalade: string | null;
  escalade_lit_images: boolean | null;
  modele_secours: string | null;
  secours_lit_images: boolean | null;
}

export async function lireRouteIA(tache: string): Promise<RouteIA | null> {
  const lignes = await appeler<RouteIA[] | null>('fn_lire_route_ia', { p_tache: tache });
  return lignes?.[0] ?? null;
}

export interface AppelIAJournalise {
  tache: string;
  agent: string;
  modele: string;
  role: RoleAppelIA;
  resultat: ResultatAppelIA;
  jetonsEntree: number;
  jetonsSortie: number;
  dureeMs: number;
}

/** Journal sans contenu : ni texte, ni image, ni réponse, ni identifiant de candidat. */
export async function enregistrerAppelIA(appel: AppelIAJournalise): Promise<void> {
  await appeler<null>('fn_enregistrer_appel_ia', {
    p_tache: appel.tache,
    p_agent: appel.agent,
    p_modele: appel.modele,
    p_role: appel.role,
    p_resultat: appel.resultat,
    p_jetons_entree: appel.jetonsEntree,
    p_jetons_sortie: appel.jetonsSortie,
    p_duree_ms: appel.dureeMs,
  });
}

export async function modifierRouteIA(input: {
  acteurId: string;
  tache: string;
  difficulte: DifficulteIA;
  principal: string;
  escalade: string | null;
  secours: string | null;
  maxJetonsSortie: number;
  delaiMs: number;
  active: boolean;
}): Promise<void> {
  await appeler<null>('fn_admin_modifier_route_ia', {
    p_acteur: input.acteurId,
    p_tache: input.tache,
    p_difficulte: input.difficulte,
    p_principal: input.principal,
    p_escalade: input.escalade,
    p_secours: input.secours,
    p_max_jetons: input.maxJetonsSortie,
    p_delai_ms: input.delaiMs,
    p_active: input.active,
  });
}

/** Texte publié d'une version des CGU (E1, audit du 19/12/2026) : null si la version n'a pas de texte publié. */
export interface TexteCgu {
  id: string;
  public: PublicCgu;
  pays: string | null;
  version: string;
  enVigueurLe: string;
  texte: string;
}

export async function lireTexteCgu(versionId: string): Promise<TexteCgu | null> {
  return (await appeler<TexteCgu | null>('fn_texte_cgu', { p_version: versionId })) ?? null;
}

export async function lireTexteCguEnVigueur(publicCgu: PublicCgu, pays: string | null): Promise<TexteCgu | null> {
  return (await appeler<TexteCgu | null>('fn_texte_cgu_en_vigueur', { p_public: publicCgu, p_pays: pays })) ?? null;
}
