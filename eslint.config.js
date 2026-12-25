import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "target/**",
      "artifacts/**",
      "packages/bindings/**",
      ".keys/**",
      ".claude/**",
    ],
  },
  js.configs.recommended,
  { languageOptions: { globals: { ...globals.node } } },
  {
    // The rules that know the types: a promise nobody waits for is an error, and so is an `any`
    // that spreads.
    files: ["**/*.{ts,tsx}"],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // A fake is async because the real thing is, and `expect.any` and its like are typed `any`.
    files: ["**/test/**", "**/*.test.ts"],
    rules: {
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/unbound-method": "off",
    },
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
  },
  { files: ["apps/web/**/*.{ts,tsx}"], ...reactHooks.configs.flat.recommended },
  {
    // What the page loads. Node's globals pass every test here, and stop the page in a browser.
    files: [
      "apps/web/src/**/*.{ts,tsx}",
      "packages/core/src/**/*.ts",
      "packages/chain/src/{clients,network,payout,records,rpc,tx}.ts",
    ],
    rules: {
      "no-restricted-globals": [
        "error",
        ...["Buffer", "process", "global", "setImmediate"].map((name) => ({
          name,
          message: "A browser doesn't have it.",
        })),
      ],
    },
  },
);
