/**
 * @file index.ts
 * @description Purpose: The @academorix/api entry: the client contract, its parts and the shared helpers apps import.
 * Boundary: re-exports only; screens import hooks from @academorix/api/react, never an adapter.
 * Runtime: any (browser, React Native, node).
 * Governing contract: ADR 0018; AGENTS.md rule 1.
 */
export * from "./core/client";
export {
  CONTRACT_METHODS,
  CONTRACT_METHOD_NAMES,
  CONTRACT_PARTS,
  SESSION_METHODS,
  type ContractMethod,
  type ContractMethodName,
} from "./core/generated/academorix-client";
export * from "./core/errors";
export { newIdempotencyKey, savedIdempotencyKey, type Idempotent } from "./core/idempotency";
export * from "./core/endpoint-registry";
export * from "./core/platform/notifications";
export * from "./core/platform/tenancy";
export * from "./core/platform/settings";
export * from "./core/platform/settings-fw";
export * from "./core/platform/academy-admin";
export * from "./core/generated/settings";
export * from "./core/platform/theming";
export * from "./core/platform/security";
export * from "./core/academy/session-lock";
export * from "./core/platform/passkey-failure";
export * from "./core/platform/operator-recovery";
export * from "./core/platform/oauth";
export * from "./core/platform/assistant-approvals";
export * from "./core/platform/assistant-brief";
export * from "./core/platform/member-recovery";
export * from "./core/platform/policies";
export * from "./core/platform/verification";
export * from "./core/platform/workflows";
export * from "./core/ocr";
export * from "./core/platform/wallet-passes";
export * from "./core/academy/workforce-board";
export * from "./core/platform/workforce";
export * from "./core/platform/inspection-handshake";
export * from "./core/platform/workforce-handover";
export * from "./core/platform/staff-claims";
export * from "./core/platform/staff-status";
export * from "./core/platform/webhooks";
export * from "./core/platform/forms";
export * from "./core/platform/archive";
export * from "./core/academy/households";
export * from "./core/academy/invites";
export * from "./core/academy/scheduling";
export * from "./core/care/safety";
export * from "./core/money/commerce";
export * from "./core/platform/shop";
export * from "./core/academy/session-units";
export * from "./core/coaching/wearables";
export * from "./core/coaching/mediaday";
export * from "./core/vision/video";
export * from "./core/coaching/highlights";
export * from "./core/platform/showcase";
export * from "./core/coaching/saved-clips";
export * from "./core/vision/trial-video";
export * from "./core/coaching/skills";
export * from "./core/coaching/studio";
export * from "./core/platform/audit";
export * from "./core/academy/front-desk";
export * from "./core/care/gate-credentials";
export * from "./core/academy/enrollment";
export * from "./core/coaching/development";
export * from "./core/coaching/goals";
export * from "./core/coaching/coach-notes";
export * from "./core/comms/marketing";
export * from "./core/comms/site-revamp";
export * from "./core/comms/ops-website";
export * from "./core/comms/site-offers";
export * from "./core/comms/site-teams";
export * from "./core/comms/website-asks";
export * from "./core/platform/app-install";
export * from "./core/comms/website-words";
export * from "./core/academy/competition";
export * from "./core/academy/match";
export * from "./core/comms/stories";
export * from "./core/money/finance";
export * from "./core/venue/facilities";
export * from "./core/academy/hire";
export * from "./core/platform/cameras";
export * from "./core/academy/person-links";
export * from "./core/insights/assistant";
export * from "./core/money/ai-credits";
export * from "./core/insights/assistant-turns";
export * from "./core/insights/assistant-attachments";
export * from "./core/insights/assistant-attachment-view";
export * from "./core/platform/activity";
export * from "./core/platform/support";
export * from "./core/comms/website";
export * from "./core/comms/website-content";
export * from "./core/insights/reports";
export * from "./core/comms/messaging";
export * from "./core/comms/community";
export * from "./core/care/documents";
export * from "./core/platform/files";
export * from "./core/vision/video-upload";
export * from "./core/insights/search";
export * from "./core/care/medical";
export * from "./core/coaching/player-card";
export * from "./core/platform/console-pages";
export * from "./core/platform/signup";
export * from "./core/platform/sign-in-realm";
export * from "./core/platform/access";
export * from "./core/flags";
export * from "./core/flags.gates";
export * from "./core/flags.carves";
export * from "./core/module-install";
export * from "./core/platform/attestations";
export * from "./core/platform/bedrock-offers";
export * from "./core/config";
export * from "./core/contributions";
export * from "./core/academy/family-invites";
export * from "./core/academy/history-import";
export * from "./core/platform/shares";
export * from "./core/platform/onboarding";
export * from "./core/academy/held-invites";
export * from "./core/platform/go-live-requirements";
export * from "./core/platform/safeguarding-lead";
