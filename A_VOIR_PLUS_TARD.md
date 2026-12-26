# À faire / à voir plus tard

> Règle du fondateur (12/12/2026) : tout élément de réajustement rencontré en chemin est noté ici, **pas dans le plan**.
> Le plan (`ARCHITECTURE.md` §7) garde son ordre ; un point de ce fichier n'y entre qu'avec l'accord du fondateur.
> Chaque entrée : date, origine, ce qu'il faut faire ou décider, et l'étape du plan concernée si elle existe.
> Jamais de clé API, jeton ni donnée personnelle dans ce fichier.

## Site public et parcours utilisateur

- **Pages exigées par l'agrégateur pour son audit** (12/12/2026). Les agrégateurs demandent le lien de la plateforme
  et l'auditent avant d'ouvrir le compte marchand. Pages à prévoir : Tarifs (lus dans la grille, jamais recopiés),
  CGU/CGV, Mentions légales, Confidentialité, Non-remboursement et avoirs, Contact. Liées à l'étape 3 du plan
  (adaptateur de l'agrégateur réel). Le site actuel `elitejob.online` est une vitrine d'une page (dépôt `elitejob-site`).
  **15/12/2026** : brouillons Tarifs, CGU et Mentions légales dans `site-audit/` ; restent Confidentialité, Non-remboursement et avoirs, Contact.
- **Textes juridiques = travail de l'Agent #19** (12/12/2026, fondateur). Selon DT-011 : rédigés par l'agent lui-même,
  par pays, d'après le texte réel des 5 lois (ARTCI, CDP, APDP, CIL, HAPDP), sources tracées. L'Agent #19 n'est pas
  encore construit (seul le consentement de non-remboursement est codé).
- **Bannières flottantes d'appel à l'inscription** (12/12/2026). Sur la vitrine, légèrement modifiée : au clic, choix
  entre deux profils, **Candidat** ou **Recruteur**, qui mènent chacun à son inscription.
- **Tableaux de bord candidat et recruteur** (12/12/2026). Candidat : palier et visibilité, certification N1 à N4,
  offres recommandées, boutique, commandes, avoirs. Recruteur : certification de l'entreprise, abonnement et quota,
  recherche anonymisée, révélations, commandes, avoirs. Dépend de l'étape 4 (passerelle et authentification AWS).
  Questions à trancher le moment venu : adresse de l'application (`app.elitejob.online` proposé), authentification
  (Supabase Auth proposé, ou AWS Cognito).
- **Design futuriste en 3D** (12/12/2026, fondateur). Rien de classique : « un truc futuriste, en 3D, hyper
  impressionnant, que les gens crient en entrant sur la plateforme ». Dans la palette du `DESIGN_SYSTEM.md`, rapide et
  utilisable sur téléphone avec une version allégée. Maquette cliquable validée écran par écran avant le code, au
  moment où l'inscription et les tableaux de bord arriveront.
- **Espace mail intégré à la plateforme** (12/12/2026, idée du fondateur, non lancée) : géré depuis la console admin.

## Agrégateur de paiement

- **Choix toujours ouvert** (12/12/2026). Chariow abandonné (DT-018), SasPay écarté. Critères du fondateur : agréé
  BCEAO, **reversement le plus rapide possible** (ne pas financer la trésorerie de l'agrégateur). Lancement CI et SN
  d'abord. InTouch en tête (agréé BF et CI), puis PayDunya, puis CinetPay. Comparatifs dans les notes du projet.
- **Société au Burkina Faso** (12/12/2026). Structure attendue la semaine du 14/12/2026, immatriculée au Burkina Faso
  alors que le lancement vise CI et SN : demander par écrit aux agrégateurs s'ils acceptent une société burkinabè pour
  encaisser en CI et au SN. Wave Business fonctionne par pays (un compte BF n'encaisse pas en CI/SN).
- **Informations société pour les pages d'audit** : raison sociale, RCCM, IFU, adresse, e-mail et téléphone publics,
  à fournir par le fondateur une fois la structure créée.

## Étape 1 (CGU et routeur IA, 16/12/2026)

- **Purge des candidats (CV gardé 2 ans) et acceptations des CGU** (16/12/2026). Une acceptation des CGU est en ajout
  seul et bloque la suppression du candidat (`on delete restrict`). Quand la purge sera codée : décider si la preuve
  d'acceptation est gardée sans le lien vers la personne, ou supprimée avec elle (question pour l'Agent #19, puis validation par le fondateur).
- **Garantie en base « aucun candidat sans acceptation »** (16/12/2026). Aujourd'hui seule `fn_creer_compte_candidat`
  crée un compte (et le verrou de #22 refuse l'IA sans acceptation). Un déclencheur différé l'imposerait à toute
  insertion, mais casse les 20+ tests qui insèrent un candidat directement : à faire en adaptant ces tests.
- **Acceptation des CGU par les recruteurs** (16/12/2026). La table la prévoit (`compte_recruteur_id`), la fonction de
  création de compte recruteur viendra avec l'Agent #6.
- **Kimi K3 en secours** (16/12/2026). Pas de route de secours chez un autre fournisseur tant que le nom exact du modèle,
  l'adresse de l'API et sa politique de données ne sont pas vérifiés ; la colonne `modele_secours` est prête.
- **Seuil de confiance de l'escalade** (16/12/2026) : 0,7 par défaut, à ajuster après les premiers vrais essais.
- ~~**Bascule des vérificateurs #1 à #4 et du scoreur sur le routeur** : étape 2 du plan.~~ Faite le 17/12/2026 (le scoreur reste à brancher dans #10).
- **Case d'accord sur l'écran d'inscription** (16/12/2026, demande du fondateur). Une case « J'ai lu et j'accepte les CGU »
  (lien vers le texte de la version en vigueur), jamais cochée d'avance ; le bouton « Créer mon compte » reste grisé tant
  qu'elle n'est pas cochée. Le serveur refuse de toute façon un compte sans acceptation (`fn_creer_compte_candidat`).
  Même principe pour le non-remboursement avant un paiement. À faire avec l'écran d'inscription.

## Étape 2 (stockage des pièces et lecture des CV, 17/12/2026)

- **CV en PDF scanné** (17/12/2026). Un PDF fait d'images n'a pas de texte : il est déclaré « CV illisible » et le
  candidat renvoie un PDF ou un Word avec du texte. Plus tard, si c'est fréquent : convertir les pages en images et
  les faire lire par le modèle de vision (coût IA à chiffrer).
- **Pièces envoyées en PDF** (17/12/2026). Diplômes, attestations et casier sont acceptés seulement en photo (JPEG, PNG,
  WebP), car le modèle de vision ne lit pas un PDF. Si les candidats ont surtout des scans en PDF, ajouter la
  conversion de la première page en image.
- **Fiche des pièces en base** (17/12/2026). Aujourd'hui une pièce est retrouvée par son chemin (candidat, type, nom
  unique). Une table des dépôts (qui, quand, quel type, statut de lecture) sera utile pour l'espace candidat et la
  console : migration à proposer avec l'écran d'envoi.
- **Durée de conservation des pièces** (17/12/2026). Les pièces suivent la règle des 2 ans des CGU ; leur suppression
  sera faite avec la purge des candidats.
- **Alertes `npm audit` sur les outils de développement** (17/12/2026) : eslint et ses dépendances (cross-spawn,
  semver), non embarqués dans la plateforme. Mettre à jour ces outils lors d'un prochain lot.

## Envoi SMS et email (17/12/2026)

- Niger : l'API SMS d'Orange n'y est pas proposée ; prévoir un second fournisseur pour ce pays.
- Orange : les SMS vers les autres réseaux (Moov, Telecel…) demandent une mise sur liste blanche ; le nom d'expéditeur « Elite Job » doit être validé par Orange.
- Brevo : authentifier le domaine d'envoi (SPF, DKIM) avant les vrais envois, sinon les emails tombent en indésirables.
- `ELITEJOB_URL_PUBLIQUE` : à régler quand le site aura son adresse définitive (obligatoire en production).
- Vrai canal WhatsApp : aucun fournisseur choisi ; le code part par SMS sur le même numéro.
- Suivi des envois (accusés de réception Orange, rebonds Brevo) : non branché.

## Écran d'envoi des pièces (17/12/2026, DT-024)

- Connexion du candidat : le lien personnel de 7 jours remplace un compte en attendant l'écran d'inscription ; à remplacer par une vraie connexion.
- Envoyer le lien automatiquement après la vérification de l'email (`envoyerLienDepotPieces` existe, pas encore appelé par l'étape 0).
- Traitement synchrone : passer par une file d'attente (et un écran « vérification en cours ») si les analyses dépassent quelques minutes.
- Fichiers déposés mais jamais soumis : prévoir une purge de l'espace privé.
- Hébergement de `web/` (site statique) et déploiement de la fonction Lambda : à décider au moment de la mise en ligne ; le fondateur définit `ELITEJOB_SECRET_JETONS`.
- Seuil de netteté (60) à ajuster avec des photos prises sur de vrais téléphones.
- Liens vers les CGU et les mentions légales en bas de l'écran.

## Analyse de CV (17/12/2026, DT-025)

- Seuils de séniorité (3 ans, 8 ans) : hypothèse à faire valider par le fondateur.
- Lancer `analyserCv` automatiquement quand un CV est soumis (écran d'envoi des pièces) et ajouter la route du diagnostic gratuit (`GET /candidats/:id/diagnostic-cv`, BACKEND_SPEC §4) avec son écran.
- Expériences et diplômes lus dans le CV : non conservés en base (seuls secteurs, compétences, score et séniorité le sont) ; à revoir si le Matching en a besoin.
- Secteurs en texte libre : à rapprocher des 25 secteurs prévus pour #24.

## Filtre des commentaires (17/12/2026, DT-026)

- Console de relecture humaine des commentaires `en_attente_validation` (droit à créer).
- Livraison des commentaires au candidat : seulement le statut `ok`.
- Volet « falsifications de documents » de l'Agent #7 : à concevoir (aujourd'hui, les vérificateurs #1 à #4 signalent les indices visibles).
- Ajuster la liste des mots bloqués d'après les vrais commentaires (faux blocages).

## Certification des recruteurs (17/12/2026, DT-027)

- Colonnes d'identité du recruteur (nom, prénoms, lien vers sa pièce lue par #1a) dans `comptes_recruteurs` : proposition de schéma à faire au fondateur.
- Vérification de l'IFU en ligne (DT-037) : tester depuis le serveur, une fois en ligne, les pages officielles du Burkina (DGI), de Côte d'Ivoire (e-impots) et du Sénégal (e-ninea) ; si l'une exige JavaScript ou change de formulaire, écrire un adaptateur pour ce pays. Trouver les pages du Mali et du Niger (découverte automatique prévue).
- Revérification mensuelle de l'IFU (`ifu_derniere_verif`) : tâche planifiée à écrire.
- Acceptation des CGU recruteurs à l'inscription (DT-017) : non modélisée.
- Écran d'envoi des documents de l'entreprise (comme `web/depot-pieces.html`).

## Rédaction payante (17/12/2026, DT-028)

- Correction de cohérence à 1 000 F (`corrections_cv`, statut `en_attente_correction`) : qui corrige (le candidat ou #15) et comment, à préciser.
- Export du document rédigé en PDF ou Word, à la charte (navy, or, Inter).
- Écran candidat : choisir le document, l'offre, puis télécharger.
- Retouche gratuite après livraison : à décider (aujourd'hui, une rédaction par paiement).

## Aide en ligne (17/12/2026, DT-029)

- Valider les fiches de `docs/FAQ_A_VALIDER.md` (fondateur), puis les charger en base.
- Console : créer, valider, retirer une fiche ; lire les questions ouvertes (droit à créer).
- Écran de l'assistant (bulle d'aide sur le site candidat et recruteur).
- Rapprochement des questions : racine grossière (5 premières lettres) ; à affiner d'après les vraies questions.

## Pack RH (17/12/2026, DT-030)

- Limite d'usage des conseils gratuits (#26a) par candidat et par jour, pour maîtriser le coût IA.
- Lecture d'un lien d'offre externe pour la simulation (capacité d'extraction de #24).
- Écrans : conseils, déroulé de la simulation (une question à la fois), rapport final téléchargeable.

## Statistiques (17/12/2026, DT-031)

- Satisfaction (#18) : aucune donnée encore ; prévoir une note après une rédaction, une simulation ou une embauche signalée.
- Écrans : compteurs sur l'espace candidat, tableau de bord dans la console du fondateur.
- Recettes : `montant_du` est compté tel quel ; vérifier à la mise en ligne la part réglée par avoir (`montant_avoir`).

## Supervision (17/12/2026, DT-032)

- Alerte au fondateur (email par #16) quand la plateforme passe en surcharge.
- Montant du plafond de dépense IA par jour : à fixer par le fondateur (variable du serveur).
- Seuils d'alerte (30 % d'échecs sur 5 appels par tâche, 50 % sur 10 appels au total) à revoir avec le vrai trafic.

## Présence des employeurs (17/12/2026, DT-033)

- Brancher #5 après une validation N3 (#23) et garder l'indicateur (colonne ou table, migration à proposer).
- Clé Tavily (`TAVILY_API_KEY`, facultative, quota gratuit sans carte) à définir par le fondateur sur le serveur (DT-039).
- Montrer l'indicateur au recruteur (« employeur vérifié en ligne ») sans jamais révéler l'identité du candidat.

## Recherche d'offres (17/12/2026, DT-034)

- Sites d'offres par pays (DT-038) : premiers essais réels des deux sites du Burkina et des sites découverts, une fois le service déployé ; certains sites peuvent exiger JavaScript.
- Déployer `lancer.ts` sur OCI (heure fixe lundi et jeudi, exemple `0 2 * * 1,4`), avec les variables du serveur.
- Lire un lien d'offre externe pour #26b (aujourd'hui : intitulé et description saisis à la main).
- Faire valider les catégories (`docs/CATEGORIES_OFFRES_A_VALIDER.md`), puis aligner les secteurs des profils candidats sur ce référentiel pour le matching (#10).
- Durée de garde des offres collectées sans date limite : 90 jours (hypothèse).
- `PLAN_RELANCE.md` ligne « Pas commencés » du tableau de synthèse : périmée, à remettre à jour.

## Juridique (17/12/2026, DT-035)

- Importer les 5 lois (CI, SN, ML, BF, NE) depuis leurs textes officiels (`importer.ts`), puis produire les brouillons de CGU et de confidentialité par pays.
- Validation des règles et des documents par le fondateur dans la console (décision du 17/12/2026 : pas d'avocat).
- Console : relecture des règles, cycle de vie des documents, passage d'un document publié vers `versions_cgu` (empreinte, clause IA) pour l'acceptation à l'inscription.
- Recherches web de nouvelles versions des lois : table de cache ; source : Tavily (DT-039).
- Découpage : une ligne du corps commençant par « Article 5 de la présente loi… » serait prise pour un nouvel article ; vérifier chaque import.
- Textes des lois (17/12/2026) : Côte d'Ivoire, seul le Journal officiel scanné est en ligne ; Mali et Niger (loi 2022-59 modifiée par la loi 2023-31), aucun texte officiel numérique trouvé. À charger depuis un fichier texte, ou lecture du scan par l'IA à prévoir. Vérifier si la loi malienne a été modifiée depuis 2013.
- Classement des articles fait à la main d'après la structure des textes (manifeste) : l'agent pourra reclasser un article.

## Activation des candidats (17/12/2026, DT-036)

- Espace candidat : bouton pour refuser ou reprendre ces messages (`noterConsentementMarketing(…, 'espace_candidat')`).
- Console : rédaction ou génération du brouillon, relecture, validation, annulation, bilan d'envoi.
- Envoi programmé (tâche planifiée) et heure d'envoi adaptée au pays.
- Un SMS avec le lien de désabonnement dépasse 160 caractères (deux SMS facturés) : envisager un lien court servi par Elite Job.

## Espaces candidat et recruteur (18/12/2026, DT-040)

- Écran d'envoi des documents de l'entreprise (RCCM, IFU) pour la certification #6 : le tableau de bord affiche seulement l'état de la certification.
- Route de notification de l'agrégateur (confirmation du paiement) : à écrire avec son adaptateur.
- Colonnes `consentement_non_remboursement` des candidats et entreprises : plus utilisées par les nouveaux comptes (DT-017) ; à archiver plus tard.
- Hébergement des pages `web/` et réglage de `ELITEJOB_URL_PUBLIQUE` ; page de la version des CGU publiée par #19 à l'adresse attendue.
- Bouton de désabonnement des relances dans l'espace candidat (voir DT-036 ci-dessus).

## Services des espaces et console (18/12/2026, DT-041 à DT-043)

- Analyse multi-CV : durée de conservation des résultats et des CV envoyés (rangés sous l'identifiant de l'analyse dans `pieces-candidats`) ; CV choisis avant paiement perdus après le passage par la page de paiement (à renvoyer).
- Simulation d'entretien : une page rechargée au milieu des questions ne retrouve pas la question en cours (aucune route ne la rend).
- Assistant d'aide des visiteurs : limiter le nombre de questions par adresse IP.
- Console : le super-administrateur qui perd son téléphone ne peut pas réinitialiser sa propre application depuis la console (procédure de secours à prévoir) ; publication du texte des CGU à l'adresse lue par les pages d'inscription (aujourd'hui seule l'empreinte est enregistrée).

## Paiement PayDunya (18/12/2026, DT-044)

- **25/12/2026** : le filtre « âge maximum » de la recherche de profils (T2b) est à donner à l'Agent #19 comme fait de la plateforme, pour les CGU recruteurs de chaque pays (règles sur l'âge à l'embauche non vérifiées).

- **25/12/2026 (DT-062)** : à essayer avec le vrai PayDunya avant l'ouverture : page rouverte tant qu'elle est en attente, page annulée ou expirée, second paiement. La tâche de relance ne relit pas les commandes déjà réglées : un second encaissement dont la notification se perd ne serait vu qu'au rapprochement.
- **25/12/2026 (DT-062), règle du fondateur** : une entreprise non certifiée peut prendre un abonnement, ne révèle aucun candidat et ne voit que des profils anonymes. Reste : la recherche de profils par filtres n'est pas codée (aujourd'hui, les profils ne s'affichent qu'à partir d'une offre publiée) : lot T2b, `docs/plans/2026-12-25-agents-tables-matching/2-PLAN_CORRECTION_TABLES_ET_MATCHING.md`.
- **25/12/2026 (DT-062)** : la règle « un numéro = un compte » porte sur l'IFU ; l'agrément d'une ONG n'est pas contrôlé de la même façon.

- Relance d'un paiement dont la notification s'est perdue : PayDunya ne retrouve un paiement que par son jeton, que la base ne garde pas encore (colonne à ajouter à `commandes`, migration à proposer). En attendant, seule la notification confirme.
- Format exact de la notification (formulaire ou JSON) à vérifier au premier essai dans le bac à sable : les deux sont lus.
- Niger : aucun agrégateur connu ne le couvre (PayDunya non plus).
- Barème de frais PayDunya à saisir dans la console quand le contrat est signé.

## Décisions en attente

- ~~**DT-011, point 3** : relecture par un conseil local~~ — **tranché le 17/12/2026** : pas d'avocat, validation par le fondateur.
- **Traitement des anomalies de paiement** (10/12/2026) : voir `CLAUDE.md` §7 point 12 et DT-021 (avoirs).

## Site et application (18/12/2026, DT-045)

- Les pages `cgu.html` et `mentions-legales.html` citées en bas des pages n'existent pas encore : elles seront servies quand l'Agent #19 publiera les textes validés.
- Emballage de l'application `web/app/` pour Android et iOS (Capacitor) : à faire au moment de publier sur les boutiques (comptes développeur Google et Apple au nom du fondateur).
- Notifications sur le téléphone (offres recommandées) : possibles avec la PWA, à brancher après l'hébergement.
- Filtre par ville : fait sur les offres affichées ; à passer côté base si le volume grossit.

- **22/12/2026 (DT-061)** : coût estimé du journal IA au prix hors pointe de DeepSeek ; aux heures de pointe (1 h-4 h et 6 h-10 h UTC en semaine), le coût réel est double. À prendre en compte dans le plafond de dépense IA du jour (#20).

- **25/12/2026 (DT-063)** : importer la classification ESCO en français (fichier `occupations_fr.csv` à demander sur le site d'ESCO, envoyé par email) si trop de métiers de CV ne sont pas reconnus. Chaque métier de la liste porte déjà son groupe CITP-08.

- **25/12/2026, idée du fondateur** : un menu de la console pour gérer, par pays, l'adresse des sites officiels qui vérifient les entreprises et le document vérifié. **Placé par le fondateur juste après les corrections 34 à 37 et 26a** (petit plan à part, à valider avant de coder). La table `services_officiels` existe déjà (numéro fiscal ou registre du commerce) ; il manque l'écran, les fonctions d'administration, l'essai d'un site avant activation et l'historique. Attention : le code fait confiance à tout domaine enregistré dans cette table ; une adresse fausse pourrait certifier de fausses entreprises. Une adresse seule ne suffit pas si le site demande un captcha, un compte ou du JavaScript.

- ~~**25/12/2026 (DT-064)** : exception par site officiel qui n'affiche jamais l'activité d'une entreprise~~ : réglé le 25/12/2026 (DT-066), l'activité n'est plus exigée.
- **25/12/2026 (DT-064)** : reprise automatique des certifications d'entreprise restées en attente (site officiel injoignable) : aujourd'hui le recruteur relance lui-même.
- **25/12/2026 (DT-064)** : un abonnement renouvelé en avance commence tout de suite ; les jours restants de l'ancien ne sont pas ajoutés (comportement d'avant, non modifié).
- **26/12/2026 (DT-067)** : la lecture des diplômes d'un CV très long (20 000 caractères) prend environ 2,7 secondes en base, contre 0,3 avant ; environ 0,5 seconde pour un CV courant. Aucune fonction de l'application ne s'en sert encore : à accélérer au moment de la CVthèque.
