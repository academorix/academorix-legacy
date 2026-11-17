// Academorix file contract:
// Purpose: @type {import('postcss-load-config').Config}
// Boundary: what postcss.config declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
