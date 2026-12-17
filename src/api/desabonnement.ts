import { noterConsentementMarketing } from '../agents/transversal/agent-21-supabase';
import { JetonInvalideError, verifierJeton } from '../shared/jetons';
import { avecCors, json } from './http';

// Désabonnement des messages d'Elite Job (Agent #25, DT-036), appelé par web/desabonnement.html
// quand le candidat appuie sur le bouton (jamais à la simple ouverture du lien, que certaines
// messageries ouvrent toutes seules). Le candidat est reconnu par le jeton signé du lien.

export interface DependancesDesabonnement {
  noter?: typeof noterConsentementMarketing;
  maintenant?: () => Date;
}

export async function traiterRequeteDesabonnement(requete: Request, deps: DependancesDesabonnement = {}): Promise<Response> {
  const origine = requete.headers.get('origin');
  if (new URL(requete.url).pathname.replace(/\/+$/, '') !== '/api/desabonnement') return json(404, { erreur: 'Adresse inconnue' });
  if (requete.method === 'OPTIONS') return avecCors(new Response(null, { status: 204 }), origine);
  if (requete.method !== 'POST') return avecCors(json(405, { erreur: 'Méthode non permise' }), origine);
  try {
    const m = /^Bearer\s+(\S+)$/i.exec(requete.headers.get('authorization') ?? '');
    if (!m) throw new JetonInvalideError('Lien manquant');
    const candidatId = verifierJeton(m[1], 'desabonnement-marketing', (deps.maintenant ?? (() => new Date()))());
    await (deps.noter ?? noterConsentementMarketing)(candidatId, false, 'lien_desabonnement');
    return avecCors(json(200, { ok: true }), origine);
  } catch (e) {
    if (e instanceof JetonInvalideError) {
      return avecCors(json(401, { erreur: `${e.message}. Vous pouvez aussi refuser les messages depuis votre espace.` }), origine);
    }
    console.error('[desabonnement] erreur', e instanceof Error ? e.name : typeof e);
    return avecCors(json(500, { erreur: 'Service momentanément indisponible, réessayez plus tard.' }), origine);
  }
}
