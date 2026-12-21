// ESLint flat config: vanilla browser JavaScript, no build step.
import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: ["node_modules/", "design-source/", "reports/", ".lighthouseci/", "docs/", "deploy/"],
  },

  js.configs.recommended,

  // Site scripts: classic deferred <script> files wrapped in a strict-mode IIFE.
  {
    files: ["js/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: { ...globals.browser },
    },
    rules: {
      "no-unused-vars": ["error", { args: "after-used", argsIgnorePattern: "^_" }],
      "no-implicit-globals": "error",
      "no-undef": "error",
      strict: ["error", "function"],
      eqeqeq: ["error", "smart"],
      "no-var": "error",
      "prefer-const": "error",
      "no-shadow": "warn",
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },

  // Future ES modules (<script type="module">), if any are added.
  {
    files: ["js/**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.browser },
    },
  },

  // Node-side tooling: config files and local dev scripts.
  {
    files: ["*.config.js", "tools/**/*.mjs"],
    languageOptions: {
      sourceType: "module",
      globals: { ...globals.node },
    },
  },

  // Local QA scripts: Node + code evaluated inside the browser page.
  {
    files: ["tests/**/*.mjs"],
    languageOptions: {
      sourceType: "module",
      globals: { ...globals.node, ...globals.browser },
    },
  },
];
