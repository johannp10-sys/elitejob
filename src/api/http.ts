import { urlPubliqueElitejob } from '../shared/configuration';

// Réponses communes des routes de l'API (Lambda).

export function json(statut: number, corps: unknown): Response {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// CORS : seule la page publique d'Elite Job (ELITEJOB_URL_PUBLIQUE) peut appeler l'API.
export function avecCors(reponse: Response, origine: string | null): Response {
  let autorisee: string | null = null;
  try {
    autorisee = urlPubliqueElitejob();
  } catch {
    autorisee = null;
  }
  if (origine && autorisee && origine === autorisee) {
    reponse.headers.set('Access-Control-Allow-Origin', autorisee);
    reponse.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    reponse.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    reponse.headers.set('Vary', 'Origin');
  }
  return reponse;
}
