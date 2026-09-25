import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// Barrière technique (pas seulement une convention) : @supabase/supabase-js
// ne peut être importé que par agent-21-supabase/client.ts. Agent #21 est le
// seul module autorisé à parler à Supabase directement (règle CLAUDE.md).

const SUPABASE_IMPORT_MESSAGE =
  "Import interdit : seul src/agents/transversal/agent-21-supabase/client.ts " +
  "a le droit d'importer @supabase/supabase-js (Agent #21, point de passage " +
  "unique vers la base). Passez par '../agent-21-supabase' à la place.";

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**'],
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
  // l'URL de l'API DeepSeek et le nom de la variable de la clé API.
  {
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/deepseek\\.com/]',
          message:
            "URL DeepSeek interdite ici : seul src/agents/transversal/agent-22-deepseek/client.ts " +
            "appelle l'API (Agent #22, point de passage unique de tout appel IA).",
        },
        {
          selector: "Literal[value='DEEPSEEK_API_KEY']",
          message:
            'La clé API DeepSeek ne se lit que dans agent-22-deepseek/client.ts (Agent #22).',
        },
      ],
    },
  },
  {
    files: [
      'src/agents/transversal/agent-22-deepseek/client.ts',
      'src/**/*.test.ts',
    ],
    rules: {
      'no-restricted-syntax': 'off',
    },
  }
);
