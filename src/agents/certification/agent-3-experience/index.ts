import type { DocumentSoumis, ResultatVerificationNiveau } from '../types';
import { datesIncoherentes, textesIncoherents } from '../coherence';
import { DUREE_SUSPENSION_MS } from '../constants';
import { lireOuAttendre } from '../attente-ia';
import { comparerExperience, type DeclarationsExperiences } from '../declarations';
import {
  VerificateurAttestation,
  verificateurAttestationSimule,
} from './verificateur-attestation';

export type {
  VerificateurAttestation,
  ResultatVerificationAttestation,
} from './verificateur-attestation';
export { verificateurAttestationSimule } from './verificateur-attestation';

// Données CV nécessaires au croisement (extraction Agent #8a — n'existe pas
// encore, mêmes raisons que pour Agent #2 : fournies par l'appelant plutôt
// que simulées).
export interface DonneesCvPourExperience {
  dateDebutDeclaree?: Date;
  dateFinDeclaree?: Date;
  nomEntrepriseDeclaree?: string;
  lieuDeclare?: string;
  /** Expériences lues au CV (C2, DT-046). Fournies par l'Agent #23 : elles remplacent les champs ci-dessus. */
  declarations?: DeclarationsExperiences;
}

function suspendu(
  motif: string,
  corrigible: boolean,
  champCorrige?: ResultatVerificationNiveau['champCorrige']
): ResultatVerificationNiveau {
  return {
    niveau: 3,
    statut: 'suspendu',
    motifBlocage: motif,
    suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
    corrigible,
    champCorrige,
  };
}

// Agent #3 : vérifie l'attestation de travail (niveau 3). Ne croise
// explicitement N1/N2 qu'au sens de l'ordre d'appel fixé par Agent #23
// (#1 -> #2 -> #3 -> #4) — aucune vérification additionnelle d'identité ou
// de diplôme n'est refaite ici. Ne fait que PROPOSER tariff_country
// (source: 'attestation') ; ne l'écrit jamais (cf. observations envoyées
// pour l'Étape 1 — le verrou fn_lock_tariff_country empêcherait toute
// correction ultérieure si #3 écrivait directement).
export async function verifierExperience(
  documentAttestation: DocumentSoumis,
  donneesCv: DonneesCvPourExperience,
  verificateur: VerificateurAttestation = verificateurAttestationSimule
): Promise<ResultatVerificationNiveau> {
  const lecture = await lireOuAttendre(3, () => verificateur.verifier(documentAttestation));
  if (!lecture.ok) return lecture.resultat;
  const resultat = lecture.valeur;

  if (!resultat.valide) {
    // Document manquant / non authentique : jamais corrigible (DT-006 seul).
    return suspendu(resultat.motif ?? "Vérification de l'attestation non concluante", false);
  }

  const donnees = resultat.donnees ?? {};
  const employeur = donnees.nomEntreprise?.trim()
    ? { employeurAttestation: { nom: donnees.nomEntreprise.trim(), pays: donnees.paysEmployeur ?? null } }
    : {};

  if (donneesCv.declarations) {
    const comparaison = comparerExperience(donnees, donneesCv.declarations);
    if (comparaison.statut !== 'valide') return comparaison;
    if (!donnees.paysEmployeur) return { ...comparaison, ...employeur };
    return { ...comparaison, ...employeur, propositionTariffCountry: { pays: donnees.paysEmployeur, source: 'attestation' } };
  }

  if (
    donnees.dateDebut &&
    donneesCv.dateDebutDeclaree &&
    datesIncoherentes(donnees.dateDebut, donneesCv.dateDebutDeclaree)
  ) {
    return suspendu(
      `Période déclarée au CV (début ${donneesCv.dateDebutDeclaree.toISOString().slice(0, 10)}) ` +
        `incohérente avec l'attestation (début ${donnees.dateDebut.toISOString().slice(0, 10)})`,
      true,
      'periode'
    );
  }

  if (
    donnees.dateFin &&
    donneesCv.dateFinDeclaree &&
    datesIncoherentes(donnees.dateFin, donneesCv.dateFinDeclaree)
  ) {
    return suspendu(
      `Période déclarée au CV (fin ${donneesCv.dateFinDeclaree.toISOString().slice(0, 10)}) ` +
        `incohérente avec l'attestation (fin ${donnees.dateFin.toISOString().slice(0, 10)})`,
      true,
      'periode'
    );
  }

  if (
    donnees.nomEntreprise &&
    donneesCv.nomEntrepriseDeclaree &&
    textesIncoherents(donnees.nomEntreprise, donneesCv.nomEntrepriseDeclaree)
  ) {
    return suspendu(
      `Nom de l'entreprise déclaré au CV ("${donneesCv.nomEntrepriseDeclaree}") ` +
        `différent de l'attestation ("${donnees.nomEntreprise}")`,
      true,
      'nom_etablissement'
    );
  }

  if (
    donnees.lieu &&
    donneesCv.lieuDeclare &&
    textesIncoherents(donnees.lieu, donneesCv.lieuDeclare)
  ) {
    return suspendu(
      `Lieu de travail déclaré au CV ("${donneesCv.lieuDeclare}") ` +
        `différent de l'attestation ("${donnees.lieu}")`,
      true,
      'lieu_travail'
    );
  }

  if (donnees.paysEmployeur) {
    return {
      niveau: 3,
      statut: 'valide',
      ...employeur,
      propositionTariffCountry: { pays: donnees.paysEmployeur, source: 'attestation' },
    };
  }

  return { niveau: 3, statut: 'valide', ...employeur };
}
