import { getSupabaseClient } from './client';

// Console de l'équipe de la plateforme (DT-043). Les droits sont vérifiés dans la base par
// chaque fonction fn_admin_* (fn_exiger_droit, fn_exiger_super_admin) ; ce module n'ouvre que
// la liste fermée de fonctions ci-dessous, et l'acteur vient toujours de la session vérifiée.

export const FONCTIONS_CONSOLE = [
  'fn_admin_tableau_de_bord',
  'fn_admin_fil_activite',
  'fn_admin_lire_grille',
  'fn_admin_modifier_prix',
  'fn_admin_modifier_tranche_analyse',
  'fn_admin_lire_historique',
  'fn_admin_etat_paiements',
  'fn_admin_revenus_par_service',
  'fn_admin_liste_paiements',
  'fn_admin_anomalies_paiement',
  'fn_admin_avoirs',
  'fn_admin_emettre_avoir',
  'fn_admin_services_offerts',
  'fn_admin_synthese_versements',
  'fn_admin_lister_ecarts',
  'fn_admin_traiter_ecart',
  'fn_admin_lister_equipe',
  'fn_admin_creer_utilisateur',
  'fn_admin_definir_droits',
  'fn_admin_changer_statut_utilisateur',
  'fn_admin_reinitialiser_totp',
  'fn_admin_lister_pays',
  'fn_admin_changer_etat_pays',
  'fn_admin_pays_prets',
  'fn_admin_lister_agregateurs',
  'fn_admin_changer_actif_agregateur',
  'fn_admin_ajouter_agregateur',
  'fn_admin_associer_agregateur_pays',
  'fn_admin_lister_ia',
  'fn_admin_journal_appels_ia',
  'fn_admin_modifier_route_ia',
  'fn_admin_modifier_modele_ia',
  'fn_admin_lister_avis',
  'fn_admin_publier_avis',
  'fn_admin_commentaires_a_relire',
  'fn_admin_prendre_commentaire',
  'fn_admin_decider_commentaire',
  'fn_admin_lister_versions_cgu',
  'fn_admin_publier_version_cgu',
  'fn_admin_publier_cgu_avec_texte',
  'fn_admin_lire_journal',
  'fn_admin_lire_referentiels',
  'fn_admin_enregistrer_terme',
  'fn_admin_statuts_entreprises',
] as const;

export type FonctionConsole = (typeof FONCTIONS_CONSOLE)[number];

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) throw new Error(`${fonction} : ${error.message}`);
  return data as T;
}

/** Appel d'une fonction de la console (liste fermée) au nom de l'acteur de la session. */
export async function appelerFonctionConsole(
  fonction: FonctionConsole,
  acteurId: string,
  params: Record<string, unknown> = {}
): Promise<unknown> {
  if (!(FONCTIONS_CONSOLE as readonly string[]).includes(fonction)) throw new Error('Fonction de console inconnue');
  return appeler<unknown>(fonction, { p_acteur: acteurId, ...params });
}

export interface ProfilConsole {
  id: string;
  nom: string;
  email: string;
  superAdmin: boolean;
  droits: string[];
}

/** Profil du membre actif (null s'il est désactivé). */
export async function lireProfilConsole(acteurId: string): Promise<ProfilConsole | null> {
  return appeler<ProfilConsole | null>('fn_console_profil', { p_acteur: acteurId });
}

export async function lireTotpConsole(acteurId: string): Promise<{ secretChiffre: string | null; active: boolean } | null> {
  return appeler('fn_console_totp_lire', { p_acteur: acteurId });
}

export async function preparerTotpConsole(acteurId: string, secretChiffre: string): Promise<void> {
  await appeler<void>('fn_console_totp_preparer', { p_acteur: acteurId, p_secret_chiffre: secretChiffre });
}

/** true si le code (son pas) n'a encore jamais servi ; p_activer = première confirmation. */
/** Compte un essai du code de l'application ; faux après 5 essais (DT-062). */
export async function compterEssaiTotpConsole(acteurId: string): Promise<boolean> {
  return (await appeler<boolean | null>('fn_console_totp_essai', { p_acteur: acteurId })) === true;
}

export async function accepterTotpConsole(acteurId: string, pas: number, activer: boolean): Promise<boolean> {
  return appeler<boolean>('fn_console_totp_accepter', { p_acteur: acteurId, p_pas: pas, p_activer: activer });
}
