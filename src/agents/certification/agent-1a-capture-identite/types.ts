import type { Civilite, Genre } from '../../../shared/types';

// Sous-agent #1a (Capture d'identité) de l'Agent #1 (Certif N1 Identité) — DT-015.

export type TypePiece = 'cni' | 'passeport';
export type FormatImage = 'jpeg' | 'png' | 'webp';

// Métadonnées d'une image issue de la capture guidée (mesurées à la réception :
// dimensions, taille, empreinte du fichier). La capture elle-même se fait sur le
// téléphone (interface non incluse dans ce dépôt) : `sourceCapture` est DÉCLARÉE
// par le client, le serveur ne peut pas en prouver l'origine.
export interface ImageCapturee {
  url: string; // URL signée de courte durée vers le stockage privé
  largeur: number;
  hauteur: number;
  format: FormatImage;
  octets: number;
  empreinte: string; // sha-256 du fichier
  sourceCapture: 'camera_guidee' | 'autre';
}

// CNI : recto + verso. Passeport : page de données (recto) seulement.
export interface DossierPieceIdentite {
  typePiece: TypePiece;
  recto: ImageCapturee;
  verso?: ImageCapturee;
}

// Identité déclarée à l'inscription (table candidats, DT-015).
export interface IdentiteInscrite {
  civilite: Civilite;
  nom: string; // nom de jeune fille pour une « Mme »
  prenoms: string;
  dateNaissance: Date;
  lieuNaissance: string;
  nationalite: string; // code pays alpha-2 (ex. "CI")
  genre: Genre; // déduit de la civilité
  nomEpoux: string | null; // « Mme » uniquement
}

// Ce que l'OCR lit sur la pièce (lecture visuelle + transcription de la MRZ).
export interface LectureVisuelle {
  lisible: boolean;
  confiance: number; // 0 à 1
  lignesMrz?: string[];
  // Ligne du nom TELLE QU'IMPRIMÉE, y compris « epse » et le nom de l'époux s'il y en a.
  nom?: string;
  prenoms?: string;
  dateNaissance?: Date;
  lieuNaissance?: string;
  sexe?: 'F' | 'M';
  suspicionFalsification: boolean;
  motif?: string;
}

// Identité reconstituée : MRZ (fiable, chiffres de contrôle) + OCR (lieu de
// naissance, nom d'épouse, accents).
export interface IdentiteReconstituee {
  nom?: string; // nom de naissance (avant « epse » s'il y en a un)
  prenoms?: string;
  dateNaissance?: Date;
  lieuNaissance?: string;
  nomEpoux?: string; // après « epse »
  mentionEpouse?: boolean; // la pièce porte « epse » / « epouse »
  // Civilité DÉDUITE de la pièce (fondateur, 25/09/2026) : femme + « epse » = Mme ; femme
  // sans « epse » = Mlle par défaut ; homme = Mr.
  civiliteDeduite?: Civilite;
  nomComplet?: string; // nom complet tel qu'imprimé (ligne du nom + prénoms), pour une « Mme »
  nationalite?: string; // alpha-2, si reconnue
  sexe?: 'F' | 'M';
  dateExpiration?: Date;
  sourceMrz: boolean;
}

export interface Anomalie {
  code:
    | 'illisible'
    | 'confiance_insuffisante'
    | 'mrz_illisible'
    | 'mrz_invalide'
    | 'mrz_ocr_divergent'
    | 'piece_expiree'
    | 'nationalite_inconnue'
    | 'nom_epoux_illisible'
    | 'lieu_naissance_absent'
    | 'lectures_contradictoires'
    | 'falsification';
  message: string;
}

// - conforme : identité de la pièce = identité de l'inscription.
// - recapture : image ou lecture inexploitable -> demander une nouvelle capture.
// - incoherente : la pièce ne correspond pas à l'inscription, ou indices de falsification.
export type EtatPieceIdentite = 'conforme' | 'recapture' | 'incoherente';

export interface ResultatPieceIdentite {
  etat: EtatPieceIdentite;
  motifs: string[];
  identite?: IdentiteReconstituee;
  // État conforme : correction de civilité à appliquer d'après la pièce (sinon absente).
  correctionCivilite?: { civilite: Civilite; nomComplet: string | null; nomEpoux: string | null };
}
