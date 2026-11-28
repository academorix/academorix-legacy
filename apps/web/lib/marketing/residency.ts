/**
 * The landing's one door to the data-residency table (boundary crossing K10 of
 * `docs/plans/landing-boundaries-2026-11-17.md`).
 *
 * Which region holds an environment's data is platform configuration (`@academorix/domain`), not a
 * landing fact. The trust pages and the organisation security page read it from here; the legal
 * wording around it stays in content. When a region that is not live yet opens is the rollout's
 * (`./regions/rollout.ts`, ACA-2318): content carries `{{opens:…}}` tokens, never a typed date. Where a
 * visitor's data is stored is the live region the one region setting picks (`./regions/storage.ts`,
 * ACA-2327). This door stays the registry's three readers only (scripts/plan-facts.test.mjs).
 */
export { dataRegion, defaultDataRegion, liveDataRegions } from "@academorix/domain";
