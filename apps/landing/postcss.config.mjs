import { fileURLToPath } from "node:url";

/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
    // After Tailwind has inlined the imports: drops the HeroUI selector that re-styles the whole
    // page on every change (ACA-2449 scroll lag; see the file). An absolute path, because Turbopack
    // requires a plugin name from its own build folder, not from this file's.
    [fileURLToPath(new URL("./scripts/postcss-lean-has.cjs", import.meta.url))]: {},
  },
};

export default config;
