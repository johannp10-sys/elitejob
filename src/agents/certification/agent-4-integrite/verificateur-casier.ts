import type { DocumentSoumis } from '../types';

// Identité lue sur le casier.
export interface IdentiteExtraite {
  nom?: string;
  prenoms?: string;
  dateNaissance?: Date;
  lieuNaissance?: string;
}

// Étape 1 : lecture de l'identité SEULEMENT (et de l'exploitabilité du document).
export interface LectureIdentiteCasier {
  lisible: boolean;
  suspicionFalsification: boolean;
  identite?: IdentiteExtraite;
  motif?: string;
}

// Étape 2 : lecture du contenu, uniquement si l'identité est confirmée.
export interface LectureContenuCasier {
  lisible: boolean;
  // true dès qu'il y a une quelconque mention (contravention, délit ou crime).
  mentionAuCasier: boolean;
  motif?: string;
}

// Deux lectures séparées (DT-014) : le contenu d'un casier n'est jamais lu tant
// que l'identité n'est pas confirmée — si le document est celui d'un tiers, on
// ne traite pas ses données pénales.
export interface VerificateurCasier {
  lireIdentite(document: DocumentSoumis): Promise<LectureIdentiteCasier>;
  lireContenu(document: DocumentSoumis): Promise<LectureContenuCasier>;
}

// Bouchon simulé (lecture réelle via Agent #22 : certification/verificateurs-ia.ts).
// Sans OCR, aucune identité n'est lue : par défaut l'étape d'identité échoue
// (fermé par défaut). Les tests injectent une identité via cette fabrique.
export function creerVerificateurCasierSimule(
  options: { identite?: IdentiteExtraite; mentionAuCasier?: boolean } = {}
): VerificateurCasier {
  return {
    async lireIdentite(document) {
      if (!document.url) {
        return { lisible: false, suspicionFalsification: false, motif: 'Casier judiciaire manquant' };
      }
      return { lisible: true, suspicionFalsification: false, identite: options.identite };
    },
    async lireContenu(document) {
      if (!document.url) {
        return { lisible: false, mentionAuCasier: false, motif: 'Casier judiciaire manquant' };
      }
      return { lisible: true, mentionAuCasier: options.mentionAuCasier ?? false };
    },
  };
}

export const verificateurCasierSimule: VerificateurCasier = creerVerificateurCasierSimule();
