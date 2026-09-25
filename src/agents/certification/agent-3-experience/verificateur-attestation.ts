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

// Bouchon simulé : même principe que le diplôme (#2) et la CNI (#1).
// TODO : brancher Agent #22 ici quand il sera construit.
export const verificateurAttestationSimule: VerificateurAttestation = {
  async verifier(document) {
    if (!document.url) {
      return { valide: false, motif: 'Attestation de travail manquante' };
    }
    return { valide: true, donnees: {} };
  },
};
