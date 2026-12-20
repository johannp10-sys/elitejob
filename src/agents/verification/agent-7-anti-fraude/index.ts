import {
  dependancesRouteurIAParDefaut,
  obtenirResultatTacheIA,
  estAnalyseIAEnAttente,
  PROMPT_FILTRE_COMMENTAIRE,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import type { FiltreCommentaire } from '../../matching/agent-12-recommandation-candidats/filtre-commentaire';
import type { StatutFiltreCommentaire } from '../../../shared/types';
import { detecterContact, type MotifContact } from './detecteur-contact';

export { detecterContact, normaliserPourDetection, type MotifContact } from './detecteur-contact';

// Agent #7 — Anti-Fraude, filtre des commentaires des recruteurs (règle métier n° 8 : 100 %
// des commentaires filtrés avant livraison ; anonymat : aucun moyen de contact ne doit passer).
// Deux passages, et un commentaire n'est « ok » que s'il réussit les deux :
//  1. le code (detecteur-contact.ts) : téléphone, email, lien, réseau social, invitation à se
//     contacter hors de la plateforme, y compris déguisés -> « bloque » ;
//  2. la lecture IA (tâche « filtre-commentaire », texte du recruteur seul, aucune donnée de
//     candidat) : contact déguisé, propos insultants, discriminatoires ou déplacés, demande
//     d'argent -> « bloque » ; doute -> « en_attente_validation ».
// IA indisponible, route absente ou réponse peu sûre : « en_attente_validation » (relecture
// humaine), JAMAIS « ok » par défaut.

export const LONGUEUR_MAX_COMMENTAIRE = 1000;
const SEUIL_CONFIANCE = 0.8;

export interface DecisionFiltre {
  statut: StatutFiltreCommentaire;
  motifs: (MotifContact | 'propos_inappropries' | 'demande_argent' | 'doute' | 'trop_long' | 'analyse_indisponible')[];
}

export async function filtrerCommentaireRecruteur(
  texte: string,
  deps: DependancesRouteurIA = dependancesRouteurIAParDefaut()
): Promise<DecisionFiltre> {
  if (texte.length > LONGUEUR_MAX_COMMENTAIRE) return { statut: 'bloque', motifs: ['trop_long'] };
  const contacts = detecterContact(texte);
  if (contacts.length > 0) return { statut: 'bloque', motifs: contacts };

  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'filtre-commentaire',
        agent: '#7',
        candidatId: null,
        prompt: PROMPT_FILTRE_COMMENTAIRE,
        contenu: { texte },
        suffisant: (x) =>
          typeof x.contact === 'boolean' &&
          typeof x.inapproprie === 'boolean' &&
          typeof x.demandeArgent === 'boolean' &&
          typeof x.confiance === 'number',
      },
      deps
    );
  } catch (erreur) {
    if (!estAnalyseIAEnAttente(erreur)) throw erreur;
    return { statut: 'en_attente_validation', motifs: ['analyse_indisponible'] };
  }

  const motifs: DecisionFiltre['motifs'] = [];
  if (r.contact === true) motifs.push('invitation_contact');
  if (r.inapproprie === true) motifs.push('propos_inappropries');
  if (r.demandeArgent === true) motifs.push('demande_argent');
  if (motifs.length > 0) return { statut: 'bloque', motifs };
  if ((r.confiance as number) < SEUIL_CONFIANCE) return { statut: 'en_attente_validation', motifs: ['doute'] };
  return { statut: 'ok', motifs: [] };
}

/** Le filtre réel, à brancher dans l'Agent #12 à la place du bouchon. */
export function creerFiltreCommentaireAntiFraude(
  deps: DependancesRouteurIA = dependancesRouteurIAParDefaut()
): FiltreCommentaire {
  return {
    async filtrer(texte) {
      const { statut } = await filtrerCommentaireRecruteur(texte, deps);
      return { statut };
    },
  };
}
