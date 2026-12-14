'use strict';
/** ESLint con reglas de calidad al estilo SonarQube (complejidad, tamaño, profundidad). */
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/**', 'coverage/**', 'data/**', 'reports/**', '.stryker-tmp/**', '.mutants/**', 'Recursos_Evaluacion_Contacto/**', 'entregables/**', 'dashboard.html'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      complexity: ['warn', 12],
      'max-depth': ['warn', 4],
      'max-params': ['warn', 4],
      'max-lines-per-function': ['warn', { max: 100, skipBlankLines: true, skipComments: true }],
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'no-eval': 'error',
    },
  },
  {
    files: ['**/*.spec.js', '**/*.flaky.js', 'src/hybrid-framework/HybridJasmine.js'],
    languageOptions: { globals: { ...globals.jasmine } },
    rules: { 'max-lines-per-function': 'off' },
  },
  { files: ['dashboard/app.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, Chart: 'readonly' } } },
];
