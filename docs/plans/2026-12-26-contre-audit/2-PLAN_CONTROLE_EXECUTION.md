# Plan de contrôle d'exécution : corrections du contre-audit du 26/12/2026

26/12/2026. Va avec le plan d'exécution du même jour. Une étape est finie seulement quand son contrôle est passé et noté dans la fiche de suivi.

## Contrôles par correction

Chaque cas est un test automatique, vu en échec avant la correction et réussi après. Skill : `ecc:tdd-workflow`.

| N° | Cas essayé | Résultat attendu |
|---|---|---|
| C1 | Bon numéro avec « Autre Société », et « Bits Genius » sur la ligne suivante | En attente |
| C2 | Même chose dans deux parties éloignées de la page | En attente, rien d'enregistré comme certifié |
| C3 | Numéro plus long : `00012345XYZ` au lieu de `00012345X` | En attente |
| C4 | Nom plus long : « Bits Genius Distribution », « Nouvelle Bits Genius » | En attente |
| C5 | C1 et C4 sur un registre officiel | En attente |
| C6 | Bonne fiche : active, inactive, en tableau, en liste, réponse des impôts du Niger | Certifiée |
| C7 | Bonne fiche avec « radiée » ou « dissoute » | Non certifiée |
| C8 | « BTS obtenu, candidature au Master 2 » | BTS |
| C9 | « Projet de Master 2 », « Souhaite faire un Master 2 », « Objectif : Master 2 » | Aucun diplôme |
| C10 | « Master 2 en gestion de projet », « Chef de projet, Master 2 », « Licence avec projet de fin d'études » | Diplôme compté |
| C11 | « Aucune information disponible », « Réponse à venir », « Conseil numéro un », « Sans objet » | En attente |
| C12 | « Préparez un exemple de clôture comptable. » | Conseil donné |

## Contrôles généraux

| N° | Contrôle | Skill ou relecteur | Réussi si |
|---|---|---|---|
| C13 | Types et règles de code | `ecc:verification-loop` | Aucune erreur |
| C14 | Suite de tests complète, sur la version exacte livrée | `ecc:verification-loop` | Tous les tests verts, en une seule fois |
| C15 | Relecture du code | `ecc:typescript-reviewer` | Aucun défaut important restant |
| C16 | Relecture de la migration 46 | `ecc:database-reviewer`, `ecc:database-migrations` | Aucun défaut important restant |
| C17 | 48 migrations rejouées sur PostgreSQL 16, puis retour arrière | `ecc:database-migrations` | Retour à l'état de départ |
| C18 | Dernière relecture de tous les changements | `code-review` | Chaque constat corrigé, ou expliqué au fondateur |
| C19 | Tests des points 34 et 36 inchangés | `ecc:verification-loop` | Toujours verts |

## Le test des statistiques

Le contre-audit a vu ce fichier de tests s'arrêter une fois. Avant toute correction, la suite complète a été lancée deux fois le 26/12/2026, dont une avec la même commande que l'auditeur : 747 tests sur 747 à chaque fois. La cause de son arrêt reste inconnue. S'il revient, la sortie complète est gardée et la cause cherchée avant de livrer.

## Quand on s'arrête

- Un contrôle échoue : on corrige avant de passer à la suite.
- Une correction demande de changer une règle du fondateur : on lui pose la question.
- Jamais de fusion, d'envoi en base ni de mise en ligne sans son accord.

## Ce que vous recevrez à la fin

La liste C1 à C19 avec le résultat de chacun, la version exacte testée et ce qui n'a pas pu être vérifié.
