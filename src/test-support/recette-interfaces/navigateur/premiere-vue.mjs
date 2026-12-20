import { navigateur, session, page, comptes, BASE } from './outils.mjs';
const c = await comptes(); const nav = await navigateur();
const liste = [['candidat', c.candidats.attestation_a_corriger.email, 'espace-candidat.html', 'pv-candidat-corriger'],
  ['candidat', c.candidats.visible.email, 'espace-candidat.html', 'pv-candidat-visible'],
  ['recruteur', c.recruteurs.non_certifie.email, 'espace-recruteur.html', 'pv-recruteur-noncertifie'],
  ['recruteur', c.recruteurs.or_3_sur_150.email, 'espace-recruteur.html', 'pv-recruteur-or']];
for (const [esp, email, url, nom] of liste) {
  for (const t of [[390, 844], [1440, 900]]) {
    const p = await page(nav, t, esp, await session(esp, email));
    await p.goto(`${BASE}/${url}`, { waitUntil: 'networkidle' });
    await p.screenshot({ path: `captures/${nom}-${t[0]}.png` });
    await p.context().close();
  }
}
await nav.close();
