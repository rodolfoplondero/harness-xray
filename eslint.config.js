import js from '@eslint/js';
import globals from 'globals';

const safety = {
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-script-url': 'error',
};

export default [
  { ignores: ['plugin/', 'src/js/'] },
  js.configs.recommended,
  { languageOptions: { globals: globals.node }, rules: safety },
  {
    files: ['tests/*.mjs', 'tools/gifs.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Os arquivos de src/js compartilham um escopo só: a análise roda no script montado (npm run lint)
    files: ['build/page.js'],
    languageOptions: { sourceType: 'script', globals: globals.browser },
    rules: { ...safety, 'no-empty': ['error', { allowEmptyCatch: true }], 'no-cond-assign': 'off' },
  },
];
