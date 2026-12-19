# Elite Job • Audit technique et fonctionnel

19 décembre 2026  |  [johannp10-sys/elitejob](https://github.com/johannp10-sys/elitejob/commit/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828)  |  503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828

## 01 · Audit technique d’Elite Job

Le socle tient en test local. Je recommande de poursuivre les essais internes et de différer les encaissements publics jusqu’à la validation des parcours concernés.

### Ce que les contrôles établissent (RÉSULTATS)

|Contrôle|Résultat vérifié le 19 décembre 2026|
|---|---|
|Code et schéma|TypeScript et ESLint réussis. Les 29 migrations s’exécutent sur une base PostgreSQL en mémoire.|
|Suite du projet|454 tests réussis sur 454 en 82,85 secondes. Aucun test ignoré, annulé ou en échec.|
|Interfaces|10 pages ouvertes à 390 et 1 440 pixels. Aucun débordement horizontal global ni exception JavaScript sur les états simulés.|
|Intégration|Les contrôles supplémentaires révèlent des ruptures entre inscription, certification, paiement et accès aux profils.|

### Quatre priorités pour la prochaine livraison (DÉCISION)

1. Relier la confirmation du numéro au niveau 1 et les déclarations du CV aux justificatifs. Un candidat connecté peut rester bloqué avant sa certification.

2. Rendre le palier indépendant de l’ordre des opérations. Dans le scénario testé, Or est payé après validation des pièces et le candidat reste invisible.

3. Terminer la certification de l’entreprise et la création du profil candidat. Ces deux parcours conditionnent la rencontre entre recruteur et candidat.

4. Garantir qu’un achat ouvre un service utilisable et récupérable, en particulier une analyse de CV, un document ou un profil déjà débloqué.

### Version de référence (PÉRIMÈTRE)

Branche claude/etape1-routeur-cgu du 18 décembre, 37 commits d’avance sur main et aucun de retard. Audit indépendant en lecture seule. Aucun changement envoyé sur GitHub, Supabase ou les infrastructures.

GitHub · [Version auditée](https://github.com/johannp10-sys/elitejob/commit/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828) · [Écart avec main](https://github.com/johannp10-sys/elitejob/compare/640f9e39e295609b1ab271921c7b41a602a35705...503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828)

> **Limite importante**  
> Le connecteur Supabase a refusé l’accès au projet. Les résultats portent sur le code et une base locale. L’état du service en ligne reste à vérifier.

## 02 · Une certification vérifiable

Le parcours devrait permettre à une personne nouvellement inscrite de confirmer son numéro, de prouver ses déclarations et de savoir exactement ce qui est validé.

### C1. Le téléphone bloque le premier niveau (P0 • TEST LOCAL)

Après création du compte et consommation du code de connexion par e-mail, les indicateurs email_verifie et telephone_verifie restent faux. Le vérificateur N1 renvoie « en attente » avant la lecture de la pièce. Le code d’envoi et de confirmation du SMS existe, mais je n’ai trouvé aucun appel dans le parcours web d’inscription ou l’espace candidat.

À valider après correction — Avec un nouveau compte, confirmer l’adresse selon la règle retenue, demander un SMS, refuser un code expiré et accepter un code valide. Vérifier ensuite que N1 atteint la lecture des pièces. L’e-mail seul ne doit jamais valider le téléphone.

GitHub · [Connexion SQL](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L161-L185) · [Inscription](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/espaces.ts#L524-L534) · [Code SMS](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/certification/agent-1-identite/etape0.ts#L87-L99) · [Blocage N1](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/certification/agent-1-identite/index.ts#L104-L110)

### C2. Les niveaux 2 et 3 manquent de données (P0 • TEST LOCAL ET CODE)

L’API transmet les pièces au coordinateur #23. Les déclarations d’études et d’expérience ne suivent pas ce chemin. À défaut, #23 fournit un objet vide aux vérificateurs. Avec une lecture de pièce simulée, le même diplôme et la même attestation passent sans déclaration, puis sont suspendus quand une école ou une entreprise contradictoire est fournie.

À valider — Conserver les déclarations extraites du CV utilisé pour le dossier et les comparer aux pièces, même déposées plus tard. Distinguer une donnée manquante d’une correspondance. Vérifier les cas conforme, contradictoire et indéterminé.

GitHub · [Dépôt](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/depot-pieces.ts#L175-L216) · [Orchestration](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/certification/agent-23-orchestrateur/index.ts#L142-L159) · [Diplôme](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/certification/agent-2-diplomes/index.ts#L47-L75) · [Expérience](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/certification/agent-3-experience/index.ts#L62-L124)

### C3. Le rejet du niveau 4 est définitif (P1 • DÉCISION PRODUIT)

Une mention au casier entraîne un rejet du niveau 4. Le coordinateur refuse ensuite un nouveau contrôle. C’est une règle explicite du dépôt. Une erreur de lecture peut donc avoir un effet durable sur le seul niveau Diamant.

À décider — Prévoir une contre-vérification et une voie de réexamen avant une décision irréversible. Éprouver le cas d’une pièce mal lue puis corrigée. La conformité juridique par pays reste à examiner séparément.

GitHub · [Décision N4](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/certification/agent-4-integrite/index.ts#L126-L143) · [Blocage de reprise](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/certification/agent-23-orchestrateur/index.ts#L163-L179)

> **Critère de recette**  
> Un compte vierge doit parcourir les niveaux 1 à 3 avec des pièces fictives et sans mise à jour manuelle des statuts.

## 03 · Du paiement à la visibilité

Trois conditions doivent être vérifiées séparément. Le paiement donne un droit, les pièces établissent le niveau et le profil permet au moteur de trouver le candidat.

### V1. Or payé après validation reste sans effet visible (P0 • TEST SQL)

J’ai créé trois validations de niveau en base de test, puis confirmé deux fois la même commande Or. Une seule fourniture est enregistrée, ce qui est correct. Le palier payé devient Or, mais le palier validé et la visibilité restent nuls. Avec ces valeurs, l’écran indique « Pas encore visible des recruteurs ».

Le paiement met à jour le palier payé. Le recalcul à partir des niveaux persistés est exécuté lors du traitement documentaire. Centraliser ce calcul et le déclencher après les deux événements, dans une opération cohérente.

GitHub · [Paiement](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261210010000_relecture_lot2.sql#L48-L77) · [Recalcul](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/certification/agent-23-orchestrateur/index.ts#L209-L221) · [Visibilité](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20260916000000_init_schema.sql#L131-L135) · [Affichage](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espace-candidat.js#L311-L319)

### V2. Le profil exploitable peut manquer (P0 • TEST SQL ET CODE)

Après avoir fixé le palier validé à Or pour isoler la suite, j’ai obtenu zéro résultat pour une offre compatible. Après insertion d’un profil du même secteur, j’en ai obtenu un. La recherche exige une ligne dans profils_candidats.

Le diagnostic gratuit est volontairement sans enregistrement. La fonction analyserCv, qui enregistre le profil et le score, existe sans appel trouvé dans le parcours public. Déclencher cette analyse dans le parcours de constitution du profil, en respectant la promesse du diagnostic gratuit.

GitHub · [Diagnostic](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/espaces.ts#L616-L626) · [Analyse persistante](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/analyse-cv/agent-8-analyse-cv/index.ts#L72-L108) · [Préfiltre](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20260925000000_matching.sql#L154-L172)

### V3. Le classement par défaut reste simulé (P1 • CODE)

Le recruteur passe par #12 puis #10. Le classement par défaut pondère le recouvrement de mots à 70 % et le score du profil à 30 %. L’adaptateur IA existe séparément. Le tableau candidat lit une sélection SQL par pays et secteur.

À valider — Comparer la formule et le modèle sur un jeu annoté de CV fictifs, puis tracer le moteur utilisé et la raison d’un éventuel repli. Distinguer cette recommandation de l’analyse multi-CV, qui appelle déjà le routeur.

GitHub · [Choix par défaut](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/matching/agent-10-matching/index.ts#L35-L39) · [Calcul](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/matching/agent-10-matching/scoreur-ia.ts#L12-L25) · [Adaptateur](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/matching/agent-10-matching/scoreur-deepseek.ts#L20-L42) · [Offres](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L354-L380)

> **Critère de recette**  
> Tester paiement avant et après dépôt, notification en double et dossier incomplet. À droits et pièces identiques, la visibilité doit être identique, avec une seule fourniture.

## 04 · Du compte au profil débloqué

Le contrôle doit porter sur une entreprise nouvellement inscrite. Les essais réalisés avec une entreprise déjà certifiée omettent une étape déterminante pour les revenus B2B.

### R1. L’entreprise attend une étape absente (P0 • TEST SQL ET CODE)

Le pays déclaré sert à sélectionner les CGU. Le pays de facturation doit venir du registre vérifié par #6. L’inscription crée une société non certifiée et l’écran annonce un e-mail pour les pièces. Je n’ai trouvé ni collecte du RCCM et de l’IFU dans cet espace, ni appel à certifierEtEnregistrerEntreprise dans la chaîne publique.

Sur un compte fictif du Burkina Faso, publier une offre est refusé et la commande de certification échoue faute de pays de facturation. Avec certification et pays simulés, une offre du référentiel est acceptée. La restriction de publication fonctionne.

À valider — Collecter les pièces, vérifier le pays du registre, déterminer le moment de la facturation et distinguer contrôle en cours, règlement et autorisation de publier. Si le traitement est externe, démontrer la procédure et son retour en base.

GitHub · [Inscription](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L46-L88) · [Écran](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espace-recruteur.js#L56-L60) · [Agent 6](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/verification/agent-6-certif-recruteur/index.ts#L280-L300) · [Pays tarifaire](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L654-L665)

### R2. L’historique s’arrête à 50 révélations (P1 • TEST SQL)

Sur un abonnement Or de 150 révélations, j’ai débloqué 101 profils fictifs. L’espace en renvoie 50. Redemander le premier renvoie bien la même révélation sans nouveau débit, mais elle reste absente du tableau. Le compteur utilise la longueur de la liste affichée.

À valider — Paginer et rechercher les révélations, renvoyer un total indépendant et ouvrir directement un profil déjà acquis. Contrôler les seuils 50, 51, 101 et 150. Étendre cette logique aux historiques des offres, commandes et analyses.

GitHub · [Limites SQL](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L405-L454) · [Compteurs](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espace-recruteur.js#L69-L78) · [Révélation](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/espaces.ts#L785-L800) · [Quota](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261210010000_relecture_lot2.sql#L127-L161)

### R3. Recherche par offre et promesse commerciale (P1 • PRODUIT)

La vitrine promet des filtres métier, compétences, pays et niveau. La requête recruteur exige une offre détenue par l’entreprise. Le moteur borne la sélection à 50. Les droits de révélation illimités d’un abonnement sont distincts d’une recherche autonome dans tout le vivier.

À décider — Formuler la promesse autour de l’offre ou livrer un moteur paginé sur les profils éligibles. Définir les droits, quotas et traces avant de commercialiser une API partenaire de recherche.

GitHub · [Vitrine](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/index.html#L178) · [API](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/espaces.ts#L764-L768) · [Moteur](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/matching/agent-10-matching/index.ts#L20-L26) · [Anonymisation](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/matching/agent-12-recommandation-candidats/index.ts#L30-L49)

> **Critère de recette**  
> Une entreprise nouvelle publie sa première offre puis retrouve un contact acheté le mois précédent, sans nouvelle facturation.

## 05 · Un résultat pour chaque CV

Le module accepte de 1 à 500 CV. Les risques les plus importants apparaissent lorsqu’un paiement ou un traitement ne se termine pas dans l’ordre attendu.

### M1. Une analyse à payer sans commande (P0 • TEST SQL)

La création de l’analyse et celle de la facture font l’objet de deux appels distincts. Avec le compte sans pays tarifaire, la première réussit et la seconde échoue. L’analyse reste à payer, sans commande associée. L’interface indique pourtant que la commande se trouve dans « Mes commandes ».

À valider — Créer les deux objets ensemble ou enregistrer un brouillon récupérable. Un nouvel essai doit retrouver la même analyse et une seule commande payable.

GitHub · [API](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/espaces.ts#L691-L712) · [Création](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L584-L621) · [Affichage](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espace-recruteur.js#L383-L392)

### M2. La reprise peut cibler le mauvais fichier (P0 • NAVIGATEUR ET CODE)

Le résultat 2 existe et le 1 manque. L’espace ne reçoit qu’un compteur de résultats. Après redépôt du premier CV, le navigateur émet le numéro 2 aux deux largeurs testées. Le module exclut les numéros déjà traités. Le test navigateur s’arrête à la requête de dépôt, sans envoyer de CV réel.

À valider — Demander au serveur les numéros manquants et rattacher chaque fichier à un numéro stable. Faire échouer les positions 1 et 7 sur 12, relancer uniquement ces deux positions et retrouver 12 résultats distincts.

GitHub · [Compteur](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L441-L451) · [Reprise](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espace-recruteur.js#L365-L380) · [Numérotation](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espace-recruteur.js#L286-L304) · [Module](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/analyse-cv/analyse-multi-cv/index.ts#L215-L231)

### M3. Deux fichiers peuvent compter pour un seul (P0 • TEST DE MODULE)

Dans un lot prévu pour deux, deux fichiers distincts portant le numéro 1 ont entraîné deux appels au routeur simulé. Le module a rendu « terminée ». La base a conservé un résultat et l’état « prête ». Ce test injecte le doublon à l’entrée du module.

À valider — Refuser les doublons avant l’IA, réserver chaque position, dédupliquer les tentatives simultanées et établir le statut à partir des lignes effectivement persistées.

GitHub · [Traitement](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/analyse-cv/analyse-multi-cv/index.ts#L211-L231) · [Écriture SQL](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L872-L900)

### M4. Confirmation tardive après remplacement (P1 • CAS SQL CONDITIONNEL)

Deux commandes successives pour la même analyse ont été acceptées par la fonction SQL. Le premier paiement confirmé est réussi, mais l’analyse liée à la seconde reste à payer. Je n’ai pas reproduit la création de cette paire depuis l’écran courant.

À valider — Une seule commande active par analyse. En cas de confirmation tardive, garantir le service ou ouvrir automatiquement un rapprochement traçable.

GitHub · [Contrôle](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L692-L701) · [Rattachement](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L812-L846)

> **Critère de recette**  
> Rejouer les essais après interruption de connexion, expiration de délai, lot incomplet et notification en double. Le nombre de résultats distincts doit correspondre aux CV pris en charge.

## 06 · Prix et reprise des paiements

Les observations suivantes utilisent les tarifs des migrations locales et des transactions fictives en francs CFA. Aucun débit réel n’a eu lieu.

### F1. Ajouter un CV peut faire baisser la facture (ARBITRAGE • GRILLE LOCALE)

Le prix de la nouvelle tranche s’applique à la totalité du lot. Le contrôle SQL des 500 volumes possibles révèle quatre baisses. L’interface applique la même formule.

|Volume|Total avant|Total après|Baisse du total|
|---|---|---|---|
|5 vers 6 CV|10 000 F|9 000 F|1 000 F|
|20 vers 21 CV|30 000 F|25 200 F|4 800 F|
|50 vers 51 CV|60 000 F|51 000 F|9 000 F|
|100 vers 101 CV|100 000 F|80 800 F|19 200 F|

L’écart maximal représente 19,2 % de la facture de départ. Si cette remise est volontaire, l’annoncer clairement. Pour garantir un total croissant, simuler une grille progressive tranche par tranche et recalibrer les prix avant adoption. Aucune perte réelle de revenus n’est mesurée.

GitHub · [Grille](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20260926020000_grille_tarifaire_v2.sql#L235-L254) · [Calcul web](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espaces-outils.js#L88-L95)

### F2. Une notification manquante peut laisser le paiement en attente (P0 SI PAYDUNYA EST RETENU)

La notification normale fournit un jeton que l’adaptateur utilise pour relire le statut. La fonction de rattrapage envoie uniquement la référence. Avec l’adaptateur réel et un transport fictif, elle effectue zéro requête et reste en attente. Le témoin avec jeton obtient « réussi ».

À valider — Conserver l’identifiant de transaction utile dès l’ouverture, organiser les relances et tester la perte complète du retour serveur. PayDunya reste ici un essai. Appliquer le même test au prestataire finalement retenu.

GitHub · [Rattrapage](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/transversal/agent-17-paiement/index.ts#L151-L160) · [Adaptateur](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/transversal/agent-17-paiement/adaptateur-paydunya.ts#L99-L126) · [Essai documenté](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/DECISIONS_TECHNIQUES.md#L587-L594)

### F3. Un avoir est immobilisé dès la commande (P1 • TEST SQL)

Un avoir de 500 F passe à un solde disponible de zéro après création d’une facture en attente. La déduction initiale correspond à la décision DT-021. Le risque concerne l’abandon du panier. Aucune restitution automatique sur abandon n’a été identifiée dans le parcours consulté.

À valider — Préciser la durée de réservation, permettre de reprendre le paiement et tester libération, expiration et paiement tardif sans double utilisation de l’avoir.

GitHub · [Déduction](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L761-L794) · [Règle](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/DECISIONS_TECHNIQUES.md#L355-L361)

> **Point positif**  
> Dans le scénario Or, deux confirmations de la même commande ne créent qu’une fourniture. Conserver cette garantie lors de la correction du recalcul de visibilité.

## 07 · Ce que l’acheteur peut récupérer

La preuve de livraison doit être visible dans le compte du client, y compris après une déconnexion ou un changement de téléphone.

### S1. Des documents sont proposés sans parcours de restitution (P0 • CODE)

La grille et l’API permettent de commander CV personnalisé, lettre, e-mail, pack et correction. Le module de rédaction #15 et les choix de correction #23 sont présents. Je n’ai trouvé dans l’espace candidat ni déclenchement de ces fonctions, ni parcours complet permettant de récupérer leur résultat.

À valider — Masquer ces produits et refuser leur commande côté serveur jusqu’à livraison. Pour chaque produit, tester paiement, traitement, échec récupérable, téléchargement et nouvelle consultation. Un pack doit permettre de récupérer ses trois documents.

GitHub · [Produits](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L267-L281) · [Boutons](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espace-candidat.js#L367-L376) · [Rédaction](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/communication/agent-15-redaction/index.ts#L161-L183) · [Corrections](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/certification/agent-23-orchestrateur/index.ts#L318-L346)

### S2. Un entretien commencé peut devenir introuvable (P1 • TEST SQL ET NAVIGATEUR)

Un droit payé est disponible avant la création de la session. Après celle-ci, le droit est consommé et la session reste en cours. La réponse de l’espace ne contient pas son identifiant. Le navigateur s’appuie sur le stockage de l’onglet. Avec un espace neuf simulé dans cet état, il propose de commander la simulation.

À valider — Renvoyer les sessions en cours et les évaluations accessibles depuis le compte. Fermer l’onglet après la première réponse et reprendre sur un autre appareil sans second paiement. Il s’agit de l’entraînement du candidat.

GitHub · [Espace](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261218010000_espaces_connexion.sql#L343-L352) · [État local](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espace-candidat.js#L155-L180) · [Reprise](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/espaces.ts#L630-L642)

### S3. « Postuler avec mon compte » perd la référence de l’offre (P1 • NAVIGATEUR)

Sur le site et dans l’application mobile, une offre interne mène vers l’inscription sans conserver l’identifiant du poste. Le tableau candidat explique que le recruteur prendra contact. La règle d’anonymat est cohérente avec le parcours de sélection par l’employeur.

À décider — Utiliser « Créer mon profil pour être repéré » ou conserver un intérêt privé pour l’offre. Prévoir le cas d’un candidat déjà connecté. Les offres externes peuvent garder le renvoi à la source.

GitHub · [Action](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/offres-publiques.js#L23-L36) · [Message](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/espace-candidat.js#L350-L365)

### S4. Les commentaires en attente ont besoin d’un responsable (P1 • CODE)

Le filtre #7 est raccordé aux réactions et les textes acceptés remontent au candidat. La console permet de publier des avis sur la plateforme. Je n’ai pas trouvé de file équivalente pour les commentaires recruteur que l’API promet de relire.

GitHub · [Filtre](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/matching/agent-12-recommandation-candidats/index.ts#L59-L96) · [Réponse](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/espaces.ts#L775-L784) · [Console](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/console.ts#L419-L426)

> **Critère de recette**  
> Pour chaque référence payante, prouver le passage de la facture au service, puis récupérer ce service après reconnexion. Conserver les références et délais de traitement.

## 08 · Routage, coûts et données

Je conserverais le routeur #22 et la coordination métier #23 pendant cette phase. Les ruptures observées concernent les données et les changements d’état entre modules.

### 29 routes de traitement sont configurées (INVENTAIRE • BASE LOCALE)

|Politique configurée|Routes|Lecture opérationnelle|
|---|---|---|
|Flash seul|12|Modèle principal sans escalade configurée.|
|Flash puis Pro|11|Escalade possible si la première réponse est insuffisante.|
|Pro directement|6|Modèle principal plus coûteux à surveiller.|

Aucun modèle de secours distinct n’est renseigné dans ces 29 lignes. Ces nombres décrivent une configuration. La disponibilité, la qualité réelle des réponses et le coût par embauche ne sont pas établis. Avant d’adopter un autre orchestrateur, mesurer latence, erreurs, coût par dossier terminé et qualité sur les mêmes dossiers fictifs.

GitHub · [Branchement](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/transversal/agent-22-deepseek/routeur-par-defaut.ts#L7-L18) · [Admission](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/transversal/agent-22-deepseek/routeur.ts#L121-L130)

### I1. Le plafond de dépense donne une priorité (P1 • TEST DE MODULE)

Avec une dépense simulée de 2 USD pour un seuil de 1 USD, #1 est admis et #8 est différé. Si la lecture de supervision échoue, #25 reste admis. La santé est gardée en mémoire cinq minutes. Ce comportement correspond à une priorisation.

À décider — Si un plafond financier strict est requis, réserver le budget avant appel dans un état partagé, prévoir un reliquat pour les tâches critiques et rapprocher coût estimé et coût final.

GitHub · [Priorité](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/transversal/agent-20-supervision/index.ts#L112-L141) · [Contrôle](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/transversal/agent-22-deepseek/routeur.ts#L121-L127)

### I2. Le délai peut expirer avant la fin du travail (P1 • TEST DE MODULE)

Avec une limite de 1, un délai de 10 ms et deux tâches de 45 et 1 ms, le maximum observé est 2. La première opération finit après avoir été signalée en échec. Ce contrôle local met en évidence le comportement de Promise.race sans mesurer la charge réelle du prestataire.

À valider — Propager l’annulation aux traitements qui la supportent, dédupliquer les écritures et tester les réponses tardives.

GitHub · [Exécution](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/transversal/agent-22-deepseek/orchestration.ts#L25-L51)

### I3. Encadrer les CV de personnes externes (P0 AVANT CV RÉELS • CODE)

L’analyse de lots transmet le texte extrait avec candidatId nul. Le contrôle de consentement du candidat inscrit ne s’applique donc pas à ce flux. Le nom de fichier est conservé. Une erreur de suppression est ignorée et les pièces en attente peuvent rester à traiter.

À valider — Formaliser les engagements recruteur dans les CGU, réduire les données transmises, définir une durée de conservation et contrôler la purge des fichiers échoués, abandonnés et terminés. Tester sur des CV fictifs marqués.

GitHub · [Entrée du modèle](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/analyse-cv/analyse-multi-cv/index.ts#L165-L188) · [Nettoyage](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/analyse-cv/analyse-multi-cv/index.ts#L196-L207) · [Condition](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/transversal/agent-22-deepseek/routeur.ts#L121-L130)

## 09 · Prérequis de la mise en service

Les migrations seules ne préparent pas un site ouvert au public. Les valeurs ci-dessous correspondent à une installation locale neuve, avant les ajouts nécessaires aux essais.

### E1. Publier les CGU et tester les chemins (P0 • AVANT INSCRIPTIONS)

La base locale contient 5 pays marqués ouverts, 38 lignes de tarifs, aucune version de CGU et aucun agrégateur réel actif. En l’absence de version applicable, l’API prévoit une réponse 503. Dans le navigateur, les deux formulaires restent désactivés avec cette réponse. Ils s’activent après réception et acceptation d’une version fictive.

Les fichiers attendus sous /cgu/ et les pages cgu.html et mentions-legales.html ne figurent pas dans web/. Des documents de préparation existent séparément. Tester le lien réellement publié pour chaque public et chaque pays, et rapprocher son contenu de l’empreinte enregistrée avant ouverture.

GitHub · [Version](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/espaces.ts#L486-L495) · [Formulaires](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/inscription-commune.js#L10-L36) · [Pied de page](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/web/index.html#L232) · [Publication](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/console.ts#L425-L440)

### E2. Administration et accès aux données (VÉRIFIÉ LOCALEMENT)

La console demande un code e-mail puis un code d’authentification TOTP. Les tests couvrent notamment l’enrôlement, le refus d’un code déjà utilisé et les droits. Le serveur relit le profil actif. Les 36 appels de la console correspondent aux noms et paramètres d’entrée SQL de la liste autorisée.

Pour #21, 67 appels statiques examinés concordent avec les paramètres du catalogue SQL. Neuf appels dynamiques ou indirects sont exclus de cette comparaison. Ces décomptes ne s’additionnent pas. Les types, tous les retours et les droits déployés restent à qualifier avec le service distant.

GitHub · [Authentification](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/console.ts#L213-L251) · [Session](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/api/console.ts#L462-L471) · [Liste autorisée](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/transversal/agent-21-supabase/console.ts#L7-L62)

### E3. Assistance, offres et notifications (À CONFIGURER)

|Composants|Constat et contrôle avant ouverture|
|---|---|
|#5, #6 et #7|Vérification d’entreprise à relier. Filtre des commentaires câblé. Établir la preuve de la revérification périodique des entreprises.|
|#13, #14 et #19|Aucune fiche FAQ validée après migrations. Valider les réponses et le corpus juridique par pays, puis publier les textes approuvés.|
|#16 et #25|Adaptateurs Brevo et Orange présents. La messagerie interne de recommandation reste simulée par défaut. Tester livraison, désabonnement et relances autorisées.|
|#24 et #18|Deux sources en attente de vérification, aucune active. Valider les sources, planifier collecte et purge, comparer les statistiques aux événements.|

GitHub · [FAQ](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261217030000_faq_chatbots.sql#L9-L24) · [Sources](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/supabase/migrations/20261217060000_sourcing.sql#L82-L115) · [Notifications](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/communication/agent-16-notification/index.ts#L23-L34) · [Campagne](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/agents/marketing/agent-25-activation/index.ts#L137-L157)

> **État distant à confirmer**  
> CLAUDE.md annonce 29 migrations poussées. La décision DT-043 indique encore la dernière en attente. Seule une comparaison du journal distant avec le dépôt peut lever cet écart documentaire.

## 10 · Ordre des corrections pour Claude

P0 désigne un blocage avant ouverture du parcours concerné. P1 désigne une correction importante avant extension. L’arbitrage commercial et les réglages de lancement sont suivis séparément.

### Une preuve métier par lot (LIVRAISONS)

|Lot|Travail demandé|Preuve pour accepter le lot|
|---|---|---|
|1 • Candidat|E1, C1, C2, V1, V2|Inscription et SMS, pièces puis paiement et ordre inverse. Un profil Or éligible apparaît sur une offre compatible. Un écart documentaire reste signalé.|
|2 • Recruteur|R1, R2, R3, V3|Société neuve, pièces, publication, classement explicable, révélation et accès aux 101 contacts sans second débit.|
|3 • Multi-CV|M1 à M4, I2, I3, F1|Lot de 12 avec deux interruptions, puis test de 500 fichiers fictifs. Aucun doublon, aucun paiement orphelin. Vérifier le prix, la purge et le coût.|
|4 • Services|S1 à S4, F2, F3|Récupération de chaque document et entretien sur un second appareil. Notification perdue, second retour, avoir partiel et abandon testés.|
|5 • Pilote|C3, I1, E2, E3|Preuves de configuration des prestataires, droits, alertes, collecte, reprise après panne et restauration sur environnement isolé.|

### Portée et reproductibilité (MÉTHODE)

Les empreintes de 291 fichiers récupérés concordent avec le commit GitHub, dont la totalité de src/, web/ et supabase/. L’arbre contient 324 fichiers. Les 33 autres fichiers, principalement des références et archives, ne sont pas inclus dans la revue d’exécution.

Node 24.24.0, dépendances verrouillées, TypeScript, ESLint et PGlite. Le lanceur npm test a rencontré une restriction locale de communication entre processus. Les mêmes motifs de fichiers ont été exécutés via Node avec tsx et quatre processus. Le navigateur Chromium a utilisé des réponses HTTP fictives et un service worker désactivé.

Un contrôle reproduit utilise une base locale, un composant ou une interface avec dépendances maîtrisées. Un constat de code établit le branchement visible dans cette révision. Les états forcés isolent une étape ultérieure. Aucun dossier de candidat réel, envoi de message, appel IA payant ou transaction réelle.

GitHub · [Base de test](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/src/test-support/base-de-test.ts#L9-L25) · [Commandes](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/package.json#L1-L14) · [État du projet](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/CLAUDE.md#L21-L33) · [DT-043](https://github.com/johannp10-sys/elitejob/blob/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828/DECISIONS_TECHNIQUES.md#L578-L585)

### Ce qui reste à démontrer hors du dépôt (RESTANT)

Vérifier migrations et stockage Supabase, fonctions Lambda, planification OCI, SMS, e-mails, modèle, paiement en environnement de test, installation hors ligne et appareils physiques. Mesurer la charge et le coût avant de promettre l’illimité. Ajouter les contrôles de parcours à l’intégration continue avant fusion sur main.

> **Décision proposée**  
> Poursuivre le développement avec Claude et tester chaque lot sur une branche identifiée. Autoriser un pilote payant uniquement pour les services dont la livraison et la reprise sont démontrées.
