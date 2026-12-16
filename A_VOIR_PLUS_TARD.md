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
  d'acceptation est gardée sans le lien vers la personne, ou supprimée avec elle (question pour l'Agent #19 et le juriste).
- **Garantie en base « aucun candidat sans acceptation »** (16/12/2026). Aujourd'hui seule `fn_creer_compte_candidat`
  crée un compte (et le verrou de #22 refuse l'IA sans acceptation). Un déclencheur différé l'imposerait à toute
  insertion, mais casse les 20+ tests qui insèrent un candidat directement : à faire en adaptant ces tests.
- **Acceptation des CGU par les recruteurs** (16/12/2026). La table la prévoit (`compte_recruteur_id`), la fonction de
  création de compte recruteur viendra avec l'Agent #6.
- **Kimi K3 en secours** (16/12/2026). Pas de route de secours chez un autre fournisseur tant que le nom exact du modèle,
  l'adresse de l'API et sa politique de données ne sont pas vérifiés ; la colonne `modele_secours` est prête.
- **Seuil de confiance de l'escalade** (16/12/2026) : 0,7 par défaut, à ajuster après les premiers vrais essais.
- **Bascule des vérificateurs #1 à #4 et du scoreur sur le routeur** : étape 2 du plan.
- **Case d'accord sur l'écran d'inscription** (16/12/2026, demande du fondateur). Une case « J'ai lu et j'accepte les CGU »
  (lien vers le texte de la version en vigueur), jamais cochée d'avance ; le bouton « Créer mon compte » reste grisé tant
  qu'elle n'est pas cochée. Le serveur refuse de toute façon un compte sans acceptation (`fn_creer_compte_candidat`).
  Même principe pour le non-remboursement avant un paiement. À faire avec l'écran d'inscription.

## Décisions en attente

- **DT-011, point 3** (12/12/2026) : garder ou retirer la relecture des textes juridiques par un conseil local avant
  la mise en production réelle. Recommandation : la garder, avant les vrais paiements seulement (l'audit de
  l'agrégateur n'est pas bloqué). **Décision du fondateur.**
- **Traitement des anomalies de paiement** (10/12/2026) : voir `CLAUDE.md` §7 point 12 et DT-021 (avoirs).
