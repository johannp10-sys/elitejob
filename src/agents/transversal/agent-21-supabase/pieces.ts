import { randomUUID } from 'node:crypto';
import { getSupabaseClient } from './client';

// Stockage des pièces des candidats (étape 2 du plan de relance). Les fichiers (CNI, passeport,
// CV, diplômes, attestations, casier) vont dans un espace Supabase Storage PRIVÉ : aucun lien
// public, seulement des liens temporaires signés (10 minutes par défaut) donnés à l'IA, le
// temps d'une lecture. Le contrôle du format se fait sur les octets du fichier, jamais sur son
// nom ni sur ce que le navigateur déclare.

export const ESPACE_PIECES = 'pieces-candidats';
export const TAILLE_MAX_PIECE = 10 * 1024 * 1024; // 10 Mo
export const DUREE_LIEN_DEFAUT_SECONDES = 600;
export const DUREE_LIEN_MAX_SECONDES = 3600;

export type TypePiece =
  | 'cni_recto'
  | 'cni_verso'
  | 'passeport'
  | 'cv'
  | 'diplome'
  | 'attestation_travail'
  | 'casier_judiciaire'
  // Pièces de l'entreprise (R1, audit du 19/12/2026) : rangées sous l'identifiant de l'entreprise.
  | 'rccm'
  | 'ifu'
  // DT-059 (21/12/2026) : papiers d'une ONG ou d'une association, et pièce d'identité du
  // responsable du compte recruteur (rangée sous l'identifiant de son compte).
  | 'agrement'
  | 'statuts'
  | 'responsable_cni_recto'
  | 'responsable_cni_verso'
  | 'responsable_passeport';

export type FormatPiece = 'jpeg' | 'png' | 'webp' | 'pdf' | 'docx';

const TYPES_MIME: Record<FormatPiece, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const IMAGES: FormatPiece[] = ['jpeg', 'png', 'webp'];

// Le CV est lu comme du texte (PDF, Word) ; les autres pièces sont lues comme des images
// par le modèle de vision, qui ne lit pas un PDF.
export const FORMATS_ACCEPTES: Record<TypePiece, FormatPiece[]> = {
  cni_recto: IMAGES,
  cni_verso: IMAGES,
  passeport: IMAGES,
  cv: ['pdf', 'docx'],
  diplome: IMAGES,
  attestation_travail: IMAGES,
  casier_judiciaire: IMAGES,
  rccm: IMAGES,
  ifu: IMAGES,
  agrement: IMAGES,
  statuts: IMAGES,
  responsable_cni_recto: IMAGES,
  responsable_cni_verso: IMAGES,
  responsable_passeport: IMAGES,
};

export class PieceRefuseeError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CHEMIN = new RegExp(
  `^[0-9a-f-]{36}/(${Object.keys(FORMATS_ACCEPTES).join('|')})/[0-9a-f-]{36}\\.(${Object.keys(TYPES_MIME).join('|')})$`
);

function commencePar(octets: Uint8Array, signature: number[], decalage = 0): boolean {
  return signature.every((b, i) => octets[decalage + i] === b);
}

/**
 * Format réel d'un fichier, d'après ses premiers octets. Un Word ancien (.doc) ou tout autre
 * fichier renvoie null. Un .docx est une archive ZIP : on vérifie qu'elle contient bien un
 * document Word (et non un tableur ou une simple archive).
 */
export function detecterFormat(octets: Uint8Array): FormatPiece | null {
  if (commencePar(octets, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (commencePar(octets, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (commencePar(octets, [0x52, 0x49, 0x46, 0x46]) && commencePar(octets, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
  if (commencePar(octets, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // %PDF-
  if (commencePar(octets, [0x50, 0x4b, 0x03, 0x04])) {
    // Les noms des fichiers de l'archive sont en clair au début (en-têtes locaux) et à la fin
    // (répertoire central) : un Word contient « word/document.xml ».
    const latin1 = new TextDecoder('latin1');
    const fenetre = 64 * 1024;
    const debut = latin1.decode(octets.subarray(0, Math.min(octets.length, fenetre)));
    const fin = latin1.decode(octets.subarray(Math.max(0, octets.length - fenetre)));
    return debut.includes('word/document.xml') || fin.includes('word/document.xml') ? 'docx' : null;
  }
  return null;
}

export function typeMime(format: FormatPiece): string {
  return TYPES_MIME[format];
}

export function cheminPieceValide(chemin: string): boolean {
  return CHEMIN.test(chemin);
}

function verifierChemin(chemin: string): void {
  if (!cheminPieceValide(chemin)) {
    throw new PieceRefuseeError('Chemin de pièce invalide');
  }
}

/** Accès bas niveau à l'espace de stockage (remplaçable dans les tests). */
export interface StockagePieces {
  deposer(chemin: string, octets: Uint8Array, typeMime: string): Promise<void>;
  lienTemporaire(chemin: string, dureeSecondes: number): Promise<string>;
  telecharger(chemin: string): Promise<Uint8Array>;
  /** Lien d'envoi direct d'un fichier vers ce chemin (le fichier ne passe pas par le serveur). */
  lienDepot(chemin: string): Promise<string>;
  /** Supprime des fichiers (CV d'une analyse multi-CV une fois lus). */
  supprimer?(chemins: string[]): Promise<void>;
}

let espaceVerifie: Promise<void> | null = null;

// Crée l'espace privé s'il n'existe pas. S'il existe mais est public, on refuse d'y écrire :
// des pièces d'identité ne doivent jamais être accessibles par un lien public.
async function assurerEspacePrive(): Promise<void> {
  const storage = getSupabaseClient().storage;
  const { data, error } = await storage.getBucket(ESPACE_PIECES);
  if (data) {
    if (data.public) {
      throw new Error(`L'espace de stockage ${ESPACE_PIECES} est public : il doit être privé`);
    }
    return;
  }
  if (error && !/not found/i.test(error.message)) {
    throw error;
  }
  const creation = await storage.createBucket(ESPACE_PIECES, {
    public: false,
    fileSizeLimit: TAILLE_MAX_PIECE,
    allowedMimeTypes: Object.values(TYPES_MIME),
  });
  if (creation.error && !/already exists/i.test(creation.error.message)) {
    throw creation.error;
  }
}

function espacePret(): Promise<void> {
  if (!espaceVerifie) {
    espaceVerifie = assurerEspacePrive().catch((e) => {
      espaceVerifie = null; // on réessaiera au prochain appel
      throw e;
    });
  }
  return espaceVerifie;
}

export function stockagePiecesSupabase(): StockagePieces {
  return {
    async deposer(chemin, octets, mime) {
      await espacePret();
      const { error } = await getSupabaseClient()
        .storage.from(ESPACE_PIECES)
        .upload(chemin, octets, { contentType: mime, upsert: false });
      if (error) throw error;
    },
    async lienTemporaire(chemin, dureeSecondes) {
      const { data, error } = await getSupabaseClient()
        .storage.from(ESPACE_PIECES)
        .createSignedUrl(chemin, dureeSecondes);
      if (error) throw error;
      return data.signedUrl;
    },
    async telecharger(chemin) {
      const { data, error } = await getSupabaseClient().storage.from(ESPACE_PIECES).download(chemin);
      if (error) throw error;
      return new Uint8Array(await data.arrayBuffer());
    },
    async lienDepot(chemin) {
      await espacePret();
      // Valable 2 heures (Supabase), pour ce chemin seulement, sans écraser un fichier existant.
      const { data, error } = await getSupabaseClient().storage.from(ESPACE_PIECES).createSignedUploadUrl(chemin);
      if (error) throw error;
      return data.signedUrl;
    },
    async supprimer(chemins) {
      chemins.forEach(verifierChemin);
      if (chemins.length === 0) return;
      const { error } = await getSupabaseClient().storage.from(ESPACE_PIECES).remove(chemins);
      if (error) throw error;
    },
  };
}

export interface PieceDeposee {
  chemin: string;
  type: TypePiece;
  format: FormatPiece;
  taille: number;
}

/**
 * Dépose une pièce d'un candidat. Refuse (PieceRefuseeError) un fichier vide, trop lourd, ou
 * d'un format non accepté pour ce type de pièce. Chaque dépôt a son propre nom : rien n'est
 * jamais écrasé (une resoumission crée un nouveau fichier).
 */
export async function deposerPiece(
  input: { candidatId: string; type: TypePiece; octets: Uint8Array },
  stockage: StockagePieces = stockagePiecesSupabase()
): Promise<PieceDeposee> {
  if (!UUID.test(input.candidatId)) {
    throw new PieceRefuseeError('Identifiant de candidat invalide');
  }
  const formats = FORMATS_ACCEPTES[input.type];
  if (!formats) {
    throw new PieceRefuseeError('Type de pièce inconnu');
  }
  const taille = input.octets.byteLength;
  if (taille === 0) {
    throw new PieceRefuseeError('Fichier vide');
  }
  if (taille > TAILLE_MAX_PIECE) {
    throw new PieceRefuseeError('Fichier trop lourd (10 Mo au plus)');
  }
  const format = detecterFormat(input.octets);
  if (!format || !formats.includes(format)) {
    throw new PieceRefuseeError(
      input.type === 'cv'
        ? 'Le CV doit être un PDF ou un Word (.docx)'
        : 'La pièce doit être une photo (JPEG, PNG ou WebP)'
    );
  }
  const chemin = `${input.candidatId}/${input.type}/${randomUUID()}.${format}`;
  await stockage.deposer(chemin, input.octets, TYPES_MIME[format]);
  return { chemin, type: input.type, format, taille };
}

/** Lien temporaire de lecture d'une pièce (10 minutes par défaut, une heure au plus). */
export async function lienTemporairePiece(
  chemin: string,
  dureeSecondes: number = DUREE_LIEN_DEFAUT_SECONDES,
  stockage: StockagePieces = stockagePiecesSupabase()
): Promise<string> {
  verifierChemin(chemin);
  if (!Number.isInteger(dureeSecondes) || dureeSecondes < 1 || dureeSecondes > DUREE_LIEN_MAX_SECONDES) {
    throw new PieceRefuseeError('Durée du lien invalide');
  }
  return stockage.lienTemporaire(chemin, dureeSecondes);
}

export async function telechargerPiece(
  chemin: string,
  stockage: StockagePieces = stockagePiecesSupabase()
): Promise<Uint8Array> {
  verifierChemin(chemin);
  return stockage.telecharger(chemin);
}

/** Candidat propriétaire d'une pièce, lu dans son chemin. */
export function candidatDeLaPiece(chemin: string): string {
  verifierChemin(chemin);
  return chemin.slice(0, 36);
}

export interface DepotPrepare {
  chemin: string;
  type: TypePiece;
  format: FormatPiece;
  urlDepot: string;
  typeMime: string;
}

/**
 * Prépare l'envoi direct d'une pièce par le navigateur du candidat vers l'espace privé : un
 * chemin neuf et un lien d'envoi valable pour ce seul chemin. Rien n'est lu ni accepté ici : le
 * fichier est contrôlé par `lirePieceDeposee` quand le dossier est soumis.
 */
export async function preparerDepotPiece(
  input: { candidatId: string; type: TypePiece; format: FormatPiece },
  stockage: StockagePieces = stockagePiecesSupabase()
): Promise<DepotPrepare> {
  if (!UUID.test(input.candidatId)) throw new PieceRefuseeError('Identifiant de candidat invalide');
  const formats = FORMATS_ACCEPTES[input.type];
  if (!formats) throw new PieceRefuseeError('Type de pièce inconnu');
  if (!formats.includes(input.format)) {
    throw new PieceRefuseeError(
      input.type === 'cv' ? 'Le CV doit être un PDF ou un Word (.docx)' : 'La pièce doit être une photo (JPEG, PNG ou WebP)'
    );
  }
  const chemin = `${input.candidatId}/${input.type}/${randomUUID()}.${input.format}`;
  const urlDepot = await stockage.lienDepot(chemin);
  return { chemin, type: input.type, format: input.format, urlDepot, typeMime: TYPES_MIME[input.format] };
}

export interface PieceLue extends PieceDeposee {
  octets: Uint8Array;
}

/**
 * Relit une pièce envoyée directement par le candidat et la contrôle comme `deposerPiece` :
 * elle doit appartenir à ce candidat, être du type attendu, peser 10 Mo au plus, et son contenu
 * réel doit correspondre au format annoncé par son nom.
 */
export async function lirePieceDeposee(
  input: { candidatId: string; type: TypePiece; chemin: string },
  stockage: StockagePieces = stockagePiecesSupabase()
): Promise<PieceLue> {
  verifierChemin(input.chemin);
  const [proprietaire, type, fichier] = input.chemin.split('/');
  if (proprietaire !== input.candidatId) throw new PieceRefuseeError("Cette pièce n'appartient pas à ce candidat");
  if (type !== input.type) throw new PieceRefuseeError("Cette pièce n'est pas du type attendu");
  const annonce = fichier.slice(fichier.lastIndexOf('.') + 1) as FormatPiece;
  let octets: Uint8Array;
  try {
    octets = await stockage.telecharger(input.chemin);
  } catch {
    throw new PieceRefuseeError("Fichier introuvable : l'envoi n'a pas abouti");
  }
  const taille = octets.byteLength;
  if (taille === 0) throw new PieceRefuseeError('Fichier vide');
  if (taille > TAILLE_MAX_PIECE) throw new PieceRefuseeError('Fichier trop lourd (10 Mo au plus)');
  const format = detecterFormat(octets);
  if (format !== annonce || !FORMATS_ACCEPTES[input.type].includes(format)) {
    throw new PieceRefuseeError(
      input.type === 'cv' ? 'Le CV doit être un PDF ou un Word (.docx)' : 'La pièce doit être une photo (JPEG, PNG ou WebP)'
    );
  }
  return { chemin: input.chemin, type: input.type, format, taille, octets };
}
