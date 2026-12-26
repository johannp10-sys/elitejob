# Fiche de suivi : corrections de l'audit du 25/12/2026

Mise à jour à chaque étape terminée, avant de commencer la suivante.

| N° | Étape | État | Preuve |
|---|---|---|---|
| 1 | Audit du code, rapport PDF | Fait le 25/12/2026 | `docs/audits/2026-12-25-ea29f173/EliteJob_Audit_ea29f173.pdf` |
| 2 | Vérification de Supabase, annexe PDF | Fait le 25/12/2026 | `EliteJob_Audit_Annexe_Supabase_ea29f173.pdf`, même dossier |
| 3 | Règles du fondateur notées (IFU, second paiement, pays) | Fait le 25/12/2026 | `PLAN_ET_CONTROLE.md` §1 |
| 4 | Plan d'exécution et plan de contrôle | Fait, go du fondateur le 25/12/2026 | `PLAN_ET_CONTROLE.md` |
| 5 | Lot 1 : paiement déjà réglé refusé | Fait le 25/12/2026 : C1 à C7 passés, 629 tests verts. En plus : les refus venus de la base gardent leur motif (ils devenaient « service indisponible ») | `src/test-support/corrections-audit-2026-12-25.test.ts` |
| 6 | Lot 2 : 5 essais à la console | Fait le 25/12/2026 : C8 passé, y compris 50 essais simultanés | même fichier de tests |
| 7 | Lot 3 : révélation aux entreprises certifiées | Fait le 25/12/2026 : C9 et C10 passés. Données fictives de 5 tests et du script de démonstration mises en règle | même fichier de tests |
| 8 | Lot 4 : un IFU = un compte | Fait le 25/12/2026 : C11 passé, y compris trois demandes simultanées. 642 tests verts | même fichier de tests |
| 9 | Lot 5 : clôture, contrôle et rapport d'exécution | Fait le 25/12/2026 : C12 à C14 passés, 643 tests verts, 8 protections sabotées toutes détectées, simultanéité vérifiée sur PostgreSQL 16 | `EliteJob_Rapport_Execution_Corrections.pdf`, DT-062 |
| 10 | Règle précisée : entreprise non certifiée = abonnement permis, aucune révélation, profils anonymes seulement | Notée le 25/12/2026. Abonnement et révélation : déjà conformes (C9). Profils anonymes par recherche à filtres : à coder, lot T2b du Plan 2 du 25/12 | `DECISIONS_TECHNIQUES.md` DT-062 |
| 11 | Envoi des migrations 45, 46 et 47 dans Supabase | **À faire, accord du fondateur requis.** Relues, essayées sur une copie, retour arrière essayé. À envoyer en même temps que la mise en ligne du code | `docs/outils-controle/retour-arriere-45-47.sql` |

## Suite : corrections 34 à 37 et Agent #26a (DT-064)

Go du fondateur le 25/12/2026 à 20 h 12 UTC. Branche `claude/project-thread-dzlvyb`.

| N° | Étape | État | Preuve |
|---|---|---|---|
| 12 | Point 34 : double paiement entre deux commandes | Fait le 25/12/2026 : une seule page par service ; si deux paiements passent quand même, un service, une anomalie, un avoir de l'argent reçu | `src/test-support/corrections-audit-2026-12-25.test.ts`, `docs/outils-controle/concurrence/conc.mjs` |
| 13 | Point 35 : pas de certification sans preuve officielle | Fait le 25/12/2026. **Décision du fondateur : « sans preuve officielle l'entreprise reste en attente »** | `certif-recruteur.test.ts` |
| 14 | Point 36 : identité et demandes du recruteur versionnées | Fait le 25/12/2026 : une réponse dépassée ne valide plus rien | `corrections-audit-2026-12-25.test.ts` |
| 15 | Point 37 : seuls les diplômes obtenus comptent | Fait le 25/12/2026 | `src/test-support/referentiels.test.ts` |
| 16 | Agent #26a : conseils vides, creux ou répétés refusés | Fait le 25/12/2026 | `src/agents/pack-rh/pack-rh.test.ts` |
| 17 | Relectures et contrôles | Fait le 25/12/2026 : relectures SQL, TypeScript et du code, remarques corrigées (une écartée : seconde commande d'une même analyse multi-CV, déjà refusée). 720 tests verts, 97 % des lignes TypeScript modifiées couvertes. L'agent de sécurité ECC n'a pas pu démarrer : relecture de sécurité limitée aux lignes modifiées ; la revue complète reste prévue en fin de projet | DT-064 |
| 18 | Pull request vers `claude/corrections-audit-2026-12-25` | Fusionnée le 25/12/2026, décision du fondateur (« Fusionner seulement » : migrations non envoyées) | [PR 11](https://github.com/johannp10-sys/elitejob/pull/11) |
| 19 | Essai réel des sites officiels des cinq pays depuis le serveur | À faire : jamais essayés. L'activité n'est plus exigée (DT-066). Le 25/12/2026, sites ouverts par un lecteur web, pas encore depuis le serveur : voir « Sites officiels » plus bas. | `A_VOIR_PLUS_TARD.md` |
| 20 | Menu de la console pour les sites officiels de vérification | À faire juste après ces corrections (choix du fondateur), plan à valider avant de coder | `A_VOIR_PLUS_TARD.md` |
| 21 | Relecture de sécurité des changements de la PR 11 | Faite le 25/12/2026 avec l'outil intégré à Claude Code : aucun défaut grave ou moyen apporté par la PR 11 | |
| 22 | Défaut plus ancien : un avoir réservé, puis dépensé par une autre commande, restait au client alors que l'ancienne page donnait quand même le service | **Corrigé le 25/12/2026** (accord du fondateur : « Corriger les deux ») : service non livré, argent reçu rendu en avoir, client prévenu | DT-065, `corrections-audit-2026-12-25.test.ts` |
| 23 | Défaut plus ancien : le lien imprimé sur l'attestation était accepté sur tout site gouvernemental du pays | **Corrigé le 25/12/2026** : pages de vérification connues seulement | DT-065, `certif-recruteur.test.ts` |
| 24 | Niger : le site de l'OHADA doit confirmer le numéro RCCM (décision du fondateur) | **Codé le 25/12/2026** : numéro RCCM demandé au recruteur, cherché à l'OHADA, sinon en attente. Les quatre autres pays exigeaient déjà le numéro | DT-065 |
| 25 | Exception : une ONG ou association est certifiée sur ses documents, sans numéro (DT-059) | Choix du fondateur, à revoir s'il le souhaite **Information du fondateur (25/12/2026)** : au Burkina Faso, ONG et associations ont un numéro IFU (impôts, IUTS) ; le fondateur se renseigne. Recherche : les cinq pays prévoient un numéro fiscal pour elles, voir « Sites officiels » plus bas. **Règle et code inchangés, décision du fondateur attendue.** | |
| 26 | Relectures et contrôles des lignes 22 à 24 | Fait le 25/12/2026 : relectures SQL, TypeScript et du code, remarques corrigées ; 733 tests verts ; simultanéité, copie 44 vers 47 et retour arrière vérifiés sur PostgreSQL 16 | `docs/outils-controle/` |
| 27 | Essai réel de la recherche par numéro RCCM sur le site de l'OHADA | À faire avant l'ouverture au Niger, avec la ligne 19 Le 25/12/2026, le champ « N° RCCM du siège » est bien sur la page ; la recherche par numéro n'a pas pu être confirmée. | `AVANT_PRODUCTION.md`, point 38 |
| 28 | Pull request des lignes 22 à 24 | Fusionnée le 25/12/2026, décision du fondateur (« Fusionner seulement » : migrations non envoyées) | [PR 12](https://github.com/johannp10-sys/elitejob/pull/12) |
| 29 | Numéro et nom sur un site officiel suffisent ; statut affiché : seule une fin d'activité bloque (décisions du fondateur) | **Codé le 25/12/2026**. Remplace l'activité exigée des lignes 24 et du point 35 | DT-066, `certif-recruteur.test.ts` |
| 30 | Sites ajoutés : annuaire IDU, impôts du Niger, fichier RCCM du Burkina Faso, recherche du Sénégal | **Codé le 25/12/2026** ; migration 48 à relire, non envoyée | `20261225040000_sites_officiels_numero.sql` |
| 31 | Statut affiché visible par l'administrateur seulement | **Codé le 25/12/2026** : onglet « Entreprises » de la console | DT-066 |
| 32 | Relectures et contrôles des lignes 29 à 31 | **Fait le 25/12/2026** : 747 tests verts, 48 migrations rejouées sur PostgreSQL 16 avec retour arrière, écrans vus à 390 et 1280 px ; relectures SQL, TypeScript et code : 13 constats corrigés (dont une radiation écrite « Radiée - 12/03/2024 » et un registre qui rattrapait une radiation affichée par les impôts) | |
| 33 | Pull request des lignes 29 à 32 | Fusionnée le 26/12/2026, décision du fondateur (« Fusionner seulement » : migrations non envoyées) | [PR 13](https://github.com/johannp10-sys/elitejob/pull/13) |
| 34 | Contre-audit du 26/12/2026 (version `39ca6adb`) : points 35, 37 et 26a partiels | Cas rejoués et confirmés le 26/12/2026 ; 747 tests sur 747 deux fois ; migrations 45 à 48 absentes de la base (vérifié) | `docs/plans/2026-12-26-contre-audit/` |
| 35 | Plan d'exécution et plan de contrôle de ces corrections | Écrits le 26/12/2026, **« go » du fondateur le 26/12/2026 à 09:20 UTC** | même dossier |
| 36 | Corrections 35, 37 et 26a (DT-067) | **Codées le 26/12/2026** : tests écrits d'abord et vus en échec ; numéro exact et nom complet sur la même fiche officielle ; diplômes en projet non comptés ; conseils creux refusés | `fiche-officielle.ts`, migration 46, agent 26a |
| 37 | Contrôles C1 à C19 de ces corrections | Relectures TypeScript, SQL et deux relectures du code : une cinquantaine de cas ratés trouvés en plus, corrigés, presque tous avec un test ; 48 migrations rejouées sur PostgreSQL 16 avec retour arrière. Résultat de la suite complète : dans la demande de fusion | |
| 38 | Fusion, puis envoi des migrations 45 à 48 avec le code | **Accord du fondateur attendu**, chacun séparément | |

## Sites officiels (recherche du 25/12/2026)

Lecture seule, par un lecteur web externe. « Essayé » = une recherche a donné un résultat. **Suite (DT-066, même jour)** : annuaire IDU, fichier RCCM du Burkina, impôts du Niger (adresse directe par NIF, sans la page JavaScript) et page de recherche du Sénégal ajoutés dans la migration 48, non envoyée ; le tribunal d'Abidjan n'est pas ajouté. Le tableau décrit l'état avant cette migration.

| Pays | Site | Numéro | Affiche l'activité | Constat |
|---|---|---|---|---|
| Côte d'Ivoire | https://www.e-impots.gouv.ci/index/verifier-ncc (en base) | NCC | Non vérifié | Ouvert. **Test anti-robot (reCAPTCHA)** : le code s'arrête, l'entreprise resterait en attente |
| Côte d'Ivoire | https://www.idu.ci/annuaire-entreprise.xhtml (absent de la base) | IDU ; la fiche donne aussi RCCM et NCC | Non | Essayé, sans test anti-robot vu. Recherche par IDU ou nom exact seulement. « ONG » et « Croix Rouge » : aucun résultat |
| Côte d'Ivoire | https://tribunalcommerceabidjan.ci/rc/1 (absent de la base) | RCCM | Non | Ouvert, liste de formalités ; recherche non confirmée |
| Sénégal | https://e-ninea.ansd.sn/searchannuaire (en base : page d'accueil seulement) | NINEA | Oui | Essayé par numéro et par nom, associations comprises |
| Burkina Faso | https://dgi.bf/verification/verification-ifu (en base) | IFU | Oui | Essayé, donne aussi le RCCM |
| Burkina Faso | https://fichiernationalrccm.bf (absent de la base) | RCCM | Non | Essayé, donne aussi l'IFU |
| Mali | https://www.dgi.gouv.ml/nif (en base) | NIF | Oui | Essayé, associations et ONG comprises |
| Niger | https://rccm.ohada.org/prsCompany/index?typePrs=M (en base) | RCCM | « Immatriculée » | Ouvert ; recherche par numéro non confirmée |
| Niger | https://www.impots.ne/#/services/verification-nif (absent de la base) | NIF | Oui | Essayé, sans test anti-robot vu ; liste complète téléchargeable. Page construite par JavaScript : le formulaire simple du code ne suffira pas |

**ONG et associations, numéro fiscal** :

- Côte d'Ivoire : NCC obligatoire depuis l'annexe fiscale 2025, article 10 (Bulletin officiel de la DGI 2025, pages 79 et 80). Vérifiable sur e-impots, avec le test anti-robot.
- Sénégal : NINEA (pièces listées par senegalservices.sn). Vérifiable : ENDA Tiers Monde et Croix-Rouge sénégalaise trouvées, « ACTIF ».
- Burkina Faso : IFU pour tout usager de l'administration financière (Code général des impôts, article 635) ; obligation pour les associations lue sur asso.bf. Aucune ONG essayée sur le site.
- Mali : NIF (page « ONG, Associations » de la DGI). Vérifiable : plusieurs ONG trouvées, « ACTIF ».
- Niger : NIF (page de la DGI sur l'attribution du NIF). La recherche « ONG » par nom n'a rien donné ; aucune ONG essayée par numéro.
