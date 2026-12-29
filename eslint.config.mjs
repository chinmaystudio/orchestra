import tseslint from "typescript-eslint";
export default [{ ignores: ["**/node_modules/**","**/dist/**","**/.wrangler/**","**/coverage/**","**/test-results/**",".reference/**","**/.vercel/**"] },
  { files: ["**/*.{ts,tsx}"], languageOptions: { parser: tseslint.parser, parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } } }, rules: { "no-debugger":"error","no-dupe-keys":"error","no-fallthrough":"error","no-unsafe-finally":"error","no-constant-binary-expression":"error","no-unreachable":"error" } },
  { files: ["**/*.{js,mjs,cjs}"],rules: { "no-debugger":"error","no-dupe-keys":"error","no-unsafe-finally":"error","no-unreachable":"error" } }
];