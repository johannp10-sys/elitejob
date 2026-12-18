# Elite Job — Comparatif des agrégateurs de paiement (15/12/2026)

Critères du fondateur : agréé BCEAO, reversement le plus rapide possible, lancement Côte d'Ivoire et Sénégal d'abord, société immatriculée au Burkina Faso, montant fixé par la plateforme (panier, palier en différence), pas de carte bancaire liée en ligne.

## Recommandation
1. **InTouch** en premier : agréé BCEAO au Burkina (là où la société sera immatriculée), en Côte d'Ivoire, au Mali et au Sénégal. Inscription par formulaire de contact, tarif sur devis.
2. **PayDunya** en second : 6 pays UEMOA (BF, CI, SN, ML, BJ, TG), inscription en ligne, documentation développeur et environnement de test. Tarif non publié.
3. **CinetPay** à écarter pour l'instant : cyberattaque de septembre 2025, reversements bloqués des mois chez certains partenaires, litige judiciaire en cours. Contraire au critère « reversement rapide ».

Aucun des trois ne publie ses frais officiels : il faut un devis écrit. Aucun ne demande de carte bancaire au marchand : l'argent est reversé sur un compte bancaire ou Mobile Money.

## Tableau

| | InTouch | PayDunya | CinetPay |
|---|---|---|---|
| Agrément BCEAO (liste au 31/01/2026) | EP au Burkina, Mali, Togo, Guinée-Bissau ; presse (05/2025) : EME au Sénégal, EP en Côte d'Ivoire | « DUNYA Digital Payment », EP en Côte d'Ivoire et au Sénégal : ce sont les filiales de PayDunya (confirmé le 18/12/2026 ; agrément Sénégal EPSN.001/2025). Pas d'agrément au Burkina ni au Mali ; Bénin et Togo en cours | « CINETPAY AFRICA », EP en Côte d'Ivoire |
| Pays marchands | 27 pays annoncés, dont BF, CI, SN, ML | BF, CI, SN, ML, BJ, TG | Zone UEMOA, fort en CI |
| Moyens de paiement | Mobile Money (Wave, Orange Money, Free…), cartes | Orange Money, Wave, MTN, Moov, Free, cartes… | Orange Money, MTN, Moov, Wave, cartes |
| Frais (source secondaire, blog Kolonell 07/2026) | ≈ 2 % ; sur devis | ≈ 2 à 3 % + ≈ 1 % au retrait | ≈ 2,5 à 3,5 % + ≈ 1 % au retrait |
| Délai de reversement | J+2 (blog) | 72 h ouvrées max. dans la même zone (blog 11/2026) | J+2 annoncé ; bloqué des mois pour certains en 2025 |
| Inscription | Formulaire de contact, pas d'inscription libre | Compte « Business » en ligne : registre du commerce, identifiant fiscal, pièce d'identité + photo de la personne avec la pièce | Compte marchand en ligne |
| API, test | WebPayment, PayLink, API ; documentation non publique | API, notifications, environnement de test (Sandbox) | API documentée ; notification sans statut (il faut interroger le statut) |
| Risque | Faible connu | Faible connu | Élevé : cyberattaque 09/2025, dette envers DPay, enquête au Sénégal |

## Questions à poser par écrit (InTouch et PayDunya)
1. Acceptez-vous une société immatriculée au Burkina Faso pour encaisser en Côte d'Ivoire et au Sénégal ? Sinon, que faut-il ?
2. Frais par moyen de paiement et par pays, frais de retrait, frais d'ouverture.
3. Délai de reversement et moyens de reversement (banque, Mobile Money).
4. L'API accepte-t-elle un montant libre fixé par notre plateforme, à chaque paiement ?
5. Les notifications de paiement sont-elles signées, et avec quelle méthode ?
6. Existe-t-il un environnement de test, et sous quel délai ?
7. Quelles pages et informations exigez-vous sur le site pour l'audit (CGU, tarifs, mentions légales, confidentialité, contact) ?
8. Documents exigés pour ouvrir le compte marchand.

## Sources
- BCEAO, liste des établissements de paiement agréés dans l'UMOA au 31/01/2026 : https://www.bceao.int/sites/default/files/2026-03/LISTE%20DES%20ETABLISSEMENTS%20DE%20PAIEMENT%20AGR%C3%89%C3%89S%20DANS%20L%E2%80%99UMOA%20au%2031%20janvier%202026.pdf
- Osiris, licences InTouch (05/2025) : https://www.osiris.sn/paiement-digital-intouch-decroche-des-licences-eme-edp-pour-dominer-l-espace.html
- InTouch, site officiel : https://www.intouchgroup.net/en
- TechCabal, CinetPay (01/02/2026) : https://techcabal.com/2026/02/01/cinetpay-cyberattack/
- Financial Afrik, entretien avec le DG de CinetPay (25/03/2026) : https://www.financialafrik.com/2026/03/25/entretien-exclusif-avec-daniel-dindji-directeur-general-de-cinetpay/
- Kolonell, comparatif des frais (31/07/2026, source secondaire) : https://kolonell.com/fr/blog/paydunya-vs-cinetpay-vs-intouch-frais-comparatif-2026
- Ibrahim Kamara, PayDunya au Sénégal (24/11/2026, source secondaire) : https://ibrahimkamara.com/blog/paydunya-senegal
- CartDNA, pays et moyens PayDunya : https://cartdna.com/shopify-payment-methods/paydunya
- Afriveille, réorganisation de PayDunya (filiales Dunya Digital Payment Sénégal SA et Côte d'Ivoire SA) : https://afriveille.com/paiements-digitaux-paydunya-se-reorganise-pour-saligner-sur-les-exigences-de-la-bceao/
- Le Tech Observateur, agrément EPSN.001/2025 : https://letechobservateur.sn/paydunya-et-intouch-ouvrent-une-nouvelle-ere-les-premieres-fintechs-officiellement-agreees-par-la-bceao/
- Les pages officielles de tarifs de PayDunya et CinetPay n'ont pas pu être lues d'ici.

## Pages préparées (dossier pages-audit/)
- tarifs.html (lit tarifs.json, qui doit être remplacé par l'API de la table grille_tarifaire ; montants indicatifs)
- cgu.html (CGU et CGV, avec non-remboursement et avoirs)
- mentions-legales.html
- style.css (palette du DESIGN_SYSTEM)
Propositions de ma part à valider dans les CGU : responsabilité limitée aux 12 derniers mois de paiements, réponse aux réclamations sous 15 jours, droit du Burkina Faso et tribunaux de Ouagadougou, renouvellement manuel des abonnements.
Restent à faire pour l'audit : Politique de confidentialité, page Contact. Validation par le fondateur avant les vrais paiements (DT-011).
