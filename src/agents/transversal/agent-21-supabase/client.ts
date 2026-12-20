import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { estEnProduction } from '../../../shared/configuration';

// Agent #21 — accès base de données.
// Règle CLAUDE.md : Agent #21 est le SEUL module autorisé à parler à Supabase.
// Aucun autre agent ne doit importer ce fichier directement, ni créer son
// propre client — tout passe par les fonctions exposées dans repository.ts.

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (client) {
    return client;
  }

  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      'SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY doivent être définis (Agent #21).'
    );
  }

  client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false },
  });

  return client;
}

/**
 * Tests seulement : remplace le client par un double branché sur une base locale (PGlite), pour
 * rejouer les vraies routes sur la vraie base (démonstration de bout en bout, audit du 19/12/2026).
 * `null` rend le client normal. Refusé en production.
 */
export function remplacerClientSupabasePourTests(remplacant: Pick<SupabaseClient, 'rpc' | 'from'> | null): void {
  if (estEnProduction()) {
    throw new Error('Remplacement du client Supabase interdit en production (Agent #21).');
  }
  client = remplacant as unknown as SupabaseClient | null;
}
