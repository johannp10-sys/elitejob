# Elite Job — Design System (Palette validée)

Palette retenue, extraite du prototype `version_definitive.html` et confirmée. Cohérente avec l'identité déjà utilisée dans le pitch investisseur (navy + or). À utiliser comme référence pour tout développement frontend.

## Couleurs

| Rôle | Couleur | Code hex |
|---|---|---|
| Navy foncé (en-têtes, titres, texte principal) | ⬛ | `#0a1929` |
| Or / Bronze (boutons d'action, accents, badges) | 🟨 | `#BD9450` |
| Bronze foncé (liens, variante d'accent) | 🟧 | `#a67c3e` |
| Or clair (variante claire de l'accent) | 🟨 | `#D9B36A` |
| Crème (fond général de page) | ⬜ | `#f5f0eb` |
| Crème clair (fond secondaire, cartes) | ⬜ | `#ede8e0` |
| Vert succès (badges "Certifié", confirmations) | 🟩 | `#2a7a3a` |
| Vert clair (fond de badge succès) | 🟩 | `#d1fae5` |
| Vert clair accent | 🟩 | `#6ee7b7` |
| Rouge alerte (erreurs, blocages) | 🟥 | `#b33a3a` |
| Gris texte secondaire | ⬜ | `#6b7280` |
| Bleu-gris (éléments neutres) | ⬜ | `#8b9aaa` |
| Blanc | ⬜ | `#ffffff` |

## Typographie

- Police du prototype : **Inter** (sans-serif), poids 300 à 800
- Cohérence avec le pitch : les titres du pitch utilisent **Cambria** (serif) pour un rendu plus institutionnel/investisseur — à réserver aux documents, pas nécessairement au produit web. Pour le site, Inter seule convient bien (interface produit, pas document formel).

## Règle d'usage — style oui, interactions non

Cette palette et cette ambiance visuelle sont validées et à reprendre telle quelle. **Le modèle d'interaction du prototype original ne doit en revanche pas être copié tel quel** : il montrait une liste d'offres publique avec candidature directe, sans anonymisation recruteur↔candidat. Les vraies règles d'interface doivent suivre `BACKEND_SPEC.md` et `CLAUDE.md` — notamment :
- Profils candidats anonymisés côté recruteur tant que la révélation n'a pas eu lieu (voir §5, règle "Anonymat total avant révélation" dans `DECISIONS_TECHNIQUES.md`)
- Badges de certification par palier (Bronze/Argent/Or/Diamant), le vert `#2a7a3a` convient bien pour le badge "Certifié"
- Le rouge `#b33a3a` peut servir pour signaler un palier temporairement déclassé (ex. "Or payé, Argent validé — complément requis")

## Fichier source

Prototype de référence : `version_definitive.html` (fourni par l'utilisateur). Ce fichier n'est pas à réutiliser comme code — seulement comme référence de palette et d'ambiance.
