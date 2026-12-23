import vuePlugin from "eslint-plugin-vue";
import prettierPlugin from "eslint-plugin-prettier";
import unusedImportsPlugin from "eslint-plugin-unused-imports";
import vueParser from "vue-eslint-parser";
import tsParser from "@typescript-eslint/parser";

export default [
    {
        // Vendored blackbox-log-viewer source and assets — keep upstream formatting, not linted
        // against configurator rules to avoid churn and drift on re-vendor.
        ignores: ["src/blackbox-viewer/**", "src/js/webworkers/**", "src/js/three.min.js", "src/dist/**"],
    },
    {
        files: ["**/*.js", "**/*.vue", "src/js/esc_melody/library_state.ts", "test/js/escWorkbench.test.ts"],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: {
                ol: "readonly",
                ConfigStorage: "readonly",
                // globals for vite
                __APP_PRODUCTNAME__: "readonly",
                __APP_VERSION__: "readonly",
                __APP_REVISION__: "readonly",
            },
        },
        plugins: {
            vue: vuePlugin,
            prettier: prettierPlugin,
            "unused-imports": unusedImportsPlugin,
        },
        rules: {
            "no-var": "error",
            "prefer-template": "error",
            "comma-dangle": ["error", "always-multiline"],
            indent: [
                "error",
                4,
                {
                    SwitchCase: 1,
                },
            ],
            "unused-imports/no-unused-imports": "error",
            "unused-imports/no-unused-vars": [
                "warn",
                {
                    vars: "all",
                    varsIgnorePattern: "^_",
                    args: "after-used",
                    argsIgnorePattern: "^_",
                },
            ],
        },
        ignores: ["dist/", "src/dist/", "*.json", "*.html", "*.less", "*.css", "package.json"],
    },
    {
        files: ["**/*.vue"],
        languageOptions: {
            parser: vueParser,
        },
        processor: "vue/vue",
    },
    {
        files: ["src/components/tabs/EdgeTxTab.vue", "src/components/tabs/edgetx/*.vue"],
        languageOptions: { parserOptions: { parser: tsParser } },
        // Use the same TypeScript formatting as lint-staged for nested expressions.
        rules: { indent: "off", "prettier/prettier": "error" },
    },
    {
        files: ["src/js/edgetx/*.ts", "src/stores/edgetx/*.ts", "test/edgetx/*.ts"],
        languageOptions: { parser: tsParser },
        plugins: { "unused-imports": unusedImportsPlugin },
        rules: { "no-var": "error", "prefer-template": "error", "unused-imports/no-unused-imports": "error" },
    },
];
