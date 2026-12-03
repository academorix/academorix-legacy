/**
 * The landing's one door to the data-residency table (boundary crossing K10 of
 * `cbc6fc6270:docs/plans/landing-boundaries-2026-11-17.md`).
 *
 * Which region holds an environment's data is platform configuration (`@academorix/domain`), not a
 * landing fact. The trust pages and the organisation security page read it from here; the legal
 * wording around it stays in content. When a region that is not live yet opens is the rollout's
 * (`../../constants/marketing/regions/rollout.constant.ts`, ACA-2318): content carries `{{opens:…}}` tokens, never a typed date. This door
 * stays the registry's readers only (scripts/__tests__/plan-facts.test.mjs). `hostedDataRegion` is the
 * region as a cell on interim hosting shows it (ACA-3137): `dataRegion` itself when no interim entry
 * is named. `interimRegion` is that entry, `residencyDisplay` the owner's region display while it is
 * active (null without one) and `residencyWord` its words from the `residency` locale namespace
 * (ACA-3137 wave h2). `parseResidencyStatus` is the strict reader of the API's public
 * `GET /platform/residency` answer, which /trust reads at request time (wave h3,
 * `./residency-status.function.ts`).
 */
export {
  dataRegion,
  defaultDataRegion,
  hostedDataRegion,
  interimRegion,
  parseResidencyStatus,
  residencyDisplay,
  residencyWord,
} from "@academorix/domain";
