import { normaliserTexte } from '../../../shared/normalisation';
import { analyserMrz } from './mrz';
import { decomposerNomCarte } from './nom-carte';
import { alpha3VersAlpha2 } from './pays';
import type {
  Anomalie,
  IdentiteInscrite,
  IdentiteReconstituee,
  LectureVisuelle,
} from './types';

// Sous ce seuil, la lecture n'est pas fiable : on redemande une capture plutôt
// que de comparer approximativement (une lettre mal lue par un OCR n'est pas une
// faute de frappe). Valeur proposée par Claude Code, à ajuster après essais réels.
export const SEUIL_CONFIANCE_OCR = 0.85;

function texteNormalise(t: string | undefined): string {
  return normaliserTexte((t ?? '').replace(/[-'’]/g, ' ')) ?? '';
}

function jetons(t: string | undefined): string {
  const n = texteNormalise(t);
  return n ? n.split(' ').sort().join(' ') : '';
}

function jourIso(d: Date | undefined): string {
  return d ? d.toISOString().slice(0, 10) : '';
}

// Reconstitue l'identité complète à partir de la MRZ (champs fiables, chiffres de
// contrôle) et de la lecture visuelle (lieu de naissance, nom d'époux, accents).
// MRZ et OCR sont recoupés sur les champs communs : un désaccord n'est jamais
// arbitré, il déclenche une nouvelle capture.
export function reconstituerIdentite(
  lecture: LectureVisuelle,
  maintenant: Date = new Date()
): { identite: IdentiteReconstituee; anomalies: Anomalie[] } {
  const anomalies: Anomalie[] = [];

  if (!lecture.lisible) {
    anomalies.push({ code: 'illisible', message: lecture.motif ?? "Pièce d'identité illisible" });
  }
  if (lecture.suspicionFalsification) {
    anomalies.push({ code: 'falsification', message: lecture.motif ?? 'Indices de falsification' });
  }
  if (lecture.confiance < SEUIL_CONFIANCE_OCR) {
    anomalies.push({
      code: 'confiance_insuffisante',
      message: `Confiance de lecture insuffisante (${lecture.confiance} < ${SEUIL_CONFIANCE_OCR})`,
    });
  }

  // Ligne du nom telle qu'imprimée : « xx epse yyy » pour une femme mariée.
  const nomCarte = lecture.nom ? decomposerNomCarte(lecture.nom) : undefined;

  const identite: IdentiteReconstituee = {
    nom: nomCarte?.nomNaissance || undefined,
    prenoms: lecture.prenoms,
    dateNaissance: lecture.dateNaissance,
    lieuNaissance: lecture.lieuNaissance,
    nomEpoux: nomCarte?.nomEpoux,
    mentionEpouse: nomCarte?.mentionEpouse ?? false,
    sexe: lecture.sexe,
    sourceMrz: false,
  };

  if (lecture.lignesMrz) {
    const mrz = analyserMrz(lecture.lignesMrz, maintenant);

    if (!mrz) {
      anomalies.push({ code: 'mrz_illisible', message: 'MRZ illisible ou de format inconnu' });
    } else if (!mrz.controlesValides) {
      anomalies.push({
        code: 'mrz_invalide',
        message: `MRZ : chiffres de contrôle invalides (${mrz.controlesEchoues.join(', ')}), lecture non fiable`,
      });
    } else {
      identite.sourceMrz = true;

      // Recoupement MRZ / lecture visuelle sur les champs communs. Le nom de la MRZ peut
      // être le nom de naissance OU le nom de l'époux (selon le document).
      const nomsPiece = [nomCarte?.nomNaissance, nomCarte?.nomEpoux]
        .filter((n): n is string => Boolean(n))
        .map(texteNormalise);
      if (nomsPiece.length > 0 && !nomsPiece.includes(texteNormalise(mrz.nom))) {
        anomalies.push({ code: 'mrz_ocr_divergent', message: 'Le nom diffère entre la MRZ et la zone visuelle' });
      }
      const premierPrenomMrz = texteNormalise(mrz.prenoms).split(' ')[0];
      const premierPrenomOcr = texteNormalise(lecture.prenoms).split(' ')[0];
      if (lecture.prenoms && premierPrenomMrz !== premierPrenomOcr) {
        anomalies.push({ code: 'mrz_ocr_divergent', message: 'Le premier prénom diffère entre la MRZ et la zone visuelle' });
      }
      if (lecture.dateNaissance && jourIso(lecture.dateNaissance) !== jourIso(mrz.dateNaissance)) {
        anomalies.push({ code: 'mrz_ocr_divergent', message: 'La date de naissance diffère entre la MRZ et la zone visuelle' });
      }

      // La MRZ fait foi pour ce qu'elle porte ; la lecture visuelle garde les accents.
      identite.nom = identite.nom ?? mrz.nom;
      identite.prenoms = lecture.prenoms ?? mrz.prenoms;
      identite.dateNaissance = mrz.dateNaissance;
      identite.sexe = mrz.sexe ?? lecture.sexe;
      identite.dateExpiration = mrz.dateExpiration;

      identite.nationalite = alpha3VersAlpha2(mrz.nationalite);
      if (!identite.nationalite) {
        anomalies.push({
          code: 'nationalite_inconnue',
          message: `Nationalité ${mrz.nationalite} non reconnue (à ajouter à la table de correspondance)`,
        });
      }

      if (mrz.dateExpiration < maintenant) {
        anomalies.push({ code: 'piece_expiree', message: "La pièce d'identité est expirée" });
      }
    }
  }

  // Le lieu de naissance n'est jamais dans la MRZ : sa lecture visuelle est indispensable.
  if (!identite.lieuNaissance) {
    anomalies.push({ code: 'lieu_naissance_absent', message: 'Lieu de naissance non lu sur la pièce' });
  }

  // « epse » sans nom d'époux lisible : on ne peut pas renseigner le nom de l'époux.
  if (identite.mentionEpouse && !identite.nomEpoux) {
    anomalies.push({ code: 'nom_epoux_illisible', message: "Mention « epse » lue, mais nom de l'époux illisible" });
  }

  // Civilité déduite de la pièce : femme + « epse » = Mme ; femme sans « epse » = Mlle par
  // défaut ; homme = Mr. Le statut matrimonial n'est jamais recoupé.
  if (identite.sexe === 'M') {
    identite.civiliteDeduite = 'mr';
  } else if (identite.sexe === 'F') {
    identite.civiliteDeduite = identite.mentionEpouse ? 'mme' : 'mlle';
  }
  if (identite.mentionEpouse && lecture.nom) {
    identite.nomComplet = [lecture.nom, lecture.prenoms].filter(Boolean).join(' ');
  }

  return { identite, anomalies };
}

// Compare l'identité reconstituée à celle de l'inscription. Retourne les champs en
// écart (vide = conforme). Casse, accents, tirets ignorés ; ordre des prénoms indifférent.
// La civilité n'est PAS comparée : elle se déduit de la pièce et sera corrigée au niveau 1.
export function comparerAvecInscription(
  identite: IdentiteReconstituee,
  inscrite: IdentiteInscrite
): string[] {
  const ecarts: string[] = [];

  // Nom de naissance (nom de jeune fille pour une « Mme ») : avant « epse » sur la pièce.
  if (!identite.nom || texteNormalise(identite.nom) !== texteNormalise(inscrite.nom)) ecarts.push('nom');
  if (!identite.prenoms || jetons(identite.prenoms) !== jetons(inscrite.prenoms)) ecarts.push('prénoms');
  if (!identite.dateNaissance || jourIso(identite.dateNaissance) !== jourIso(inscrite.dateNaissance)) {
    ecarts.push('date de naissance');
  }
  if (!identite.lieuNaissance || texteNormalise(identite.lieuNaissance) !== texteNormalise(inscrite.lieuNaissance)) {
    ecarts.push('lieu de naissance');
  }
  if (identite.nationalite !== inscrite.nationalite) ecarts.push('nationalité');

  const genrePiece = identite.sexe === 'F' ? 'feminin' : identite.sexe === 'M' ? 'masculin' : undefined;
  if (genrePiece !== inscrite.genre) ecarts.push('genre');

  // Le nom de l'époux n'est JAMAIS comparé (fondateur, 25/09/2026) : le nom de jeune fille
  // sur la pièce suffit ; le nom du mari, s'il y figure, prouve qu'elle est mariée et n'est
  // pas un problème. La pièce fait foi : civilité et nom de l'époux sont alignés dessus au
  // niveau 1 (voir civiliteACorriger).

  return ecarts;
}

// Responsable d'un compte recruteur (DT-059, 21/12/2026) : il ne déclare que son nom et ses
// prénoms. Le nom déclaré doit être le nom de naissance ou le nom d'époux lu sur la pièce ; les
// prénoms, les mêmes (ordre et accents ignorés).
export function comparerAvecResponsable(
  identite: IdentiteReconstituee,
  declare: { nom: string; prenoms: string }
): string[] {
  const ecarts: string[] = [];
  const nom = texteNormalise(declare.nom);
  const nomsPiece = [identite.nom, identite.nomEpoux].filter((n): n is string => !!n).map((n) => texteNormalise(n));
  if (!nom || !nomsPiece.includes(nom)) ecarts.push('nom');
  if (!identite.prenoms || jetons(identite.prenoms) !== jetons(declare.prenoms)) ecarts.push('prénoms');
  return ecarts;
}

// Correction à appliquer à l'inscription d'après la pièce, ou null si elle est déjà alignée :
// civilité déduite (Mme si « epse » sur la pièce, sinon Mlle pour une femme) et, pour une
// « Mme », nom de l'époux lu sur la pièce. Le statut matrimonial n'est jamais concerné.
export function civiliteACorriger(
  identite: IdentiteReconstituee,
  inscrite: IdentiteInscrite
): { civilite: 'mr' | 'mlle' | 'mme'; nomComplet: string | null; nomEpoux: string | null } | null {
  const deduite = identite.civiliteDeduite;
  if (!deduite) return null;

  if (deduite === 'mme') {
    const nomEpoux = identite.nomEpoux ?? null;
    const memeEpoux = texteNormalise(nomEpoux ?? undefined) === texteNormalise(inscrite.nomEpoux ?? undefined);
    if (inscrite.civilite === 'mme' && memeEpoux) return null;
    return { civilite: 'mme', nomComplet: identite.nomComplet ?? null, nomEpoux };
  }

  if (deduite === inscrite.civilite) return null;
  return { civilite: deduite, nomComplet: null, nomEpoux: null };
}
