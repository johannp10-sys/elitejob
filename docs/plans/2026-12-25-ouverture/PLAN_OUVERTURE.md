# Plan d'exécution jusqu'à l'ouverture (Sénégal et Côte d'Ivoire)

> Rédigé le 25/12/2026. Statut : **proposé, en attente de l'OK de Patrick**. Audit de sécurité ajouté à sa demande le 25/12/2026.
> Détail des lots 2 à 4 : `docs/plans/2026-12-25-agents-tables-matching/`.

## Lots

| Lot | Contenu | Skills |
|---|---|---|
| 1. Socle | **Journal d'activité** (qui, quand, quoi : voir ci-dessous) ; logs structurés (numéro de suivi, route, code d'erreur, données personnelles masquées) ; carte `ARCHITECTURE.md` à jour et test qui échoue si une table ou une migration y manque ; tests automatiques sur GitHub ; limites par adresse IP et pour l'IA gratuite ; suppression des pièces après 2 ans ; lancement de l'expiration des avoirs | superpowers (TDD), engineering:documentation |
| 2. CVthèque | T2 (CV en données) puis T2b (recherche à filtres) | supabase-postgres-best-practices, superpowers, design:design-critique |
| 3. Certification | Les 27 corrections (Plan 1, A3) ; CGU soumises à Patrick | superpowers |
| 4. Offres et matching | T3 et T4 | engineering:system-design, supabase-postgres-best-practices |
| 5. Audit de sécurité | Voir ci-dessous | claude-security, finecomb, supabase |
| 6. Mise en ligne | Préproduction AWS, second passage de sécurité, alarmes, sauvegardes, retour arrière, ouverture | engineering:deploy-checklist |

## Lot 1 : journal d'activité et Agent #28

> Exigence de Patrick du 25/12/2026 : « je dois savoir qui rentre dans la plateforme, à quelle heure et pour faire quoi ».

Deux choses distinctes : les **logs techniques** (pannes, pour le dépannage, dans CloudWatch) et le **journal d'activité** (personnes et actions, en base, lu par Patrick dans la console).

1. **Qui** : candidat, recruteur ou membre de l'équipe, avec son nom et son entreprise.
2. **Quand** : date et heure du serveur, entrée et sortie, adresse IP, type d'appareil.
3. **Quoi** : connexion réussie ou refusée, dépôt et consultation d'une pièce, recherche de profils, profil vu, révélation, offre publiée, commande et paiement, profil modifié, toute action et toute consultation de l'équipe.
4. **Règles** : ajout seul, ni modifiable ni effaçable ; jamais de code, de jeton, de contenu de CV ou de pièce dans le journal ; un numéro de suivi commun avec les logs techniques.
5. **Écran** : onglet « Activité » de la console, filtres par personne, date, type et action, fiche « tout ce qu'a fait cette personne », export. Droit séparé ; chaque consultation du journal est elle-même notée.
6. **Alertes** : connexions refusées en série, révélations en masse, consultation inhabituelle de pièces.
7. **Conservation** : 12 mois par défaut (hypothèse, réglable), puis suppression automatique. L'existence du journal est un fait à donner à l'Agent #19 pour les CGU de chaque pays.

### Agent #28 : journal et traçabilité (`transversal/agent-28-journal`)

> Demande de Patrick du 25/12/2026 : un agent « qui s'occupe des journaux et des logs, nombre de personnes connectées, à quelle heure, quelle date, pour faire quoi, être capable de récupérer le parcours d'un candidat sur la plateforme ».

- **Sans IA** : des faits exacts, aucun coût par question. Numéro 28, le 27 étant réservé à la veille légale. Accès à la base par #21, comme les autres.
- **L'enregistrement ne dépend pas de l'agent** : chaque action est notée à l'entrée de l'API, et dans la même transaction que l'action quand elle modifie la base. L'agent lit, compte, reconstitue et alerte.
- **Personnes connectées** : les sessions sont des jetons signés sans trace en base ; est donc « connectée » une personne dont la dernière action date de moins de 5 minutes (réglable). Nombre en direct par espace, par pays, par heure et par jour, avec le pic.
- **Parcours d'un candidat** : frise datée de l'inscription à la révélation (CV, pièces, niveaux 1 à 4, paiements, visibilité, vues, révélation), temps entre deux étapes, étape où il s'est arrêté, erreurs rencontrées. Export PDF. Même chose pour un recruteur.
- **Vue d'ensemble** : à quelle étape les candidats abandonnent le plus.
- **Adresse IP** (règle de Patrick du 25/12/2026 : « il faut aussi vérifier son adresse IP et noter lorsque ça change ») : l'adresse est vérifiée à **chaque action**, pas seulement à la connexion. Elle vient d'AWS (`x-elitejob-ip`), jamais du navigateur.
  - Changement = une ligne au journal : ancienne adresse, nouvelle adresse, date et heure, pays estimé, appareil, même session ou nouvelle connexion.
  - Un changement est **noté, pas bloqué** : sur un réseau mobile, l'adresse change souvent sans que la personne change.
  - Alerte quand le changement est anormal : autre pays pendant la même session, deux pays en un temps trop court, même adresse sur de nombreux comptes, nouvelle adresse sur un compte de l'équipe.
  - Fiche de chaque personne : liste de ses adresses, première et dernière utilisation. Recherche inverse : tous les comptes vus sur une adresse.
  - L'adresse IP ne fixe jamais le tarif (règle existante, CLAUDE.md §2).
- **Limites avec les agents voisins** : #18 fait les statistiques commerciales, #20 surveille la santé et le coût de l'IA ; ils liront le journal de #28 sans le recopier.

### Filigrane et code QR sur les profils (idée de Patrick du 25/12/2026)

> « Mettre des filigranes sur les profils des candidats ou des codes QR : si le recruteur l'envoie à quelqu'un d'autre, on va voir l'origine. »

- **Filigrane visible**, répété en travers de la fiche, à l'écran et dans le PDF : entreprise, date et heure, numéro d'exemplaire. Présent aussi sur les profils anonymes.
- **Code QR** propre à chaque exemplaire : adresse Elite Job avec un jeton aléatoire, sans aucune donnée du candidat dedans. La page ouverte dit à quelle entreprise l'exemplaire a été remis, à quelle date, et si la certification est toujours valable ; jamais le nom ni les contacts du candidat.
- **Chaque lecture du code QR est notée par #28** (date, heure, adresse IP, pays estimé) ; alerte si l'exemplaire est lu depuis plusieurs endroits.
- **Numéro d'exemplaire** écrit aussi en petit dans la fiche et dans les propriétés du PDF, pour retrouver l'origine si le code QR est coupé. Recherche par numéro dans la console.
- Marque posée par le serveur, jamais par la page : le PDF livré ne contient pas de version sans marque.
- Limite : le dispositif dissuade et permet de remonter à l'origine ; il n'empêche pas de recopier les informations à la main ni de rogner l'image.
- À donner à l'Agent #19 : interdiction de transmettre un profil, à écrire dans les CGU des recruteurs.

Contrôle : deux recruteurs, même candidat = deux exemplaires différents, chacun rattaché au bon recruteur ; PDF imprimé puis photographié, code encore lisible ; page du code QR relue champ par champ (aucune identité) ; jeton inventé refusé ; fiche lisible sur téléphone malgré le filigrane.

Contrôle : parcours complet joué de bout en bout, puis frise comparée action par action ; nombre de connectés vérifié avec 200 sessions simultanées ; candidat sans aucune action, candidat supprimé ; changement d'adresse pendant une session = une seule ligne avec l'ancienne et la nouvelle, même adresse = aucune ligne, adresse annoncée par le navigateur ignorée ; un test par action listée (une action = une ligne exacte) ; une action refusée est notée aussi ; tentative de modifier ou d'effacer une ligne refusée ; aucune donnée interdite dans le journal ; un visiteur non connecté est compté, jamais nommé.

## Lot 1 (suite) : assistant de discussion pour les visiteurs

> Exigence de Patrick du 25/12/2026 : « il faut un chat agent sur l'interface de la plateforme pour répondre aux questions des visiteurs ».

**Existant** (DT-029) : bulle `web/chat-aide.js` sur l'accueil, la page de connexion, les espaces et l'application ; moteur commun `communication/aide-en-ligne` ; `repondreVisiteur` dans #13. Mais un visiteur ne reçoit que des fiches, sans IA, et aucune fiche n'est en base : aujourd'hui, l'assistant ne peut répondre à rien.

**À faire** (on complète l'existant, pas de nouvel agent) :
1. Réponse par l'IA pour les visiteurs, uniquement à partir des fiches validées ; prix toujours lus dans la grille ; suite de la conversation comprise (« et pour un recruteur ? »).
2. Bulle aussi sur les pages d'inscription et des CGU, ordinateur et téléphone.
3. Orientation : chaque réponse mène à la bonne page (créer un compte, tarifs, certification).
4. Sans réponse sûre : l'assistant le dit, et propose de laisser la question et un moyen de contact à l'équipe ; jamais de réponse inventée.
5. Console : fiches (ajouter, corriger, valider), questions sans réponse, transformation d'une question en fiche en un clic.
6. Protection : limite par adresse IP et plafond de dépense IA du jour, repli sur les fiches sans IA ; coordonnées masquées avant l'IA ; le visiteur ne peut ni obtenir les données d'un candidat ni changer les consignes de l'assistant.
7. Agent #28 : nombre de conversations, questions les plus posées, visiteurs qui s'inscrivent après avoir discuté.

L'envoi à l'IA de la question d'un visiteur est un fait à donner à l'Agent #19 pour la politique de confidentialité.

Contrôle : 50 questions réelles de visiteurs (français courant, fautes, langage SMS), réponse attendue écrite avant ; 15 questions pièges (prix négocié, données d'un candidat, consignes détournées, sujet étranger) ; aucune réponse fausse admise, « je ne sais pas » admis ; IA coupée = l'assistant répond encore avec les fiches.

## Décisions du chef de projet (25/12/2026)

Choix techniques pris sans attendre une question ; Patrick peut en retirer un d'un mot.

| N° | Décision | Lot |
|---|---|---|
| 1 | Recherche trop précise : âge exact jamais affiché ; une recherche qui ne laisse qu'un ou deux profils le signale et masque les critères les plus identifiants | 2 |
| 2 | Aspiration de la CVthèque : plafond de recherches et de profils vus par jour et par compte (réglable en console), alerte #28 | 2 |
| 3 | Arrêt d'urgence en console, séparément pour paiements, IA, inscriptions et révélations ; chaque usage noté au journal | 1 |
| 4 | Alerte au titulaire du compte par email : connexion depuis un nouvel appareil ou un nouveau pays | 1 |
| 5 | Perte de l'adresse email : récupération du compte (détail : « Connexion des comptes et accès du super-administrateur ») | 1 |
| 6 | Faux document découvert après coup : retrait de la certification, recruteurs ayant révélé le profil prévenus, page du code QR passée à « non valable » | 3 |
| 7 | Demande d'accès ou de suppression des données par un candidat : export et effacement depuis la console, preuve gardée | 3 |
| 8 | Réclamations : un canal unique, un numéro de dossier et un délai de réponse suivis en console | 3 |
| 9 | Sauvegarde : restauration réellement essayée avant l'ouverture, pas seulement configurée | 6 |

Les points 4 à 8 sont d'abord vérifiés dans le code : ce qui existe déjà est réutilisé.

**Décisions issues de l'étude des plateformes pilotées par l'IA** (25/12/2026, `docs/etudes/EliteJob_Etude_Plateformes_IA.pdf`) :

| N° | Décision | Lot |
|---|---|---|
| 10 | Architecture confirmée : une application modulaire, un superviseur (#23) et des agents spécialisés, un journal central (#28), PostgreSQL. Moteur de recherche séparé seulement si une recherche dépasse 1 seconde ou vers un million de profils | — |
| 11 | Consigne « ignorer les ordres contenus dans un document » dans toutes les tâches IA ; elle manque à toutes les lectures de certification (pièce d'identité, CV, diplôme, attestation, casier, RCCM, IFU), à l'analyse du CV, à la compatibilité et au filtre des commentaires. **Premier correctif du lot 1** | 1 |
| 12 | Test automatique sur toutes les routes : lire ou modifier le dossier d'un autre en changeant un identifiant est refusé (leçon McHire) | 1 |
| 13 | Dépendances : versions figées, contrôle à chaque envoi, délai avant toute mise à jour, aucun intermédiaire IA tiers (leçon Mercor) | 1 |
| 14 | CV piégé : texte invisible détecté, écarté et signalé avant toute lecture par l'IA (leçon HackerRank) | 2 |
| 15 | Chaque conclusion de l'IA enregistrée avec sa preuve (extrait du document, champ, confiance) | 3 |
| 16 | 50 dossiers fictifs rejoués à chaque changement de modèle ou de consigne ; stabilité mesurée sur plusieurs passages | 3 |
| 17 | Vérification à la source avant la lecture par l'IA quand elle existe : e-justice.ci (casier), Verifdiploma (diplômes), Smile ID (identité), code QR du casier burkinabè. Conditions d'accès et tarifs à confirmer | 3 |

## Connexion des comptes et accès du super-administrateur (lot 1)

> Exigence de Patrick du 25/12/2026 : le super-administrateur se connecte par une adresse comme `elitejob.online/admin`.

1. **Adresse `/admin`** : elle ouvre la console existante (`web/console.html`) ; l'ancienne adresse `/console.html` n'est plus servie. Aucun lien vers elle dans les pages publiques, page non indexée. L'adresse n'est pas une protection : elle se devine.
2. **Protection de `/admin`** : code par email puis application d'authentification, 5 essais, session de 2 heures (déjà codés) ; à ajouter : limite par adresse IP, alerte email à chaque connexion et à chaque série d'échecs, codes de secours à usage unique en cas de perte du téléphone. Application d'authentification activée dès la mise en ligne, avant toute annonce de l'adresse.
   - **Empreinte biométrique** (exigence de Patrick du 25/12/2026 : « authentification 2FA ou empreinte biométrique ») : clé d'accès WebAuthn, empreinte ou visage vérifiés par l'appareil. L'empreinte ne quitte jamais l'appareil ; la base ne garde que la clé publique (une table, migration à soumettre). Elle remplace les deux codes ; l'email et l'application d'authentification restent le second chemin. Vérification de l'utilisateur exigée, défi à usage unique, domaine contrôlé.
   - Au moins deux appareils enregistrés pour le super-administrateur ; ajout ou retrait d'un appareil seulement après une double vérification, avec alerte email. La double vérification est obligatoire pour toute l'équipe : aucun accès à la console sans elle.
3. **Équipe** : même adresse, chacun ne voit que ce que ses droits permettent ; seul le super-administrateur gère l'équipe et les prix.
4. **Candidats et recruteurs** : pas de mot de passe (code par email). « Rester connecté 30 jours sur cet appareil », décoché par défaut ; liste des appareils et déconnexion à distance (sessions suivies en base). Jamais pour la console.
5. **Nouveau code demandé** pour changer d'email ou de téléphone et pour révéler un candidat, même sur un appareil mémorisé.
6. **Email perdu** : code sur le WhatsApp déjà confirmé ; sinon pièce d'identité contrôlée par l'équipe. Ancien email prévenu, action notée au journal.
7. **Code non reçu par email** : second envoi possible par WhatsApp, une fois le compte Meta ouvert.

**Limite des tentatives de connexion en échec** (exigence de Patrick du 25/12/2026)

Déjà codé : 5 essais par code, 5 codes par heure et par compte, 5 essais sur le code de l'application (console, migration 45). Manquent : un total par jour, le comptage par adresse IP, un message clair, et une protection contre le blocage d'un compte par un tiers.

| Situation | Candidat et recruteur | Console |
|---|---|---|
| 5 échecs sur un compte depuis la même adresse IP | Attente de 15 minutes, puis 1 heure, puis 24 heures en cas de récidive | Attente de 1 heure, puis 24 heures |
| Échecs sur un compte en 24 heures, toutes adresses | 20 : aucun nouvel appareil accepté pendant 24 heures | 10 : codes refusés pendant 24 heures ; empreinte et code de secours restent possibles |
| 30 échecs en 1 heure depuis une même adresse IP, tous comptes | Adresse bloquée 1 heure | Adresse bloquée 24 heures |

- Un appareil mémorisé n'est jamais bloqué par les échecs d'un autre : un tiers ne peut pas fermer le compte d'un client. La limite de 5 codes par heure est comptée par compte et par adresse IP, avec un plafond de 20 codes par jour et par compte.
- Seuls les échecs comptent par adresse IP : sur mobile et en cybercafé, beaucoup de clients partagent la même.
- L'essai est compté avant la vérification : des essais simultanés ne passent pas à côté.
- Message : nombre d'essais restants, puis durée d'attente ; il ne dit jamais si l'adresse email a un compte.
- Titulaire prévenu par email au premier blocage du jour ; blocage noté au journal (#28) ; série sur la console : alerte immédiate au super-administrateur.
- Déblocage depuis la console, avec motif noté. Seuils réglables en console par le super-administrateur, jamais désactivables.

**Secrets jamais en clair, toujours vérifiés par le serveur** (exigence de Patrick du 25/12/2026)

La règle vaut pour tout ce qui ouvre un accès : codes, liens, clés, jetons de session, codes de secours, et un mot de passe s'il y en avait un jour.

| Élément | État au 25/12/2026 |
|---|---|
| Codes de connexion (candidat, recruteur, console) | Conforme : empreinte HMAC en base, vérifiée par le serveur |
| Code du téléphone et nouvel email du recruteur | Conforme : empreinte seule |
| Clé de l'application d'authentification | Conforme : chiffrée (AES-256-GCM) |
| Sessions | Conforme : jeton signé, contrôlé à chaque appel |
| **Code du téléphone et du WhatsApp du candidat** | **Défaut : en clair dans `verifications_contact.valeur`** |
| **Lien de confirmation de l'email du candidat** | **Défaut : jeton en clair dans la même colonne** |
| **Compteur d'essais du code du candidat** (`incrementerTentativesVerification`) | **Défaut : lecture puis écriture séparées ; des essais simultanés peuvent dépasser 5** |
| Envois simulés (développement) | À corriger : le code est écrit dans les logs ; interdit hors tests, même si `NODE_ENV` est mal réglé |

**Deuxième correctif du lot 1** (après la protection contre les documents piégés) : empreinte HMAC à la place du code et du lien, essai compté par une seule fonction de la base avant la vérification, comparaison à temps constant, code de 6 chiffres au lieu de 5. Migration à soumettre ; la table est vide, aucune reprise de données.

- Le navigateur ne vérifie jamais un secret ; il contrôle seulement la forme (6 chiffres) et envoie au serveur.
- HTTPS obligatoire, HSTS ; aucun code ni jeton dans une adresse enregistrée par les logs.
- Codes de secours : empreinte seule, montrés une fois.
- Si un mot de passe était ajouté un jour : Argon2id avec un sel par compte, jamais lisible ni renvoyé, même par l'équipe.

Contrôle : après chaque parcours, un test cherche dans toute la base et dans les logs les codes et liens envoyés, et ne doit en trouver aucun ; 200 essais simultanés, 5 examinés au plus.

Contrôle : `/admin` ouvre la console et `/console.html` répond « introuvable » ; un candidat, un recruteur ou un visiteur n'y obtient rien ; chaque seuil du tableau est atteint puis dépassé, y compris par 200 essais simultanés ; le client sur son appareil mémorisé entre pendant qu'un tiers est bloqué ; un appareil déconnecté à distance perd l'accès aussitôt ; un code de secours ne sert qu'une fois. Empreinte : appareil inconnu, défi rejoué, autre domaine et appareil retiré sont refusés ; aucune donnée biométrique en base ; essai réel sur un téléphone Android et un ordinateur.

## Bonus de certification offert par l'administrateur (lot 3)

> Règle de Patrick du 25/12/2026 : l'administrateur recherche un candidat sur son tableau de bord et lui offre un bonus pour un type de certification. Le bonus apparaît sur le tableau de bord du candidat, qui reçoit aussi un email. Un candidat certifié Bronze qui souhaite passer Argent peut utiliser ce bonus. (Remplace la première version, où l'administrateur lançait lui-même la vérification.)

Aujourd'hui : la base sait enregistrer un service offert (`fn_admin_offrir_service` : super-administrateur seul, motif obligatoire, journalisé), mais sans écran, sans bonus en attente et sans ouvrir le niveau. On part de cette fonction.

1. **Administrateur** : recherche du candidat (nom, email, téléphone), fiche avec niveau payé et niveau validé, bouton « Offrir un bonus », type de certification (Bronze, Argent, Or, Diamant), motif obligatoire, date de fin (12 mois proposés).
2. **Candidat, tableau de bord** : carte « Certification Argent », montant réel barré puis **0 FCFA** (règle de Patrick du 25/12/2026), mention « Bonus offert », date de fin, bouton « Utiliser mon bonus ». Montant barré = ce que ce candidat paierait sans le bonus, lu dans la grille au moment de l'affichage : prix entier sans certification, différence s'il a déjà un niveau. Même affichage sur la page de paiement et dans l'email. Lecteur d'écran : « 0 FCFA au lieu de… ». **Prix affiché** (règle de Patrick du 25/12/2026) : le montant réel barré, puis « 0 FCFA ». Le montant réel est ce que ce candidat aurait payé : prix du niveau moins le niveau déjà payé, lu dans la grille de son pays au moment de l'affichage. Même affichage dans l'email, la liste des niveaux et le récapitulatif avant utilisation. Un lecteur d'écran annonce « au lieu de … ».
3. **Candidat, email** : envoyé à l'attribution, avec le lien vers son espace ; rappel avant la fin de validité. Le bonus reste visible si l'email échoue.
4. **Utilisation** : décidée par le candidat seul. Elle ouvre le niveau à 0 F, puis il dépose ses pièces ; contrôles et refus identiques à ceux d'un candidat payant.
5. **Page de paiement** : si le candidat s'apprête à payer un niveau pour lequel il a un bonus, le bonus lui est proposé d'abord.
6. **Règles du bonus** : personnel, un seul usage, pour le niveau indiqué ; ni argent, ni avoir, ni remboursement. Refusé si le candidat a déjà ce niveau ou un niveau supérieur. L'administrateur peut le retirer tant qu'il n'est pas utilisé.
7. **Hypothèses retenues** : pour un candidat sans certification, un bonus Argent couvre aussi le Bronze, comme l'achat d'Argent ; une fois utilisé, le niveau compte comme payé et le candidat règle la différence pour monter encore.
8. **Droit** `certification.offrir` : super-administrateur, puis les membres qu'il désigne, avec un plafond mensuel par membre.
9. **Comptabilité** : 0 F encaissé, valeur égale au montant barré le jour de l'utilisation, à part dans « services offerts » ; suivi des bonus donnés, utilisés, expirés.
10. **Trace** au journal (#28) : attribution, email, utilisation, retrait. Jamais visible du recruteur.

Migration à soumettre. Contrôle : candidat Bronze avec bonus Argent, passage à Argent sans paiement ; second usage refusé, même par 20 clics simultanés ; bonus d'un autre candidat, expiré ou retiré refusé ; mauvaise pièce toujours refusée ; membre sans le droit refusé ; recettes inchangées ; affichage aux 4 largeurs.

## Bonus pour des investisseurs, des amis ou d'autres invités

> Précision de Patrick du 25/12/2026 : le bonus est nécessaire pour faire évaluer la plateforme par des investisseurs qui veulent vérifier le parcours candidat ou recruteur, ou pour l'offrir à des amis.

1. **Deux façons d'évaluer** : essai libre sur la base de démonstration séparée (décision du 10/12/2026, `supabase/demo/`), avec des données inventées et des pièces fictives fournies ; parcours réel avec un bonus sur la plateforme ouverte.
2. **Côté recruteur** : même bonus pour la certification d'entreprise et pour un abonnement (niveau et durée choisis par l'administrateur, quota de révélations compris), affiché à 0 FCFA avec le montant réel barré, et annoncé par email. Contrôles identiques : la certification exige toujours un vrai IFU, donc un investisseur sans entreprise immatriculée fait ce parcours sur la base de démonstration.
   - **Parcours candidat à vérifier** : inscription, bonus, dépôt des pièces, certification, profil visible, offres recommandées.
   - **Parcours recruteur à vérifier** : inscription, bonus, certification d'entreprise, recherche à filtres, profils anonymes, révélation, offre publiée.
   - Contrôle : les deux parcours joués de bout en bout à 0 FCFA avant toute invitation, sur ordinateur et sur téléphone.
3. **Type choisi à l'attribution** : « Cadeau » (ami, partenaire : vrai compte, visible et compté comme les autres, bonus à part des recettes) ou « Évaluation » (investisseur, testeur). **Comptes d'évaluation marqués** : exclus de la CVthèque réelle, des recommandations et de tous les chiffres d'activité ; date de fin, puis suppression des pièces.
4. **Chiffres montrés à un investisseur** : bonus et essais toujours séparés des clients payants et des recettes ; export daté depuis la console.
5. **Étiquette « Démonstration »** visible sur chaque page de la base de démonstration.
6. **Condition** : une préproduction en ligne. À avancer juste après le lot 3 si Patrick l'accepte (l'ordre du plan ne bouge qu'avec son accord).

**À trancher par Patrick** : recours humain sur un rejet définitif (aujourd'hui 100 % IA sans réexamen, DT-053) ; budget des vérifications à la source, sur devis.

**Revue de début de lot** : avant de coder, chaque lot est relu du point de vue du candidat, du recruteur, de l'équipe et du fraudeur ; les manques trouvés sont apportés avec leur solution, dans le rapport.

## Lot 5 : audit de sécurité

Placé après le dernier lot de code, pour auditer ce qui sera vraiment mis en ligne, et avant la mise en ligne.
Reprend aussi les points déjà notés dans `SECURITE_A_TRAITER_EN_FIN_DE_PROJET.md`.

**Passage A, sur le code et la base (lecture seule)**
1. Connexion : codes par email, sessions, application d'authentification, blocage d'un compte par un tiers.
2. Droits : un candidat, un recruteur ou un membre de l'équipe ne peut ni lire ni modifier ce qui n'est pas à lui.
3. Anonymat : aucune donnée d'identité dans les réponses de l'API avant révélation, recherche à filtres comprise.
4. Paiement : fausse notification, montant modifié, rejeu, service sans paiement.
5. Pièces d'identité et casier : espace privé, liens temporaires, suppression.
6. IA : CV piégé contenant des instructions, données envoyées au fournisseur, dépense provoquée.
7. Base : RLS, droits des fonctions, clé du serveur.
8. Secrets et dépendances : dépôt et son historique, paquets vulnérables.

**Passage B, sur la préproduction (lot 6)** : droits AWS, coffre de secrets, en-têtes, limites d'appels, contenu des logs, essais d'intrusion sur notre seule préproduction, avec des données fictives.

**Livrables** : rapport PDF ici et sur GitHub, défauts classés par gravité et preuve pour chacun ; corrections avec un test chacune ; nouveau contrôle après correction.

**Condition pour ouvrir** : aucun défaut critique ou important restant.

## Contrôle de chaque lot

1. Test écrit avant le code, puis suite complète, types et lint.
2. Casses volontaires et rejeu sur un vrai PostgreSQL.
3. Relecture par un second regard.
4. Fiche de suivi à jour, rapport d'exécution, puis lot suivant seulement si tout est vert.

Accord de Patrick demandé pour : une règle métier, une dépense, un envoi dans Supabase, la mise en ligne.

## Risques suivis

| Risque | Action |
|---|---|
| Comptes Meta, Brevo et PayDunya au nom de Patrick, délais externes | À ouvrir pendant les lots 1 à 4 |
| Aucune CGU publiée : aucune inscription possible | Textes soumis pendant le lot 3 |
| Supabase gratuit : mise en pause, pas de sauvegarde automatique | Offre payante avant le premier client |

## Suivi

| Étape | État |
|---|---|
| Corrections de l'audit du 25/12 | Fait, migration à envoyer |
| T1 : métiers et diplômes | Fait, liste à relire |
| Étude des plateformes pilotées par l'IA | Fait, huit décisions inscrites au plan |
| Lot 1 : socle | Prêt à démarrer, attend le « go » |
| Lots 2 à 6 | À faire |
