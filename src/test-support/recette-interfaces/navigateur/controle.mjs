// Recette des interfaces 01 à 07 : mesures en navigateur (Chrome) aux quatre largeurs de l'audit.
import { writeFileSync } from 'node:fs';
import { navigateur, session, page, comptes, BASE, TAILLES } from './outils.mjs';

const c = await comptes();
const nav = await navigateur();
const resultats = [];
const sessions = {};
async function sess(espace, email) { return (sessions[espace + email] ??= await session(espace, email)); }

// Mesures communes : débordement de la page, textes coupés, contraste du texte, chevauchements.
async function mesurer(p) {
  return p.evaluate(() => {
    const lum = (r, g, b) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const rgba = (s) => { const m = s.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
    const fond = (el) => {
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; // dégradé ou image : non mesurable
        const c = rgba(cs.backgroundColor);
        if (c.a >= 0.95) return c;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    };
    const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.1; };
    const nom = (el) => (el.id ? `#${el.id}` : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : '')) + ` « ${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)} »`;
    const debordementPage = document.documentElement.scrollWidth - window.innerWidth;
    const coupes = [];
    const contrastes = [];
    const vus = new Set();
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el) || ['SCRIPT', 'STYLE', 'svg', 'path', 'OPTION'].includes(el.tagName)) continue;
      const cs = getComputedStyle(el);
      const texteDirect = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (texteDirect && (cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis' || cs.overflowX === 'hidden') && el.scrollWidth > el.clientWidth + 1) coupes.push(nom(el));
      if (texteDirect && !el.closest('[aria-hidden="true"]')) {
        const f = fond(el);
        if (!f) continue;
        const t = rgba(cs.color);
        const ct = { r: t.r * t.a + f.r * (1 - t.a), g: t.g * t.a + f.g * (1 - t.a), b: t.b * t.a + f.b * (1 - t.a) };
        const L1 = lum(ct.r, ct.g, ct.b), L2 = lum(f.r, f.g, f.b);
        const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        const taille = parseFloat(cs.fontSize), gras = Number(cs.fontWeight) >= 700;
        const seuil = taille >= 24 || (taille >= 18.66 && gras) ? 3 : 4.5;
        const cle = `${cs.color}|${f.r},${f.g},${f.b}`;
        if (ratio < seuil && !vus.has(cle + nom(el))) { vus.add(cle + nom(el)); contrastes.push(`${nom(el)} ${ratio.toFixed(2)}:1 (seuil ${seuil})`); }
      }
      // élément qui sort à droite de la fenêtre
    }
    const horsFenetre = [...document.querySelectorAll('body *')].filter((el) => {
      if (!visible(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.right <= window.innerWidth + 1) return false;
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return false; }
      return true;
    }).slice(0, 8).map(nom);
    const textesVides = [];
    const parcours = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = parcours.nextNode(); n; n = parcours.nextNode()) {
      if (/\b(null|undefined|NaN)\b|\[object Object\]/.test(n.textContent) && n.parentElement && visible(n.parentElement) && !['SCRIPT', 'STYLE'].includes(n.parentElement.tagName)) textesVides.push(nom(n.parentElement));
    }
    return { textesVides: textesVides.slice(0, 8), debordementPage, coupes: coupes.slice(0, 15), contrastes: contrastes.slice(0, 15), horsFenetre };
  });
}

// 04 : chaque ancre de navigation amène son titre entier sous l'en-tête et dans la fenêtre.
async function ancres(p) {
  const liens = await p.evaluate(() => [...document.querySelectorAll('header nav a[href^="#"]')].map((a) => a.getAttribute('href')).filter((h) => h.length > 1));
  const sortie = [];
  for (const h of liens) {
    await p.evaluate(() => window.scrollTo(0, 0));
    const lien = p.locator(`header nav a[href="${h}"]`).first();
    if (!(await lien.isVisible())) {
      const menu = p.locator('header button[aria-expanded], header .menu-bouton, header button').first();
      if (await menu.count() && await menu.isVisible()) await menu.click();
    }
    if (!(await lien.isVisible())) { sortie.push({ ancre: h, etat: 'lien invisible' }); continue; }
    await lien.click();
    await p.waitForTimeout(700);
    const m = await p.evaluate((sel) => {
      const cible = document.querySelector(sel);
      if (!cible) return null;
      const titre = cible.matches('h1,h2,h3') ? cible : cible.querySelector('h1,h2,h3') ?? cible;
      const entete = document.querySelector('header');
      const bas = entete.getBoundingClientRect().bottom;
      const r = titre.getBoundingClientRect();
      return { basEntete: Math.round(bas), hautTitre: Math.round(r.top), basTitre: Math.round(r.bottom), fenetre: innerHeight };
    }, h);
    sortie.push({ ancre: h, ...m, ok: !!m && m.hautTitre >= m.basEntete && m.basTitre <= m.fenetre });
  }
  return sortie;
}

async function capturer(nomCas, [l, h], espace, s, url, extra) {
  const p = await page(nav, [l, h], espace, s);
  const manquants = [];
  p.on('response', (r) => { if (r.status() === 404) manquants.push(r.url().replace(BASE, '')); });
  await p.goto(`${BASE}/${url}`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(400);
  const r = { cas: nomCas, largeur: l, url, ...(await mesurer(p)) };
  if (extra) Object.assign(r, await extra(p));
  await p.screenshot({ path: `captures/${nomCas}-${l}.png`, fullPage: true });
  r.erreursJs = p.erreurs.filter((e) => !e.startsWith('Failed to load resource'));
  r.ressources404 = manquants;
  resultats.push(r);
  await p.context().close();
}

const cas = [];
for (const [cle, v] of Object.entries(c.recruteurs)) cas.push([`recruteur-${cle}`, 'recruteur', v.email, 'espace-recruteur.html']);
for (const [cle, v] of Object.entries(c.candidats)) cas.push([`candidat-${cle}`, 'candidat', v.email, 'espace-candidat.html']);

for (const taille of TAILLES) {
  for (const [nomCas, espace, email, url] of cas) {
    const avecAncres = nomCas === 'recruteur-or_3_sur_150' || nomCas === 'candidat-visible';
    await capturer(nomCas, taille, espace, await sess(espace, email), url, avecAncres ? async (p) => ({ ancres: await ancres(p) }) : null);
  }
  for (const pub of ['index.html', 'inscription-candidat.html', 'inscription-recruteur.html', 'connexion.html?espace=recruteur', 'app/index.html', 'depot-pieces.html']) {
    await capturer(`public-${pub.replace(/[^a-z]+/g, '-')}`, taille, null, null, pub);
  }
  await capturer('console', taille, 'console', await sess('console', c.console.email), 'console.html');
}

writeFileSync('resultats.json', JSON.stringify(resultats, null, 1));
await nav.close();
console.log(`${resultats.length} pages mesurées`);
