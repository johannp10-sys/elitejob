import type { ParametresAppel } from './client';
import type { AppelJournalise, DependancesRouteurIA, RouteIARouteur } from './routeur';

// Routeur IA de test (aucun accès base ni réseau) : une route Flash qui lit les images
// pour toute tâche, des réponses fournies dans l'ordre, un consentement réglable.
// Réservé aux tests.

export function routeDeTest(tache: string): RouteIARouteur {
  return {
    tache,
    difficulte: 'simple',
    avec_image: false,
    active: true,
    max_jetons_sortie: 1000,
    delai_ms: 60000,
    modele_principal: 'modele-test',
    principal_lit_images: true,
    modele_escalade: null,
    escalade_lit_images: null,
    modele_secours: null,
    secours_lit_images: null,
  };
}

export function creerRouteurDeTest(
  reponses: unknown[],
  options: { autorise?: boolean; route?: (tache: string) => RouteIARouteur | null } = {}
): {
  deps: DependancesRouteurIA;
  appels: ParametresAppel[];
  journal: AppelJournalise[];
  taches: string[];
  consentementsLus: string[];
} {
  const appels: ParametresAppel[] = [];
  const journal: AppelJournalise[] = [];
  const taches: string[] = [];
  const consentementsLus: string[] = [];
  let i = 0;
  return {
    appels,
    journal,
    taches,
    consentementsLus,
    deps: {
      lireRoute: async (tache) => {
        taches.push(tache);
        return options.route ? options.route(tache) : routeDeTest(tache);
      },
      consentement: {
        analyseIAAutorisee: async (candidatId) => {
          consentementsLus.push(candidatId);
          return options.autorise ?? true;
        },
      },
      appeler: async (p) => {
        appels.push(p);
        const r = reponses[i++];
        if (r instanceof Error) throw r;
        return { contenu: typeof r === 'string' ? r : JSON.stringify(r), usage: { promptTokens: 1, completionTokens: 1 } };
      },
      journaliser: async (a) => {
        journal.push(a);
      },
    },
  };
}
