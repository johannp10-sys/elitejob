import { analyseIAAutorisee, enregistrerAppelIA, lireRouteIA } from '../agent-21-supabase';
import { appelerChatCompletion } from './client';
import { creerVerificateurConsentementCgu } from './consentement-cgu';
import type { DependancesRouteurIA } from './routeur';
import { admissionAvecCache } from '../agent-20-supervision';

// Branchement de production du routeur IA : routes, acceptations des CGU et journal
// lus/écrits par l'Agent #21 (seul accès à la base, DT-005), appels par le client
// DeepSeek de ce dossier (seul accès à l'API, DT-012).
export function dependancesRouteurIAParDefaut(): DependancesRouteurIA {
  return {
    lireRoute: lireRouteIA,
    consentement: creerVerificateurConsentementCgu(analyseIAAutorisee),
    appeler: (parametres) => appelerChatCompletion(parametres),
    journaliser: enregistrerAppelIA,
    admission: admissionAvecCache,
  };
}
