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

// Bouchon simulé, réservé aux tests. La lecture réelle (routeur IA de l'Agent #22,
// tâche « analyse-diplome ») est dans certification/verificateurs-ia.ts et branchée
// par défaut dans l'Agent #23 depuis le 17/12/2026.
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
