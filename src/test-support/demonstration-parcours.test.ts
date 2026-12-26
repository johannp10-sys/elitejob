import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat, insererProfil, dependancesMatchingPglite } from './base-de-test';
import { clientRpcPglite } from './client-pglite';
import { remplacerClientSupabasePourTests } from '../agents/transversal/agent-21-supabase/client';
import { traiterRequeteEspaces, creerCertificationEntreprise, type DependancesEspaces } from '../api/espaces';
import { recommanderCandidats } from '../agents/matching/agent-12-recommandation-candidats';
import { matcherOffre, scoreurCompatibiliteSimule } from '../agents/matching/agent-10-matching';
import { creerRouteurDeTest } from '../agents/transversal/agent-22-deepseek/routeur-de-test';
import { envoyerCodeTelephoneResponsable, verifierEtEnregistrerPieceResponsable } from '../agents/verification/agent-6-certif-recruteur';
import type { StockagePieces } from '../agents/transversal/agent-21-supabase';
import { jpegDeTaille } from './fichiers-de-test';

// Démonstration de bout en bout demandée par l'audit du 19/12/2026 (plan de correction,
// « Première démonstration attendue ») : deux comptes neufs ; l'entreprise fait vérifier ses pièces,
// (certification payée d'abord), publie une offre, retrouve le profil anonyme d'un candidat éligible, le révèle, se reconnecte et
// retrouve ses coordonnées sans deuxième débit.
//
// Réel : les routes de l'API (/api/connexion, /api/recruteur), l'Agent #21 et toute la base
// (36 migrations rejouées), les contrôles de l'Agent #6, le pré-filtre SQL du Matching, la facture,
// la confirmation de paiement et le recalcul du palier par la base.
// Simulé (interventions à remplacer en recette, voir COMPTE_RENDU_CORRECTIONS.md) : l'email du code
// (intercepté), le stockage des photos (IFU, pièce du responsable), la lecture IA des pièces, le site officiel de l'IFU,
// la notification de l'agrégateur (rejouée par la vraie fonction de confirmation), le score IA du
// Matching (scoreur simulé) et le dépôt des pièces du candidat (niveaux validés écrits en base).

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
let deps: DependancesEspaces;
const codes: { email: string; code: string }[] = [];
let prochainCode = 100000;
const messagesWhatsApp: { numero: string; texte: string }[] = [];
const photos = new Map<string, Uint8Array>();
// Stockage des pièces en mémoire (aucun accès réseau).
const stockage: StockagePieces = {
  async deposer(chemin, octets) { photos.set(chemin, octets); },
  async lienTemporaire(chemin) { return `https://stockage.elitejob.test/${chemin}`; },
  async telecharger(chemin) { const f = photos.get(chemin); if (!f) throw new Error('introuvable'); return f; },
  async lienDepot(chemin) { return `https://stockage.elitejob.test/depot/${chemin}`; },
};

const IFU = { lisible: true, numero: '00012345X', denomination: 'Bits Genius', statut: null, suspicionFalsification: false, motif: null };
const EMAIL = 'awa.ouedraogo@bitsgenius.bf';

async function un<T = Json>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

async function appel(chemin: string, corps: Json, session?: string): Promise<{ statut: number; corps: Json }> {
  const requete = new Request(`https://api.elitejob.test${chemin}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-elitejob-ip': '10.0.0.1',
      ...(session ? { authorization: `Bearer ${session}` } : {}),
    },
    body: JSON.stringify(corps),
  });
  const reponse = await traiterRequeteEspaces(requete, deps);
  return { statut: reponse.status, corps: (await reponse.json()) as Json };
}

async function seConnecter(): Promise<string> {
  const avant = codes.length;
  assert.equal((await appel('/api/connexion/code', { espace: 'recruteur', email: EMAIL })).statut, 200);
  assert.equal(codes.length, avant + 1, 'un code envoyé par email');
  const r = await appel('/api/connexion/verifier', { espace: 'recruteur', email: EMAIL, code: codes[codes.length - 1].code });
  assert.equal(r.statut, 200, JSON.stringify(r.corps));
  return r.corps.session as string;
}

/** Notification de l'agrégateur rejouée : la vraie fonction de confirmation active les services. */
async function confirmerPaiement(commandeId: string): Promise<void> {
  const c = (await db.query<{ reference_paiement: string; montant_total: string }>(
    'select reference_paiement, montant_total from commandes where id = $1', [commandeId])).rows[0];
  assert.equal(
    await un(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, 'XOF', 'wave') as v`, [c.reference_paiement, Number(c.montant_total)]),
    'reussi');
}

const secretAvant = process.env.ELITEJOB_SECRET_JETONS;

before(async () => {
  process.env.ELITEJOB_SECRET_JETONS = 's'.repeat(40);
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
  const admin = await un<string>(`select fn_creer_super_admin('fondateur@elitejob.test', 'Fondateur') as v`);
  // CGU de recette, clairement fictives (E1) : texte publié avec son empreinte.
  const texte = 'CGU FICTIVES DE RECETTE — ne valent pas conditions générales.';
  for (const publicCgu of ['recruteur', 'candidat']) {
    await db.query(`select fn_admin_publier_cgu_avec_texte($1, $2, null, '0.0-recette', $3, true, now() - interval '1 minute')`,
      [admin, publicCgu, texte]);
  }
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Agrégateur de recette', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agg', 'BF')`);

  deps = {
    genererCode: () => String(prochainCode++),
    envoyerCode: async (n) => { codes.push({ email: n.email, code: n.code }); },
    stockage,
    services: {
      // Responsable (DT-059) : code WhatsApp capturé ici, pièce lue par un lecteur fictif.
      envoyerCodeResponsable: (r) => envoyerCodeTelephoneResponsable(r, {
        envoyeur: { envoyer: async (numero, texte) => { messagesWhatsApp.push({ numero, texte }); } },
        genererCode: () => '24680',
      }),
      verifierPieceResponsable: (p) => verifierEtEnregistrerPieceResponsable(p.recruteurId, p.dossier, p.declare, {
        lire: async () => ({ lisible: true, confiance: 0.97, nom: 'OUEDRAOGO', prenoms: 'Awa', lieuNaissance: 'Ouagadougou', sexe: 'F', suspicionFalsification: false }),
      }),
      preparerDepotResponsable: async (r, type) => ({ chemin: `${r}/${type}/${randomUUID()}.jpeg`, urlDepot: 'https://stockage.elitejob.test/depot', typeMime: 'image/jpeg' }) as never,
      preparerDepotEntreprise: async (entrepriseId, type) => ({
        chemin: `${entrepriseId}/${type}/${randomUUID()}.jpeg`,
        urlDepot: 'https://stockage.elitejob.test/depot',
        typeMime: 'image/jpeg',
      }) as never,
      certifierEntreprise: creerCertificationEntreprise({
        lirePiece: async () => undefined,
        documentPourLecture: async ({ chemin }) => ({ url: `https://stockage.elitejob.test/${chemin}` }),
        certification: { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: { verifier: async () => ({ statut: 'actif' }) } },
      }),
    },
    recommander: (offreId) => recommanderCandidats(offreId, {
      matcher: (id, options) => matcherOffre(id, options, dependancesMatchingPglite(db, scoreurCompatibiliteSimule)),
    }),
  };
});

after(async () => {
  remplacerClientSupabasePourTests(null);
  if (secretAvant === undefined) delete process.env.ELITEJOB_SECRET_JETONS;
  else process.env.ELITEJOB_SECRET_JETONS = secretAvant;
  await db.close();
});

test('démonstration : inscription, certification, offre, profil anonyme, révélation, reconnexion sans second débit', async () => {
  // 1. Candidat éligible : niveaux 1 à 3 validés (pièces écrites en base), palier Or payé par une
  //    vraie commande confirmée ; la base recalcule le palier validé et la visibilité (V1).
  const candidat = await insererCandidat(db, 424242);
  await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = 'BF' where id = $1`, [candidat]);
  await insererProfil(db, candidat, {
    secteurs: ['BTP et génie civil'], typesContrat: ['CDI'], localisations: ['ouagadougou'], paysCibles: ['BF'],
    competences: ['conduite de travaux', 'gros oeuvre'], scoreProfil: 82,
  });
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide'), ($1, 2, 'valide'), ($1, 3, 'valide')`, [candidat]);
  await confirmerPaiement(await un(`select fn_creer_commande($1, null, '[{"produit":"or"}]'::jsonb, 'wave') as v`, [candidat]));
  const c = (await db.query<{ palier_valide_actuel: string; visible_recruteur: boolean }>(
    'select palier_valide_actuel, visible_recruteur from candidats where id = $1', [candidat])).rows[0];
  assert.deepEqual(c, { palier_valide_actuel: 'or', visible_recruteur: true }, 'candidat Or validé et visible');

  // 2. Inscription du recruteur avec les CGU du pays, puis connexion par code email.
  const cgu = await appel('/api/recruteur/cgu', { pays: 'BF' });
  assert.equal(cgu.statut, 200, JSON.stringify(cgu.corps));
  const inscription = await appel('/api/recruteur/inscription', {
    entreprise: { nom: 'Société Bits Genius', pays: 'BF' },
    recruteur: { email: EMAIL, nom: 'Ouédraogo', prenoms: 'Awa' },
    versionCguId: cgu.corps.versionCguId,
  });
  assert.equal(inscription.statut, 201, JSON.stringify(inscription.corps));
  const session = await seConnecter();

  // 3. Publication fermée tant que l'entreprise n'est pas certifiée.
  const offreAvant = await appel('/api/recruteur/offre', {
    titre: 'Conducteur de travaux', secteur: 'BTP et génie civil', typeContrat: 'CDI', pays: 'BF',
    localisation: 'Ouagadougou', description: 'Chantier de 18 mois, équipe de 40 personnes.',
  }, session);
  assert.notEqual(offreAvant.statut, 201, 'aucune offre avant la certification');

  // 4. Responsable du compte (DT-059) : email confirmé par le code de connexion ; numéro WhatsApp
  //    confirmé par un code ; pièce d'identité photographiée, relue et comparée au compte.
  const profil = await appel('/api/recruteur/profil', { telephone: '+22670000001' }, session);
  assert.equal(profil.statut, 200, JSON.stringify(profil.corps));
  assert.equal((await appel('/api/recruteur/responsable-telephone-code', {}, session)).statut, 200);
  assert.equal(messagesWhatsApp.at(-1)?.numero, '+22670000001');
  assert.equal((await appel('/api/recruteur/responsable-telephone-confirmer', { code: '24680' }, session)).statut, 200);
  const photosCni = await appel('/api/recruteur/responsable-identite-depot', { typePiece: 'cni', format: 'jpeg' }, session);
  assert.equal(photosCni.statut, 200, JSON.stringify(photosCni.corps));
  photos.set(photosCni.corps.recto.chemin, jpegDeTaille(1600, 1000, 1));
  photos.set(photosCni.corps.verso.chemin, jpegDeTaille(1600, 1000, 2));
  const piece = await appel('/api/recruteur/responsable-identite-soumettre', {
    typePiece: 'cni',
    recto: { chemin: photosCni.corps.recto.chemin, source: 'camera_guidee' },
    verso: { chemin: photosCni.corps.verso.chemin, source: 'camera_guidee' },
  }, session);
  assert.equal(piece.corps.etat, 'conforme', JSON.stringify(piece.corps));
  const verification = (await appel('/api/recruteur/espace', {}, session)).corps.verification;
  assert.deepEqual(verification, { emailVerifie: true, telephoneVerifie: true, identiteVerifiee: true, typeOrganisation: null });

  // 5. Certification payée avant la vérification (DT-053), au tarif du pays déclaré ; puis dépôt
  //    de l'attestation IFU (plus de RCCM, DT-059), lecture par l'Agent #6, décision enregistrée.
  const depot = await appel('/api/recruteur/certification-depot', { type: 'entreprise', format: 'jpeg' }, session);
  assert.equal(depot.statut, 200, JSON.stringify(depot.corps));
  const nonPayee = await appel('/api/recruteur/certification-soumettre', { type: 'entreprise', ifu: depot.corps.ifu.chemin }, session);
  assert.equal(nonPayee.statut, 402, 'vérification refusée tant que la certification n’est pas payée');
  const certification = await appel('/api/recruteur/commande', { produits: ['certif_entreprise'] }, session);
  assert.equal(certification.statut, 200, JSON.stringify(certification.corps));
  await confirmerPaiement(certification.corps.facture.commandeId);
  const soumis = await appel('/api/recruteur/certification-soumettre', { type: 'entreprise', ifu: depot.corps.ifu.chemin }, session);
  assert.equal(soumis.statut, 200, JSON.stringify(soumis.corps));
  assert.equal(soumis.corps.statut, 'certifiee', JSON.stringify(soumis.corps));
  let espace = (await appel('/api/recruteur/espace', {}, session)).corps;
  assert.equal(espace.entreprise.certifiee, true);
  assert.equal(espace.certification.statut, 'certifiee');

  // 6. Abonnement : facture calculée par la base, paiement confirmé par l'agrégateur (rejoué).
  const commande = await appel('/api/recruteur/commande', { produits: ['abonnement_bronze'] }, session);
  assert.equal(commande.statut, 200, JSON.stringify(commande.corps));
  await confirmerPaiement(commande.corps.facture.commandeId);

  // 7. Offre publiée, puis recherche : le profil remonte, anonyme.
  const offre = await appel('/api/recruteur/offre', {
    titre: 'Conducteur de travaux', secteur: 'BTP et génie civil', typeContrat: 'CDI', pays: 'BF',
    localisation: 'Ouagadougou', description: 'Chantier de 18 mois, équipe de 40 personnes.',
  }, session);
  assert.equal(offre.statut, 201, JSON.stringify(offre.corps));
  const recherche = await appel('/api/recruteur/candidats', { offreId: offre.corps.offreId }, session);
  assert.equal(recherche.statut, 200, JSON.stringify(recherche.corps));
  const trouve = (recherche.corps.candidats as Json[]).find((x) => x.reference === candidat);
  assert.ok(trouve, 'le candidat éligible remonte');
  const visible = JSON.stringify(recherche.corps);
  for (const secret of ['candidat424242@test.local', '+225424242', 'Candidat']) {
    assert.ok(!visible.includes(secret), `identité masquée avant révélation (${secret})`);
  }

  // 8. Révélation, décomptée du quota de l'abonnement.
  const revele = await appel('/api/recruteur/reveler', { candidatId: candidat }, session);
  assert.equal(revele.statut, 200, JSON.stringify(revele.corps));
  assert.equal(revele.corps.revele, true, JSON.stringify(revele.corps));
  const debits = () => un<string>(
    `select count(*) as v from revelations_profil r join entreprises e on e.id = r.entreprise_id
      where r.candidat_id = $1 and e.nom = 'Société Bits Genius'`, [candidat]).then(Number);
  assert.equal(await debits(), 1);

  // 9. Reconnexion (nouveau code, nouvelle session) : coordonnées retrouvées, aucun second débit.
  const session2 = await seConnecter();
  // Nouveau code email vérifié (la session signée peut être identique si elle expire à la même seconde).
  assert.notEqual(codes[codes.length - 1].code, codes[codes.length - 2].code);
  const historique = await appel('/api/recruteur/historique', { type: 'revelations' }, session2);
  assert.equal(historique.statut, 200, JSON.stringify(historique.corps));
  assert.equal(Number(historique.corps.total), 1);
  const ligne = JSON.stringify(historique.corps);
  assert.ok(ligne.includes('candidat424242@test.local'), 'email du candidat retrouvé après reconnexion');
  assert.ok(ligne.includes('+225424242'), 'téléphone du candidat retrouvé après reconnexion');
  const encore = await appel('/api/recruteur/reveler', { candidatId: candidat }, session2);
  assert.equal(encore.statut, 200, JSON.stringify(encore.corps));
  assert.equal(encore.corps.revele, true);
  assert.equal(await debits(), 1, 'profil déjà acquis : aucun second débit');
  espace = (await appel('/api/recruteur/espace', {}, session2)).corps;
  assert.equal(Number(espace.totaux.revelations), 1);
});
