import type { DocumentSoumis } from '../types';

export interface DonneesDiplomeExtraites {
  dateDiplome?: Date;
  nomEtablissement?: string;
}

export interface ResultatVerificationDiplome {
  valide: boolean;
  motif?: string;
  donnees?: DonneesDiplomeExtraites;
}

export interface VerificateurDiplome {
  verifier(document: DocumentSoumis): Promise<ResultatVerificationDiplome>;
}

// Bouchon simulé : l'authenticité et l'extraction (établissement, dates,
// niveau) doivent passer par Agent #22 (DeepSeek Vision/OCR), qui n'existe
// pas encore. Même principe que le bouchon CNI d'Agent #1.
// TODO : brancher Agent #22 ici quand il sera construit.
export const verificateurDiplomeSimule: VerificateurDiplome = {
  async verifier(document) {
    if (!document.url) {
      return { valide: false, motif: 'Document diplôme manquant' };
    }
    // Sans OCR réel, aucune donnée n'est extraite : les croisements avec le
    // CV (index.ts) ne se déclenchent donc pas tant qu'un vérificateur réel
    // ou injecté ne fournit pas de données.
    return { valide: true, donnees: {} };
  },
};
