/*
 * The inspection spine's rules as pure functions (ADR 0010: a pure rule that the fixture adapter and
 * `services/oversight` both run lives in a package, not in either of them): the nine kinds of visit,
 * assembling a pack from modules, what an answer means, the proof of presence, the handshake code and
 * the reading of a visit's time. No import from outside this folder but the contract's types and
 * constants and the privacy module; no clock, no random, no I/O.
 * `@academorix/oversight-api/checklist` is the only way in.
 */
export { canonicalJson, contentHashOf } from "./hash";
export {
  decisionNeedsReason,
  presenceLockMayBeOn,
  reviewDecisionNeedsReason,
  weakensVisitRules,
} from "./visit-rules";
export { isPlannableKind, legacyKindOf, noticeToAcademyOf, visitKindOf } from "./kinds";
export {
  assemblePack,
  conditionHolds,
  countItems,
  MODULE_REASON,
  reasonProblem,
  type AssembleInput,
  type AssembleRefusal,
  type AssembleResult,
  type Assembly,
  type ModuleLookup,
} from "./assemble";
export {
  checkItemAnswer,
  evidenceMissingFor,
  findingMissingFor,
  findingProposalOf,
  severityRaises,
  worstOutcome,
  type AnswerCheck,
  type AnswerContext,
} from "./answers";
export {
  CLOCK_TOLERANCE_SECONDS,
  distanceBetweenM,
  distanceToOutlineM,
  insideRing,
  judgeStamp,
  WEAK_ACCURACY_M,
  type JudgeStampInput,
  type StampJudgement,
} from "./presence";
export { HANDSHAKE_ROTATE_SECONDS, normaliseCode, windowOf } from "./handshake";
export {
  analyseEvents,
  FAST_ANSWER_SECONDS,
  inRandomSample,
  LONG_OUT_OF_APP_SECONDS,
  reviewFlagsOf,
  timeOutlierOf,
  timeRatioOf,
  type FlagInput,
  type TimedEvent,
  type TimelineAnalysis,
} from "./timeline";
