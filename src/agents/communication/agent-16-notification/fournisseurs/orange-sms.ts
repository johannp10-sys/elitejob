// Envoi de SMS par l'API SMS d'Orange (developer.orange.com), choisie le 17/12/2026 :
// de 7 à 35 F le SMS selon le pays, payable en crédit de communication ou Orange Money.
// Un seul compte Orange peut souscrire l'API de plusieurs pays : chaque pays a son numéro
// d'expéditeur « tel:+<indicatif>0000 » et son propre forfait. Les pays ouverts sont réglés
// par variable d'environnement (aucune liste de pays dans le code).

export interface ConfigurationOrangeSms {
  /** Identifiant et secret de l'application Orange (MyApps), jamais écrits dans le code. */
  clientId: string;
  clientSecret: string;
  /** Indicatifs des pays souscrits, sans « + » (ex. ['226', '225']). */
  indicatifs: string[];
  /** Nom d'expéditeur validé par Orange (11 caractères au plus), sinon celui d'Orange. */
  nomExpediteur?: string;
}

export class SmsPaysNonCouvertError extends Error {}
export class EnvoiSmsEchoueError extends Error {
  constructor(
    message: string,
    readonly statut?: number
  ) {
    super(message);
  }
}

const URL_JETON = 'https://api.orange.com/oauth/v3/token';
const URL_ENVOI = 'https://api.orange.com/smsmessaging/v1/outbound';
const DELAI_MS = 10_000;
const MARGE_JETON_MS = 60_000;

export interface EnvoyeurSmsReel {
  envoyer(telephone: string, message: string): Promise<void>;
}

export function creerEnvoyeurSmsOrange(
  config: ConfigurationOrangeSms,
  fetchImpl: typeof fetch = fetch,
  maintenant: () => number = Date.now
): EnvoyeurSmsReel {
  if (!config.clientId || !config.clientSecret) throw new Error('Identifiants Orange SMS manquants');
  const indicatifs = config.indicatifs
    .map((i) => i.replace(/\D/g, ''))
    .filter((i) => i.length > 0)
    .sort((a, b) => b.length - a.length); // le plus long d'abord
  if (indicatifs.length === 0) throw new Error('Aucun pays souscrit pour Orange SMS');
  if (config.nomExpediteur !== undefined && !/^[A-Za-z0-9 ]{1,11}$/.test(config.nomExpediteur)) {
    throw new Error("Nom d'expéditeur Orange invalide (11 lettres, chiffres ou espaces au plus)");
  }
  const basic = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64');

  let jeton: { valeur: string; expireA: number } | null = null;

  async function obtenirJeton(forcer = false): Promise<string> {
    if (!forcer && jeton && jeton.expireA > maintenant()) return jeton.valeur;
    const r = await fetchImpl(URL_JETON, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(DELAI_MS),
    });
    if (!r.ok) throw new EnvoiSmsEchoueError('Orange a refusé la connexion (identifiants à vérifier)', r.status);
    const corps = (await r.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof corps.access_token !== 'string') throw new EnvoiSmsEchoueError('Réponse de connexion Orange inattendue');
    const duree = Number(corps.expires_in ?? 3600) * 1000;
    jeton = { valeur: corps.access_token, expireA: maintenant() + Math.max(0, duree - MARGE_JETON_MS) };
    return jeton.valeur;
  }

  return {
    async envoyer(telephone, message) {
      const chiffres = telephone.replace(/^\+/, '');
      if (!/^\d{8,15}$/.test(chiffres)) throw new SmsPaysNonCouvertError('Numéro au format international attendu');
      const indicatif = indicatifs.find((i) => chiffres.startsWith(i));
      if (!indicatif) throw new SmsPaysNonCouvertError("Pays du numéro non ouvert à l'envoi de SMS");

      const expediteur = `tel:+${indicatif}0000`;
      const url = `${URL_ENVOI}/${encodeURIComponent(expediteur)}/requests`;
      const corps = JSON.stringify({
        outboundSMSMessageRequest: {
          address: `tel:+${chiffres}`,
          senderAddress: expediteur,
          ...(config.nomExpediteur ? { senderName: config.nomExpediteur } : {}),
          outboundSMSTextMessage: { message },
        },
      });

      const poster = async (valeurJeton: string) =>
        fetchImpl(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${valeurJeton}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: corps,
          signal: AbortSignal.timeout(DELAI_MS),
        });

      let r = await poster(await obtenirJeton());
      if (r.status === 401) r = await poster(await obtenirJeton(true)); // jeton expiré : on se reconnecte une fois
      if (r.status !== 201 && !r.ok) {
        // Ni le numéro ni le message ne sont recopiés dans l'erreur (journaux sans données personnelles).
        throw new EnvoiSmsEchoueError(
          r.status === 400
            ? "SMS refusé par Orange (nom d'expéditeur non validé ou requête invalide)"
            : r.status === 403
              ? 'SMS refusé par Orange (forfait épuisé, expiré ou pays non souscrit)'
              : 'SMS non envoyé par Orange',
          r.status
        );
      }
    },
  };
}
