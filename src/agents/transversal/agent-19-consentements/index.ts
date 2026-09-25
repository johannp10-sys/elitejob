import {
  getConsentementCandidat,
  enregistrerConsentementCandidat,
  getConsentementEntreprise,
  enregistrerConsentementEntreprise,
} from '../agent-21-supabase';

// Agent #19 — Juridique & Conformité (squelette).
// Scope actuel : consentement non-remboursement uniquement (CLAUDE.md règle
// #2, "non-remboursement universel"). Ce module ne parle jamais directement
// à Supabase : il passe systématiquement par Agent #21.
//
// TODO (hors scope de ce squelette) : acceptation des CGU et du contrat de
// protection des données recruteur. Le schéma Supabase actuel ne modélise
// pas encore ces consentements (seul `contrat_protection_donnees_signe` sur
// comptes_recruteurs existe déjà) — à traiter quand la modélisation sera
// définie, pas en l'improvisant ici.

export type SujetConsentement =
  | { type: 'candidat'; id: string }
  | { type: 'entreprise'; id: string };

export async function verifierConsentementNonRemboursement(
  sujet: SujetConsentement
): Promise<boolean> {
  return sujet.type === 'candidat'
    ? getConsentementCandidat(sujet.id)
    : getConsentementEntreprise(sujet.id);
}

export async function capturerConsentementNonRemboursement(
  sujet: SujetConsentement
): Promise<void> {
  if (sujet.type === 'candidat') {
    await enregistrerConsentementCandidat(sujet.id);
  } else {
    await enregistrerConsentementEntreprise(sujet.id);
  }
}
