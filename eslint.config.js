import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** External SDKs and drivers live in adapters only (src/ai/provider, src/research, src/integrations, src/db/client.ts). */
const sdkPatterns = ['@google/genai', 'googleapis', 'google-auth-library', '@notionhq/client', 'pg', '@electric-sql/pglite'];

export default tseslint.config(
  { ignores: ['dist', 'drizzle', 'node_modules', 'coverage'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // Every database call is async: a forgotten await is a bug.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
    },
  },
  {
    // The business core never depends on Discord nor on an external SDK or database driver.
    files: ['src/core/**', 'src/security/**', 'src/ai/*.ts', 'src/modules/**', 'src/runtime/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: ['discord.js', '**/interfaces/**', ...sdkPatterns] }] },
  },
);
