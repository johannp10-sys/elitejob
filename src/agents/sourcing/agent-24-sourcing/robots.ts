import type { TelechargerPage } from './flux';

// Lecture du robots.txt d'un site d'offres (Agent #24) : un site n'est lu que s'il l'autorise.
// Règles suivies : groupe propre à notre robot (« elitejob ») s'il existe, sinon groupe « * » ;
// la règle Allow/Disallow la plus longue qui correspond au chemin l'emporte (Allow si égalité).
// Fichier absent (4xx) = tout est permis ; erreur serveur ou réseau = on réessaiera plus tard.

export const AGENT_ROBOTS = 'elitejob';

export interface ReglesRobots {
  autorise(chemin: string): boolean;
}

interface Regle {
  allow: boolean;
  motif: string;
}

function correspond(motif: string, chemin: string): boolean {
  const ancre = motif.endsWith('$');
  const corps = (ancre ? motif.slice(0, -1) : motif)
    .split('*')
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${corps}${ancre ? '$' : ''}`).test(chemin);
}

export function lireRobots(contenu: string, agent = AGENT_ROBOTS): ReglesRobots {
  const groupes: { agents: string[]; regles: Regle[] }[] = [];
  let courant: { agents: string[]; regles: Regle[] } | null = null;
  let dernierEstAgent = false;
  for (const ligneBrute of contenu.split(/\r?\n/)) {
    const ligne = ligneBrute.replace(/#.*$/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(ligne);
    if (!m) continue;
    const cle = m[1].toLowerCase();
    const valeur = m[2].trim();
    if (cle === 'user-agent') {
      if (!courant || !dernierEstAgent) {
        courant = { agents: [], regles: [] };
        groupes.push(courant);
      }
      courant.agents.push(valeur.toLowerCase());
      dernierEstAgent = true;
    } else if ((cle === 'allow' || cle === 'disallow') && courant) {
      dernierEstAgent = false;
      if (valeur !== '') courant.regles.push({ allow: cle === 'allow', motif: valeur });
    } else {
      dernierEstAgent = false;
    }
  }
  const propres = groupes.filter((g) => g.agents.some((a) => a !== '*' && agent.toLowerCase().includes(a)));
  const choisis = propres.length > 0 ? propres : groupes.filter((g) => g.agents.includes('*'));
  const regles = choisis.flatMap((g) => g.regles);
  return {
    autorise(chemin) {
      const p = chemin.startsWith('/') ? chemin : `/${chemin}`;
      let meilleure: Regle | null = null;
      for (const r of regles) {
        if (!correspond(r.motif, p)) continue;
        if (!meilleure || r.motif.length > meilleure.motif.length || (r.motif.length === meilleure.motif.length && r.allow)) {
          meilleure = r;
        }
      }
      return meilleure ? meilleure.allow : true;
    },
  };
}

const TOUT_PERMIS: ReglesRobots = { autorise: () => true };

/** Règles du site, ou null s'il faut réessayer plus tard (erreur serveur ou réseau). */
export async function reglesDuSite(url: string, telecharger: TelechargerPage): Promise<ReglesRobots | null> {
  let origine: string;
  try {
    origine = new URL(url).origin;
  } catch {
    return null;
  }
  try {
    const page = await telecharger(`${origine}/robots.txt`);
    if (page.status >= 500) return null;
    if (page.status >= 400) return TOUT_PERMIS;
    return lireRobots(page.texte);
  } catch {
    return null;
  }
}

export function cheminDe(url: string): string {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
}
