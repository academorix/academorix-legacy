// The sites' size budgets that more than one check holds a build to, each written once.
//
// The v3 stylesheet (public/v3/site.css, built by scripts/build-css.mjs) gzipped: the Worker smoke
// (scripts/worker-smoke.mjs) and the unit test (scripts/__tests__/site-v2.test.mjs) both read this number,
// and no other literal budget for the sheet exists (site-v2.test.mjs checks). 17 KB with the
// revamp (14 Nov); the main button's ledge and press (L1, 18 Nov) cost 130 bytes: 17.2 KB.

/** The v3 stylesheet's budget, gzipped, in bytes. */
export const V3_STYLESHEET_GZIP_BUDGET = 17_200;
