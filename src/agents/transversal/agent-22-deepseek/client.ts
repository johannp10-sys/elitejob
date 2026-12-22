// Agent #22 — DeepSeek Orchestrateur. Ce fichier est le SEUL autorisé à appeler
// l'API DeepSeek et à lire DEEPSEEK_API_KEY (règle ESLint, comme DT-005 pour
// Supabase). La clé n'est jamais journalisée ni incluse dans un message d'erreur.

export class DeepSeekNonConfigureError extends Error {}
export class AnalyseIAIndisponibleError extends Error {}

export interface ConfigDeepSeek {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
}

export type PartieContenu =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface MessageDeepSeek {
  role: 'system' | 'user';
  content: string | PartieContenu[];
}

export interface ParametresAppel {
  model: string;
  messages: MessageDeepSeek[];
  jsonMode?: boolean;
  temperature?: number;
  /** Plafond de jetons de sortie (route IA). */
  maxJetons?: number;
  /** Délai maximal de l'appel, en millisecondes (route IA) ; sinon celui de la configuration. */
  delaiMs?: number;
}

export interface ReponseDeepSeek {
  contenu: string;
  usage: { promptTokens: number; completionTokens: number };
}

export interface OptionsAppel {
  config?: ConfigDeepSeek;
  fetchImpl?: typeof fetch;
  attenteAvantRetentative?: (tentative: number) => number;
}

export function chargerConfigDeepSeek(
  env: Record<string, string | undefined> = process.env
): ConfigDeepSeek {
  const apiKey = env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) {
    throw new DeepSeekNonConfigureError(
      "DEEPSEEK_API_KEY n'est pas défini (variable d'environnement)."
    );
  }

  return {
    apiKey,
    baseUrl: (env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com').replace(/\/+$/, ''),
    timeoutMs: 60_000,
    maxRetries: 2,
  };
}

const STATUTS_RETENTABLES = new Set([429, 500, 502, 503, 504]);

function attenteParDefaut(tentative: number): number {
  return 500 * 2 ** tentative;
}

export async function appelerChatCompletion(
  parametres: ParametresAppel,
  options: OptionsAppel = {}
): Promise<ReponseDeepSeek> {
  const config = options.config ?? chargerConfigDeepSeek();
  const fetchImpl = options.fetchImpl ?? fetch;
  const attente = options.attenteAvantRetentative ?? attenteParDefaut;

  // Mode « réflexion » désactivé (22/12/2026) : il est activé par défaut sur deepseek-flash
  // (documentation DeepSeek, page « Thinking Mode »). Nos tâches attendent une réponse JSON courte,
  // sous un plafond de jetons de sortie (route IA) : le raisonnement ajouté avant la réponse
  // coûterait plus et pourrait la couper.
  const corps = JSON.stringify({
    model: parametres.model,
    messages: parametres.messages,
    thinking: { type: 'disabled' },
    temperature: parametres.temperature ?? 0,
    ...(parametres.maxJetons ? { max_tokens: parametres.maxJetons } : {}),
    ...(parametres.jsonMode ? { response_format: { type: 'json_object' } } : {}),
  });

  let dernierStatut: number | 'reseau' = 'reseau';

  for (let tentative = 0; tentative <= config.maxRetries; tentative++) {
    if (tentative > 0) {
      await new Promise((resolve) => setTimeout(resolve, attente(tentative - 1)));
    }

    try {
      const reponse = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: corps,
        signal: AbortSignal.timeout(parametres.delaiMs ?? config.timeoutMs),
      });

      if (STATUTS_RETENTABLES.has(reponse.status)) {
        dernierStatut = reponse.status;
        continue;
      }
      if (!reponse.ok) {
        throw new AnalyseIAIndisponibleError(`DeepSeek a répondu avec le statut ${reponse.status}`);
      }

      const donnees = (await reponse.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const contenu = donnees.choices?.[0]?.message?.content;
      if (typeof contenu !== 'string') {
        throw new AnalyseIAIndisponibleError('Réponse DeepSeek sans contenu exploitable');
      }

      return {
        contenu,
        usage: {
          promptTokens: donnees.usage?.prompt_tokens ?? 0,
          completionTokens: donnees.usage?.completion_tokens ?? 0,
        },
      };
    } catch (erreur) {
      if (erreur instanceof AnalyseIAIndisponibleError) {
        throw erreur;
      }
      dernierStatut = 'reseau'; // délai dépassé ou erreur réseau : on retente
    }
  }

  throw new AnalyseIAIndisponibleError(
    `DeepSeek indisponible après ${config.maxRetries + 1} tentatives (dernier état : ${dernierStatut})`
  );
}
