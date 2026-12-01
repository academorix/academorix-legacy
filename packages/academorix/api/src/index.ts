/**
 * @file index.ts
 * @description Purpose: The @academorix/api entry: the client contract, its parts and the shared helpers apps import.
 * Boundary: re-exports only; screens import hooks from @academorix/api/react, never an adapter.
 * Runtime: any (browser, React Native, node).
 * Governing contract: ADR 0018; AGENTS.md rule 1.
 */
export * from "./client";
export {
  CONTRACT_METHODS,
  CONTRACT_METHOD_NAMES,
  CONTRACT_PARTS,
  SESSION_METHODS,
  type ContractMethod,
  type ContractMethodName,
} from "./generated/academorix-client";
export * from "./errors";
export { newIdempotencyKey, savedIdempotencyKey, type Idempotent } from "./idempotency";
export * from "./endpoint-registry";
export * from "./notifications";
export * from "./tenancy";
export * from "./settings";
export * from "./settings-fw";
export * from "./academy-admin";
export * from "./generated/settings";
export * from "./theming";
export * from "./security";
export * from "./session-lock";
export * from "./passkey-failure";
export * from "./operator-recovery";
export * from "./oauth";
export * from "./assistant-approvals";
export * from "./assistant-brief";
export * from "./member-recovery";
export * from "./policies";
export * from "./verification";
export * from "./workflows";
export * from "./ocr";
export * from "./wallet-passes";
export * from "./workforce-board";
export * from "./workforce";
export * from "./inspection-handshake";
export * from "./workforce-handover";
export * from "./staff-claims";
export * from "./staff-status";
export * from "./webhooks";
export * from "./forms";
export * from "./archive";
export * from "./households";
export * from "./invites";
export * from "./scheduling";
export * from "./safety";
export * from "./commerce";
export * from "./shop";
export * from "./session-units";
export * from "./wearables";
export * from "./video";
export * from "./highlights";
export * from "./showcase";
export * from "./saved-clips";
export * from "./trial-video";
export * from "./skills";
export * from "./studio";
export * from "./audit";
export * from "./front-desk";
export * from "./gate-credentials";
export * from "./enrollment";
export * from "./development";
export * from "./goals";
export * from "./coach-notes";
export * from "./marketing";
export * from "./site-revamp";
export * from "./ops-website";
export * from "./site-offers";
export * from "./site-teams";
export * from "./website-asks";
export * from "./app-install";
export * from "./website-words";
export * from "./competition";
export * from "./match";
export * from "./stories";
export * from "./finance";
export * from "./facilities";
export * from "./hire";
export * from "./cameras";
export * from "./person-links";
export * from "./assistant";
export * from "./ai-credits";
export * from "./assistant-turns";
export * from "./assistant-attachments";
export * from "./assistant-attachment-view";
export * from "./activity";
export * from "./support";
export * from "./website";
export * from "./website-content";
export * from "./reports";
export * from "./messaging";
export * from "./community";
export * from "./documents";
export * from "./files";
export * from "./video-upload";
export * from "./search";
export * from "./medical";
export * from "./player-card";
export * from "./console-pages";
export * from "./signup";
export * from "./sign-in-realm";
export * from "./access";
export * from "./flags";
export * from "./flags.gates";
export * from "./attestations";
export * from "./bedrock-offers";
export * from "./config";
export * from "./family-invites";
export * from "./history-import";
export * from "./shares";
export * from "./onboarding";
export * from "./held-invites";
export * from "./go-live-requirements";
export * from "./safeguarding-lead";
