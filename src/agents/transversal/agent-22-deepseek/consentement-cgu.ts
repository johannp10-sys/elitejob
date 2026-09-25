// Consentement à l'analyse IA. Décision fondateur (25/09/2026, DT-011) : ce n'est
// PAS un mécanisme de consentement propre à chaque agent, mais une clause des CGU
// acceptées à l'inscription, vérifiée via la table de traçabilité des CGU
// (version + variante pays) — à modéliser avec l'Agent #19.
//
// Cette interface est prête ; tant qu'elle n'est pas branchée, le comportement par
// défaut est le REFUS : aucune donnée de candidat ne part vers DeepSeek.
// TODO (Agent #19) : implémenter cette interface sur la table de traçabilité CGU.

export interface VerificateurConsentementAnalyseIA {
  analyseIAAutorisee(candidatId: string): Promise<boolean>;
}

export class ConsentementAnalyseIAAbsentError extends Error {}

export const verificateurConsentementRefusParDefaut: VerificateurConsentementAnalyseIA = {
  async analyseIAAutorisee() {
    return false;
  },
};

export async function exigerConsentementAnalyseIA(
  verificateur: VerificateurConsentementAnalyseIA,
  candidatId: string
): Promise<void> {
  if (!(await verificateur.analyseIAAutorisee(candidatId))) {
    throw new ConsentementAnalyseIAAbsentError(
      "Analyse IA refusée : consentement (clause CGU) non vérifié pour ce candidat."
    );
  }
}
