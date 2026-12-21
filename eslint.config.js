import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'drizzle', 'node_modules', 'coverage'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
    },
  },
  {
    // The business core must never depend on Discord.
    files: ['src/core/**', 'src/db/**', 'src/security/**', 'src/ai/**', 'src/modules/**', 'src/runtime/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: ['discord.js', '**/interfaces/**'] }] },
  },
);
