/**
 * The landing's one door to the data-residency table (boundary crossing K10 of
 * `docs/plans/landing-boundaries-2026-11-17.md`).
 *
 * Which region holds an environment's data is platform configuration (`@academorix/domain`), not a
 * landing fact. The trust pages and the organisation security page read it from here; the legal
 * wording around it stays in content.
 */
export { dataRegion, defaultDataRegion } from "@academorix/domain";
