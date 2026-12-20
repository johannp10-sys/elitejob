import { writeFileSync } from 'node:fs';
import { navigateur, session, page, comptes, BASE } from './outils.mjs';
const c = await comptes(); const nav = await navigateur(); const out = {};
const pages = [['recruteur', c.recruteurs.or_3_sur_150.email, 'espace-recruteur.html'], ['candidat', c.candidats.visible.email, 'espace-candidat.html'],
  ['console', c.console.email, 'console.html'], [null, null, 'index.html'], [null, null, 'app/index.html'], [null, null, 'inscription-candidat.html'], [null, null, 'connexion.html']];
for (const l of [390, 1440]) for (const [esp, email, url] of pages) {
  const p = await page(nav, [l, 900], esp, esp ? await session(esp, email) : null);
  await p.goto(`${BASE}/${url}`, { waitUntil: 'networkidle' });
  out[`${url}-${l}`] = await p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const nom = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} « ${(e.textContent || e.getAttribute('aria-label') || e.placeholder || '').trim().slice(0, 30)} »`;
    const sansEtiquette = [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(vis).filter((e) =>
      !(e.labels?.length) && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.title).map(nom);
    const imagesSansAlt = [...document.querySelectorAll('img')].filter((i) => !i.hasAttribute('alt')).map((i) => i.src.split('/').pop());
    const petitesCibles = [...document.querySelectorAll('a, button, input[type=checkbox], input[type=radio], summary, [role=tab]')].filter(vis).filter((e) => {
      const r = e.getBoundingClientRect(); if (e.closest('p, li') && e.tagName === 'A' && getComputedStyle(e).display === 'inline') return false; return r.width < 24 || r.height < 24; }).map((e) => { const r = e.getBoundingClientRect(); return `${nom(e)} ${Math.round(r.width)}×${Math.round(r.height)}`; });
    const boutonsSansNom = [...document.querySelectorAll('button, a')].filter(vis).filter((e) => !(e.textContent.trim() || e.getAttribute('aria-label') || e.title)).map(nom);
    const titres = [...document.querySelectorAll('h1,h2,h3,h4')].filter(vis).map((h) => +h.tagName[1]);
    const sauts = titres.filter((n, i) => i && n > titres[i - 1] + 1).length;
    return { lang: document.documentElement.lang, h1: document.querySelectorAll('h1').length, sautsDeNiveau: sauts, sansEtiquette, imagesSansAlt, boutonsSansNom, petitesCibles: petitesCibles.slice(0, 10), landmarks: ['main', 'nav', 'header', 'footer'].filter((t) => document.querySelector(t)) };
  });
  await p.context().close();
}
writeFileSync('a11y.json', JSON.stringify(out, null, 1)); await nav.close();
for (const [k, v] of Object.entries(out)) console.log(k, JSON.stringify(v));
