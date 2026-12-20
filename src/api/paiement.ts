import { confirmerPaiement, creerCommande, lireCommande } from '../agents/transversal/agent-21-supabase';
import {
  AgregateurNonConfigure,
  NotificationRejetee,
  StatutIndisponible,
  agregateursDuServeur,
  recevoirNotification,
} from '../agents/transversal/agent-17-paiement';
import type { DependancesPaiement } from '../agents/transversal/agent-17-paiement';
import { json } from './http';

// Notifications des agrégateurs de paiement (#17, DT-020) : POST /api/paiement/notification/<code>.
// Appel de serveur à serveur (aucun navigateur) : pas de CORS. La notification n'est jamais crue
// sur parole : l'adaptateur vérifie qu'elle vient de l'agrégateur, puis la base confirme
// (montant, devise, idempotence). Réponses : 200 traitée ; 400 rejetée (ne pas renvoyer) ;
// 503 à renvoyer plus tard (agrégateur injoignable ou pas encore branché).

let paiementServeur: DependancesPaiement | null = null;
function paiementParDefaut(): DependancesPaiement {
  paiementServeur ??= { depot: { creerCommande, lireCommande, confirmerPaiement }, agregateurs: agregateursDuServeur() };
  return paiementServeur;
}

const TAILLE_MAX = 64 * 1024;

export async function traiterRequetePaiement(requete: Request, deps: { paiement?: DependancesPaiement } = {}): Promise<Response> {
  const m = /^\/api\/paiement\/notification\/([a-z0-9_]{2,30})\/?$/.exec(new URL(requete.url).pathname);
  if (!m) return json(404, { erreur: 'Adresse inconnue' });
  if (requete.method !== 'POST') return json(405, { erreur: 'Méthode non permise' });
  const corps = await requete.text();
  if (corps.length > TAILLE_MAX) return json(413, { erreur: 'Notification trop longue' });
  const entetes: Record<string, string | undefined> = {};
  requete.headers.forEach((valeur, nom) => {
    entetes[nom.toLowerCase()] = valeur;
  });
  try {
    const statut = await recevoirNotification(deps.paiement ?? paiementParDefaut(), m[1], corps, entetes);
    return json(200, { ok: true, statut });
  } catch (e) {
    if (e instanceof NotificationRejetee) return json(400, { erreur: 'Notification rejetée' });
    if (e instanceof StatutIndisponible || e instanceof AgregateurNonConfigure) {
      return json(503, { erreur: 'Réessayez plus tard' });
    }
    console.error('[paiement] erreur', e instanceof Error ? e.name : typeof e);
    return json(503, { erreur: 'Réessayez plus tard' });
  }
}
