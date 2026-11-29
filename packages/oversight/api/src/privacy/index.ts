/*
 * The rules both sides of the wire need, as pure functions (ADR 0010: a pure rule that the fixture
 * adapter and `services/oversight` both run lives in a package, not in either of them):
 * suppression of small numbers, reach, and the refusal of a person in free text. No import from
 * outside this folder but the contract's types; no clock, no random, no I/O.
 * `@academorix/oversight-api/privacy` is the only way in.
 */
export { PRODUCT_MIN_COUNT, privacyFor, type Privacy, type PrivacyRules } from "./suppression";
export {
  areaInReach,
  areasInReach,
  inReach,
  officesInReach,
  reachGrantOf,
  resolveReach,
  sportInReach,
  type ReachGeography,
  type ReachGrant,
  type ReachInput,
  type ReachPlace,
  type ResolvedReach,
  type WireReach,
} from "./reach";
export {
  holdsAPerson,
  PERSON_IN_TEXT,
  personInTextRefusal,
  refuseAPerson,
  type PersonInTextRefusal,
} from "./person-in-text";
export {
  assertExportable,
  ExportViolation,
  exportViolationOf,
  type ExportableCell,
  type ExportableColumn,
  type ExportableTable,
  type ExportViolationRule,
} from "./exportable";
