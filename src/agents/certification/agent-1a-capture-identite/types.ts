import type { Genre } from '../../../shared/types';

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
  nom: string;
  prenoms: string;
  dateNaissance: Date;
  lieuNaissance: string;
  nationalite: string; // code pays alpha-2 (ex. "CI")
  genre: Genre;
  nomEpouse: string | null;
}

// Ce que l'OCR lit sur la pièce (lecture visuelle + transcription de la MRZ).
export interface LectureVisuelle {
  lisible: boolean;
  confiance: number; // 0 à 1
  lignesMrz?: string[];
  nom?: string;
  prenoms?: string;
  dateNaissance?: Date;
  lieuNaissance?: string;
  nomEpouse?: string;
  sexe?: 'F' | 'M';
  suspicionFalsification: boolean;
  motif?: string;
}

// Identité reconstituée : MRZ (fiable, chiffres de contrôle) + OCR (lieu de
// naissance, nom d'épouse, accents).
export interface IdentiteReconstituee {
  nom?: string;
  prenoms?: string;
  dateNaissance?: Date;
  lieuNaissance?: string;
  nomEpouse?: string;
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
}
