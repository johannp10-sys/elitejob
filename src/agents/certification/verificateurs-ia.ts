import {
  dependancesRouteurIAParDefaut,
  lisibiliteRenseignee,
  obtenirResultatTacheIA,
  PROMPT_ATTESTATION,
  PROMPT_CASIER_CONTENU,
  PROMPT_CASIER_IDENTITE,
  PROMPT_CNI,
  PROMPT_DIPLOME,
  type DependancesRouteurIA,
  type PromptVersionne,
} from '../transversal/agent-22-deepseek';
import type { VerificateurCni } from './agent-1-identite';
import type { VerificateurDiplome } from './agent-2-diplomes';
import type { VerificateurAttestation } from './agent-3-experience';
import type { VerificateurCasier } from './agent-4-integrite';
import type { PaysCode } from '../../shared/types';

// Implémentations réelles des vérificateurs, via le routeur IA de l'Agent #22 (étape 2,
// DT-022) : chaque lecture est une tâche dont la route en base choisit le modèle.
// Branchées par défaut dans l'Agent #23 depuis le 17/12/2026. Sans la clause d'analyse
// IA acceptée (CGU), aucune image ne part. Panne, route absente ou réponse peu sûre :
// une erreur « en attente » est levée, et l'agent du niveau laisse le niveau en attente
// (jamais une suspension ni une validation par défaut).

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

function lireDocument(
  tache: string,
  agent: string,
  candidatId: string,
  prompt: PromptVersionne,
  url: string,
  deps: DependancesRouteurIA
): Promise<Record<string, unknown>> {
  return obtenirResultatTacheIA(
    { tache, agent, candidatId, prompt, contenu: { imageUrl: url }, suffisant: lisibiliteRenseignee },
    deps
  );
}

export function creerVerificateurCniIA(
  candidatId: string,
  deps: DependancesRouteurIA = dependancesRouteurIAParDefaut(),
  maintenant: () => Date = () => new Date()
): VerificateurCni {
  return {
    async verifier(document) {
      if (!document.url) {
        return { valide: false, motif: 'Document CNI manquant' };
      }

      const r = await lireDocument('analyse-cni', '#1', candidatId, PROMPT_CNI, document.url, deps);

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
  deps: DependancesRouteurIA = dependancesRouteurIAParDefaut()
): VerificateurDiplome {
  return {
    async verifier(document) {
      if (!document.url) {
        return { valide: false, motif: 'Document diplôme manquant' };
      }

      const r = await lireDocument('analyse-diplome', '#2', candidatId, PROMPT_DIPLOME, document.url, deps);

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
  deps: DependancesRouteurIA = dependancesRouteurIAParDefaut()
): VerificateurAttestation {
  return {
    async verifier(document) {
      if (!document.url) {
        return { valide: false, motif: 'Attestation de travail manquante' };
      }

      const r = await lireDocument('analyse-attestation-travail', '#3', candidatId, PROMPT_ATTESTATION, document.url, deps);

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
  deps: DependancesRouteurIA = dependancesRouteurIAParDefaut()
): VerificateurCasier {
  return {
    async lireIdentite(document) {
      if (!document.url) {
        return { lisible: false, suspicionFalsification: false, motif: 'Casier judiciaire manquant' };
      }

      const r = await lireDocument('casier-identite', '#4', candidatId, PROMPT_CASIER_IDENTITE, document.url, deps);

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

      const r = await lireDocument('casier-contenu', '#4', candidatId, PROMPT_CASIER_CONTENU, document.url, deps);

      // Réponse ambiguë (mentionAuCasier absent ou non booléen) : lecture non
      // concluante plutôt que « vierge » par défaut.
      if (!booleen(r.lisible) || typeof r.mentionAuCasier !== 'boolean') {
        return { lisible: false, mentionAuCasier: false, motif: 'Contenu du casier illisible' };
      }
      return { lisible: true, mentionAuCasier: r.mentionAuCasier };
    },
  };
}
