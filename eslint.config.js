const js = require('@eslint/js');
const ts = require('@typescript-eslint/eslint-plugin');
const react = require('eslint-plugin-react');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/**', 'coverage/**', '.expo/**', 'dist/**', 'android/**', 'ios/**'] },
  js.configs.recommended,
  ...ts.configs['flat/recommended'],
  react.configs.flat.recommended,
  {
    files: ['**/*.{js,jsx,ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    settings: { react: { version: 'detect' } },
    rules: {
      'react/react-in-jsx-scope': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-console': 'warn',
    },
  },
  {
    files: ['**/*.{test,spec}.{js,jsx,ts,tsx}', '__mocks__/**', 'jest.setup.js'],
    languageOptions: { globals: globals.jest },
  },
  {
    files: ['*.config.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
];
