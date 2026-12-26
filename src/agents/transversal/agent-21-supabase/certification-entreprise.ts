import { getSupabaseClient } from './client';
import { estNumeroDejaCertifie, IfuDejaUtiliseError, type VerificationEntreprisePersistee } from './repository';

// Certification de l'entreprise depuis l'espace recruteur (R1, audit du 19/12/2026, DT-047)
// et historiques complets du recruteur (R2). Règles dans la base (fonctions fn_*).

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) throw new Error(`${fonction} : ${error.message}`);
  return data as T;
}

/** Ancien envoi RCCM + IFU (avant le 21/12/2026), gardé pour les anciennes demandes. */
export function ouvrirDemandeCertification(input: {
  entrepriseId: string;
  recruteurId: string;
  cheminRccm: string;
  cheminIfu: string;
}): Promise<string> {
  return appeler<string>('fn_ouvrir_demande_certification', {
    p_entreprise: input.entrepriseId,
    p_recruteur: input.recruteurId,
    p_chemin_rccm: input.cheminRccm,
    p_chemin_ifu: input.cheminIfu,
  });
}

export type TypeOrganisation = 'entreprise' | 'association_ong';

/**
 * Demande de certification selon le type de structure (DT-059, 21/12/2026) : IFU seul pour une
 * entreprise, agrément et statuts pour une ONG ou une association. La base refuse tant que le
 * responsable du compte n'a pas fait vérifier sa pièce, son numéro WhatsApp et son email.
 */
export function ouvrirDemandeCertificationStructure(input: {
  entrepriseId: string;
  recruteurId: string;
  type: TypeOrganisation;
  cheminIfu: string | null;
  cheminAgrement: string | null;
  cheminStatuts: string | null;
}): Promise<string> {
  return appeler<string>('fn_ouvrir_demande_certification_structure', {
    p_entreprise: input.entrepriseId,
    p_recruteur: input.recruteurId,
    p_type: input.type,
    p_chemin_ifu: input.cheminIfu,
    p_chemin_agrement: input.cheminAgrement,
    p_chemin_statuts: input.cheminStatuts,
  });
}

/** Numéro auquel envoyer le code WhatsApp (empreinte seule en base). Lève une erreur lisible sinon. */
export function demanderCodeTelephoneRecruteur(recruteurId: string, empreinte: string, dureeSecondes: number): Promise<string> {
  return appeler<string>('fn_demander_code_telephone_recruteur', {
    p_recruteur: recruteurId, p_empreinte: empreinte, p_duree_secondes: dureeSecondes,
  });
}

/** Vrai si le code est bon et le numéro toujours celui du compte (5 essais par code). */
export function confirmerCodeTelephoneRecruteur(recruteurId: string, empreinte: string): Promise<boolean> {
  return appeler<boolean>('fn_confirmer_code_telephone_recruteur', { p_recruteur: recruteurId, p_empreinte: empreinte });
}

/** Version de la lecture de pièce qui commence ; null si le nom du compte a déjà changé (point 36). */
export function commencerIdentiteRecruteur(recruteurId: string, declare: { nom: string; prenoms: string }): Promise<number | null> {
  return appeler<number | null>('fn_commencer_identite_recruteur', {
    p_recruteur: recruteurId, p_nom: declare.nom, p_prenoms: declare.prenoms,
  });
}

/**
 * Résultat de la lecture de la pièce d'identité du responsable (Agent #1a). Faux, sans rien écrire,
 * si une autre pièce ou un changement de nom a pris la suite depuis cette version.
 */
export async function enregistrerIdentiteRecruteur(recruteurId: string, conforme: boolean, version: number): Promise<boolean> {
  return (await appeler<boolean | null>('fn_enregistrer_identite_recruteur', {
    p_recruteur: recruteurId, p_conforme: conforme, p_version: version,
  })) === true;
}

/** La demande n'est plus la dernière, ou ce qu'elle vérifiait a changé : son résultat est ignoré. */
export class DemandeDepasseeError extends Error {}

/** Résultat de la vérification d'une demande, écrit seulement s'il porte encore sur l'état courant (point 36). */
export async function enregistrerVerificationDemande(
  demandeId: string,
  verifie: { denomination: string; pays: string },
  v: Pick<VerificationEntreprisePersistee, 'certifiee' | 'ifu' | 'rccm' | 'ifuStatut'>
): Promise<void> {
  let ecrit: boolean | null;
  try {
    ecrit = await appeler<boolean | null>('fn_enregistrer_verification_demande', {
      p_demande: demandeId, p_denomination: verifie.denomination, p_pays: verifie.pays,
      p_verification: { certifiee: v.certifiee, ...(v.ifu ? { ifu: v.ifu } : {}), ...(v.rccm ? { rccm: v.rccm } : {}), ...(v.ifuStatut ? { ifuStatut: v.ifuStatut } : {}) },
    });
  } catch (e) {
    if (e instanceof Error && estNumeroDejaCertifie(e.message)) throw new IfuDejaUtiliseError();
    throw e;
  }
  if (ecrit !== true) throw new DemandeDepasseeError('Demande de certification dépassée');
}

/** Statut affiché par le site officiel, gardé sur la demande pour l'administrateur seulement (DT-066). */
export async function noterStatutSiteDemande(
  demandeId: string,
  s: { texte: string; aVerifier: boolean; domaine: string }
): Promise<void> {
  await appeler<null>('fn_noter_statut_site', {
    p_demande: demandeId, p_statut: s.texte, p_a_verifier: s.aVerifier, p_domaine: s.domaine,
  });
}

export async function deciderDemandeCertification(
  demandeId: string,
  statut: 'certifiee' | 'a_corriger' | 'en_attente',
  motifs: string[]
): Promise<void> {
  await appeler<null>('fn_decider_demande_certification', { p_demande: demandeId, p_statut: statut, p_motifs: motifs });
}

export type TypeHistoriqueRecruteur = 'revelations' | 'offres' | 'commandes' | 'analyses';

export interface PageHistorique {
  total: number;
  decalage: number;
  limite: number;
  elements: Record<string, unknown>[];
}

export function lireHistoriqueRecruteur(
  recruteurId: string,
  type: TypeHistoriqueRecruteur,
  options: { recherche?: string | null; decalage?: number; limite?: number } = {}
): Promise<PageHistorique> {
  return appeler<PageHistorique>('fn_historique_recruteur', {
    p_recruteur: recruteurId,
    p_type: type,
    p_recherche: options.recherche ?? null,
    p_decalage: options.decalage ?? 0,
    p_limite: options.limite ?? 20,
  });
}
