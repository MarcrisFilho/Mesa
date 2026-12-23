import js from '@eslint/js'
import globals from 'globals'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'

// Lint enxuto: só pega erros reais (variáveis indefinidas, regras dos hooks,
// JSX quebrado). Avisos não falham o CI; servem de guia ao mexer no arquivo.
export default [
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'output/**',
      'tmp/**',
      '.scratch/**',
      'tests/fixtures/legacy/**',
      '**/*.ts',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {ecmaFeatures: {jsx: true}},
      globals: {...globals.browser, ...globals.node},
    },
    plugins: {react, 'react-hooks': reactHooks},
    settings: {react: {version: 'detect'}},
    rules: {
      // Componente JSX sem import passa no build e só quebra ao abrir a tela.
      'react/jsx-no-undef': 'error',
      'react/jsx-uses-vars': 'error',
      'react/jsx-uses-react': 'off',
      'react/jsx-key': 'warn',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'no-unused-vars': ['warn', {args: 'none', ignoreRestSiblings: true, caughtErrors: 'none'}],
      'no-empty': ['warn', {allowEmptyCatch: true}],
      'no-useless-escape': 'warn',
      'no-control-regex': 'off',
    },
  },
  {
    files: ['supabase/functions/**/*.{js,ts}'],
    languageOptions: {globals: {...globals.browser, Deno: 'readonly'}},
  },
]
