import {
  dependancesRouteurIAParDefaut,
  lisibiliteRenseignee,
  obtenirResultatTacheIA,
  PROMPT_CV,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { normaliserTexte } from '../../../shared/normalisation';
import { candidatDeLaPiece, PieceRefuseeError } from '../../transversal/agent-21-supabase';
import type { DocumentSoumis, RapportCv } from '../types';
import { creerExtracteurTexteCv } from './extracteur-cv';

// Confirmation du CV au niveau 1 (DT-015, règles A1 à A5). Le CV arrive en PDF ou Word
// (upload) ; son texte est extrait localement puis lu par la tâche « analyse-cv-niveau1 »
// du routeur IA de l'Agent #22 (Flash, escalade vers Pro si la réponse est inexploitable).
// Cette lecture sera remplacée par l'Agent #8a (extraction structurée) quand il existera,
// pour ne pas avoir deux moteurs (DT-016).

export interface LectureCv {
  lisible: boolean;
  nomComplet?: string; // tel qu'écrit dans le CV, mentions comprises
  email?: string;
  telephones: string[];
  dateNaissance?: Date;
  fautes: string[];
}

export interface LecteurCv {
  lire(document: DocumentSoumis): Promise<LectureCv>;
}

// Extraction du texte d'un PDF ou d'un Word (extracteur-cv.ts : unpdf et mammoth). Un
// extracteur « non configuré » reste disponible pour les tests et échoue explicitement.
export interface ExtracteurTexteCv {
  extraire(document: DocumentSoumis): Promise<string>;
}

export class ExtracteurCvNonConfigureError extends Error {}

export const extracteurTexteNonConfigure: ExtracteurTexteCv = {
  async extraire() {
    throw new ExtracteurCvNonConfigureError("Aucun extracteur de texte (PDF / Word) n'est branché");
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

function liste(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
}

export function creerLecteurCvIA(
  candidatId: string,
  extracteur: ExtracteurTexteCv = creerExtracteurTexteCv(),
  deps: DependancesRouteurIA = dependancesRouteurIAParDefaut()
): LecteurCv {
  return {
    async lire(document) {
      // Une pièce déposée ne se lit que pour le candidat à qui elle appartient.
      if (document.chemin && candidatDeLaPiece(document.chemin) !== candidatId) {
        throw new PieceRefuseeError("Ce CV n'appartient pas au candidat vérifié");
      }
      const contenu = await extracteur.extraire(document);
      if (contenu.trim() === '') return { lisible: false, telephones: [], fautes: [] };

      const r = await obtenirResultatTacheIA(
        {
          tache: 'analyse-cv-niveau1',
          agent: '#1',
          candidatId,
          prompt: PROMPT_CV,
          contenu: { texte: contenu },
          suffisant: lisibiliteRenseignee,
        },
        deps
      );
      return {
        lisible: r.lisible === true,
        nomComplet: texte(r.nomComplet),
        email: texte(r.email),
        telephones: liste(r.telephones),
        dateNaissance: dateIso(r.dateNaissance),
        fautes: liste(r.fautes).slice(0, 20),
      };
    },
  };
}

// Ce à quoi le CV est comparé : l'identité de l'inscription (confirmée par la pièce) et
// les contacts vérifiés.
export interface ReferenceCv {
  nom: string; // nom de jeune fille pour une « Mme »
  prenoms: string;
  nomEpoux: string | null;
  dateNaissance: Date;
  email: string;
  telephone: string; // E.164
  numeroWhatsapp: string; // E.164
}

export interface EcartCv {
  champ: 'nom' | 'date_naissance' | 'contact';
  message: string;
}

// Mots de forme qui ne comptent pas : seuls les noms comptent (fondateur, 25/09/2026).
const MOTS_DE_FORME = new Set(['mme', 'mlle', 'mr', 'm', 'madame', 'mademoiselle', 'monsieur', 'epouse', 'epse', 'nee']);

function jetons(t: string | undefined | null): string[] {
  const n = normaliserTexte((t ?? '').replace(/[-'’.,;:()]/g, ' '));
  return n ? n.split(' ') : [];
}

function chiffres(t: string): string {
  return t.replace(/\D/g, '').replace(/^00/, '');
}

function numeroCorrespond(cv: string, referenceE164: string): boolean {
  const a = chiffres(cv);
  const ref = chiffres(referenceE164);
  if (a.length < 8) return false;
  return ref === a || ref.endsWith(a) || ref.endsWith(a.replace(/^0+/, ''));
}

// Compare le CV à l'identité, sans approximation : casse, accents et tirets ignorés.
//  * nom : « Safiatou Ouedraogo épouse Kabore » et « Mme Kabore née Safiatou Ouedraogo » sont
//    équivalents ; un nom qui diffère, même d'une lettre, est une autre personne. Le CV doit
//    porter le nom (de naissance, ou celui de l'époux pour une Mme) et le premier prénom ;
//    un seul prénom, ou l'ordre inversé, est accepté.
//  * date de naissance : vérifiée seulement si le CV la mentionne.
//  * contact : au moins un contact ; chaque contact présent doit correspondre à ceux de
//    l'inscription (email ; téléphone ou WhatsApp).
export function comparerCvAvecIdentite(lecture: LectureCv, ref: ReferenceCv): EcartCv[] {
  const ecarts: EcartCv[] = [];

  const cv = jetons(lecture.nomComplet).filter((j) => !MOTS_DE_FORME.has(j));
  const nom = jetons(ref.nom);
  const prenoms = jetons(ref.prenoms);
  const epoux = jetons(ref.nomEpoux);
  const autorises = new Set([...nom, ...prenoms, ...epoux]);

  const contientNom =
    nom.every((j) => cv.includes(j)) || (epoux.length > 0 && epoux.every((j) => cv.includes(j)));
  const contientPrenom = prenoms.length > 0 && cv.includes(prenoms[0]);
  const inconnus = cv.filter((j) => !autorises.has(j));

  if (cv.length === 0) {
    ecarts.push({ champ: 'nom', message: 'Le CV ne mentionne pas de nom' });
  } else if (!contientNom || !contientPrenom || inconnus.length > 0) {
    ecarts.push({
      champ: 'nom',
      message: `Le nom du CV ("${lecture.nomComplet}") ne correspond pas à l'identité confirmée`,
    });
  }

  if (
    lecture.dateNaissance &&
    lecture.dateNaissance.toISOString().slice(0, 10) !== ref.dateNaissance.toISOString().slice(0, 10)
  ) {
    ecarts.push({ champ: 'date_naissance', message: "La date de naissance du CV diffère de celle de l'identité" });
  }

  if (!lecture.email && lecture.telephones.length === 0) {
    ecarts.push({ champ: 'contact', message: 'Le CV ne mentionne aucun contact (email ou téléphone)' });
  }
  if (lecture.email && lecture.email.trim().toLowerCase() !== ref.email.trim().toLowerCase()) {
    ecarts.push({ champ: 'contact', message: "L'email du CV diffère de l'email vérifié" });
  }
  for (const tel of lecture.telephones) {
    if (!numeroCorrespond(tel, ref.telephone) && !numeroCorrespond(tel, ref.numeroWhatsapp)) {
      ecarts.push({ champ: 'contact', message: "Un numéro de téléphone du CV diffère de ceux de l'inscription" });
      break;
    }
  }

  return ecarts;
}

// Un seul rapport, général et complet (règle A5) : tous les écarts et toutes les fautes.
export function construireRapportCv(lecture: LectureCv, ecarts: EcartCv[]): RapportCv {
  return { ecarts: ecarts.map((e) => e.message), fautes: lecture.fautes };
}
