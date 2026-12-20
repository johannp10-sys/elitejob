// Recette 04 (reprise du service après connexion), 06 (fiches multi-CV sur téléphone, bulle d'aide), 07 (dépôt mobile).
import { writeFileSync } from 'node:fs';
import { navigateur, session, page, comptes, BASE } from './outils.mjs';

const c = await comptes();
const nav = await navigateur();
const sortie = {};

// 04 : depuis l'application, ouvrir un service, se connecter, retrouver le service choisi.
for (const [service, espace, email, ancre] of [
  ['Diagnostic de CV', 'candidat', c.candidats.en_attente.email, '#gratuits'],
  ['Analyse de plusieurs CV', 'recruteur', c.recruteurs.platinium.email, '#analyse'],
]) {
  const p = await page(nav, [390, 844]);
  await p.goto(`${BASE}/app/index.html`, { waitUntil: 'networkidle' });
  let lien = p.locator(`a[href*="espace=${espace}"]`, { hasText: service }).filter({ visible: true }).first();
  if (!(await lien.count())) {
    await p.locator('.onglets-bas a', { hasText: 'Services' }).click();
    await p.waitForTimeout(400);
    lien = p.locator(`a[href*="espace=${espace}"]`, { hasText: service }).filter({ visible: true }).first();
  }
  await lien.scrollIntoViewIfNeeded();
  await lien.click();
  await p.waitForLoadState('networkidle');
  const choixVisible = await p.evaluate(() => [...document.querySelectorAll('[data-espace]')].map((b) => `${b.textContent}:${b.getAttribute('aria-pressed')}`).join(' | '));
  await p.fill('#email', email);
  await p.locator('button[type="submit"]', { hasText: 'Recevoir mon code' }).click();
  await p.waitForTimeout(800);
  const code = (await (await fetch(`${BASE}/recette/code?email=${encodeURIComponent(email)}`)).json()).code;
  await p.fill('#code', code);
  await p.locator('button[type="submit"]', { hasText: 'Me connecter' }).click();
  await p.waitForURL(/espace-/, { timeout: 10000 }).catch(() => {});
  await p.waitForLoadState('networkidle');
  await p.waitForTimeout(800);
  const m = await p.evaluate((a) => {
    const cible = document.querySelector(a);
    const titre = cible?.matches('h2,h3') ? cible : cible?.querySelector('h2,h3') ?? cible;
    const r = titre?.getBoundingClientRect();
    return { url: location.pathname + location.hash, basEntete: Math.round(document.querySelector('header').getBoundingClientRect().bottom), hautTitre: r ? Math.round(r.top) : null, titre: titre?.textContent.trim().slice(0, 60) };
  }, ancre);
  sortie[`04-${espace}`] = { service, choixConnexion: choixVisible, ...m, ok: m.url.endsWith(ancre) && m.hautTitre >= m.basEntete && m.hautTitre < 844 };
  await p.screenshot({ path: `captures/i-04-${espace}-390.png` });
  await p.context().close();
}

// 06 : fiches de résultats multi-CV sur 320 et 390 (données fictives injectées dans la réponse).
const resultats = {
  analyse: { id: 'a1', mode: 'classement', nbCv: 3, resultats: [
    { nom: 'CV_Kabore_Issouf_conducteur_de_travaux_2026_version_finale.pdf', statut: 'ok', score: 86, details: { resume: '12 ans de chantiers routiers, encadrement de 60 personnes.', pointsForts: ['Expérience longue en BTP', 'Encadrement d’équipes nombreuses'], pointsFaibles: ['Pas de certification sécurité récente'] } },
    { nom: 'Sawadogo_A.docx', statut: 'ok', score: 55, details: { pointsForts: ['Autocad'], pointsFaibles: ['Peu d’expérience de chantier', 'Anglais non mentionné'] } },
    { nom: 'scan_cv.pdf', statut: 'illisible', score: null, details: {} },
  ] },
};
for (const l of [320, 390]) {
  const p = await page(nav, [l, 844], 'recruteur', await session('recruteur', c.recruteurs.or_3_sur_150.email));
  await p.route('**/api/recruteur/espace', async (route) => {
    const r = await route.fetch(); const j = await r.json();
    j.analyseMultiCv = { ...(j.analyseMultiCv ?? {}) }; j.analyseMultiCv.analyses = [{ id: 'a1', statut: 'terminee', mode: 'classement', nbCv: 3, analyses: 3, montant: 3600, le: new Date().toISOString(), titre: 'Conducteur de travaux' }];
    await route.fulfill({ response: r, json: j });
  });
  await p.route('**/api/recruteur/analyse-resultats', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resultats) }));
  await p.goto(`${BASE}/espace-recruteur.html`, { waitUntil: 'networkidle' });
  await p.locator('#liste-analyses button', { hasText: 'Voir les résultats' }).first().click();
  await p.waitForSelector('.fiche-cv');
  const fiches = p.locator('.fiches-cv');
  await fiches.scrollIntoViewIfNeeded();
  const m = await p.evaluate(() => {
    const ol = document.querySelector('.fiches-cv');
    const sortent = [...ol.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className || e.tagName);
    const premiere = ol.querySelector('.fiche-cv');
    const tete = premiere.querySelector('.tete-fiche').getBoundingClientRect();
    return { debordementPage: document.documentElement.scrollWidth - innerWidth, elementsHorsFenetre: sortent.slice(0, 5),
      rangNomNoteSurLaFiche: ['.rang', '.nom-cv', '.score'].every((s) => premiere.querySelector(s)), pointsFortsEtFaibles: premiere.querySelectorAll('.points-cv h4').length,
      nomCvCoupe: premiere.querySelector('.nom-cv').scrollWidth > premiere.querySelector('.nom-cv').clientWidth + 1, hauteurTete: Math.round(tete.height) };
  });
  await (await fiches.elementHandle()).screenshot({ path: `captures/i-06-fiches-${l}.png` });
  // Bulle d'aide : en bas de page, ne recouvre aucun bouton ni lien.
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p.waitForTimeout(300);
  m.bulleRecouvre = await p.evaluate(() => {
    const bulle = [...document.querySelectorAll('button, a')].find((b) => /Une question|^\?$/.test(b.textContent.trim()) && getComputedStyle(b).position === 'fixed') ?? document.querySelector('.chat-bouton, [class*="chat"] button');
    if (!bulle) return 'bulle introuvable';
    const rb = bulle.getBoundingClientRect();
    return [...document.querySelectorAll('a, button, input, textarea, select')].filter((e) => e !== bulle && !bulle.contains(e) && e.offsetParent).filter((e) => {
      const r = e.getBoundingClientRect(); return r.left < rb.right && r.right > rb.left && r.top < rb.bottom && r.bottom > rb.top;
    }).map((e) => e.textContent.trim().slice(0, 30) || e.tagName);
  });
  sortie[`06-fiches-${l}`] = m;
  await p.screenshot({ path: `captures/i-06-bas-de-page-${l}.png` });
  await p.context().close();
}

// 07 : dépôt mobile, intitulé et statut séparés du bouton photo, pour chaque pièce.
for (const l of [320, 390]) {
  const s = await session('candidat', c.candidats.premier_depot.email);
  const p = await page(nav, [l, 844], 'candidat', s);
  await p.goto(`${BASE}/espace-candidat.html`, { waitUntil: 'networkidle' });
  const lien = await p.getAttribute('#lien-pieces', 'href');
  const u = new URL(lien, `${BASE}/espace-candidat.html`); await p.goto(`${BASE}${u.pathname}${u.hash}`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  const m = await p.evaluate(() => {
    const lignes = [...document.querySelectorAll('.piece, .ligne-piece, li')].filter((x) => x.querySelector('button, input[type=file], label'));
    return { debordementPage: document.documentElement.scrollWidth - innerWidth, lignes: lignes.slice(0, 8).map((x) => {
      const b = x.querySelector('button, label.action, .action'); const t = x.querySelector('h3, strong, .nom, .intitule, .titre'); const st = x.querySelector('.badge, .statut');
      const rb = b?.getBoundingClientRect(), rt = t?.getBoundingClientRect(), rs = st?.getBoundingClientRect();
      return { texte: x.innerText.replace(/\n+/g, ' / ').slice(0, 70), boutonSousIntitule: rb && rt ? rb.top >= rt.bottom - 1 : null, statutChevaucheBouton: rb && rs ? !(rs.right <= rb.left || rs.left >= rb.right || rs.bottom <= rb.top || rs.top >= rb.bottom) : null };
    }), erreur: document.querySelector('.message.erreur')?.textContent ?? null };
  });
  sortie[`07-depot-${l}`] = m;
  await p.screenshot({ path: `captures/i-07-depot-${l}.png`, fullPage: true });
  await p.context().close();
}

writeFileSync('interactions2.json', JSON.stringify(sortie, null, 1));
await nav.close();
console.log(JSON.stringify(sortie, null, 1));
