# Plan d'exécution : corrections du contre-audit du 26/12/2026

26/12/2026. **En attente du « go » du fondateur. Aucun code n'est modifié avant.**

Le contre-audit de la version `39ca6adb` a raison sur trois points : 35, 37 et 26a. Tous ses cas ont été rejoués et confirmés. Les points 34 (double paiement) et 36 (identité du recruteur) sont bons, on n'y touche pas.

## Ce qui ne va pas aujourd'hui

| Point | Ce qui se passe | Ce qui doit se passer |
|---|---|---|
| 35, certification | Le numéro d'une entreprise et le nom d'une autre, sur la même page, suffisent pour certifier | Numéro exact et nom complet, sur la même fiche. Sinon : en attente |
| 37, diplômes | « Projet de Master 2 » compte comme un Master 2 obtenu | Un projet ou une candidature ne compte pas. Le BTS déjà obtenu reste compté |
| 26a, conseils | « Aucune information disponible » est donné au candidat comme un conseil | Un conseil creux est refusé ; s'il ne reste rien d'utile, en attente |

Le défaut 35 existe si l'IA lit mal une page. Il touche aussi les registres (OHADA, IDU, fichier du Burkina Faso), pas seulement les impôts.

## Les étapes

| Ordre | Travail | Skill utilisé |
|---|---|---|
| 1 | Écrire les tests des cas ratés et les voir échouer | `ecc:tdd-workflow` |
| 2 | Point 35 : le code retrouve lui-même la fiche du numéro, puis compare le numéro exact et le nom complet. Même contrôle pour les impôts et les registres | `ecc:tdd-workflow` |
| 3 | Point 37 : reconnaître projet, candidature, souhait, objectif et attente d'admission, pour le diplôme concerné seulement | `ecc:tdd-workflow`, `ecc:database-migrations` |
| 4 | Point 26a : refuser les phrases creuses, garder les conseils courts mais utiles | `ecc:tdd-workflow` |
| 5 | Contrôles du plan de contrôle, corrections, puis suite de tests complète | `ecc:verification-loop`, `code-review` |
| 6 | Journal des décisions, fiche de suivi et demande de fusion | aucun |

## Ce qui ne change pas

- **Votre règle** : bon numéro et bon nom sur un site officiel suffisent. « Inactif » ne bloque pas. Fermée, dissoute, radiée ou en liquidation bloque.
- **Les sites officiels et la règle des ONG.**
- **La base en ligne** : les migrations 45 à 48 n'y sont pas (vérifié le 26/12/2026). Le point 37 se corrige donc dans la migration 46, sans migration de plus.

## Le risque

Un contrôle plus strict peut laisser en attente une vraie entreprise si un site présente sa fiche de façon inhabituelle. Elle ne sera pas refusée. L'essai des vrais sites depuis le serveur, déjà prévu avant l'ouverture, dira s'il faut ajuster.

## Ce que votre « go » couvre

Le code, les tests et la demande de fusion. La fusion et l'envoi des migrations restent deux accords séparés. L'essai avec les vrais services (IA, paiement, email, WhatsApp) reste dans le plan d'ouverture.
