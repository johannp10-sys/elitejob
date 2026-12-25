# Corrections de l'audit du 25/12/2026 : plan d'exécution et plan de contrôle

> État : **exécuté le 25/12/2026** (go du fondateur). Migration non envoyée dans Supabase. Rapport : `EliteJob_Rapport_Execution_Corrections.pdf`.
> Source : `docs/audits/2026-12-25-ea29f173/` (rapport principal, points 1 à 4, et annexe Supabase).
> Branche de travail prévue : `claude/corrections-audit-2026-12-25`, partie de `claude/project-thread-sn3aa8`.

## 1. Règles du fondateur (25/12/2026)

1. Un même numéro IFU ne peut pas servir à plusieurs comptes.
2. Un second paiement de la même commande est refusé. Un candidat Or ne peut payer ni Bronze, ni Argent, ni Or.
3. Mali, Burkina Faso et Niger : on ne touche à rien.
4. Une entreprise non certifiée peut prendre un abonnement, mais ne révèle aucun candidat : elle ne voit que des profils anonymes, trouvés par la recherche à filtres et non par une offre (précisé après l'exécution ; recherche : lot T2b du Plan 2).

## 2. Faits constatés avant correction (rejoués en local)

1. Candidat Or, **nouvelle** commande Bronze, Argent ou Or : déjà refusée par la base. Diamant : acceptée.
2. Candidat Or, **ancienne** commande Bronze ou Or restée ouverte : encore payable. C'est à fermer.
3. Même commande, deux pages PayDunya : les deux se paient, la seconde sans trace.

## 3. Plan d'exécution

Une migration unique, `20261225010000_corrections_audit_20261225.sql`, soumise au fondateur avant tout envoi.
Pour chaque lot : test écrit d'abord et vu en échec, puis le code, puis le test vert, puis un commit.

### Lot 1. Paiement refusé quand le service est déjà payé
- Base : `fn_refus_paiement_commande(p_commande uuid) returns text` (null = payable). Refuse : commande déjà réglée ;
  palier inférieur ou égal au palier payé ; montant calculé sur un ancien palier (le client refait sa commande) ;
  certification d'entreprise déjà payée ; profil déjà révélé.
- Agent #17 `ouvrirPaiement` : contrôle ce refus, puis **reprend la page déjà ouverte** au lieu d'en créer une autre.
  Il relit d'abord son statut chez PayDunya : en attente = même page ; réglée = commande confirmée et paiement refusé ;
  annulée ou expirée = nouvelle page ; PayDunya injoignable = refus, réessayer plus tard.
- Base : `fn_reserver_ouverture_paiement(p_commande uuid) returns boolean`, pour que deux clics simultanés n'ouvrent qu'une page.
- Filet : si PayDunya encaisse malgré tout un second paiement (page ouverte avant le refus), il est enregistré comme
  anomalie `double_paiement`. L'argent est alors déjà pris : la règle existante DT-021 s'applique (avoir).
- Fichiers : migration, `agent-17-paiement/index.ts`, `agent-21-supabase` (paiement), `src/api/espaces.ts`.
- Tests : `src/test-support/corrections-audit-2026-12-25.test.ts`.

### Lot 2. Console : 5 essais au plus
- Base : `fn_console_totp_essai(p_acteur uuid) returns boolean` compte l'essai **avant** la vérification ; faux après 5.
  Compteur remis à zéro par une connexion réussie ou par un nouveau code email valide.
- API : `authentifier` (`src/api/console.ts`) refuse sans vérifier le code après 5 essais et renvoie au début de la connexion.

### Lot 3. Révélation réservée aux entreprises certifiées
- Base : `fn_reveler_profil_quota` et la commande `revelation_profil` exigent `certifiee` et `ifu_statut = 'actif'`,
  la même condition que pour publier une offre. Les profils déjà révélés restent visibles.
- API : message clair au recruteur.

### Lot 4. Un IFU = un compte
- Base : index unique sur le pays et le numéro normalisé (majuscules, sans espaces ni ponctuation) des entreprises certifiées.
  Deux demandes simultanées : une seule passe.
- Agent #6 : numéro déjà pris = demande `a_corriger`, avec un motif qui ne révèle pas l'autre compte.
- Un numéro envoyé mais non certifié ne bloque personne : sinon n'importe qui pourrait réserver l'IFU d'une autre société.

### Lot 5. Clôture
- `DECISIONS_TECHNIQUES.md` (DT-062), `ARCHITECTURE.md`, `CLAUDE.md` (dont la mention « grille vide », fausse), fiche de suivi.
- Rapport d'exécution, puis demande d'accord pour envoyer la migration dans Supabase.

## 4. Skills

| Étape | Skill |
|---|---|
| Plan | `superpowers:writing-plans` |
| Lots 1 à 4 | `superpowers:test-driven-development` |
| Migration | `supabase`, `supabase-postgres-best-practices` |
| Relecture du code | `engineering:code-review` |
| Clôture | `superpowers:verification-before-completion` |

`CLAUDE.md` §10 demande les outils `ecc:*` : ils ne sont pas disponibles dans cette session. Les skills ci-dessus les remplacent.

## 5. Plan de contrôle de l'exécution

| N° | Contrôle | Résultat exigé |
|---|---|---|
| C1 | Candidat Or, nouvelle commande Bronze, Argent, Or | 3 refus |
| C2 | Candidat Or, ancienne commande Bronze ou Or restée ouverte | Refus, aucune page ouverte |
| C3 | Candidat Or, commande Diamant | Acceptée, au prix de la différence |
| C4 | Deux clics sur « Payer » pour la même commande, puis deux clics simultanés | Une seule page PayDunya |
| C5 | Commande déjà réglée | Refus |
| C6 | Page annulée ou expirée chez PayDunya | Nouvelle page, paiement possible |
| C7 | Second encaissement malgré le refus | Service livré une fois, anomalie enregistrée |
| C8 | Console : 5 codes faux puis le bon code | Refus ; accepté après une nouvelle connexion |
| C9 | Entreprise non certifiée, puis IFU désactivé après coup | Aucune identité révélée, par abonnement comme à l'unité |
| C10 | Entreprise certifiée avec abonnement ; ONG certifiée | Révélation toujours possible |
| C11 | Même IFU sur deux comptes, écrit différemment, puis en simultané | Un seul compte certifié |
| C12 | Pays Mali, Burkina Faso, Niger | Aucune ligne modifiée |
| C13 | Les 616 tests existants, types et lint | Tous verts |
| C14 | Droits en base après migration | RLS partout, rien d'ouvert aux rôles publics |

Un lot n'est déclaré fait que si ses contrôles passent. Un échec est noté dans la fiche, jamais masqué.

## 6. Ce que ce plan ne fait pas

- Aucun envoi dans Supabase, aucune fusion dans `main`, aucun changement de prix ni de pays.
- Aucun essai avec le vrai PayDunya : le compte n'est pas encore branché. À refaire avant l'ouverture.
- Points 5 à 12 de l'audit : après ce plan.
