/*
 * The approvals state machine as pure functions (spec section 9.3), the way both sides of the wire
 * need it (ADR 0010). `@academorix/oversight-api/approvals` is the only way in.
 */
export {
  DAY_MS,
  EXPIRES_AFTER_DAYS,
  approversOf,
  buildSteps,
  currentIndex,
  decisionRefusal,
  effectiveState,
  expiresAtMsOf,
  mayApply,
  mayDecide,
  transition,
  withdrawRefusal,
  type DecisionRefusal,
  type EngineActor,
  type EngineApproval,
  type EngineApprovalState,
  type EngineStep,
  type EngineStepState,
  type Transition,
  type WithdrawRefusal,
} from "./engine";
