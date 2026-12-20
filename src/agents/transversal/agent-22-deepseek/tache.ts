import { AnalyseIAIndisponibleError } from './client';
import { ConsentementAnalyseIAAbsentError } from './consentement-cgu';
import {
  executerTacheIA,
  type DemandeTacheIA,
  type DependancesRouteurIA,
  type RaisonEnAttente,
} from './routeur';

// Passage des agents métier par le routeur (étape 2, DT-022). Les vérificateurs attendent
// un résultat ou une erreur ; cette fonction traduit l'issue « en attente » du routeur :
//  - clause d'analyse IA non acceptée -> ConsentementAnalyseIAAbsentError (aucune donnée envoyée) ;
//  - route absente ou inactive, panne, réponse peu sûre -> TacheIAEnAttenteError.
// Les deux erreurs veulent dire « on ne peut pas conclure maintenant » : l'agent appelant
// laisse le niveau en attente. Jamais une validation par défaut, jamais une pénalité.

export class TacheIAEnAttenteError extends AnalyseIAIndisponibleError {
  readonly tache: string;
  readonly raison: RaisonEnAttente;

  constructor(tache: string, raison: RaisonEnAttente) {
    super(`Tâche IA « ${tache} » en attente (${raison})`);
    this.name = 'TacheIAEnAttenteError';
    this.tache = tache;
    this.raison = raison;
  }
}

export async function obtenirResultatTacheIA(
  demande: DemandeTacheIA,
  deps: DependancesRouteurIA
): Promise<Record<string, unknown>> {
  const issue = await executerTacheIA(demande, deps);
  if (issue.statut === 'ok') return issue.resultat;
  if (issue.raison === 'consentement_absent') {
    throw new ConsentementAnalyseIAAbsentError(
      'Analyse IA refusée : clause d\'analyse IA des CGU non acceptée par ce candidat.'
    );
  }
  throw new TacheIAEnAttenteError(demande.tache, issue.raison);
}

/** Vrai si l'erreur signifie « analyse IA impossible pour l'instant » (niveau à laisser en attente). */
export function estAnalyseIAEnAttente(erreur: unknown): boolean {
  return erreur instanceof ConsentementAnalyseIAAbsentError || erreur instanceof TacheIAEnAttenteError;
}

/** Règle de suffisance des lectures de documents : le champ « lisible » doit être un booléen. */
export function lisibiliteRenseignee(resultat: Record<string, unknown>): boolean {
  return typeof resultat.lisible === 'boolean';
}

/**
 * Règle de suffisance de la lecture « analyse-cv » (A3, contrôle des agents du 20/12/2026) :
 * « lisible » renseigné ; pour un CV lisible, les listes du parcours toutes présentes (une liste
 * vide est une réponse, une liste absente ne l'est pas) ; une confiance fournie et trop basse,
 * ou qui n'est pas un nombre, rend la réponse insuffisante (escalade, sinon attente).
 */
export function analyseCvComplete(resultat: Record<string, unknown>, seuilConfiance = 0.7): boolean {
  if (typeof resultat.lisible !== 'boolean') return false;
  const confiance = resultat.confiance;
  if (confiance !== undefined && confiance !== null && (typeof confiance !== 'number' || !Number.isFinite(confiance) || confiance < seuilConfiance)) return false;
  if (resultat.lisible === false) return true;
  return ['secteurs', 'competences', 'experiences', 'diplomes'].every((c) => Array.isArray(resultat[c]));
}
