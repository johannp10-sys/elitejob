// Recette 03, 06, 07 : comportements (erreurs de saisie, effet de la révélation, clavier de la console).
import { writeFileSync } from 'node:fs';
import { navigateur, session, page, comptes, BASE } from './outils.mjs';

const c = await comptes();
const nav = await navigateur();
const sortie = {};

// 03 a. Commentaire : échec 503 simulé, texte gardé, erreur sous le champ, focus, réessai, brouillon vidé après succès.
{
  const p = await page(nav, [390, 844], 'recruteur', await session('recruteur', c.recruteurs.or_3_sur_150.email));
  await p.goto(`${BASE}/espace-recruteur.html`, { waitUntil: 'networkidle' });
  await p.locator('#liste-offres button', { hasText: 'Voir les candidats' }).first().click();
  await p.waitForSelector('.profil-anonyme');
  const premier = p.locator('.profil-anonyme').first();
  await premier.locator('summary', { hasText: 'Laisser un commentaire' }).click();
  const effet = await premier.innerText();
  let echouer = true;
  await p.route('**/api/recruteur/reaction', (route) => (echouer ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ erreur: 'Service momentanément indisponible.' }) }) : route.continue()));
  await premier.locator('textarea').fill('Profil intéressant pour notre chantier de Koudougou.');
  await premier.locator('button', { hasText: 'Envoyer le commentaire' }).click();
  await p.waitForTimeout(500);
  const apresEchec = await premier.evaluate((li) => ({
    texte: li.querySelector('textarea').value, erreurVisible: !li.querySelector('.erreur-champ').hidden,
    erreur: li.querySelector('.erreur-champ').textContent, bouton: [...li.querySelectorAll('button')].map((b) => b.textContent).find((t) => /Réessayer|Envoyer le commentaire/.test(t)),
    focus: document.activeElement === li.querySelector('textarea'), decrit: li.querySelector('textarea').getAttribute('aria-describedby'),
  }));
  echouer = false;
  await premier.locator('button', { hasText: 'Réessayer' }).click();
  await p.waitForTimeout(800);
  const apresSucces = await premier.evaluate((li) => ({ texte: li.querySelector('textarea').value, message: document.getElementById(li.querySelector('textarea').id + '-erreur')?.textContent }));
  sortie['03-commentaire'] = { effetRevelationVisible: /révélation|Payante|Incluse/.test(effet), extraitCarte: effet.slice(0, 300), apresEchec, apresSucces };
  await p.screenshot({ path: 'captures/i-03-commentaire-390.png' });
  await p.context().close();
}

// 03 b. Inscriptions : seulement le pays et les CGU, puis valider.
for (const [nom, url] of [['candidat', 'inscription-candidat.html'], ['recruteur', 'inscription-recruteur.html']]) {
  const p = await page(nav, [390, 844]);
  await p.goto(`${BASE}/${url}`, { waitUntil: 'networkidle' });
  const pays = p.locator('select#pays, select[id*="pays"]').first();
  await pays.selectOption('BF');
  await p.waitForTimeout(600);
  await p.locator('#accepte').check();
  await p.locator('button[type="submit"]').click();
  await p.waitForTimeout(500);
  sortie[`03-inscription-${nom}`] = await p.evaluate(() => {
    const invalides = [...document.querySelectorAll('[aria-invalid="true"]')];
    const premier = invalides[0];
    return {
      champsSignales: invalides.length,
      focusSurPremier: !!premier && document.activeElement === premier,
      focus: document.activeElement?.id,
      messagesLies: invalides.filter((x) => { const id = x.getAttribute('aria-describedby'); return id && id.split(' ').some((i) => document.getElementById(i)?.textContent.trim()); }).length,
      paysGarde: document.querySelector('select#pays, select[id*="pays"]')?.value,
      casesGardee: document.querySelector('#accepte')?.checked,
    };
  });
  await p.screenshot({ path: `captures/i-03-inscription-${nom}-390.png` });
  await p.context().close();
}

// 07. Console : onglets au clavier (flèches, Début, Fin), un seul arrêt de tabulation, focus visible.
{
  const p = await page(nav, [1440, 900], 'console', await session('console', c.console.email));
  await p.goto(`${BASE}/console.html`, { waitUntil: 'networkidle' });
  const onglets = p.locator('[role="tab"]');
  const n = await onglets.count();
  await onglets.first().focus();
  const suite = [];
  for (const touche of ['ArrowRight', 'ArrowRight', 'End', 'Home', 'ArrowLeft']) {
    await p.keyboard.press(touche);
    await p.waitForTimeout(250);
    suite.push(await p.evaluate(() => ({ focus: document.activeElement?.id, selectionne: document.querySelector('[role="tab"][aria-selected="true"]')?.id })));
  }
  const tabindex = await p.evaluate(() => [...document.querySelectorAll('[role="tab"]')].map((b) => b.getAttribute('tabindex')));
  const contour = await p.evaluate(() => { const cs = getComputedStyle(document.activeElement); return `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor} / ${cs.boxShadow}`; });
  sortie['07-console-clavier'] = { onglets: n, suite, tabindex, contourFocus: contour };

  // 06. Console, prix : filtre et tranches numérotées ; texte de la note après modification.
  await p.locator('[role="tab"]', { hasText: 'Prix' }).click();
  await p.waitForTimeout(800);
  const prix = await p.evaluate(() => {
    const zone = document.querySelector('#contenu');
    return { filtre: !!zone.querySelector('input[type="search"], input[placeholder*="iltr"], input[id*="filtre"]'), lignes: zone.querySelectorAll('tr').length, tranches: [...zone.querySelectorAll('tr')].map((t) => t.innerText).filter((t) => /CV/.test(t)).slice(0, 12) };
  });
  sortie['06-console-prix'] = prix;
  await p.screenshot({ path: 'captures/i-06-console-prix-1440.png', fullPage: true });
  await p.context().close();
}

// 07. Console sur écran étroit : chaque onglet, débordement de la page (les tableaux défilent seuls).
{
  const p = await page(nav, [320, 720], 'console', await session('console', c.console.email));
  await p.goto(`${BASE}/console.html`, { waitUntil: 'networkidle' });
  const res = [];
  const n = await p.locator('[role="tab"]').count();
  for (let i = 0; i < n; i++) {
    const o = p.locator('[role="tab"]').nth(i);
    const titre = await o.innerText();
    await o.click();
    await p.waitForTimeout(700);
    res.push({ onglet: titre, debordement: await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      tableauxDefilants: await p.evaluate(() => [...document.querySelectorAll('#contenu table')].map((t) => { const pa = t.parentElement; return getComputedStyle(pa).overflowX; })) });
    await p.screenshot({ path: `captures/i-07-console-320-${i}.png`, fullPage: true });
  }
  sortie['07-console-320'] = res;
  await p.context().close();
}

writeFileSync('interactions.json', JSON.stringify(sortie, null, 1));
await nav.close();
console.log(JSON.stringify(sortie, null, 1));
