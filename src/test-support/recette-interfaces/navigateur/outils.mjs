import { chromium } from 'playwright-core';
export const BASE = 'http://localhost:8123';
export const TAILLES = [[320, 720], [390, 844], [768, 1024], [1440, 900]];
export async function navigateur() {
  return chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--font-render-hinting=none'] });
}
export async function session(espace, email) {
  const r = await fetch(`${BASE}/recette/session?espace=${espace}&email=${encodeURIComponent(email)}`);
  const s = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(s));
  return s;
}
export async function page(nav, [l, h], espace, s) {
  const ctx = await nav.newContext({ viewport: { width: l, height: h }, deviceScaleFactor: 1, isMobile: l < 800, hasTouch: l < 800, locale: 'fr-FR', reducedMotion: 'reduce' });
  if (s) await ctx.addInitScript(([e, v]) => sessionStorage.setItem(`elitejob-session-${e}`, v), [espace, JSON.stringify(s)]);
  const p = await ctx.newPage();
  const erreurs = [];
  p.on('pageerror', (e) => erreurs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); });
  p.erreurs = erreurs;
  return p;
}
export async function comptes() { return (await fetch(`${BASE}/recette/comptes`)).json(); }
