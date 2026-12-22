import { deposerMessageInterne, type OrigineMessageInterne } from '../../transversal/agent-21-supabase';

// Messagerie interne (contrôle des agents du 20/12/2026, A5). L'envoyeur dit ce qui s'est
// réellement passé : déposé dans la boîte du candidat, déjà déposé (même offre recommandée
// deux fois), ou simulé (tests et développement : rien n'est arrivé chez le candidat).
// Une simulation ne compte jamais comme un envoi.

export type IssueMessageInterne = 'depose' | 'deja_depose' | 'simule';

export interface ContexteMessageInterne {
  origine: OrigineMessageInterne;
  offreId?: string;
}

export interface EnvoyeurMessageInterne {
  envoyer(candidatId: string, sujet: string, message: string, contexte?: ContexteMessageInterne): Promise<IssueMessageInterne>;
}

/** Boîte du candidat (table messages_internes), lue depuis son espace. */
export const envoyeurMessageInterneParDefaut: EnvoyeurMessageInterne = {
  async envoyer(candidatId, sujet, message, contexte) {
    return deposerMessageInterne(candidatId, contexte?.origine ?? 'plateforme', sujet, message, contexte?.offreId);
  },
};

// Simulation : affichée dans la console, rien n'est déposé ni compté comme envoyé.
export const envoyeurMessageInterneSimule: EnvoyeurMessageInterne = {
  async envoyer(candidatId, sujet, message) {
    console.log(`[Message interne simulé] à candidat ${candidatId} — ${sujet}\n${message}`);
    return 'simule';
  },
};
