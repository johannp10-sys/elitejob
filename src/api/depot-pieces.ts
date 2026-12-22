import { createHash } from 'node:crypto';
import {
  getCandidat,
  lienTemporairePiece,
  lirePieceDeposee,
  PieceRefuseeError,
  preparerDepotPiece,
  stockagePiecesSupabase,
  type FormatPiece,
  type PieceLue,
  type StockagePieces,
  type TypePiece,
  type StatutCvCertification,
} from '../agents/transversal/agent-21-supabase';
import { validerImages, type DossierPieceIdentite, type ImageCapturee } from '../agents/certification/agent-1a-capture-identite';
import { documentPourLecture } from '../agents/certification/documents';
import {
  traiterUploadDocuments,
  type ResultatOrchestrationCertification,
  type UploadDocumentsInput,
} from '../agents/certification/agent-23-orchestrateur';
import type { ResultatVerificationNiveau } from '../agents/certification/types';
import { notifierLienDepotPieces } from '../agents/communication/agent-16-notification';
import { dimensionsImage } from '../shared/dimensions-image';
import { JetonInvalideError, signerJeton, verifierJeton } from '../shared/jetons';
import { urlPubliqueElitejob } from '../shared/configuration';
import { avecCors, json } from './http';

// Écran d'envoi des pièces (DT-024) : deux routes appelées par web/depot-pieces.html.
//  1. POST /api/depot-pieces/preparer : le serveur donne, pour chaque pièce, un lien d'envoi
//     direct vers l'espace privé (les photos ne transitent pas par le serveur, dont la taille
//     de requête est limitée à 6 Mo sur AWS Lambda).
//  2. POST /api/depot-pieces/soumettre : le serveur relit chaque fichier envoyé, le contrôle
//     (propriétaire, type, format réel, taille, résolution), puis lance la certification (#23).
// Le candidat est reconnu par son lien personnel signé (Authorization: Bearer <jeton>).

export const DUREE_LIEN_DEPOT_JOURS = 7;
const DUREE_LECTURE_SECONDES = 1800; // le temps que l'IA lise les pièces d'un dossier
const TAILLE_MAX_REQUETE = 64 * 1024;

export interface DependancesDepot {
  stockage?: StockagePieces;
  traiterDossier?: (input: UploadDocumentsInput) => Promise<ResultatOrchestrationCertification>;
  maintenant?: () => Date;
}

class RequeteInvalideError extends Error {}

const TYPES_DOCUMENTS = {
  cv: 'cv',
  diplome: 'diplome',
  attestationTravail: 'attestation_travail',
  casierJudiciaire: 'casier_judiciaire',
} as const satisfies Record<string, TypePiece>;
type CleDocument = keyof typeof TYPES_DOCUMENTS;

const TYPES_PREPARABLES: TypePiece[] = [
  'cni_recto',
  'cni_verso',
  'passeport',
  'cv',
  'diplome',
  'attestation_travail',
  'casier_judiciaire',
];
const FORMATS: FormatPiece[] = ['jpeg', 'png', 'webp', 'pdf', 'docx'];

/** Lien personnel vers l'écran d'envoi des pièces (le jeton est après « # » : jamais envoyé aux serveurs). */
export function lienDepotPieces(candidatId: string, maintenant: Date = new Date()): { lien: string; expireLe: Date } {
  const expireLe = new Date(maintenant.getTime() + DUREE_LIEN_DEPOT_JOURS * 24 * 3600 * 1000);
  const jeton = signerJeton(candidatId, 'depot-pieces', expireLe);
  return { lien: `${urlPubliqueElitejob()}/depot-pieces.html#jeton=${jeton}`, expireLe };
}

/** Envoie le lien à l'adresse du candidat, seulement si elle est vérifiée. */
export async function envoyerLienDepotPieces(candidatId: string): Promise<void> {
  const candidat = await getCandidat(candidatId);
  if (!candidat.emailVerifie) throw new RequeteInvalideError("L'adresse email du candidat n'est pas encore vérifiée");
  const { lien, expireLe } = lienDepotPieces(candidatId);
  await notifierLienDepotPieces({ email: candidat.email, lien, expireLe });
}


function objet(v: unknown, quoi: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new RequeteInvalideError(`${quoi} : objet attendu`);
  return v as Record<string, unknown>;
}

function chaine(v: unknown, quoi: string): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > 200) throw new RequeteInvalideError(`${quoi} : texte attendu`);
  return v;
}

async function lireCorps(requete: Request): Promise<Record<string, unknown>> {
  const texte = await requete.text();
  if (texte.length > TAILLE_MAX_REQUETE) throw new RequeteInvalideError('Requête trop longue');
  try {
    return objet(JSON.parse(texte), 'Requête');
  } catch (e) {
    if (e instanceof RequeteInvalideError) throw e;
    throw new RequeteInvalideError('Requête illisible');
  }
}

function candidatDeLaRequete(requete: Request, maintenant: Date): string {
  const entete = requete.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(\S+)$/i.exec(entete);
  if (!m) throw new JetonInvalideError('Lien manquant');
  return verifierJeton(m[1], 'depot-pieces', maintenant);
}

async function preparer(candidatId: string, corps: Record<string, unknown>, stockage: StockagePieces): Promise<Response> {
  const pieces = corps.pieces;
  if (!Array.isArray(pieces) || pieces.length === 0 || pieces.length > TYPES_PREPARABLES.length) {
    throw new RequeteInvalideError('Liste des pièces attendue (7 au plus)');
  }
  const vus = new Set<string>();
  const resultat = [];
  for (const brut of pieces) {
    const p = objet(brut, 'Pièce');
    const type = chaine(p.type, 'Type') as TypePiece;
    const format = chaine(p.format, 'Format') as FormatPiece;
    if (!TYPES_PREPARABLES.includes(type)) throw new RequeteInvalideError('Type de pièce inconnu');
    if (!FORMATS.includes(format)) throw new RequeteInvalideError('Format inconnu');
    if (vus.has(type)) throw new RequeteInvalideError('Pièce en double');
    vus.add(type);
    const depot = await preparerDepotPiece({ candidatId, type, format }, stockage);
    resultat.push({ type, chemin: depot.chemin, urlDepot: depot.urlDepot, typeMime: depot.typeMime });
  }
  return json(200, { pieces: resultat });
}

/** Photo relue dans l'espace privé, mesurée par le serveur (servie aussi à la pièce du responsable recruteur, DT-059). */
export async function imageCapturee(
  piece: PieceLue,
  source: unknown,
  stockage: StockagePieces
): Promise<ImageCapturee> {
  const format = piece.format as 'jpeg' | 'png' | 'webp';
  const dimensions = dimensionsImage(piece.octets, format);
  if (!dimensions) throw new PieceRefuseeError('Photo illisible : reprenez-la');
  return {
    url: await lienTemporairePiece(piece.chemin, DUREE_LECTURE_SECONDES, stockage),
    largeur: dimensions.largeur,
    hauteur: dimensions.hauteur,
    format,
    octets: piece.taille,
    empreinte: createHash('sha256').update(piece.octets).digest('hex'),
    // Déclaré par l'écran : le serveur ne peut pas prouver qu'une photo vient de l'appareil photo.
    sourceCapture: source === 'camera_guidee' ? 'camera_guidee' : 'autre',
  };
}

function messagePourCandidat(r: ResultatVerificationNiveau): string {
  switch (r.statut) {
    case 'valide':
      return 'Validé.';
    case 'en_attente':
      if (r.recaptureDemandee) return "La photo de votre pièce n'a pas pu être lue. Reprenez-la, bien à plat et sans reflet.";
      if (r.cvIllisible) return "Votre CV n'a pas pu être lu. Envoyez un PDF ou un Word avec du texte, pas une photo scannée.";
      return 'Vérification en cours. Vous recevrez un email dès qu’elle est terminée.';
    case 'suspendu':
      return r.motifBlocage
        ? `${r.motifBlocage}. Les détails vous sont envoyés par email.`
        : 'Une incohérence a été trouvée. Les détails vous sont envoyés par email.';
    case 'rejete':
      return r.motifBlocage ?? 'Ce niveau ne peut pas être validé.';
  }
}

// A6 (contrôle des agents du 20/12/2026) : état du CV traité par l'envoi, avec l'action attendue.
const MESSAGES_CV: Record<StatutCvCertification, string> = {
  recu: 'CV reçu.',
  en_attente_piece: "CV reçu. Il sera lu dès que votre pièce d'identité sera validée : envoyez-la, ou reprenez sa photo si elle est demandée.",
  en_attente_analyse: "CV reçu, mais il n'a pas pu être analysé pour le moment. Renvoyez-le un peu plus tard depuis cette page.",
  analyse: 'CV analysé.',
  illisible: "CV illisible : envoyez un PDF ou un Word avec du texte, pas une photo scannée.",
};

async function soumettre(
  candidatId: string,
  corps: Record<string, unknown>,
  stockage: StockagePieces,
  traiterDossier: NonNullable<DependancesDepot['traiterDossier']>
): Promise<Response> {
  const input: UploadDocumentsInput = { candidatId };

  if (corps.pieceIdentite !== undefined) {
    const p = objet(corps.pieceIdentite, "Pièce d'identité");
    const typePiece = p.typePiece;
    if (typePiece !== 'cni' && typePiece !== 'passeport') throw new RequeteInvalideError('Type de pièce : cni ou passeport');
    const recto = objet(p.recto, 'Recto');
    const pieceRecto = await lirePieceDeposee(
      { candidatId, type: typePiece === 'cni' ? 'cni_recto' : 'passeport', chemin: chaine(recto.chemin, 'Recto') },
      stockage
    );
    const dossier: DossierPieceIdentite = { typePiece, recto: await imageCapturee(pieceRecto, recto.source, stockage) };
    if (typePiece === 'cni' && p.verso !== undefined) {
      const verso = objet(p.verso, 'Verso');
      const pieceVerso = await lirePieceDeposee(
        { candidatId, type: 'cni_verso', chemin: chaine(verso.chemin, 'Verso') },
        stockage
      );
      dossier.verso = await imageCapturee(pieceVerso, verso.source, stockage);
    }
    const problemes = validerImages(dossier);
    if (problemes.length > 0) return json(422, { erreur: 'Photos à reprendre', problemes });
    input.dossierPieceIdentite = dossier;
  }

  const cles: Record<CleDocument, keyof UploadDocumentsInput> = {
    cv: 'documentCv',
    diplome: 'documentDiplome',
    attestationTravail: 'documentAttestationTravail',
    casierJudiciaire: 'documentCasierJudiciaire',
  };
  for (const cle of Object.keys(TYPES_DOCUMENTS) as CleDocument[]) {
    if (corps[cle] === undefined) continue;
    const d = objet(corps[cle], 'Document');
    const piece = await lirePieceDeposee({ candidatId, type: TYPES_DOCUMENTS[cle], chemin: chaine(d.chemin, 'Document') }, stockage);
    const document = await documentPourLecture(piece, stockage, DUREE_LECTURE_SECONDES);
    (input as unknown as Record<string, unknown>)[cles[cle]] = document;
  }

  if (Object.keys(input).length === 1) throw new RequeteInvalideError('Aucune pièce envoyée');

  const resultat = await traiterDossier(input);
  return json(200, {
    niveaux: resultat.resultats.map((r) => ({ niveau: r.niveau, statut: r.statut, message: messagePourCandidat(r) })),
    palierValideActuel: resultat.palierValideActuel,
    ...(resultat.cv ? { cv: { statut: resultat.cv.statut, message: MESSAGES_CV[resultat.cv.statut] } } : {}),
  });
}


/** Point d'entrée des deux routes (requête et réponse au format standard du Web). */
export async function traiterRequeteDepot(requete: Request, dependances: DependancesDepot = {}): Promise<Response> {
  const origine = requete.headers.get('origin');
  const chemin = new URL(requete.url).pathname.replace(/\/+$/, '');
  const routes = ['/api/depot-pieces/preparer', '/api/depot-pieces/soumettre'];
  if (!routes.includes(chemin)) return json(404, { erreur: 'Adresse inconnue' });
  if (requete.method === 'OPTIONS') return avecCors(new Response(null, { status: 204 }), origine);
  if (requete.method !== 'POST') return avecCors(json(405, { erreur: 'Méthode non permise' }), origine);

  const stockage = dependances.stockage ?? stockagePiecesSupabase();
  const traiterDossier = dependances.traiterDossier ?? ((input) => traiterUploadDocuments(input));
  const maintenant = (dependances.maintenant ?? (() => new Date()))();
  try {
    const candidatId = candidatDeLaRequete(requete, maintenant);
    const corps = await lireCorps(requete);
    const reponse = chemin.endsWith('/preparer')
      ? await preparer(candidatId, corps, stockage)
      : await soumettre(candidatId, corps, stockage, traiterDossier);
    return avecCors(reponse, origine);
  } catch (e) {
    if (e instanceof JetonInvalideError) {
      return avecCors(json(401, { erreur: `${e.message}. Demandez un nouveau lien depuis votre espace.` }), origine);
    }
    if (e instanceof RequeteInvalideError) return avecCors(json(400, { erreur: e.message }), origine);
    if (e instanceof PieceRefuseeError) return avecCors(json(422, { erreur: e.message }), origine);
    // Aucun détail technique vers le navigateur ; le journal du serveur garde le type d'erreur.
    console.error('[depot-pieces] erreur', e instanceof Error ? e.name : typeof e);
    return avecCors(json(500, { erreur: 'Le service est momentanément indisponible. Réessayez dans quelques minutes.' }), origine);
  }
}
