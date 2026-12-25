import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

// Barrière technique (pas seulement une convention) : @supabase/supabase-js
// ne peut être importé que par agent-21-supabase/client.ts. Agent #21 est le
// seul module autorisé à parler à Supabase directement (règle CLAUDE.md).

const SUPABASE_IMPORT_MESSAGE =
  "Import interdit : seul src/agents/transversal/agent-21-supabase/client.ts " +
  "a le droit d'importer @supabase/supabase-js (Agent #21, point de passage " +
  "unique vers la base). Passez par '../agent-21-supabase' à la place.";

const REGLES_DEEPSEEK = [
  {
    selector: 'Literal[value=/deepseek\\.com/]',
    message:
      "URL DeepSeek interdite ici : seul src/agents/transversal/agent-22-deepseek/client.ts " +
      "appelle l'API (Agent #22, point de passage unique de tout appel IA).",
  },
  {
    selector: "Literal[value='DEEPSEEK_API_KEY']",
    message: 'La clé API DeepSeek ne se lit que dans agent-22-deepseek/client.ts (Agent #22).',
  },
];

const REGLES_SMS_EMAIL = [
  {
    selector: 'Literal[value=/api\\.orange\\.com|api\\.brevo\\.com/]',
    message:
      'Adresse des API SMS/email interdite ici : seuls les fournisseurs de ' +
      "l'Agent #16 (agent-16-notification/fournisseurs) envoient des SMS et des emails.",
  },
  {
    selector: "Literal[value=/^(BREVO_API_KEY|ORANGE_SMS_CLIENT_SECRET|ORANGE_SMS_CLIENT_ID)$/]",
    message: 'Les secrets Orange et Brevo ne se lisent que dans agent-16-notification/fournisseurs.',
  },
];

const REGLES_RECHERCHE_WEB = [
  {
    selector: 'Literal[value=/api\\.tavily\\.com/]',
    message:
      "Adresse du fournisseur de recherche interdite ici : seul src/agents/transversal/recherche-web " +
      'interroge le web (point de passage unique, 17/12/2026).',
  },
  {
    selector: "Literal[value='TAVILY_API_KEY']",
    message: 'La clé de recherche web ne se lit que dans src/agents/transversal/recherche-web.',
  },
];

const REGLES_PAIEMENT = [
  {
    selector: 'Literal[value=/paydunya\\.com/]',
    message:
      "Adresse de l'API PayDunya interdite ici : seul agent-17-paiement/adaptateur-paydunya.ts " +
      "parle à l'agrégateur (18/12/2026).",
  },
  {
    selector: "Literal[value=/^PAYDUNYA_(MASTER_KEY|PRIVATE_KEY|TOKEN)$/]",
    message: 'Les clés PayDunya ne se lisent que dans agent-17-paiement/adaptateur-paydunya.ts.',
  },
];

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'docs/outils-controle/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@supabase/supabase-js',
              message: SUPABASE_IMPORT_MESSAGE,
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/agents/transversal/agent-21-supabase/client.ts'],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
  // Même principe pour l'IA (DT-012) : seul agent-22-deepseek/client.ts connaît
  // l'URL de l'API DeepSeek et le nom de la variable de la clé API. Et pour les SMS et
  // emails (17/12/2026) : seuls les fournisseurs de l'Agent #16 connaissent les adresses
  // des API Orange et Brevo et le nom des variables de leurs secrets.
  {
    rules: {
      'no-restricted-syntax': ['error', ...REGLES_DEEPSEEK, ...REGLES_SMS_EMAIL, ...REGLES_RECHERCHE_WEB, ...REGLES_PAIEMENT],
    },
  },
  {
    files: ['src/agents/transversal/agent-17-paiement/adaptateur-paydunya.ts'],
    rules: { 'no-restricted-syntax': ['error', ...REGLES_DEEPSEEK, ...REGLES_SMS_EMAIL, ...REGLES_RECHERCHE_WEB] },
  },
  {
    files: ['src/agents/transversal/recherche-web/index.ts'],
    rules: { 'no-restricted-syntax': ['error', ...REGLES_DEEPSEEK, ...REGLES_SMS_EMAIL] },
  },
  {
    files: ['src/agents/transversal/agent-22-deepseek/client.ts'],
    rules: { 'no-restricted-syntax': ['error', ...REGLES_SMS_EMAIL, ...REGLES_RECHERCHE_WEB] },
  },
  {
    files: ['src/agents/communication/agent-16-notification/fournisseurs/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ...REGLES_DEEPSEEK, ...REGLES_RECHERCHE_WEB] },
  },
  {
    files: ['src/**/*.test.ts'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
  // Écran d'envoi des pièces (web/) : JavaScript exécuté dans le navigateur.
  {
    files: ['web/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['web/**/*.test.mjs'],
    languageOptions: { globals: globals.node },
  },
  // Scripts de recette en navigateur (Node + code évalué dans la page).
  {
    files: ['src/test-support/recette-interfaces/navigateur/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  }
);
