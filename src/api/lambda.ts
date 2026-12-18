import { traiterRequeteConsole } from './console';
import { traiterRequeteDepot } from './depot-pieces';
import { traiterRequeteDesabonnement } from './desabonnement';
import { traiterRequeteEspaces } from './espaces';
import { traiterRequetePaiement } from './paiement';

// Adaptateur AWS Lambda (DT-003) pour une adresse de fonction (Function URL) ou une API HTTP
// d'API Gateway (format 2.0). Une Function URL est préférable ici : la certification peut prendre
// plusieurs minutes (lecture IA), au-delà des 30 secondes d'API Gateway.

export interface EvenementHttpLambda {
  rawPath: string;
  rawQueryString?: string;
  headers?: Record<string, string | undefined>;
  body?: string;
  isBase64Encoded?: boolean;
  requestContext: { http: { method: string; sourceIp?: string } };
}

export interface ReponseHttpLambda {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export async function versRequete(evenement: EvenementHttpLambda): Promise<Request> {
  const methode = evenement.requestContext.http.method.toUpperCase();
  const entetes = new Headers();
  for (const [nom, valeur] of Object.entries(evenement.headers ?? {})) {
    if (valeur !== undefined) entetes.set(nom, valeur);
  }
  // Adresse IP vue par AWS (acceptation des CGU) : jamais celle qu'annonce le navigateur.
  entetes.delete('x-elitejob-ip');
  if (evenement.requestContext.http.sourceIp) entetes.set('x-elitejob-ip', evenement.requestContext.http.sourceIp);
  const corps =
    evenement.body === undefined || methode === 'GET' || methode === 'HEAD' || methode === 'OPTIONS'
      ? undefined
      : evenement.isBase64Encoded
        ? Buffer.from(evenement.body, 'base64').toString('utf8')
        : evenement.body;
  const requete = evenement.rawQueryString ? `${evenement.rawPath}?${evenement.rawQueryString}` : evenement.rawPath;
  return new Request(new URL(requete, 'https://lambda.invalid'), { method: methode, headers: entetes, body: corps });
}

export async function versReponseLambda(reponse: Response): Promise<ReponseHttpLambda> {
  const headers: Record<string, string> = {};
  reponse.headers.forEach((valeur, nom) => {
    headers[nom] = valeur;
  });
  return { statusCode: reponse.status, headers, body: await reponse.text() };
}

export async function handler(evenement: EvenementHttpLambda): Promise<ReponseHttpLambda> {
  const requete = await versRequete(evenement);
  const chemin = new URL(requete.url).pathname;
  const traiter = chemin.startsWith('/api/desabonnement')
    ? traiterRequeteDesabonnement
    : chemin.startsWith('/api/paiement/')
      ? traiterRequetePaiement
    : chemin.startsWith('/api/console/')
      ? traiterRequeteConsole
      : /^\/api\/(connexion|candidat|recruteur)\//.test(chemin)
      ? traiterRequeteEspaces
      : traiterRequeteDepot;
  return versReponseLambda(await traiter(requete));
}
