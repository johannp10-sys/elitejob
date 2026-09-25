import type { PaysCode, StatutCertificationNiveau, TariffSource } from '../../shared/types';

export interface DocumentSoumis {
  type: string; // 'cni' pour ce module ; les autres valeurs viendront avec #2/#3/#4
  url: string;
}

export interface PropositionTariffCountry {
  pays: PaysCode;
  source: TariffSource;
}

// Précise, pour l'email/rapport envoyé au candidat, quel champ pose problème.
// N'a aucun impact sur la mécanique (pilotée par `corrigible`) — uniquement
// descriptif.
export type ChampCorrige = 'date' | 'nom_etablissement' | 'periode' | 'lieu_travail' | 'autre';

export interface ResultatVerificationNiveau {
  niveau: 1 | 2 | 3 | 4;
  statut: StatutCertificationNiveau;
  motifBlocage?: string;
  suspenduJusquA?: Date;
  propositionTariffCountry?: PropositionTariffCountry;
  // Pilote le flux quand statut === 'suspendu' : true -> rapport + choix
  // gratuit/payant (Agent #2/#3 uniquement) ; false ou absent -> DT-006 seul
  // (document manquant, non authentique, incohérence d'identité...).
  corrigible?: boolean;
  champCorrige?: ChampCorrige;
}
