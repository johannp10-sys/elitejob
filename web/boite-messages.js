// Boîte « Mes messages » de l'espace candidat (A5, contre-audit de la PR n° 10).
// - Lire un message le marque lu sur place : la ligne et le compteur changent sans recharger la
//   liste, le texte reste ouvert et le focus reste sur le bouton ; le compteur baisse une fois.
// - « Charger les messages précédents » ajoute la page suivante (curseur rendu par le serveur),
//   sans doublon, même si un message est arrivé entre-temps.
import { element, formatDate } from './espaces-outils.js';

export function libelleNonLus(n) {
  return n === 1 ? '1 non lu' : `${n} non lus`;
}

/**
 * @param {{ liste: HTMLElement, badge: HTMLElement, plus: HTMLButtonElement,
 *           appeler: (chemin: string, corps: object) => Promise<{ ok: boolean, corps: any }> }} zones
 */
export function creerBoiteMessages({ liste, badge, plus, appeler }) {
  const etat = { nonLus: 0, affiches: new Set(), suite: null, enCours: false, rechargerApres: false };

  function majBadge() {
    badge.hidden = etat.nonLus === 0;
    badge.textContent = libelleNonLus(etat.nonLus);
  }

  function ligne(m) {
    const corps = element('pre', { classe: 'document-redige' }, m.message);
    corps.hidden = true;
    const titre = element('div', { classe: 'titre' }, m.luLe ? m.sujet : `${m.sujet} · nouveau`);
    const ouvrir = element('button', { type: 'button', classe: 'action secondaire', 'aria-expanded': 'false' }, 'Lire');
    const li = element('li', { classe: m.luLe ? '' : 'non-lu' }, titre,
      element('div', { classe: 'detail' }, `reçu le ${formatDate(m.deposeLe)}`), ouvrir, corps);
    let lecture = null;
    ouvrir.addEventListener('click', async () => {
      const visible = corps.hidden;
      corps.hidden = !visible;
      ouvrir.setAttribute('aria-expanded', String(visible));
      ouvrir.textContent = visible ? 'Masquer' : 'Lire';
      if (!visible || m.luLe || lecture) return;
      lecture = appeler('candidat/message-lu', { messageId: m.id });
      const r = await lecture;
      lecture = null;
      if (!r.ok || m.luLe) return;
      m.luLe = new Date().toISOString();
      li.className = '';
      titre.textContent = m.sujet;
      // Le serveur rend le nombre de non-lus après la lecture : jamais compté deux fois.
      etat.nonLus = typeof r.corps?.nonLus === 'number' ? r.corps.nonLus : Math.max(0, etat.nonLus - 1);
      majBadge();
    });
    return li;
  }

  async function charger(suivante = false) {
    if (etat.enCours) {
      // Un rechargement demandé pendant un chargement est fait juste après, jamais perdu.
      if (!suivante) etat.rechargerApres = true;
      return;
    }
    etat.enCours = true;
    plus.disabled = true;
    try {
      const r = await appeler('candidat/messages', suivante && etat.suite ? { avant: etat.suite } : {});
      if (!r.ok) {
        if (!suivante) liste.replaceChildren(element('li', { classe: 'vide' }, 'Vos messages n’ont pas pu être chargés.'));
        return;
      }
      const messages = Array.isArray(r.corps.messages) ? r.corps.messages : [];
      if (!suivante) {
        etat.affiches.clear();
        liste.replaceChildren();
      }
      for (const m of messages) {
        if (etat.affiches.has(m.id)) continue;
        etat.affiches.add(m.id);
        liste.append(ligne(m));
      }
      if (etat.affiches.size === 0) liste.replaceChildren(element('li', { classe: 'vide' }, 'Aucun message pour l’instant.'));
      etat.suite = r.corps.suite ?? null;
      plus.hidden = !etat.suite;
      etat.nonLus = Number(r.corps.nonLus ?? 0);
      majBadge();
    } finally {
      etat.enCours = false;
      plus.disabled = false;
    }
    if (etat.rechargerApres) {
      etat.rechargerApres = false;
      await charger();
    }
  }

  plus.addEventListener('click', () => charger(true));
  return { charger, etat };
}
