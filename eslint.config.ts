import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/*
 * Ошибки ищут готовые наборы, остальное повторяет правила Checkstyle серверной части там, где они применимы
 * к TypeScript. Скобками, отступами и переносами занимается Prettier.
 */
export default defineConfig([
  globalIgnores(['dist', 'src/schema.ts']),
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    rules: {
      curly: 'error',
      eqeqeq: 'error',
      'max-len': ['error', { code: 120, ignoreUrls: true, ignorePattern: '^import ' }],
      'no-duplicate-imports': 'error',
      'one-var': ['error', 'never'],
      'lines-between-class-members': [
        'error',
        {
          enforce: [
            { blankLine: 'always', prev: 'method', next: '*' },
            { blankLine: 'always', prev: '*', next: 'method' },
          ],
        },
      ],
      'padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: ['function', 'class'] },
        { blankLine: 'always', prev: ['function', 'class'], next: '*' },
      ],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['*.config.ts'] },
      },
    },
    rules: {
      '@typescript-eslint/array-type': 'error',
      // { id, ...rest } — обычный способ убрать поле из объекта.
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'typeLike', format: ['PascalCase'] },
        // С большой буквы называются компоненты React.
        { selector: 'function', format: ['camelCase', 'PascalCase'] },
        { selector: 'variable', format: ['camelCase', 'PascalCase', 'UPPER_CASE'] },
        {
          selector: 'variable',
          modifiers: ['const', 'global'],
          types: ['boolean', 'number', 'string'],
          format: ['UPPER_CASE'],
        },
        // Знаком _ обозначается параметр, который не нужен.
        { selector: 'parameter', format: ['camelCase'], filter: { regex: '^_$', match: false } },
      ],
    },
  },
]);
