import type { EnvoyeurEmail } from '../email';

// Envoi d'emails par l'API transactionnelle de Brevo, choisie le 17/12/2026 : gratuite jusqu'à
// 300 emails par jour, société française (données en Europe). L'adresse d'expéditeur doit être
// validée dans le compte Brevo (domaine authentifié) avant les vrais envois.

export interface ConfigurationBrevo {
  cleApi: string;
  expediteurEmail: string;
  expediteurNom: string;
}

export class EnvoiEmailEchoueError extends Error {
  constructor(
    message: string,
    readonly statut?: number
  ) {
    super(message);
  }
}

const URL_ENVOI = 'https://api.brevo.com/v3/smtp/email';
const DELAI_MS = 10_000;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

function echapperHtml(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Corps HTML tiré du texte : paragraphes et retours à la ligne, rien d'autre. */
export function texteVersHtml(texte: string): string {
  return texte
    .split(/\n{2,}/)
    .map((p) => `<p>${echapperHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function creerEnvoyeurEmailBrevo(config: ConfigurationBrevo, fetchImpl: typeof fetch = fetch): EnvoyeurEmail {
  if (!config.cleApi) throw new Error('Clé Brevo manquante');
  if (!EMAIL.test(config.expediteurEmail)) throw new Error("Adresse d'expéditeur Brevo invalide");
  return {
    async envoyer(email, sujet, message) {
      if (!EMAIL.test(email)) throw new EnvoiEmailEchoueError('Adresse email invalide');
      const r = await fetchImpl(URL_ENVOI, {
        method: 'POST',
        headers: { 'api-key': config.cleApi, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          sender: { name: config.expediteurNom, email: config.expediteurEmail },
          to: [{ email }],
          subject: sujet,
          textContent: message,
          htmlContent: texteVersHtml(message),
        }),
        signal: AbortSignal.timeout(DELAI_MS),
      });
      if (r.status !== 201 && !r.ok) {
        throw new EnvoiEmailEchoueError(
          r.status === 401 ? 'Brevo a refusé la clé' : r.status === 402 ? 'Quota Brevo atteint' : 'Email non envoyé par Brevo',
          r.status
        );
      }
    },
  };
}
