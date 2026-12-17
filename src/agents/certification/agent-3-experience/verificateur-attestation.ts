import type { DocumentSoumis } from '../types';
import type { PaysCode } from '../../../shared/types';

export interface DonneesAttestationExtraites {
  dateDebut?: Date;
  dateFin?: Date;
  nomEntreprise?: string;
  lieu?: string;
  paysEmployeur?: PaysCode;
}

export interface ResultatVerificationAttestation {
  valide: boolean;
  motif?: string;
  donnees?: DonneesAttestationExtraites;
}

export interface VerificateurAttestation {
  verifier(document: DocumentSoumis): Promise<ResultatVerificationAttestation>;
}

// Bouchon simulé, réservé aux tests. La lecture réelle (routeur IA de l'Agent #22,
// tâche « analyse-attestation-travail ») est dans certification/verificateurs-ia.ts et
// branchée par défaut dans l'Agent #23 depuis le 17/12/2026.
export const verificateurAttestationSimule: VerificateurAttestation = {
  async verifier(document) {
    if (!document.url) {
      return { valide: false, motif: 'Attestation de travail manquante' };
    }
    return { valide: true, donnees: {} };
  },
};
