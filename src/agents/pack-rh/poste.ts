import { getOffre, type Offre } from '../transversal/agent-21-supabase';

// Poste visé par le Pack RH : une offre connue de la plateforme, ou, en repli (lien d'offre
// illisible, offre hors plateforme), un intitulé et une description saisis par le candidat.
export type PosteVise = { offreId: string } | { titre: string; description?: string };

export interface PosteResolu {
  titre: string;
  texte: string;
  offreId?: string;
}

export async function resoudrePoste(
  poste: PosteVise,
  lireOffre: (id: string) => Promise<Offre | null> = getOffre
): Promise<PosteResolu | null> {
  if ('offreId' in poste) {
    const o = await lireOffre(poste.offreId);
    if (!o) return null;
    return {
      titre: o.titre.slice(0, 200),
      offreId: o.id,
      texte: [`Poste : ${o.titre}`, `Secteur : ${o.secteur} · Contrat : ${o.typeContrat}`, `Description : ${o.description.slice(0, 4000)}`].join('\n'),
    };
  }
  const titre = poste.titre.trim().slice(0, 200);
  if (titre.length < 2) return null;
  const description = poste.description?.trim().slice(0, 4000);
  return { titre, texte: description ? `Poste : ${titre}\nDescription : ${description}` : `Poste : ${titre}` };
}
