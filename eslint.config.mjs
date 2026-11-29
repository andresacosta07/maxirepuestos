// ESLint (flat config): encuentra errores y malas prácticas. Prettier se encarga del formato.
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores(['**/dist/**', '**/dist-test/**', 'qa/**', '**/node_modules/**', 'data/**', 'backups/**', '.claude/**', 'apps/api/prisma/migrations/**']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      // No entiende los decoradores de NestJS (marca como sin uso lo que se usa en @Param(...)).
      'no-useless-assignment': 'off',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx,js}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['apps/api/**/*.ts', 'packages/**/*.ts', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    // B-23: reglas con tipos solo para lo que atrapa errores reales: una promesa sin `await` (p. ej. una escritura dentro de una
    // transacción que termina antes de tiempo) o una función async donde se espera una normal.
    files: ['apps/**/*.{ts,tsx}', 'packages/**/*.ts'],
    ignores: ['**/*.config.ts', 'apps/api/prisma/**', 'apps/api/test/**'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
    },
  },
  {
    // Scripts, seed y herramientas de línea de comandos muestran su resultado por consola.
    files: ['scripts/**', 'apps/api/prisma/seed.ts', 'apps/api/src/main.ts', 'apps/api/src/cli/**'],
    rules: { 'no-console': 'off' },
  },
  {
    // En las pruebas, el cuerpo de las respuestas de la API se lee sin tipar cada campo.
    files: ['apps/api/test/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  prettier,
]);
