import { getSupabaseClient } from './client';

// Requêtes typées exposées par Agent #21. Pour l'instant : uniquement ce dont
// Agent #19 a besoin (consentement non-remboursement, CLAUDE.md règle #2).
// À étendre au fur et à mesure des agents suivants (§ordre de construction).

export async function getConsentementCandidat(
  candidatId: string
): Promise<boolean> {
  const { data, error } = await getSupabaseClient()
    .from('candidats')
    .select('consentement_non_remboursement')
    .eq('id', candidatId)
    .single();

  if (error) {
    throw error;
  }

  return data?.consentement_non_remboursement ?? false;
}

export async function enregistrerConsentementCandidat(
  candidatId: string
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('candidats')
    .update({
      consentement_non_remboursement: true,
      consentement_non_remboursement_le: new Date().toISOString(),
    })
    .eq('id', candidatId);

  if (error) {
    throw error;
  }
}

export async function getConsentementEntreprise(
  entrepriseId: string
): Promise<boolean> {
  const { data, error } = await getSupabaseClient()
    .from('entreprises')
    .select('consentement_non_remboursement')
    .eq('id', entrepriseId)
    .single();

  if (error) {
    throw error;
  }

  return data?.consentement_non_remboursement ?? false;
}

export async function enregistrerConsentementEntreprise(
  entrepriseId: string
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('entreprises')
    .update({
      consentement_non_remboursement: true,
      consentement_non_remboursement_le: new Date().toISOString(),
    })
    .eq('id', entrepriseId);

  if (error) {
    throw error;
  }
}

export interface VerificationEntreprisePersistee {
  rccm?: string;
  ifu?: string;
  typeStructure?: 'sarl_sa' | 'individuelle';
  signataire?: string;
  ifuStatut?: 'actif' | 'desactive';
  certifiee: boolean;
}

/** Ce numéro IFU (DT-062) ou RCCM (DT-065) est déjà celui d'un autre compte certifié. */
export class IfuDejaUtiliseError extends Error {
  constructor() {
    super('Numéro IFU ou RCCM déjà utilisé par un autre compte');
    this.name = 'IfuDejaUtiliseError';
  }
}

/** L'erreur de la base dit que le numéro appartient déjà à un autre compte certifié. */
export function estNumeroDejaCertifie(message: string): boolean {
  return message.includes('uq_entreprises_ifu_certifie') || message.includes('uq_entreprises_rccm_certifie');
}

// Résultat de l'Agent #6. Le pays du registre (palier tarifaire) s'écrit à part, une seule fois
// (`commiterTariffCountryEntrepriseSiAbsent`) : le trigger fn_lock_tariff_country refuse ensuite
// tout changement.
export async function enregistrerVerificationEntreprise(
  entrepriseId: string,
  v: VerificationEntreprisePersistee
): Promise<void> {
  const maj: Record<string, unknown> = { certifiee: v.certifiee };
  if (v.rccm) maj.rccm = v.rccm;
  if (v.ifu) maj.ifu = v.ifu;
  if (v.typeStructure) maj.type_structure = v.typeStructure;
  if (v.signataire) maj.nom_signataire_extrait = v.signataire;
  if (v.ifuStatut) {
    maj.ifu_statut = v.ifuStatut;
    maj.ifu_derniere_verif = new Date().toISOString();
  }
  const { error } = await getSupabaseClient().from('entreprises').update(maj).eq('id', entrepriseId);
  if (error) {
    if (estNumeroDejaCertifie(error.message)) throw new IfuDejaUtiliseError();
    throw error;
  }
}

export async function commiterTariffCountryEntrepriseSiAbsent(
  entrepriseId: string,
  pays: string
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('entreprises')
    .update({ tariff_country: pays })
    .eq('id', entrepriseId)
    .is('tariff_country', null);
  if (error) {
    throw error;
  }
}
