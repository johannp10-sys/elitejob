import {
  analyserDocumentIA,
  dependancesAgent22ParDefaut,
  PROMPT_ATTESTATION,
  PROMPT_CASIER_CONTENU,
  PROMPT_CASIER_IDENTITE,
  PROMPT_CNI,
  PROMPT_DIPLOME,
  type DependancesAgent22,
} from '../transversal/agent-22-deepseek';
import type { VerificateurCni } from './agent-1-identite';
import type { VerificateurDiplome } from './agent-2-diplomes';
import type { VerificateurAttestation } from './agent-3-experience';
import type { VerificateurCasier } from './agent-4-integrite';
import type { PaysCode } from '../../shared/types';

// Implémentations réelles (via Agent #22) des vérificateurs jusqu'ici simulés.
// NON branchées par défaut : Agent #23 continue d'utiliser les bouchons tant que
// ces fabriques ne sont pas explicitement injectées. Et même injectées, l'Agent
// #22 refuse tout appel tant que le consentement CGU n'est pas branché (DT-012).
// Une panne de l'API lève une erreur (elle ne suspend jamais un candidat).

const PAYS_VALIDES: PaysCode[] = ['CI', 'SN', 'ML', 'BF', 'NE'];

function texte(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

function booleen(v: unknown): boolean {
  return v === true;
}

function dateIso(v: unknown): Date | undefined {
  const t = texte(v);
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    return undefined;
  }
  const d = new Date(`${t}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function pays(v: unknown): PaysCode | undefined {
  return PAYS_VALIDES.find((p) => p === v);
}

export function creerVerificateurCniIA(
  candidatId: string,
  deps: DependancesAgent22 = dependancesAgent22ParDefaut(),
  maintenant: () => Date = () => new Date()
): VerificateurCni {
  return {
    async verifier(document) {
      if (!document.url) {
        return { valide: false, motif: 'Document CNI manquant' };
      }

      const r = await analyserDocumentIA(
        { candidatId, prompt: PROMPT_CNI, imageUrl: document.url },
        deps
      );

      if (!booleen(r.lisible)) {
        return { valide: false, motif: texte(r.motif) ?? "Pièce d'identité illisible" };
      }
      if (r.typeDocument !== 'cni' && r.typeDocument !== 'passeport') {
        return { valide: false, motif: "Le document fourni n'est pas une pièce d'identité" };
      }
      if (booleen(r.suspicionFalsification)) {
        return { valide: false, motif: texte(r.motif) ?? 'Indices de falsification' };
      }
      const expiration = dateIso(r.dateExpiration);
      if (expiration && expiration < maintenant()) {
        return { valide: false, motif: "Pièce d'identité expirée" };
      }
      return { valide: true };
    },
  };
}

export function creerVerificateurDiplomeIA(
  candidatId: string,
  deps: DependancesAgent22 = dependancesAgent22ParDefaut()
): VerificateurDiplome {
  return {
    async verifier(document) {
      if (!document.url) {
        return { valide: false, motif: 'Document diplôme manquant' };
      }

      const r = await analyserDocumentIA(
        { candidatId, prompt: PROMPT_DIPLOME, imageUrl: document.url },
        deps
      );

      if (!booleen(r.lisible)) {
        return { valide: false, motif: texte(r.motif) ?? 'Diplôme illisible' };
      }
      if (booleen(r.suspicionFalsification)) {
        return { valide: false, motif: texte(r.motif) ?? 'Indices de falsification' };
      }
      return {
        valide: true,
        donnees: { dateDiplome: dateIso(r.dateDiplome), nomEtablissement: texte(r.nomEtablissement) },
      };
    },
  };
}

export function creerVerificateurAttestationIA(
  candidatId: string,
  deps: DependancesAgent22 = dependancesAgent22ParDefaut()
): VerificateurAttestation {
  return {
    async verifier(document) {
      if (!document.url) {
        return { valide: false, motif: 'Attestation de travail manquante' };
      }

      const r = await analyserDocumentIA(
        { candidatId, prompt: PROMPT_ATTESTATION, imageUrl: document.url },
        deps
      );

      if (!booleen(r.lisible)) {
        return { valide: false, motif: texte(r.motif) ?? 'Attestation illisible' };
      }
      if (booleen(r.suspicionFalsification)) {
        return { valide: false, motif: texte(r.motif) ?? 'Indices de falsification' };
      }
      return {
        valide: true,
        donnees: {
          dateDebut: dateIso(r.dateDebut),
          dateFin: dateIso(r.dateFin),
          nomEntreprise: texte(r.nomEntreprise),
          lieu: texte(r.lieu),
          paysEmployeur: pays(r.paysEmployeur),
        },
      };
    },
  };
}

// Casier en deux lectures séparées (DT-014) : l'identité, puis le contenu. Ces
// fonctions ne font que LIRE ; les décisions (resoumission, rejet définitif,
// DT-013) sont prises par Agent #4, qui n'appelle lireContenu que si l'identité
// correspond à la CNI validée.
export function creerVerificateurCasierIA(
  candidatId: string,
  deps: DependancesAgent22 = dependancesAgent22ParDefaut()
): VerificateurCasier {
  return {
    async lireIdentite(document) {
      if (!document.url) {
        return { lisible: false, suspicionFalsification: false, motif: 'Casier judiciaire manquant' };
      }

      const r = await analyserDocumentIA(
        { candidatId, prompt: PROMPT_CASIER_IDENTITE, imageUrl: document.url },
        deps
      );

      return {
        lisible: booleen(r.lisible),
        suspicionFalsification: booleen(r.suspicionFalsification),
        identite: {
          nom: texte(r.nom),
          prenoms: texte(r.prenoms),
          dateNaissance: dateIso(r.dateNaissance),
          lieuNaissance: texte(r.lieuNaissance),
        },
        motif: texte(r.motif),
      };
    },

    async lireContenu(document) {
      if (!document.url) {
        return { lisible: false, mentionAuCasier: false, motif: 'Casier judiciaire manquant' };
      }

      const r = await analyserDocumentIA(
        { candidatId, prompt: PROMPT_CASIER_CONTENU, imageUrl: document.url },
        deps
      );

      // Réponse ambiguë (mentionAuCasier absent ou non booléen) : lecture non
      // concluante plutôt que « vierge » par défaut.
      if (!booleen(r.lisible) || typeof r.mentionAuCasier !== 'boolean') {
        return { lisible: false, mentionAuCasier: false, motif: 'Contenu du casier illisible' };
      }
      return { lisible: true, mentionAuCasier: r.mentionAuCasier };
    },
  };
}
