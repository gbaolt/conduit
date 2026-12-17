import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import turboPlugin from 'eslint-plugin-turbo';
import tseslint from 'typescript-eslint';

/** UI libraries that ui-sdk replaced. Import the @conduit/ui components instead. */
export const retiredUiImports = {
  regex: '^(@base-ui/.*|cmdk|input-otp|react-day-picker|sonner)$',
  message:
    'ui-sdk replaced this library. Import the matching @conduit/ui component instead.',
};

/**
 * Shared ESLint baseline for the monorepo (TypeScript + Prettier + import sort).
 *
 * @type {import("eslint").Linter.Config[]}
 */
export const config = [
  js.configs.recommended,
  eslintConfigPrettier,
  ...tseslint.configs.recommended,
  {
    plugins: {
      turbo: turboPlugin,
    },
    rules: {
      'turbo/no-undeclared-env-vars': 'warn',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        {
          prefer: 'type-imports',
          fixStyle: 'separate-type-imports',
        },
      ],
      '@typescript-eslint/no-import-type-side-effects': 'error',
      'no-nested-ternary': 'error',
      'no-restricted-imports': ['error', { patterns: [retiredUiImports] }],
    },
  },
  {
    plugins: {
      'simple-import-sort': simpleImportSort,
    },
    rules: {
      'simple-import-sort/imports': 'error',
      'simple-import-sort/exports': 'error',
    },
  },
  {
    ignores: ['node_modules/**', 'dist/**', '.turbo/**', 'coverage/**'],
  },
];
