/*
 * The server's enforcement of the inspection spine (IN-8 / OV-5; BACKEND-BRIEF.md section 12, the real-use gate):
 * device attestation at binding (App Attest, Play Integrity, WebAuthn), the stamp's assertion against the bound key,
 * self-reported device proofs read one way only, the receipt bound to the findings it covers, the presence and visit
 * rules, the routing of an incident (a worry about a child, an immediate danger) and what "duty officer alerted"
 * may say. ADR 0010: pure rules that the fixture adapter and `services/oversight` both run live in this package; no
 * clock, no random, no store. The only I/O-like step is WebCrypto's signature check (`verifyDeviceAssertion`).
 * `@academorix/oversight-api/enforcement` is the only way in; no demo proof is reachable from here.
 */
export {
  ATTESTATION_FUTURE_SKEW_MS,
  ATTESTATION_MAX_AGE_MS,
  judgeAttestation,
  storedAttestationOf,
  type AppAttestClaims,
  type AttestationEvidence,
  type AttestationExpectations,
  type AttestationJudgement,
  type AttestationProblem,
  type AttestationVerdict,
  type PlayIntegrityClaims,
  type WebAuthnCreationClaims,
} from "./attestation";
export {
  checkStampAssertion,
  STAMP_MESSAGE_VERSION,
  stampAssertionMessage,
  type IssuedChallenge,
  type StampAssertionCheck,
  type StampAssertionInput,
  type StampAssertionRefusal,
  type StampDevice,
  type StampMessageFields,
} from "./assertion";
export {
  ecdsaRawOf,
  parseAuthenticatorData,
  sameBytes,
  sha256OfText,
  verifyDeviceAssertion,
  type AuthenticatorData,
  type DeviceAssertion,
} from "./webcrypto";
export {
  cappedAssuranceOf,
  deviceProofFlagsOf,
  SELF_REPORTED_SIGNALS,
  serverSignalsOf,
} from "./device-proofs";
export {
  checkReceipt,
  receiptAssuranceOf,
  receiptBindingOf,
  type AcademySignIn,
  type BoundFinding,
  type ReceiptBinding,
  type ReceiptCheck,
  type ReceiptCheckInput,
  type ReceiptVisitStage,
} from "./receipt";
export {
  attemptOutcomeOf,
  inARowDecisionOf,
  keptDeviceTimeMs,
  lockRefusalOf,
  startRefusalOf,
  visitsInARowOf,
  type InARowDecision,
  type LockRefusal,
  type StartRefusal,
} from "./visit-rules";
export {
  dutyOfficerAlertedOf,
  INCIDENT_ROUTES,
  incidentAlertOf,
  incidentFieldNotAccepted,
  incidentRouteOf,
  type IncidentAlert,
  type IncidentFieldRefusal,
  type IncidentRoute,
} from "./incidents";
