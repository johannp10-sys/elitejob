import { normaliserTexte } from '../../../shared/normalisation';
import { analyserMrz } from './mrz';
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
// contrôle) et de la lecture visuelle (lieu de naissance, nom d'épouse, accents).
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

  const identite: IdentiteReconstituee = {
    nom: lecture.nom,
    prenoms: lecture.prenoms,
    dateNaissance: lecture.dateNaissance,
    lieuNaissance: lecture.lieuNaissance,
    nomEpouse: lecture.nomEpouse,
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

      // Recoupement MRZ / lecture visuelle sur les champs communs.
      if (lecture.nom && texteNormalise(lecture.nom) !== texteNormalise(mrz.nom)) {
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
      identite.nom = lecture.nom ?? mrz.nom;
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

  return { identite, anomalies };
}

// Compare l'identité reconstituée à celle de l'inscription. Retourne les champs en
// écart (vide = conforme). Casse, accents, tirets ignorés ; ordre des prénoms indifférent.
export function comparerAvecInscription(
  identite: IdentiteReconstituee,
  inscrite: IdentiteInscrite
): string[] {
  const ecarts: string[] = [];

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

  // Nom d'épouse : présent des deux côtés et identique, ou absent des deux côtés.
  if (texteNormalise(identite.nomEpouse ?? undefined) !== texteNormalise(inscrite.nomEpouse ?? undefined)) {
    ecarts.push("nom d'épouse");
  }

  return ecarts;
}
