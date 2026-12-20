import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerBaseDeTest } from '../../../test-support/base-de-test';
import { plafondIAJourUsd } from '../../../shared/configuration';
import type { SanteTacheIA } from '../agent-21-supabase';
import { admettre, diagnostiquer, evaluerSante, hebergementAgent, prioriteAgent } from '.';

const t = (tache: string, appels: number, echecs: number, cout = 0): SanteTacheIA =>
  ({ tache, appels, echecs, dureeMoyenneMs: 500, coutEstimeUsd: cout });

test('#20 : priorités et hébergement', () => {
  assert.equal(prioriteAgent('#1'), 'haute');
  assert.equal(prioriteAgent('#26b'), 'moyenne');
  assert.equal(prioriteAgent('#26a'), 'basse');
  assert.equal(prioriteAgent('#25'), 'basse');
  assert.equal(prioriteAgent('#99'), 'moyenne');
  assert.equal(hebergementAgent('#24'), 'oci');
  assert.equal(hebergementAgent('#10'), 'lambda');
});

test('#20 : état normal, dégradé, surcharge et admission', () => {
  const normal = diagnostiquer([t('analyse-cv', 20, 2)], [t('analyse-cv', 20, 2, 0.4)], 5);
  assert.equal(normal.etat, 'normal');
  assert.ok(admettre('#26a', normal.etat));

  // Trop peu d'appels pour conclure : pas d'alerte.
  assert.equal(diagnostiquer([t('analyse-cv', 3, 3)], [], null).etat, 'normal');

  const degrade = diagnostiquer([t('analyse-cv', 10, 4), t('reponse-faq', 30, 0)], [], null);
  assert.equal(degrade.etat, 'degrade');
  assert.deepEqual(degrade.tachesEnAlerte, ['analyse-cv']);
  assert.ok(!admettre('#26a', degrade.etat));
  assert.ok(admettre('#26b', degrade.etat));
  assert.ok(admettre('#1', degrade.etat));

  const pannes = diagnostiquer([t('analyse-cv', 12, 8)], [], null);
  assert.equal(pannes.etat, 'surcharge');
  assert.ok(!admettre('#15', pannes.etat));
  assert.ok(admettre('#7', pannes.etat));

  const budget = diagnostiquer([], [t('analyse-cv', 100, 0, 3.2), t('reponse-faq', 100, 0, 1.8)], 5);
  assert.equal(budget.etat, 'surcharge');
  assert.equal(budget.coutJourUsd, 5);
  assert.match(budget.raisons[0], /Plafond/);
});

test('#20 : plafond lu dans le réglage du serveur', () => {
  assert.equal(plafondIAJourUsd({}), null);
  assert.equal(plafondIAJourUsd({ ELITEJOB_PLAFOND_IA_JOUR_USD: 'abc' }), null);
  assert.equal(plafondIAJourUsd({ ELITEJOB_PLAFOND_IA_JOUR_USD: '0' }), null);
  assert.equal(plafondIAJourUsd({ ELITEJOB_PLAFOND_IA_JOUR_USD: ' 12.5 ' }), 12.5);
});

test('#20 (base) : santé lue dans le journal des appels IA, heure et jour', async () => {
  const db = await creerBaseDeTest();
  try {
    await db.query(
      `insert into journal_appels_ia (tache, agent, modele, role, resultat, jetons_entree, jetons_sortie, duree_ms, appele_le)
       select 'analyse-cv-niveau1', '#1', 'deepseek-flash', 'principal',
              case when g <= 4 then 'erreur' else 'ok' end, 1000, 500, 800, now() - interval '10 minutes'
       from generate_series(1, 6) g`
    );
    await db.query(
      `insert into journal_appels_ia (tache, agent, modele, role, resultat, jetons_entree, jetons_sortie, duree_ms, appele_le)
       values ('analyse-cv-niveau1', '#1', 'deepseek-flash', 'principal', 'ok', 1000, 500, 800, now() - interval '3 hours')`
    );
    const lireSante = async (depuis: Date): Promise<SanteTacheIA[]> => {
      const r = await db.query<{ tache: string; appels: string; echecs: string; duree_moyenne_ms: string; cout_estime_usd: string }>(
        `select * from fn_sante_ia($1)`, [depuis.toISOString()]);
      return r.rows.map((x) => ({ tache: x.tache, appels: Number(x.appels), echecs: Number(x.echecs),
        dureeMoyenneMs: Number(x.duree_moyenne_ms), coutEstimeUsd: Number(x.cout_estime_usd) }));
    };
    const heure = await lireSante(new Date(Date.now() - 3600 * 1000));
    assert.equal(heure[0].appels, 6);
    assert.equal(heure[0].echecs, 4);
    assert.equal(heure[0].dureeMoyenneMs, 800);

    const etat = await evaluerSante({ lireSante, plafondJourUsd: null, maintenant: () => new Date() });
    assert.equal(etat.etat, 'degrade');
    assert.deepEqual(etat.tachesEnAlerte, ['analyse-cv-niveau1']);
    assert.equal(etat.appelsDerniereHeure, 6);
  } finally {
    await db.close();
  }
});

test('#20 : admission branchée dans le routeur, mise en cache, panne de supervision prudente (I1)', async () => {
  const { creerAdmissionAvecCache } = await import('.');
  const { executerTacheIA } = await import('../agent-22-deepseek/routeur');
  const { creerRouteurDeTest } = await import('../agent-22-deepseek/routeur-de-test');
  const { PROMPT_CONSEILS_ENTRETIEN } = await import('../agent-22-deepseek/prompts');

  let lectures = 0;
  let instant = new Date('2026-12-17T12:00:00Z');
  const admission = creerAdmissionAvecCache({
    maintenant: () => instant,
    plafondJourUsd: null,
    lireSante: async () => { lectures++; return [t('conseils-entretien', 10, 5)]; },
  });
  assert.equal(await admission('#26a'), false);
  assert.equal(await admission('#1'), true);
  assert.equal(lectures, 2); // heure + jour, une seule évaluation
  instant = new Date('2026-12-17T12:06:00Z');
  await admission('#1');
  assert.equal(lectures, 4);

  // Journal illisible (I1, DT-050) : dépense inconnue, donc prudence. Certification, paiement et
  // services payés continuent ; marketing, statistiques et conseils gratuits attendent ; la
  // lecture est retentée au bout d'une minute.
  let panneLecture = true;
  let lecturesAveugle = 0;
  instant = new Date('2026-12-17T13:00:00Z');
  const aveugle = creerAdmissionAvecCache({
    maintenant: () => instant,
    plafondJourUsd: null,
    lireSante: async () => { lecturesAveugle++; if (panneLecture) throw new Error('fonction absente'); return []; },
  });
  assert.equal(await aveugle('#26a'), false);
  assert.equal(await aveugle('#25'), false);
  assert.equal(await aveugle('#1'), true);
  assert.equal(await aveugle('#15'), true, 'un document payé se rédige');
  panneLecture = false;
  instant = new Date('2026-12-17T13:00:30Z');
  assert.equal(await aveugle('#25'), false, 'avant une minute, pas de nouvelle lecture');
  instant = new Date('2026-12-17T13:01:01Z');
  assert.equal(await aveugle('#25'), true, 'journal relu : plateforme normale');
  assert.equal(lecturesAveugle, 4);

  const routeur = creerRouteurDeTest([{ conseils: ['Préparer des exemples'] }]);
  const demande = {
    tache: 'conseils-entretien', agent: '#26a', candidatId: null,
    prompt: PROMPT_CONSEILS_ENTRETIEN, contenu: { texte: 'Poste : chef de chantier' },
  };
  const refuse = await executerTacheIA(demande, { ...routeur.deps, admission: async () => false });
  assert.equal(refuse.statut === 'en_attente' && refuse.raison, 'plateforme_chargee');
  const panne = await executerTacheIA(demande, { ...routeur.deps, admission: async () => { throw new Error('base injoignable'); } });
  assert.equal(panne.statut, 'ok');
  assert.equal(routeur.appels.length, 1);
});
