# Elite Job — Contre-vérification du rapport DeepSeek

25 décembre 2026 · Décision proposée à Johann Patrick · Consignes pour Claude

**Conserver les suggestions de validation métier. Ne pas lancer une refonte de l’orchestration sur la seule base des trois documents.** Les descriptions de la base, du matching et de la couche juridique ne correspondent pas au code vérifié.

## Références et méthode

Rapport principal 76bdc5, annexe agents 1d181f et annexe sécurité e69b18 transmis par Johann Patrick. Aucun identifiant de commit ni journal de test reproductible trouvé dans les documents. Vérifications sur [main](https://github.com/johannp10-sys/elitejob/tree/47e3e1f32da615787e574a4f46b721ba354bf524) et sur la [version applicative auditée](https://github.com/johannp10-sys/elitejob/tree/05596de40659a12995542020f8119d2a4600ac24). Les 14 commits suivants, jusqu’à [81feee8c](https://github.com/johannp10-sys/elitejob/commit/81feee8c872b1b848e64609a33e360e10290bc18), changent trois documents, sans modification du code. Essais ciblés locaux avec données fictives et routeur de test. Aucun fournisseur externe, paiement ou contrôle de production dans cette comparaison.

## Conclusions vérifiées

| Sujet | Résultat et preuve | Action |
|---|---|---|
| B1–B2, annexe B — base | Les six tables citées users, jobs, job_submissions, user_jobs, saved_searches et user_profiles ne correspondent pas au schéma applicatif des migrations examinées. Le projet utilise notamment candidats, offres et profils_candidats. La pile examinée est TypeScript, Supabase et PostgreSQL. L’utilisation de sqlc n’est pas établie. | Écarter les recommandations d’index et de compteurs fondées sur ces six noms. Mesurer les requêtes sur les vraies tables. |
| J1–J3 — CGU | Le module src/agents/transversal/agent-19-juridique existe. La migration 20261216010000_cgu_routeur_ia.sql crée versions_cgu et acceptations_cgu. Le schéma juridique contient aussi des modèles et règles. | Vérifier textes, pays, versions et acceptations. Le point 30 du plan avant production garde la validation et la publication ouvertes. Ne pas recréer le mécanisme. |
| Agent 10 | Le commentaire TODO de scoreur-ia.ts est périmé. Dans agent-10-matching/index.ts, lignes 43 à 49, ELITEJOB_CLASSEMENT=ia sélectionne le scoreur IA. scoreur-deepseek.ts vérifie le score. Repli par formule et test du score 140 déjà présents sur la branche auditée. | Retirer le TODO. Prouver le mode réellement actif avec un cas pilote, y compris la cause du repli. |
| Agents 20 et 22 | La supervision peut différer une tâche. routeur-par-defaut.ts relie admissionAvecCache au routeur. routeur.ts traite le secours puis une escalade au plus. orchestration.ts borne le parallélisme d’un lot. | Distinguer les limites par lot des limites partagées entre instances. Mesurer avant de dimensionner la régulation globale. |
| Journal IA | La table journal_appels_ia consigne tâche, agent, modèle, rôle, résultat, jetons, durée et coût estimé. Son existence ne démontre ni la corrélation complète d’un parcours ni la conservation de la version du prompt à chaque appel. | Ajouter identifiant de parcours et version du prompt si absents de la trace de bout en bout. Garder les CV et pièces brutes hors des journaux. |
| Agent 8b | Le test direct d’une présentation nulle dans diagnostiquerCv provoque une erreur de lecture de longueur. En amont, interpreterAnalyseCv transforme la valeur nulle en tableau vide. Aucun incident utilisateur démontré. | Tester la distinction entre qualité non évaluée et absence de défaut. |
| Agent 26a | Faiblesse confirmée sur les conseils de remplissage. Le tableau vide est déjà traité après le routeur. | Voir test ci-dessous. |
| Annexe B | Les chiffres de charge, d’erreur de routage et de coût cités ne sont pas des mesures reproductibles d’Elite Job. Pas de rapport Snyk joint ni de preuve des trois fournisseurs IA additionnels mentionnés. | Conserver ces questions comme vérifications à mener. Aucun incident ni résultat de scan ne peut en être déduit. |

## Nouveau test RH à ajouter

Dans src/agents/pack-rh/agent-26a-conseils/index.ts, ligne 52, le contrôle transmis au routeur vérifie deux tableaux. Les lignes 60 à 62 filtrent ensuite les chaînes vides. Test local via conseillerEntretien, poste Comptable, profil nul, questionsProbables vide et réponse du modèle simulée.

| Conseils fournis | Résultat observé | Décision attendue |
|---|---|---|
| Tableau vide ou chaîne d’espaces | en_attente, un seul appel | Invalider dès le premier contrôle pour permettre l’escalade prévue |
| Une chaîne contenant uniquement trois points | ok | Refuser le remplissage |
| Deux chaînes N/A identiques | ok | Refuser le remplissage et dédoublonner |

**Correction.** Partager une seule fonction de nettoyage et de validation entre le contrôle suffisant et la restitution. Refuser les éléments uniquement ponctués ou explicitement sans contenu. Si la route prévoit une escalade, demander une seule seconde lecture. En dernier recours, laisser le statut en attente. Ajouter un témoin positif avec un conseil court et utile. Ces filtres ne prouvent pas à eux seuls la pertinence pour le poste.

## Budget et orchestration

Essai de diagnostiquer puis admettre sur une dépense fictive de 10 USD pour un plafond de 10 USD. État surcharge. Les agents 1 et 2 restent autorisés, les agents 10, 25 et 26a sont différés. Le seuil protège les priorités et ne garantit pas un maximum absolu de dépense. Si un maximum strict est retenu, prévoir une réserve explicite pour les tâches prioritaires, un compteur partagé, un contrôle avant chaque tentative et une alerte avant épuisement. Ne pas rejouer automatiquement les opérations de paiement ou de notification sans garantie contre les doublons.

Conserver le routeur et l’admission actuels. Tester une charge représentative sur plusieurs instances, avec files d’attente, latences, taux d’erreur et coût par dossier terminé. La nécessité de DeepSeek Harness ou de deux orchestrateurs supplémentaires reste à démontrer.

## Priorité de livraison

Le [suivi de Claude](https://github.com/johannp10-sys/elitejob/blob/81feee8c872b1b848e64609a33e360e10290bc18/docs/plans/2026-12-25-ouverture/AVANT_PRODUCTION.md) confirme les quatre cas du [contre-audit initial](https://github.com/johannp10-sys/elitejob/blob/6fe0fabf59515294d4bab215328da5d00e87692c/docs/audits/2026-12-25-05596de4/EliteJob_Audit_Strict_2026-12-25_05596de4.md). Les points 34 à 37 restent ouverts et l’envoi des migrations 45 à 47 est suspendu. Corriger en premier le double règlement et la certification fiscale injustifiée, puis la validation tardive d’identité et les diplômes non obtenus. Ajouter ensuite le test de l’agent 26a. Vérifier les CGU et le parcours réel des fournisseurs avant ouverture.
