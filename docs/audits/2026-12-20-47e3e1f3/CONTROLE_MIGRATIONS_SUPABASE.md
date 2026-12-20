# Elite Job — Contrôle des migrations Supabase en ligne

**20 décembre 2026 · Référence GitHub 47e3e1f3 · Complément au rapport des agents**

Le contrôle en lecture seule confirme la présence des 39 migrations sur le projet Elite Job et les deux modifications de la migration 20261220050000. Ce constat actualise uniquement le volet Supabase du rapport initial. Les appels réels aux modèles IA restent à vérifier.

## Résultats et limites

| Contrôle | Observation |
|---|---|
| Historique hébergé | 39 versions. Les identifiants et les noms triés concordent avec les 39 fichiers du dépôt. |
| Migrations 30 à 39 | Les empreintes du lot correspondent après retrait des espaces, tabulations et sauts de ligne aux extrémités de chaque fichier. Pour la 39e, le texte brut concorde également. |
| Ensemble des migrations | 27 versions sont stockées en plusieurs instructions et 12 en un seul bloc. La comparaison brute de l’ensemble diffère. Après retrait des espaces, sauts de ligne et points-virgules, l’empreinte globale concorde. Cette comparaison ne garantit pas une identité octet par octet ni l’équivalence de chaque chaîne SQL. |
| Téléphone du recruteur | La définition en ligne de `fn_espace_recruteur` contient `r.telephone`. Le retour de la valeur par l’API a été testé localement sur un profil fictif. Aucun profil réel consulté. |
| Préfiltre de matching | Sur le serveur, `prefiltrer_candidats_pour_offre(uuid,boolean,integer)` a bien `search_path=public, pg_temp`. |
| Droits directs | Sur les 206 fonctions du schéma `public` de type `prokind='f'`, 0 exécutable par `anon`, 0 par `authenticated`, 206 par `service_role`, selon `has_function_privilege`. |
| Security Advisor | 0 erreur, 0 avertissement, 71 suggestions informatives. L’alerte concernant le chemin de recherche a disparu. Les suggestions restent à examiner séparément. |

## Méthode de rapprochement

Les empreintes MD5 servent ici de repères de comparaison de texte. Pour le lot des dix migrations, concaténer les instructions de chaque version sans séparateur, retirer les blancs aux extrémités, calculer chaque empreinte, puis celle de leur concaténation par version croissante. Pour le total normalisé, concaténer directement le texte normalisé des 39 versions avant le calcul final.

| Mesure concordante | Valeur |
|---|---|
| Versions et noms concaténés dans l’ordre, au format version_nom | `22721e13e175b73610c0582474d03152` |
| Dix dernières migrations, normalisation des extrémités | `f6d8909fd7bd7132a2e11ef9ea7f0d54` |
| Texte brut de la 39e migration | `c99789bc5a6e628fbcbe1463f95ec13d` |
| Texte des 39 migrations sans espaces blancs ni points-virgules | `53d494267bce2d1077ad51bd873ec59b` |

Le test local de mise à niveau avec un recruteur fictif créé après la 29e migration a confirmé que le téléphone apparaît après la 39e sans modifier les autres valeurs retournées. Les requêtes en ligne ont porté sur les métadonnées, l’historique et les définitions de fonctions. Aucune écriture dans la base. Le contrôle ne couvre ni toutes les politiques d’accès des tables, ni les éventuelles modifications hors migrations, ni les six écarts métier A1 à A6.
