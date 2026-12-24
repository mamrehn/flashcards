import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jsdoc from 'eslint-plugin-jsdoc';
import sonarjs from 'eslint-plugin-sonarjs';
import unicorn from 'eslint-plugin-unicorn';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
    globalIgnores([
        // Third-party code (byte-identical to the upstream releases) and output.
        'vendor/',
        'dist/',
        '**/node_modules/',
        'TMP/',
        'test-results/',
        'playwright-report/',
    ]),
    js.configs.recommended,
    sonarjs.configs.recommended,
    unicorn.configs.recommended,
    {
        rules: {
            eqeqeq: ['error', 'always', { null: 'ignore' }],
            complexity: ['error', { max: 15 }],
            'sonarjs/cognitive-complexity': ['error', 15],
            'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],
            // Diagnostic chatter goes through shared/logger.ts, which is silent in production.
            'no-console': ['error', { allow: ['warn', 'error'] }],
            // Math.random() only shuffles and picks names, avatars and room codes.
            'sonarjs/pseudo-random': 'off',
            // Taste of the plugin that is not ours.
            'unicorn/consistent-boolean-name': 'off',
            'unicorn/consistent-class-member-order': 'off',
            'unicorn/consistent-conditional-object-spread': 'off',
            'unicorn/max-nested-calls': 'off',
            'unicorn/name-replacements': 'off',
            'unicorn/no-asterisk-prefix-in-documentation-comments': 'off',
            'unicorn/no-await-expression-member': 'off',
            'unicorn/prefer-iterator-to-array': 'off',
            'unicorn/no-unnecessary-array-flat-map': 'off',
            'unicorn/no-declarations-before-early-exit': 'off',
            'unicorn/no-duplicate-loops': 'off',
            'unicorn/no-magic-escape-sequences': 'off',
            'unicorn/no-null': 'off',
            'unicorn/prefer-combined-guards': 'off',
            'unicorn/prefer-number-coercion': 'off',
            'unicorn/prefer-options-parameter': 'off',
            'unicorn/prefer-simple-condition-first': 'off',
            'unicorn/prefer-type-literal-last': 'off',
            'unicorn/single-line-block-comment-style': 'off',
        },
    },
    {
        files: ['**/*.ts'],
        extends: [tseslint.configs.strictTypeChecked, jsdoc.configs['flat/recommended-typescript']],
        languageOptions: {
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
        rules: {
            '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
            '@typescript-eslint/no-confusing-void-expression': [
                'error',
                { ignoreArrowShorthand: true },
            ],
            // Beyond strictTypeChecked:
            '@typescript-eslint/switch-exhaustiveness-check': [
                'error',
                { considerDefaultExhaustiveForUnions: true },
            ],
            '@typescript-eslint/require-array-sort-compare': [
                'error',
                { ignoreStringArrays: true },
            ],
            '@typescript-eslint/method-signature-style': 'error',
            '@typescript-eslint/explicit-module-boundary-types': 'error',
            '@typescript-eslint/consistent-type-imports': 'error',
            '@typescript-eslint/consistent-type-assertions': [
                'error',
                { assertionStyle: 'as', objectLiteralTypeAssertions: 'never' },
            ],
            // The stores are JSON objects keyed by id: their entries go by `delete map[id]`.
            '@typescript-eslint/no-dynamic-delete': 'off',
            // The types say what a parameter is; a comment is written when there is a "why".
            'jsdoc/require-jsdoc': 'off',
            'jsdoc/require-param': 'off',
            'jsdoc/check-param-names': ['error', { disableMissingParamChecks: true }],
            'jsdoc/require-returns': 'off',
            'jsdoc/require-param-description': 'off',
            'jsdoc/tag-lines': 'off',
            // Read by scripts/check-architecture.ts.
            'jsdoc/check-tag-names': ['error', { definedTags: ['pure'] }],
        },
    },
    {
        files: ['src/**'],
        languageOptions: { globals: globals.browser },
        // Too new for the older phones of the students.
        rules: {
            'unicorn/prefer-iterator-helpers': 'off',
            'unicorn/prefer-promise-with-resolvers': 'off',
        },
    },
    {
        files: ['server/**', 'scripts/**', 'tests/**', '*.config.*'],
        languageOptions: { globals: globals.node },
        rules: { 'no-console': 'off', 'unicorn/no-process-exit': 'off' },
    },
    {
        files: ['tests/**/*.ts'],
        rules: {
            // The test runner itself waits for what these return.
            '@typescript-eslint/no-floating-promises': [
                'error',
                {
                    allowForKnownSafeCalls: [
                        { from: 'package', package: 'node:test', name: ['describe', 'it', 'test'] },
                        {
                            from: 'package',
                            package: '@types/node',
                            name: ['describe', 'it', 'test'],
                        },
                    ],
                },
            ],
            // Does not know the assertions of our helpers.
            'sonarjs/assertions-in-tests': 'off',
            'sonarjs/no-alphabetical-sort': 'off',
            'unicorn/no-unnecessary-parameters': 'off',
            'unicorn/require-array-sort-compare': 'off',
        },
    },
    prettier
);
