import type { ProfilCv, QualiteCv } from '../agent-8a-extraction';

// Agent #8b — Diagnostic CV gratuit (DT-016) : ouvert après l'inscription, sans le niveau 1.
// Il ne parle que du CV : professionnalisme, présentation, fautes et incohérences de dates
// des diplômes et des expériences. Jamais d'information personnelle (identité, contact) ni
// de croisement avec la pièce d'identité. Les incohérences de dates sont calculées ici, par
// le code, à partir de la lecture de l'Agent #8a ; le reste vient de la même lecture IA.
// Le diagnostic montre les problèmes ; la correction reste payante (`correction_cv`).

export interface DiagnosticCv {
  professionnalisme?: 'bon' | 'moyen' | 'faible';
  presentation: string[];
  fautes: string[];
  incoherencesDates: string[];
  /** Nombre total de points à revoir (présentation, fautes, dates). */
  pointsARevoir: number;
}

function libelleExperience(e: { poste?: string; entreprise?: string }, i: number): string {
  if (e.poste && e.entreprise) return `« ${e.poste} » chez ${e.entreprise}`;
  if (e.poste) return `« ${e.poste} »`;
  if (e.entreprise) return `l'expérience chez ${e.entreprise}`;
  return `l'expérience n° ${i + 1}`;
}

function libelleDiplome(d: { intitule?: string; etablissement?: string }, i: number): string {
  if (d.intitule) return `le diplôme « ${d.intitule} »`;
  if (d.etablissement) return `le diplôme obtenu à ${d.etablissement}`;
  return `le diplôme n° ${i + 1}`;
}

export function incoherencesDeDates(profil: ProfilCv, maintenant: Date = new Date()): string[] {
  const constats: string[] = [];
  const anneeCourante = maintenant.getUTCFullYear();

  profil.experiences.forEach((e, i) => {
    const nom = libelleExperience(e, i);
    if (!e.debut) {
      constats.push(`Pour ${nom}, la date de début manque.`);
    } else if (e.debut > maintenant) {
      constats.push(`Pour ${nom}, la date de début est dans le futur.`);
    }
    if (!e.fin && !e.enCours) {
      constats.push(`Pour ${nom}, la date de fin manque (indiquez « en cours » si c'est votre poste actuel).`);
    }
    if (e.debut && e.fin && e.fin < e.debut) {
      constats.push(`Pour ${nom}, la date de fin est avant la date de début.`);
    }
    if (e.fin && e.fin > maintenant) {
      constats.push(`Pour ${nom}, la date de fin est dans le futur.`);
    }
  });

  const enCours = profil.experiences.filter((e) => e.enCours);
  if (enCours.length > 2) {
    constats.push(`${enCours.length} expériences sont indiquées « en cours » en même temps : vérifiez-les.`);
  }

  profil.diplomes.forEach((d, i) => {
    const nom = libelleDiplome(d, i);
    if (d.annee === undefined) {
      constats.push(`Pour ${nom}, l'année d'obtention manque.`);
    } else if (d.annee > anneeCourante) {
      constats.push(`Pour ${nom}, l'année d'obtention est dans le futur.`);
    }
  });

  return constats;
}

export function diagnostiquerCv(
  profil: ProfilCv,
  qualite: QualiteCv,
  maintenant: Date = new Date()
): DiagnosticCv {
  const incoherencesDates = incoherencesDeDates(profil, maintenant);
  return {
    professionnalisme: qualite.professionnalisme,
    presentation: qualite.presentation,
    fautes: qualite.fautes,
    incoherencesDates,
    pointsARevoir: qualite.presentation.length + qualite.fautes.length + incoherencesDates.length,
  };
}
