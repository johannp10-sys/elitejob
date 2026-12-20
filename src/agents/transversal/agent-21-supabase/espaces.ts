import { getSupabaseClient } from './client';

// Espaces candidat et recruteur (DT-040) : inscription d'un recruteur, connexion par code envoyé
// par email, données des tableaux de bord, offres. Toute la logique est dans la base (fn_*).

export type Espace = 'candidat' | 'recruteur';
/** Espaces où l'on se connecte par code email (la console de l'équipe en plus, DT-043). */
export type EspaceConnexion = Espace | 'console';

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) throw new Error(`${fonction} : ${error.message}`);
  return data as T;
}

export interface InscriptionRecruteur {
  entreprise: { nom: string; pays: string };
  recruteur: { email: string; nom: string; prenoms: string; telephone?: string | null; fonction?: string | null };
}

export async function creerCompteRecruteur(input: InscriptionRecruteur & {
  versionCguId: string;
  adresseIp: string;
  appareil: string | null;
}): Promise<{ recruteurId: string; entrepriseId: string }> {
  return appeler('fn_creer_compte_recruteur', {
    p_entreprise: input.entreprise,
    p_recruteur: input.recruteur,
    p_version_cgu: input.versionCguId,
    p_adresse_ip: input.adresseIp,
    p_appareil: input.appareil,
  });
}

/** Compte à qui envoyer le code, ou null (adresse inconnue, ou trop de codes dans l'heure). */
export async function demanderCodeConnexion(input: {
  espace: EspaceConnexion; email: string; empreinte: string; dureeMinutes: number;
}): Promise<string | null> {
  return appeler<string | null>('fn_demander_code_connexion', {
    p_espace: input.espace, p_email: input.email, p_empreinte: input.empreinte, p_duree_minutes: input.dureeMinutes,
  });
}

/** Compte si le code est bon, sinon null (un essai de plus est compté). */
export async function verifierCodeConnexion(input: { espace: EspaceConnexion; email: string; empreinte: string }): Promise<string | null> {
  return appeler<string | null>('fn_verifier_code_connexion', {
    p_espace: input.espace, p_email: input.email, p_empreinte: input.empreinte,
  });
}

export async function lireEspaceCandidat(candidatId: string): Promise<Record<string, unknown> | null> {
  return appeler<Record<string, unknown> | null>('fn_espace_candidat', { p_candidat: candidatId });
}

export async function lireEspaceRecruteur(recruteurId: string): Promise<Record<string, unknown> | null> {
  return appeler<Record<string, unknown> | null>('fn_espace_recruteur', { p_recruteur: recruteurId });
}

/** DT-053 : la certification de l'entreprise a-t-elle été réglée (vérification ouverte) ? */
export async function certificationEntreprisePayee(entrepriseId: string): Promise<boolean> {
  return (await appeler<boolean | null>('fn_certification_entreprise_payee', { p_entreprise: entrepriseId })) === true;
}

export interface OffrePourCandidat {
  id: string;
  titre: string;
  secteur: string;
  typeContrat: string;
  pays: string;
  localisation: string | null;
  dateLimite: string | null;
  source: 'plateforme' | 'agent_24';
  entreprise: string | null;
  lien: string | null;
}

export async function lireOffresPourCandidat(candidatId: string, limite = 20): Promise<OffrePourCandidat[]> {
  const rows = await appeler<{
    id: string; titre: string; secteur: string; type_contrat: string; pays: string; localisation: string | null;
    date_limite: string | null; source: 'plateforme' | 'agent_24'; entreprise: string | null; lien: string | null;
  }[]>('fn_offres_pour_candidat', { p_candidat: candidatId, p_limite: limite });
  return (rows ?? []).map((r) => ({
    id: r.id, titre: r.titre, secteur: r.secteur, typeContrat: r.type_contrat, pays: r.pays,
    localisation: r.localisation, dateLimite: r.date_limite, source: r.source, entreprise: r.entreprise, lien: r.lien,
  }));
}

export async function entrepriseDuRecruteur(recruteurId: string): Promise<string | null> {
  return appeler<string | null>('fn_entreprise_du_recruteur', { p_recruteur: recruteurId });
}

export async function offreDuRecruteur(recruteurId: string, offreId: string): Promise<boolean> {
  return (await appeler<boolean | null>('fn_offre_du_recruteur', { p_recruteur: recruteurId, p_offre: offreId })) === true;
}

export async function candidatVisible(candidatId: string): Promise<boolean> {
  return (await appeler<boolean | null>('fn_candidat_visible', { p_candidat: candidatId })) === true;
}

export interface OffreAPublier {
  titre: string;
  secteur: string;
  typeContrat: string;
  pays: string;
  localisation: string | null;
  description: string;
  dateLimite: string | null;
}

export async function publierOffreRecruteur(recruteurId: string, o: OffreAPublier): Promise<string> {
  return appeler<string>('fn_publier_offre_recruteur', {
    p_recruteur: recruteurId, p_titre: o.titre, p_secteur: o.secteur, p_type_contrat: o.typeContrat,
    p_pays: o.pays, p_localisation: o.localisation, p_description: o.description, p_date_limite: o.dateLimite,
  });
}

/** La commande appartient-elle au compte (candidat, ou entreprise du recruteur) ? */
export async function commandeDuCompte(espace: Espace, compteId: string, commandeId: string): Promise<boolean> {
  return (await appeler<boolean | null>('fn_commande_du_compte', { p_commande: commandeId, p_espace: espace, p_compte: compteId })) === true;
}

/** Modification du profil du recruteur (DT-054) : responsable, téléphone, fonction ; nom et pays de l'entreprise avant la certification. */
export interface ModificationProfilRecruteur {
  nom?: string;
  prenoms?: string;
  telephone?: string | null;
  fonction?: string | null;
  entreprise?: string;
  pays?: string;
}

export async function modifierProfilRecruteur(recruteurId: string, modifs: ModificationProfilRecruteur): Promise<void> {
  await appeler<null>('fn_modifier_profil_recruteur', { p_recruteur: recruteurId, p_modifs: modifs });
}

/** Changement d'email du recruteur : code envoyé au nouvel email (empreinte seule en base). */
export async function demanderChangementEmailRecruteur(input: {
  recruteurId: string; email: string; empreinte: string; dureeMinutes: number;
}): Promise<void> {
  await appeler<null>('fn_demander_changement_email_recruteur', {
    p_recruteur: input.recruteurId, p_email: input.email, p_empreinte: input.empreinte, p_duree_minutes: input.dureeMinutes,
  });
}

/** Vrai si le code est bon : le nouvel email remplace l'ancien (connexion comprise). */
export async function confirmerChangementEmailRecruteur(input: { recruteurId: string; empreinte: string }): Promise<boolean> {
  return Boolean(await appeler<boolean>('fn_confirmer_changement_email_recruteur', {
    p_recruteur: input.recruteurId, p_empreinte: input.empreinte,
  }));
}
