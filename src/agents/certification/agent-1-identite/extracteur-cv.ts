import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { detecterFormat, TAILLE_MAX_PIECE, telechargerPiece } from '../../transversal/agent-21-supabase';
import type { DocumentSoumis } from '../types';
import type { ExtracteurTexteCv } from './cv';

// Extraction locale du texte d'un CV (étape 2 du plan de relance), avant sa lecture par la
// tâche « analyse-cv-niveau1 » du routeur IA. Formats lus : PDF (unpdf, sans dépendance
// native) et Word .docx (mammoth). Un Word ancien (.doc), une image ou un PDF scanné sans
// texte donnent un texte vide : le niveau 1 demande alors un CV exploitable (« CV illisible »),
// sans pénalité.

export const PAGES_CV_MAX = 10;
export const CARACTERES_CV_MAX = 20_000; // au-delà, le reste n'apporte rien et coûte en IA
const DELAI_TELECHARGEMENT_MS = 20_000;

/** Le fichier n'a pas pu être récupéré (réseau, stockage) : on réessaiera, sans pénalité. */
export class TelechargementCvImpossibleError extends Error {}

export type TelechargerDocument = (document: DocumentSoumis) => Promise<Uint8Array>;

async function lireFlux(reponse: Response): Promise<Uint8Array> {
  const annonce = Number(reponse.headers.get('content-length') ?? '0');
  if (annonce > TAILLE_MAX_PIECE) throw new TelechargementCvImpossibleError('Fichier trop lourd');
  if (!reponse.body) return new Uint8Array(await reponse.arrayBuffer());
  const morceaux: Uint8Array[] = [];
  let total = 0;
  const lecteur = reponse.body.getReader();
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.byteLength;
    if (total > TAILLE_MAX_PIECE) {
      await lecteur.cancel();
      throw new TelechargementCvImpossibleError('Fichier trop lourd');
    }
    morceaux.push(value);
  }
  const octets = new Uint8Array(total);
  let position = 0;
  for (const m of morceaux) {
    octets.set(m, position);
    position += m.byteLength;
  }
  return octets;
}

/**
 * Récupère le fichier : depuis l'espace privé des pièces (Agent #21) quand il y est déposé,
 * sinon par son lien (https seulement, 10 Mo au plus, 20 secondes au plus).
 */
export const telechargerDocumentParDefaut: TelechargerDocument = async (document) => {
  try {
    if (document.chemin) return await telechargerPiece(document.chemin);
    const url = new URL(document.url);
    if (url.protocol !== 'https:') throw new TelechargementCvImpossibleError('Lien non sécurisé');
    const reponse = await fetch(url, { signal: AbortSignal.timeout(DELAI_TELECHARGEMENT_MS), redirect: 'error' });
    if (!reponse.ok) throw new TelechargementCvImpossibleError(`Téléchargement refusé (${reponse.status})`);
    return await lireFlux(reponse);
  } catch (erreur) {
    if (erreur instanceof TelechargementCvImpossibleError) throw erreur;
    throw new TelechargementCvImpossibleError('CV impossible à récupérer pour le moment', { cause: erreur });
  }
};

function nettoyer(texte: string): string {
  return texte
    .replace(/\r/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, CARACTERES_CV_MAX);
}

/** Texte d'un CV déjà récupéré. Format non lu ou fichier abîmé : texte vide (« CV illisible »). */
export async function extraireTexteCv(octets: Uint8Array): Promise<string> {
  const format = detecterFormat(octets);
  try {
    if (format === 'pdf') {
      // pdf.js prend possession du tampon : on lui en donne une copie. Cette version de pdf.js
      // n'exécute aucun code contenu dans le fichier ; seuls les messages d'erreur s'affichent.
      const pdf = await getDocumentProxy(new Uint8Array(octets), { verbosity: 0 });
      try {
        const { text } = await extractText(pdf, {
          mergePages: true,
          pages: Array.from({ length: PAGES_CV_MAX }, (_, i) => i + 1),
        });
        return nettoyer(text);
      } finally {
        await pdf.loadingTask.destroy();
      }
    }
    if (format === 'docx') {
      const { value } = await mammoth.extractRawText({ buffer: Buffer.from(octets) });
      return nettoyer(value);
    }
  } catch {
    return ''; // fichier abîmé ou protégé : le candidat renverra un CV lisible
  }
  return '';
}

export function creerExtracteurTexteCv(telecharger: TelechargerDocument = telechargerDocumentParDefaut): ExtracteurTexteCv {
  return {
    async extraire(document) {
      return extraireTexteCv(await telecharger(document));
    },
  };
}
