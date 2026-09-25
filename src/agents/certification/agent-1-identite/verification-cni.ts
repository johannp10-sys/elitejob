import type { DocumentSoumis } from '../types';
import type { PaysCode } from '../../../shared/types';

export interface ResultatVerificationCni {
  valide: boolean;
  motif?: string;
}

export interface VerificateurCni {
  verifier(document: DocumentSoumis): Promise<ResultatVerificationCni>;
}

// Bouchon simulé : la vérification CNI réelle (OCR/analyse de document) doit
// passer par Agent #22 (DeepSeek Vision/OCR), qui n'existe pas encore.
// TODO : brancher Agent #22 ici quand il sera construit.
export const verificateurCniSimule: VerificateurCni = {
  async verifier(document) {
    if (!document.url) {
      return { valide: false, motif: 'Document CNI manquant' };
    }
    return { valide: true };
  },
};

// Priorité 2 de BACKEND_SPEC.md §3.3 (repli, primo-demandeurs sans
// attestation de travail) : pays de résidence déclaré, croisé avec
// l'indicatif téléphonique. Ne jamais utiliser l'IP ni le pays du moyen de
// paiement (règle CLAUDE.md #4).
const INDICATIF_PAR_PAYS: Record<PaysCode, string> = {
  CI: '225',
  SN: '221',
  ML: '223',
  BF: '226',
  NE: '227',
};

export type ResultatRepliTariffCountry =
  | { pays: PaysCode; source: 'n1_fallback' }
  | { pays: null; motif: string };

function extraireIndicatif(telephoneE164: string): string {
  return telephoneE164.replace(/^\+/, '').slice(0, 3);
}

export function determinerRepliTariffCountry(
  paysResidenceDeclare: PaysCode,
  telephone: string
): ResultatRepliTariffCountry {
  const indicatifTelephone = extraireIndicatif(telephone);
  const indicatifAttendu = INDICATIF_PAR_PAYS[paysResidenceDeclare];

  if (indicatifTelephone !== indicatifAttendu) {
    return {
      pays: null,
      motif:
        `Incohérence entre le pays de résidence déclaré (${paysResidenceDeclare}) ` +
        `et l'indicatif téléphonique (+${indicatifTelephone})`,
    };
  }

  return { pays: paysResidenceDeclare, source: 'n1_fallback' };
}
