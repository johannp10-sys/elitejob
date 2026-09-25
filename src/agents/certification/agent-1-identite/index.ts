import type { DocumentSoumis, ResultatVerificationNiveau } from '../types';
import type { PaysCode } from '../../../shared/types';
import { VerificateurCni, verificateurCniSimule, determinerRepliTariffCountry } from './verification-cni';

export * from './etape0';
export type { EnvoyeurSms } from './sms';
export { envoyeurSmsSimule } from './sms';
export type { EnvoyeurEmail } from './email';
export { envoyeurEmailSimule } from './email';
export type { VerificateurCni, ResultatVerificationCni } from './verification-cni';
export { verificateurCniSimule, determinerRepliTariffCountry } from './verification-cni';

// Suspension en cas d'incohérence : 72h, décision explicite de l'utilisateur.
// Aucune automatisation à l'expiration pour l'instant — cf. observations
// envoyées (certification-pipeline-notes.pdf) : le comportement réel sera
// décidé avec Agent #7 (Anti-Fraude), à qui cette règle appartient
// logiquement. On se contente ici de stocker suspendu_jusqu_a.
const DUREE_SUSPENSION_MS = 72 * 60 * 60 * 1000;

export interface ContexteVerificationIdentite {
  paysResidenceDeclare: PaysCode;
  telephone: string; // E.164, déjà vérifié à l'Étape 0
}

// Fonction appelée par Agent #23 dans le pipeline de certification (niveau 1).
// Ne renvoie qu'une PROPOSITION de tariff_country : Agent #1 n'écrit jamais ce
// champ lui-même (cf. observations — le trigger fn_lock_tariff_country
// verrouillerait la valeur avant qu'Agent #3 ait pu faire valoir sa priorité
// sur l'attestation de travail). C'est Agent #23 qui décide et écrit.
export async function verifierIdentite(
  documentCni: DocumentSoumis,
  contexte: ContexteVerificationIdentite,
  verificateur: VerificateurCni = verificateurCniSimule
): Promise<ResultatVerificationNiveau> {
  const resultatCni = await verificateur.verifier(documentCni);

  if (!resultatCni.valide) {
    return {
      niveau: 1,
      statut: 'suspendu',
      motifBlocage: resultatCni.motif ?? 'Vérification CNI non concluante',
      suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
    };
  }

  const repli = determinerRepliTariffCountry(contexte.paysResidenceDeclare, contexte.telephone);

  if (!repli.pays) {
    return {
      niveau: 1,
      statut: 'suspendu',
      motifBlocage: repli.motif,
      suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
    };
  }

  return {
    niveau: 1,
    statut: 'valide',
    propositionTariffCountry: { pays: repli.pays, source: 'n1_fallback' },
  };
}
