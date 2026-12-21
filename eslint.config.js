import js from "@eslint/js"
import ts from "typescript-eslint"
import svelte from "eslint-plugin-svelte"
import prettier from "eslint-config-prettier"
import esx from "eslint-plugin-es-x"
import globals from "globals"

// What the browsers in package.json's browserslist lack, which scripts/compat.mjs looks for in the bundle too
export const browserSupport = {
  plugins: {"es-x": esx},
  rules: {
    ...esx.configs["flat/restrict-to-es2023"].rules,
    ...esx.configs["flat/restrict-to-es2023-intl-api"].rules,
    ...esx.configs["flat/no-new-in-esnext"].rules,
    // Every browser in the list has these
    "es-x/no-resizable-and-growable-arraybuffers": "off",
    "es-x/no-string-prototype-iswellformed": "off",
    "es-x/no-string-prototype-towellformed": "off",
    "no-restricted-properties": [
      "error",
      {
        object: "AbortSignal",
        property: "any",
        message:
          "It's newer than package.json's browserslist. Abort a controller of your own from each signal instead.",
      },
      {
        object: "URL",
        property: "canParse",
        message:
          "It's newer than package.json's browserslist. Construct the URL in a try block instead.",
      },
    ],
  },
}

/** @type {import('eslint').Linter.Config[]} */
export default [
  js.configs.recommended,
  ...ts.configs.recommended,
  ...svelte.configs["flat/recommended"],
  prettier,
  ...svelte.configs["flat/prettier"],
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
  },
  {
    files: ["**/*.svelte"],
    languageOptions: {
      parserOptions: {
        parser: ts.parser,
      },
    },
    rules: {
      // eslint doesn't see type parameters declared by <script generics="...">
      "no-undef": "off",
      // A `$bindable()` prop with no fallback reads as an assignment nothing consumes, since the
      // parent is what consumes it.
      "no-useless-assignment": "off",
    },
  },
  {
    ignores: ["build/", ".svelte-kit/", "dist/"],
  },
  {
    rules: {
      "a11y-click-events-have-key-events": "off",
      "a11y-autofocus": "off",
      "no-constant-condition": "off",
      "no-unused-vars": "off",
      "no-useless-escape": "off",
      "no-extra-semi": "off",
      "no-async-promise-executor": "off",
      curly: ["error", "all"],
      "prefer-const": ["error", {destructuring: "all"}],
      "no-eq-null": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "Literal[raw='null']:not(CallExpression[callee.property.name='stringify'] > Literal)",
          message: "Use undefined instead of null.",
        },
        {
          selector: "BinaryExpression[operator='in']",
          message: "Don't use the in operator.",
        },
        {
          selector:
            "SvelteAttribute[key.name='style'] :matches(SvelteLiteral, Literal)[value=/mask/], SvelteAttribute[key.name='style'] TemplateElement[value.raw=/mask/], SvelteStyleDirective[key.name.name=/mask/]",
          message:
            "Set masks in a stylesheet or a class. The build adds the -webkit- prefix that Chromium before 120 needs there, but not to inline styles.",
        },
      ],
      "svelte/valid-compile": "off",
      "svelte/no-at-html-tags": "off",
      "svelte/no-navigation-without-resolve": "off",
      "svelte/prefer-svelte-reactivity": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-extra-semi": "off",
      "@typescript-eslint/ban-ts-comment": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {args: "none", destructuredArrayIgnorePattern: "^_d?$", caughtErrors: "none"},
      ],
    },
  },
  {
    files: ["src/**"],
    ...browserSupport,
  },
]
