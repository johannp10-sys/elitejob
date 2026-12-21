import {
  dependancesRouteurIAParDefaut,
  lisibiliteRenseignee,
  obtenirResultatTacheIA,
  PROMPT_PIECE_IDENTITE,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { normaliserTexte } from '../../../shared/normalisation';
import type { DossierPieceIdentite, LectureVisuelle } from './types';

export interface LecteurPieceIdentite {
  lire(dossier: DossierPieceIdentite): Promise<LectureVisuelle>;
}

export class LecteurNonConfigureError extends Error {}

// Aucun lecteur branché : erreur explicite plutôt qu'une lecture inventée.
export const lecteurNonConfigure: LecteurPieceIdentite = {
  async lire() {
    throw new LecteurNonConfigureError("Aucun lecteur OCR n'est branché pour la pièce d'identité");
  },
};

function texte(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

function dateIso(v: unknown): Date | undefined {
  const t = texte(v);
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return undefined;
  const d = new Date(`${t}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function versLecture(r: Record<string, unknown>): LectureVisuelle {
  const lignes = Array.isArray(r.lignesMrz)
    ? r.lignesMrz.filter((l): l is string => typeof l === 'string' && l.trim() !== '')
    : [];

  return {
    lisible: r.lisible === true,
    confiance: typeof r.confiance === 'number' ? Math.min(1, Math.max(0, r.confiance)) : 0,
    lignesMrz: lignes.length > 0 ? lignes : undefined,
    nom: texte(r.nom),
    prenoms: texte(r.prenoms),
    dateNaissance: dateIso(r.dateNaissance),
    lieuNaissance: texte(r.lieuNaissance),
    sexe: r.sexe === 'F' || r.sexe === 'M' ? r.sexe : undefined,
    suspicionFalsification: r.suspicionFalsification === true,
    motif: texte(r.motif),
  };
}

// Fusionne les lectures du recto et du verso : première valeur non vide ; deux
// valeurs différentes pour un même champ = lectures contradictoires (non fiable).
function fusionner(a: LectureVisuelle, b: LectureVisuelle): LectureVisuelle {
  let contradiction = false;

  const choisir = <T>(x: T | undefined, y: T | undefined, egal: (p: T, q: T) => boolean): T | undefined => {
    if (x !== undefined && y !== undefined && !egal(x, y)) contradiction = true;
    return x ?? y;
  };
  const memeTexte = (p: string, q: string) => normaliserTexte(p) === normaliserTexte(q);

  const fusion: LectureVisuelle = {
    lisible: a.lisible && b.lisible,
    confiance: Math.min(a.confiance, b.confiance),
    lignesMrz: a.lignesMrz ?? b.lignesMrz,
    nom: choisir(a.nom, b.nom, memeTexte),
    prenoms: choisir(a.prenoms, b.prenoms, memeTexte),
    dateNaissance: choisir(a.dateNaissance, b.dateNaissance, (p, q) => p.getTime() === q.getTime()),
    lieuNaissance: choisir(a.lieuNaissance, b.lieuNaissance, memeTexte),
    sexe: choisir(a.sexe, b.sexe, (p, q) => p === q),
    suspicionFalsification: a.suspicionFalsification || b.suspicionFalsification,
    motif: a.motif ?? b.motif,
  };

  if (contradiction) {
    return { ...fusion, lisible: false, motif: 'Lectures contradictoires entre le recto et le verso' };
  }
  return fusion;
}

// Lecteur réel : tâche « analyse-piece-identite » du routeur IA de l'Agent #22 (DT-022),
// une lecture par face. Sans la clause d'analyse IA acceptée (CGU), aucune image ne part.
// La confiance de lecture est jugée ici (reconstitution : nouvelle capture demandée si
// elle est trop basse) ; le routeur exige seulement une réponse qui dit si la face est lisible.
// `candidatId` null : pièce du responsable d'un compte recruteur (DT-059), couverte par les
// CGU recruteur acceptées à l'inscription (comme la lecture du RCCM et de l'IFU par #6).
export function creerLecteurPieceIdentiteIA(
  candidatId: string | null,
  deps: DependancesRouteurIA = dependancesRouteurIAParDefaut()
): LecteurPieceIdentite {
  const lireFace = async (url: string) =>
    versLecture(
      await obtenirResultatTacheIA(
        {
          tache: 'analyse-piece-identite',
          agent: '#1a',
          candidatId,
          prompt: PROMPT_PIECE_IDENTITE,
          contenu: { imageUrl: url },
          suffisant: lisibiliteRenseignee,
        },
        deps
      )
    );

  return {
    async lire(dossier) {
      const recto = await lireFace(dossier.recto.url);
      if (!dossier.verso) {
        return recto;
      }
      return fusionner(recto, await lireFace(dossier.verso.url));
    },
  };
}
