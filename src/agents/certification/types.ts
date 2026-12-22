import type { PaysCode, StatutCertificationNiveau, TariffSource } from '../../shared/types';

export interface DocumentSoumis {
  type: string; // type de pièce (cni_recto, cv, diplome…)
  url: string; // lien de lecture : lien temporaire signé de l'espace privé des pièces
  chemin?: string; // emplacement dans l'espace privé (Agent #21), quand la pièce y est déposée
}

export interface PropositionTariffCountry {
  pays: PaysCode;
  source: TariffSource;
}

// Précise, pour l'email/rapport envoyé au candidat, quel champ pose problème.
// N'a aucun impact sur la mécanique (pilotée par `corrigible`) — uniquement
// descriptif.
export type ChampCorrige = 'date' | 'nom_etablissement' | 'periode' | 'lieu_travail' | 'autre' | 'nom' | 'contact' | 'date_naissance' | 'qualite';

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
  // Statut `en_attente` dû à une capture inexploitable : le candidat doit refaire la
  // capture de sa pièce (pas une suspension pour incohérence).
  recaptureDemandee?: boolean;
  // Niveau 1 : la pièce fait foi pour la civilité (Mme si « epse », sinon Mlle pour une
  // femme) ; à appliquer à l'inscription avant validation. Jamais une incohérence.
  correctionCivilite?: CorrectionCivilite;
  // Niveau 1 : rapport unique de confirmation du CV (écarts avec l'identité + fautes).
  rapportCv?: RapportCv;
  // Niveau 1 : CV illisible ou lecture indisponible — à renvoyer, pas une suspension.
  cvIllisible?: boolean;
  // Niveau 1 : la pièce d'identité a été jugée conforme dans cet envoi (le CV a pu être lu).
  // Sans elle, aucune lecture IA du CV dans le dossier de certification (A1, 20/12/2026).
  pieceConforme?: boolean;
  // Niveau 3 validé : employeur lu sur l'attestation, pour l'indicateur de présence (#5,
  // DT-033). Jamais utilisé pour valider ou invalider le niveau.
  employeurAttestation?: { nom: string; pays: PaysCode | null };
}

export interface RapportCv {
  ecarts: string[]; // incohérences avec l'identité (bloquantes, corrigibles)
  fautes: string[]; // orthographe, grammaire, style (jamais bloquantes)
}

export interface CorrectionCivilite {
  civilite: 'mr' | 'mlle' | 'mme';
  nomComplet: string | null;
  nomEpoux: string | null;
}
