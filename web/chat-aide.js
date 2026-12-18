// Assistant d'aide en ligne (#13 candidats, #14 recruteurs, DT-029) : bulle de discussion en bas
// à droite. Réponses tirées des seules fiches d'aide validées par le fondateur ; les visiteurs non
// connectés reçoivent les fiches sans IA. Rien de ce qui est écrit ici n'est gardé par la page.
import { appeler, element } from './espaces-outils.js';

const SUGGESTIONS = {
  visiteur: ['Comment fonctionne la certification ?', 'Combien coûte un palier ?', 'Comment créer un compte recruteur ?'],
  candidat: ['Quand serai-je visible des recruteurs ?', 'Quelles pièces envoyer ?', 'Comment marche la simulation d’entretien ?'],
  recruteur: ['Comment révéler un profil ?', 'Comment marche l’analyse multi-CV ?', 'Quels documents pour certifier mon entreprise ?'],
};

const ACCUEIL = {
  visiteur: 'Bonjour ! Je réponds à vos questions sur Elite Job : certification, tarifs, inscription.',
  candidat: 'Bonjour ! Posez-moi vos questions sur votre certification, les offres ou nos services.',
  recruteur: 'Bonjour ! Posez-moi vos questions sur les profils, les révélations, l’analyse de CV ou votre abonnement.',
};

/** Discussion d'aide : fil, saisie et suggestions ; `integre` = dans la page (application), sans bulle. */
function construireChat(espace, integre) {
  const qui = espace ?? 'visiteur';
  const fil = element('div', { classe: 'chat-fil', role: 'log', 'aria-live': 'polite' });
  const champ = element('input', { type: 'text', maxlength: '500', placeholder: 'Votre question…', 'aria-label': 'Votre question' });
  const envoyer = element('button', { type: 'submit' }, 'Envoyer');
  const fermer = integre ? null : element('button', { type: 'button', 'aria-label': 'Fermer l’aide' }, '×');
  const panneau = element(
    'div',
    integre ? { classe: 'chat-panneau integre', role: 'region', 'aria-label': 'Aide en ligne' } : { classe: 'chat-panneau', role: 'dialog', 'aria-label': 'Aide en ligne', hidden: true },
    element('div', { classe: 'chat-entete' }, element('div', {}, element('div', { classe: 'nom' }, 'Assistant Elite Job'), element('div', { classe: 'statut' }, 'Réponses tirées de notre aide officielle')), fermer),
    fil,
    element('form', { classe: 'chat-saisie' }, champ, envoyer),
  );

  const bulle = (texte, classe) => {
    const b = element('div', { classe: `chat-bulle ${classe}` }, texte);
    fil.append(b);
    fil.scrollTop = fil.scrollHeight;
    return b;
  };

  async function poser(question) {
    const q = question.trim();
    if (!q) return;
    fil.querySelector('.chat-suggestions')?.remove();
    bulle(q, 'moi');
    champ.value = '';
    envoyer.disabled = true;
    const attente = bulle('Je cherche…', 'robot attente');
    const r = espace ? await appeler(`${espace}/aide`, { question: q }, espace) : await appeler('connexion/aide', { question: q });
    attente.remove();
    envoyer.disabled = false;
    if (!r.ok) bulle(r.corps.erreur ?? 'L’aide est momentanément indisponible.', 'robot');
    else bulle(r.corps.reponse ?? 'Je n’ai pas de réponse sûre à cette question.', 'robot');
    champ.focus();
  }

  bulle(ACCUEIL[qui], 'robot');
  fil.append(element('div', { classe: 'chat-suggestions' }, ...SUGGESTIONS[qui].map((s) => element('button', { type: 'button', onclick: () => poser(s) }, s))));

  panneau.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    poser(champ.value);
  });
  return { panneau, champ, fermer };
}

/** Aide dans la page (onglet Aide de l'application) : `espace` 'candidat', 'recruteur' ou null. */
export function chatIntegre(conteneur, espace = null) {
  conteneur.replaceChildren(construireChat(espace, true).panneau);
}

/** Installe la bulle d'aide. `espace` : 'candidat', 'recruteur' ou null (visiteur). */
export function installerChat(espace = null) {
  const { panneau, champ, fermer } = construireChat(espace, false);
  const bouton = element('button', { type: 'button', classe: 'chat-bouton', 'aria-expanded': 'false', 'aria-haspopup': 'dialog' }, 'Une question ?');
  document.body.append(bouton, panneau);
  bouton.addEventListener('click', () => {
    panneau.hidden = false;
    bouton.setAttribute('aria-expanded', 'true');
    champ.focus();
  });
  const refermer = () => {
    panneau.hidden = true;
    bouton.setAttribute('aria-expanded', 'false');
    bouton.focus();
  };
  fermer.addEventListener('click', refermer);
  panneau.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') refermer();
  });
}
