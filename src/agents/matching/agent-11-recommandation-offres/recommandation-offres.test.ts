import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recommanderOffre, SEUIL_COMPATIBILITE_DEFAUT, type DependancesRecommandationOffres } from './index';
import {
  notifierRecommandationOffre,
  type NotificationRecommandationOffre,
} from '../../communication/agent-16-notification';
import type { Offre } from '../../transversal/agent-21-supabase';
import type { ResultatMatching } from '../agent-10-matching';

function offre(dateLimite: Date | null): Offre {
  return {
    id: 'o1', source: 'agent_24', entrepriseId: null, nomEntrepriseExterne: 'ACME',
    titre: 'Ingénieur travaux', secteur: 'Génie civil', typeContrat: 'CDI', pays: 'CI',
    localisation: 'Abidjan', description: 'desc', statut: 'active',
    lienExterne: 'https://exemple.test/offre', dateLimiteSoumission: dateLimite,
  };
}

function resultat(id: string, score: number): ResultatMatching {
  return { candidat: { candidatId: id, competences: [], niveauSeniorite: null, scoreProfil: null }, scoreCompatibilite: score, moteur: 'formule' };
}

test('seuil par défaut : seuls les candidats >= 70 sont notifiés, tous paliers confondus', async () => {
  const notifications: NotificationRecommandationOffre[] = [];
  const dependances: DependancesRecommandationOffres = {
    chargerOffre: async () => offre(new Date('2026-10-15T00:00:00Z')),
    matcher: async () => [resultat('a', 90), resultat('b', 70), resultat('c', 69)],
    notifier: async (n) => { notifications.push(n); return 'depose'; },
  };

  const notifies = await recommanderOffre('o1', {}, dependances);

  assert.equal(SEUIL_COMPATIBILITE_DEFAUT, 70);
  assert.deepEqual(notifies, ['a', 'b']);
  assert.equal(notifications.length, 2);
  assert.ok(notifications.every((n) => n.dateLimiteSoumission?.toISOString().startsWith('2026-10-15')));
});

test('offre introuvable : aucune notification', async () => {
  let appels = 0;
  const notifies = await recommanderOffre('x', {}, {
    chargerOffre: async () => null,
    matcher: async () => { appels++; return []; },
    notifier: async () => { appels++; return 'depose'; },
  });
  assert.deepEqual(notifies, []);
  assert.equal(appels, 0);
});

test('le message affiche la date limite, ou indique qu\'elle n\'est pas précisée', async () => {
  const messages: string[] = [];
  const envoyeur = { envoyer: async (_id: string, _s: string, m: string) => { messages.push(m); return 'depose' as const; } };
  const base = {
    candidatId: 'a', offreId: 'o1', titre: 'T', secteur: 'S', localisation: null, pays: 'CI',
    scoreCompatibilite: 80, lienExterne: null,
  };

  await notifierRecommandationOffre({ ...base, dateLimiteSoumission: new Date('2026-10-15T00:00:00Z') }, envoyeur);
  await notifierRecommandationOffre({ ...base, dateLimiteSoumission: null }, envoyeur);

  assert.match(messages[0], /Date limite de soumission : 2026-10-15/);
  assert.match(messages[1], /non précisée/);
});
