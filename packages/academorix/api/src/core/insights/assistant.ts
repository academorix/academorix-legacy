/**
 * The Academorix Assistant (the contract) — services/academorix/assistant (capabilities) over services/platform/ai
 * (the engine; apps/academorix/docs/src/internal/adr/0007-ai-engine.md).
 *
 *   assistantRun        one capability for the record on screen -> an AI-labelled DRAFT the
 *                       person edits before using it (nothing is written to a record)
 *   aiSettings          whether AI is on for this academy (+ provider / secrets / usage for staff)
 *   updateAiSettings    the academy's switch, provider, monthly cap and match video AI outside
 *                       the US (settings.tenant.edit)
 *   assistantInterest / assistantRequests   the caller's own saved prompts
 *
 * The console chat streams over `/assistant/chat` (http/assistant-chat.ts, via `Realtime`).
 * The context is route + record kind + record id only. Safeguarding and medical kinds are
 * refused (`invalid_argument`): the assistant never receives those records, not even
 * their ids — the clients' context registries drop them first; the server is the backstop.
 */
import {
  isDeniedAssistantKind,
  type AiAcademyFeatures,
  type AiApprovalMode,
  type AiConnectHiddenReason,
  type AiConnectHostOption,
  type AiConnectorAreaScope,
  type AiConnectorCatalogue,
  type AiConnectorScope,
  type AiConnectorSide,
  type AiGeneratedToolKind,
  type AiHintKind,
  type AiHintState,
  type AiNeverAction,
  type AiPermissionGroupId,
  type AiPermissionId,
  type AiPermissionKind,
  type AiPermissionPreset,
  type AiPolicy,
  type AiPolicyCeiling,
  type AiPolicyChannel,
  type AiPolicyRole,
  type AssistantQualityMode,
  type AssistantQualityModesView,
  type GuidePlan,
  type Id,
  type Iso,
  type Money,
  type PlatformTour,
  type PlatformTourRecord,
  type StructureDraft,
  type UiActionName,
  type UiApp,
  type UiResult,
  type UiTier,
} from "@academorix/domain";

import type { AiCreditsApi, AiTurnCredits } from "../money/ai-credits";
import { isApiError } from "../errors";

/** The four assistants the console's "What I can do" grid shows. */
export type AssistantKind = "coach" | "academy" | "athlete" | "parent";

/** Record kinds the assistant may never be given, on either side of the wire (domain rule). */
export { ASSISTANT_DENIED_KINDS, isDeniedAssistantKind } from "@academorix/domain";

export interface AssistantContextRef {
  /** The console route the assistant was opened from ("/people/athletes/ath_adam"). */
  route: string;
  /** What the page is showing ("athlete", "team", "register", "thread", "dashboard"). */
  kind?: string | null;
  recordId?: string | null;
}

export interface AssistantInterestInput {
  idempotencyKey: string;
  context: AssistantContextRef;
  /** The prompt as typed or picked; empty for a plain "notify me". */
  prompt?: string;
  assistant?: AssistantKind | null;
  /** Put the caller on the launch notification list. */
  notify: boolean;
}

export interface AssistantInterest {
  id: string;
  savedAt: Iso;
  /** Whether the caller is on the launch list (now or from an earlier request). */
  notifying: boolean;
}

/** One of the caller's own saved requests (the panel's "Recent requests"). */
export interface AssistantSavedRequest {
  id: string;
  savedAt: Iso;
  prompt: string;
  route: string;
  kind: string | null;
}

/** The AI capabilities behind the apps' entry points (wire ids). */
export type AssistantCapability =
  | "coach.brief"
  | "coach.player-summary"
  | "coach.session-notes"
  | "coach.assessment-wording"
  | "athlete.progress"
  | "athlete.drill"
  | "family.week"
  | "family.thread-summary"
  | "family.translate"
  /** Spec 058 E.42: the payer's balances and charges explained (read-only; `text` optional). */
  | "family.billing"
  /** Onboarding "Describe it": `text` is the description → `structure`. */
  | "onboarding.structure"
  /**
   * The academy journey's guide (row 20.20): `subjectId` is the step, `text` what the founder
   * said; `suggestions` are proposed answers (lists JSON-encoded, `decodeGuideValue`).
   */
  | "onboarding.guide"
  /**
   * Phase 5a (ADR 0041): a short summary of a fixture's approved video numbers for the reader's
   * persona (`subjectId` is the fixture); only with `ai.video.summaries` on.
   */
  | "video.match-summary"
  /** A free question about the record on screen (`text`, with `subjectKind` + `subjectId`). */
  | "assistant.ask"
  /** Match Day: the coach's half-time talk points; `subjectId` is the fixture (`ai.match.halfTime`). */
  | "match.halftime-points"
  /**
   * The athlete's stored wearable session numbers (ACA-1514); `subjectId` is the athlete. Only while
   * the wearables module is on, with the guardian's Footbar consent and the athlete's AI consent.
   */
  | "athlete.wearables";

export type AssistantLocale = "en" | "ar" | "ru";

export interface AssistantRunInput {
  idempotencyKey: string;
  capability: AssistantCapability;
  /** The athlete / event / thread the capability is about, when it needs one. */
  subjectId?: string | null;
  locale: AssistantLocale;
  /** What the person typed (observation, rough notes); at most 2000 characters. */
  text?: string | null;
  /** family.translate: the language to translate into. */
  targetLocale?: AssistantLocale | null;
  /** coach.assessment-wording: which placement. */
  enrollmentId?: string | null;
  /** assistant.ask: what `subjectId` is ("athlete" | "event" | "thread" | …). */
  subjectKind?: string | null;
}

export interface AttributeSuggestion {
  key: string;
  label: string;
  value: number | string | boolean;
}

export interface AssistantRunResult extends AiTurnCredits {
  /** The metered engine call (`aic_...`). */
  id: string;
  capability: string;
  /** A draft: show it labelled AI-generated and editable. */
  text: string;
  aiGenerated: boolean;
  model: string;
  /** coach.assessment-wording only: validated attribute values to pre-fill. */
  suggestions: readonly AttributeSuggestion[];
  /** onboarding.structure only: the validated structure draft; null when nothing usable came back. */
  structure?: StructureDraft | null;
  /**
   * family.billing only (spec 058 E.42): next steps built from the payer's records, never from the
   * model. The app opens its own screen for each, where the person confirms; nothing is written here.
   */
  actions?: readonly AssistantAction[];
  /**
   * video.match-summary: the draft was written from the demo engine's numbers (the server's
   * `sample` mark), not from the video. Show `SampleResultNotice` with it (apps/academorix/docs/src/internal/standards/ui.md
   * "Sample results"); never work it out on the client.
   */
  sample?: boolean;
  /**
   * video.match-summary: the numbers were processed on secure servers in the EU or the US (never
   * Doha: null). Show `ProcessedInNotice` with the draft (apps/academorix/docs/src/internal/standards/ui.md "Processing
   * location"); never work it out on the client.
   */
  processedIn?: "eu" | "us" | null;
}

export interface AssistantAction {
  kind: "pay_invoice";
  invoiceId: string;
  number: string;
  amountDue: Money;
}

export interface AiSettings {
  enabled: boolean;
  /** The switch is on but an older AI notice was accepted: paused until the new one is accepted. */
  noticeOutdated: boolean;
  canManage: boolean;
  /**
   * Match video AI outside the US (`ai.video.ask.outsideUs`, ACA-1422 / ACA-2499): "Ask about
   * this match" and video summaries for an academy whose data region is not the US. Off by
   * default; an owner or admin turns it on in Settings → AI after accepting the words
   * (`setting.ai.video.ask.outsideUs.description`) by sending `acceptedVideoWording` equal to
   * `wordingVersion`. `on` is the server's effective answer (switch on AND the current words
   * accepted); `wordingOutdated`: switched on, but older words accepted (paused until the new
   * ones are). Everyone reads it; only `canManage` may change it.
   */
  videoOutsideUs: { on: boolean; wordingVersion: string; wordingOutdated: boolean };
  /**
   * The provider calls run on now (the Claude API while Bedrock is not allowed). This and the
   * rest: staff with settings.tenant.view only (null / [] / false for everyone else).
   */
  provider: string | null;
  /** What the academy saved: "default" (follow the platform), "anthropic" or "bedrock". */
  providerChoice: string | null;
  /** Capabilities an operator runs on another provider than `provider` (shown as exceptions). */
  capabilityProviders: readonly { capability: string; provider: string }[];
  /** The platform default provider. */
  defaultProvider: string | null;
  /** Owners / admins may choose, only while the operator allows Bedrock. */
  canChooseProvider: boolean;
  /** The choices a save may send right now ([] while the choice is hidden). */
  choices: readonly string[];
  monthlyCap: number | null;
  providers: readonly {
    id: string;
    configured: boolean;
    secretName: string;
    /** The model id calls use (operator flag, else the default); shown read-only. */
    model: string;
    /** Bedrock: the Region calls run in (eu-north-1); null for the Claude API. */
    region: string | null;
    /** The capability matrix: what this provider can do (shown as notes). */
    features: {
      webSearch: boolean;
      vision: boolean;
      promptCaching: boolean;
      inferenceGeo: boolean;
    };
    /** From the last real call or the operator's check; "not_callable" = the account can't use it. */
    modelStatus: "callable" | "not_callable" | "key_rejected" | "no_credit" | "unknown";
  }[];
  usage: {
    since: Iso;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    /** This month's answered calls per capability, most used first. */
    byCapability: readonly { capability: string; calls: number }[];
  } | null;
}

/**
 * One item of the Activity panel's "Jobs" tab: the caller's own AI work (an assistant run, a video
 * analysis, a highlight reel build, a skills attempt). `link` opens it; null when nothing does.
 */
export interface ActivityJob {
  id: string;
  kind: string;
  status: string;
  startedAt: Iso;
  link: string | null;
}

/** "Check now" in Settings → AI: the model check for the academy's provider in effect. */
export interface AiProviderCheck {
  result: {
    provider: string;
    model: string;
    /** callable · key_rejected · no_credit · not_callable · not_configured · failed (try again). */
    status:
      | "callable"
      | "key_rejected"
      | "no_credit"
      | "not_callable"
      | "not_configured"
      | "failed";
  };
  /** Settings → AI after the check. */
  settings: AiSettings;
}

/** Ops > System health: one AI provider's health line (AI-D10, ACA-1389). */
export interface AiProviderHealthLine {
  provider: string;
  /** The model id calls use now. */
  model: string;
  /** Bedrock: the Region calls run in; null for the Claude API. */
  region: string | null;
  configured: boolean;
  /** Whether the operator flag lets calls use it (always true for the Claude API). */
  allowed: boolean;
  /** engine_off · not_allowed · not_configured · unchecked · healthy · stale · failing. */
  health:
    | "engine_off"
    | "not_allowed"
    | "not_configured"
    | "unchecked"
    | "healthy"
    | "stale"
    | "failing";
  /** The last recorded outcome ("unknown" before any). */
  status: "callable" | "not_callable" | "key_rejected" | "no_credit" | "unknown";
  /** The provider's HTTP status at that outcome (0: never called); null before any. */
  httpStatus: number | null;
  checkedAt: Iso | null;
}

export interface AiProviderHealth {
  /** The platform kill switch `ai.engine`. */
  engineOn: boolean;
  providers: readonly AiProviderHealthLine[];
}

/**
 * `PUT /ai/quality-modes` (ACA-1515, owners / admins): the academy's default Assistant mode and /
 * or its lock. Omit a field to keep what is stored; at least one is needed.
 */
export interface UpdateAiQualityModesInput {
  idempotencyKey: string;
  academyDefault?: AssistantQualityMode;
  locked?: boolean;
}

export interface UpdateAiSettingsInput {
  idempotencyKey: string;
  enabled: boolean;
  /** Omit to keep the stored choice (the choice is hidden while Bedrock is not allowed). */
  provider?: "default" | "anthropic" | "bedrock";
  monthlyCap: number | null;
  /** Turning AI on: the AI notice version the admin accepted (`AI_NOTICE_VERSION`). */
  acceptedNotice?: string;
  /**
   * Match video AI outside the US (`ai.video.ask.outsideUs`). Omit to keep what is stored.
   * Turning it on needs `acceptedVideoWording`.
   */
  videoOutsideUs?: boolean;
  /** Turning it on: the words version the admin accepted (`videoOutsideUs.wordingVersion`). */
  acceptedVideoWording?: string;
}

/** Stable server refusals the apps key their copy on. */
export const AI_OFF_MESSAGE = "Academorix AI is turned off for this academy";
export const AI_CAP_MESSAGE = "This academy has used this month's AI allowance";
/** The provider refused the model (access denied / unknown model): never the provider's text. */
export const AI_MODEL_UNAVAILABLE_MESSAGE = "AI model not available";
/** The model declined the request (stop_reason "refusal"). */
export const AI_REFUSED_MESSAGE = "AI declined this request";
/** C9: the athlete a capability is about has no AI "yes" in the Consent Centre. */
export const AI_CONSENT_MISSING_MESSAGE =
  "Academorix AI isn't allowed for this athlete: a guardian (or the athlete, from 18) can allow it in the Consent Centre";
/** The platform kill switch (`ai.engine`) is off. */
export const AI_PLATFORM_OFF_MESSAGE = "Academorix AI is not available right now";
/**
 * One question used its step or token budget (`ai.agent.turnTokenCap`; the engine's
 * `TURN_BUDGET_SPENT`, the assistant loop's `TURN_BUDGET`). Not a rate limit: waiting doesn't
 * help, a narrower question does (ACA-2435).
 */
export const AI_TURN_BUDGET_MESSAGE = "This question used its AI budget";

/**
 * Idris r2: a photo that may show a child goes to AI only when every athlete in it has BOTH a photo
 * consent in force AND a current AI consent (services/platform/ai/src/modules/ai/functions/image-input.function.ts). One message for
 * both refusals (a photo that names nobody, a photo of someone without both consents), so the
 * answer never says which child or which consent.
 */
export const AI_IMAGE_CONSENT_MESSAGE =
  "This photo can't be read by Academorix AI: everyone in it needs both photo consent and AI consent in the Consent Centre";

/**
 * Notices on an answer that DID come back (ai.generate `notices`, ai.stream's done frame): the
 * person sees each one next to the answer.
 *   ai_image_not_read   the vision model was busy or down, so a text model answered WITHOUT the
 *                       image (Idris r2 addendum): the answer is from the text alone.
 */
export type AiNotice = "ai_image_not_read";
export const AI_NOTICES: readonly AiNotice[] = ["ai_image_not_read"];
export const isAiNotice = (v: unknown): v is AiNotice => AI_NOTICES.some((n) => n === v);

/** Why the engine didn't answer — one id per message the apps show (and the fix they offer). */
export type AiFailure =
  | "off"
  | "notConfigured"
  | "cap"
  | "rate"
  /** One question needed more steps or tokens than its budget: "try a narrower question". */
  | "budget"
  | "denied"
  | "notFound"
  /** The model can't be called right now, or the platform switch is off: "try again later". */
  | "unavailable"
  /** C9: no AI consent for the athlete this is about. */
  | "noConsent"
  /** Idris r2: a photo without both photo and AI consent for everyone in it. */
  | "imageConsent"
  /** The model declined this request: "I can't help with that". */
  | "refused"
  | "generic";

export function aiFailure(code: string, message: string): AiFailure {
  if (code === "failed_precondition" && message === AI_OFF_MESSAGE) return "off";
  if (
    code === "failed_precondition" &&
    (message === AI_MODEL_UNAVAILABLE_MESSAGE || message === AI_PLATFORM_OFF_MESSAGE)
  )
    return "unavailable";
  if (code === "failed_precondition" && message === AI_CONSENT_MISSING_MESSAGE) return "noConsent";
  if (code === "failed_precondition" && message === AI_IMAGE_CONSENT_MESSAGE) return "imageConsent";
  if (code === "failed_precondition" && message === AI_REFUSED_MESSAGE) return "refused";
  if (code === "failed_precondition" && /not configured/.test(message)) return "notConfigured";
  // The budget stop: `resource_exhausted` from the engine or the loop, `unavailable` when the
  // loop ran out of steps without an answer. Matched on the exact message only.
  if (
    (code === "resource_exhausted" || code === "unavailable") &&
    message === AI_TURN_BUDGET_MESSAGE
  )
    return "budget";
  if (code === "resource_exhausted") return message === AI_CAP_MESSAGE ? "cap" : "rate";
  if (code === "invalid_argument" && /safeguarding or medical/.test(message)) return "denied";
  if (code === "not_found") return "notFound";
  return "generic";
}

export const aiFailureOf = (e: unknown): AiFailure =>
  isApiError(e) ? aiFailure(e.code, e.message) : "generic";

/** The answer language for an app locale (pseudo-locales answer in English). */
export function assistantLocale(locale: string): AssistantLocale {
  const l = locale.slice(0, 2);
  return l === "ar" || l === "ru" ? l : "en";
}

/** Whether Academorix AI is available to the caller (DPIA C10), and why not. */
export interface AssistantAvailability {
  available: boolean;
  /**
   * Why not. `minor_athlete` (an athlete under 18) and `role_excluded` (medical or safeguarding
   * staff only) are the roles AI is never for: show "Academorix AI is not available for this
   * role" (`ai.notForRole`, `aiNotForRole`) where an entry point would be, never a client role check.
   */
  reason: "minor_athlete" | "role_excluded" | "platform_off" | "academy_off" | null;
  /**
   * The optional assistant features on for the caller, read from the capability flags on the
   * server (each off by default). Present whenever `available` is true. Show an entry point only
   * for a feature that is true here (the server still checks on every use).
   */
  features?: AssistantFeatures;
}

/** Whether the availability answer means "AI is not for this role" (not a switch that is off). */
export const aiNotForRole = (a: Pick<AssistantAvailability, "reason"> | undefined): boolean =>
  a?.reason === "minor_athlete" || a?.reason === "role_excluded";

export interface AssistantFeatures {
  /** The tool-calling agent (chat protocol v2). */
  agent: boolean;
  /** Saved conversations. */
  threads: boolean;
  /** "Search the web": a question in the no-record web mode (`mode: "web"` on a v2 ask). */
  webSearch: boolean;
  /**
   * Coach Studio proposals (item 13, staff only): answers may carry a `studio_proposal` action
   * that opens a board in Coach Studio with the instruction in the Studio AI box.
   */
  studio: boolean;
  /** Credits priced from tokens (ADR 0038). */
  credits: boolean;
  /** The Sidekick settings drawer behind the panel's gear. */
  settings: boolean;
  /** Answer preferences (tone, length, language). */
  preferences: boolean;
  /** "Let AI draft this" hints. */
  hints: boolean;
  /** Dictation in the mobile composer (on device). */
  dictation: boolean;
  /** What Academorix AI may do for me (AI permissions). */
  permissions: boolean;
  /** Outside assistant consent and Connected apps. */
  connectors: boolean;
  /** AI drives the interface through the UI registry (ADR 0037). */
  uiTools: boolean;
  /** AI guides from guide anchors. */
  guides: boolean;
  /** Academorix AI on Live Boards (staff only, ADR 0039). */
  liveBoard: boolean;
  /** The Coach Studio redesign (staff only). */
  studioV2: boolean;
  /** Match Day (the match event log). */
  matchDay: boolean;
  /** Auto story drafts. */
  stories: boolean;
  /** Video match analysis. */
  video: boolean;
  /**
   * "Ask about this match" (staff only): the chat agent can answer from a match's event list and
   * stats with the matching clips' time ranges. The server's region rule is folded in: a US
   * academy by the flag alone; any other data region only while the academy's own setting
   * `ai.video.ask.outsideUs` is on (ACA-1422); an unknown region never. Screens follow this
   * answer and never read a region themselves.
   */
  videoAsk: boolean;
  /**
   * Attach images and PDFs to a question (`ai.attachments`, ACA-1513): on only while the provider
   * in effect reads them. Show the composer's attach button only while true; the server checks
   * every file again on every question.
   */
  attachments: boolean;
  /**
   * Assistant quality as named modes (ACA-1515): show the composer's Fast / Balanced / Smart
   * picker (read the academy's default and lock with `aiQualityModes`). The server decides the
   * mode of every question again and refuses one the academy locked out.
   */
  qualityModes: boolean;
}

export interface AssistantApi extends AiCreditsApi {
  /** Whether AI is available to the caller: never for an athlete under 18; else the switches. */
  assistantAvailability(): Promise<AssistantAvailability>;
  /** Runs one AI capability; the answer is a draft the person reviews (never saved here). */
  assistantRun(input: AssistantRunInput): Promise<AssistantRunResult>;
  /** Whether AI is on for this academy, and (staff) provider, secrets and usage. */
  aiSettings(): Promise<AiSettings>;
  /** Turn AI on / off, pick the provider, set the monthly cap (owner / admin). */
  updateAiSettings(input: UpdateAiSettingsInput): Promise<AiSettings>;
  /**
   * `GET /ai/quality-modes` (ACA-1515): the Assistant's named modes, the academy's default, its
   * lock, and whether the caller may pick (`canChoose`) or change them (`canManage`). Mode words
   * only, never a model. `failed_precondition` (`ai_quality_modes_off`) while modes are off.
   */
  aiQualityModes(): Promise<AssistantQualityModesView>;
  /**
   * `PUT /ai/quality-modes` (ACA-1515): owners / admins (`settings.tenant.edit`) set the default
   * mode and / or lock it for every member. Audited as mode words; refused while modes are off.
   */
  updateAiQualityModes(input: UpdateAiQualityModesInput): Promise<AssistantQualityModesView>;
  /**
   * Owners / admins: check the academy's provider in effect now (one call with a fixed word, no
   * academy data, no credit). Refused while the platform switch is off; once a minute per academy.
   */
  checkAiProvider(input: { idempotencyKey: string }): Promise<AiProviderCheck>;
  /**
   * Platform operators: the health line per AI provider for Ops > System health (recorded
   * outcomes and flags only; never calls a provider).
   */
  aiProviderHealth(): Promise<AiProviderHealth>;
  /**
   * The caller's own scheduled AI runs (coach brief, family weekly, term reports), newest first,
   * at most 50; empty while every workflow flag is off.
   */
  myAssistantJobs(): Promise<{ jobs: readonly ActivityJob[] }>;
  /** Saves a prompt to the caller's history (`notify` also joins the old launch list). */
  assistantInterest(input: AssistantInterestInput): Promise<AssistantInterest>;
  /** Whether the caller already asked to be told at launch. */
  assistantWaitlist(): Promise<{ notifying: boolean }>;
  /**
   * The caller's own saved prompts, newest first (at most `limit`, default 10). Never anyone
   * else's, and never a "notify me" with no prompt.
   */
  assistantRequests(q?: { limit?: number }): Promise<readonly AssistantSavedRequest[]>;
  /**
   * The caller's own saved conversations, most recent first (`ai.threads`; empty while it is
   * off). `before` is the previous page's `nextCursor`.
   */
  assistantThreads(q?: { limit?: number; before?: string }): Promise<AssistantThreadPage>;
  /** One of the caller's conversations with its messages, oldest first (anyone else's: not_found). */
  assistantThread(id: string): Promise<AssistantThreadDetail>;
  /** Rename the caller's conversation (1–80 characters, no health or safeguarding details). */
  renameAssistantThread(input: RenameAssistantThreadInput): Promise<AssistantThread>;
  /** Delete the caller's conversation and its messages (works whatever `ai.threads` says). */
  deleteAssistantThread(input: DeleteAssistantThreadInput): Promise<{ deleted: boolean }>;
  /**
   * The asker's verdict on one of their AI drafts (a chat answer's `draftId`, a card's draft);
   * a second verdict replaces the first. Anyone else's draft: not_found.
   */
  assistantDraftFeedback(
    input: AssistantDraftFeedbackInput,
  ): Promise<{ id: string; verdict: string }>;
  /**
   * The scheduled AI workflows (coach morning brief, family weekly summary): whether each is
   * available to the caller here (the academy's flag and their own eligibility, decided by the
   * server) and whether they opted in. Off by default: every workflow `available: false`.
   */
  assistantWorkflows(): Promise<{ workflows: readonly AssistantWorkflow[] }>;
  /** Opt in (only while available) or out (always) of one workflow: the caller's own choice. */
  setAssistantWorkflow(input: SetAssistantWorkflowInput): Promise<AssistantWorkflow>;
  /**
   * The caller's own term report drafts (`ai.workflows.termReports`), newest first, optionally for
   * one athlete and / or term. The coach only: anyone else's is not_found; a child whose AI consent
   * is withdrawn is never returned.
   */
  assistantTermDrafts(q?: {
    athleteId?: string;
    termKey?: string;
  }): Promise<{ drafts: readonly TermDraft[] }>;
  /** Replace a draft's text (2000 characters at most); a kept draft goes back to `draft`. */
  editAssistantTermDraft(input: EditTermDraftInput): Promise<TermDraft>;
  /** Keep or discard a draft (not once shared). */
  setAssistantTermDraftStatus(input: SetTermDraftStatusInput): Promise<TermDraft>;
  /** Share a kept draft with the family as a shared coach note (once; the term review shows it). */
  shareAssistantTermDraft(input: ShareTermDraftInput): Promise<TermDraft>;
  /**
   * The Sidekick settings drawer (`ai.sidekick.settings`; not_found while off): the tabs this
   * person gets (the server's answer, never a client role check) and their own preferences.
   */
  sidekickSettings(): Promise<SidekickSettings>;
  /** Set the caller's own tone / length / reply language / dictation / hint suggestions. */
  setAiPreferences(input: SetAiPreferencesInput): Promise<SidekickSettings>;
  /** "Let AI draft this": the caller's own hint counters (`ai.hints`; not_found while off). */
  aiHints(): Promise<AiHints>;
  /** About to show a hint: the server answers `show` from the frequency rules and counts it. */
  aiHintShown(input: AiHintPressInput): Promise<AiHints & { show: boolean }>;
  /** The person opened the Sidekick from a hint. */
  aiHintUsed(input: AiHintPressInput): Promise<AiHints>;
  /** "Don't suggest this". */
  aiHintDismissed(input: AiHintPressInput): Promise<AiHints>;
  /** Settings → Me → Reset: every hint counter back to zero. */
  resetAiHints(input: { idempotencyKey: string }): Promise<AiHints>;
  /**
   * What Academorix AI may do for me (`ai.permissions`; not_found while off): the effective view —
   * groups by role, counts, rows the academy locked, the never-list. All from the server.
   */
  aiPermissions(): Promise<AiPermissionsView>;
  /** The caller's own preset (+ Custom switches); audited with ids and counts. */
  setAiPermissions(input: SetAiPermissionsInput): Promise<AiPermissionsView>;
  /** The academy's AI ceiling (owners / admins; permission_denied otherwise). */
  academyAiFeatures(): Promise<{ features: AiAcademyFeatures }>;
  /** Switch areas of Academorix AI on or off for the whole academy (owners / admins; audited). */
  setAcademyAiFeatures(input: SetAcademyAiFeaturesInput): Promise<{ features: AiAcademyFeatures }>;
  /**
   * Outside assistant consent screen (`ai.connectors.consent`; the area catalogue also through
   * `ai.connectors.staff`; not_found while off): what the server offers this person in the session
   * academy now (the four layers of ACA-2716), never a list the client builds.
   */
  connectorConsent(input: {
    client: string;
    name?: string;
    catalogue?: AiConnectorCatalogue;
  }): Promise<ConnectorConsent>;
  /** Allow: a scoped grant for 90 days in the session academy; the connector token is returned once. */
  createConnectorGrant(input: CreateConnectorGrantInput): Promise<ConnectorGrantCreated>;
  /** Connected apps: the caller's live grants in this academy, each with what is in force now. */
  connectorGrants(): Promise<{ grants: readonly ConnectorGrant[] }>;
  /** Revoke one of the caller's grants (another's is not_found). */
  revokeConnectorGrant(input: { id: string }): Promise<{ grant: ConnectorGrant }>;
  /**
   * Where this academy's AI data goes (ACA-2747, `ai.policies`; not_found while off): storage, the
   * approved AI providers and Regions, each chat channel's provider and the children rule. Owners /
   * admins (settings.tenant.view or .edit; permission_denied otherwise). All from the server.
   */
  aiDataFlow(): Promise<AiDataFlow>;
  /** Record the provider a chat channel passes through (settings.tenant.edit; audited). */
  recordAiChannelProvider(input: RecordAiChannelProviderInput): Promise<AiDataFlow>;
  /** Remove a channel's provider record: the channel stops carrying AI messages. */
  removeAiChannelProvider(input: { channel: AiAssistantChannel }): Promise<AiDataFlow>;
  /**
   * The academy's AI policy (ACA-2744, `ai.policies`; `available` is false while it is off): the
   * academy's choice, the policy in effect inside its organization's ceiling, what the ceiling
   * locks, and the generated tools that can be switched on by role. Owners / admins
   * (settings.tenant.edit; permission_denied otherwise). The server reads the policy on every call;
   * a client only shows it and never decides from it.
   */
  aiPolicy(): Promise<AiPolicyView>;
  /**
   * Change parts of it: a fresh second factor (`step_up_required` otherwise), the version the page
   * loaded (`aborted` = someone saved since: reload); a choice above the ceiling is refused. Audited.
   */
  setAiPolicy(input: SetAiPolicyInput): Promise<AiPolicyView>;
  /**
   * The connect buttons for outside assistants (ACA-2748): Claude, ChatGPT, Cursor and Codex, each
   * opening its own setup or copying the MCP address (OAuth, never a key), or none and why. The
   * server decides for the caller in the session academy (the academy's flags, its AI policy, the
   * person's own scopes); a client draws exactly what it answers.
   */
  aiConnectOptions(): Promise<AiConnectOptions>;
  /** An organization's AI ceiling over its academies (its members; not_found otherwise). */
  aiPolicyCeiling(input: { accountId: string }): Promise<AiPolicyCeilingView>;
  /**
   * Set an organization's ceiling (owners, and admins reaching every academy; a fresh second
   * factor and the version loaded). Applies to every academy at once; audited in each.
   */
  setAiPolicyCeiling(input: SetAiPolicyCeilingInput): Promise<AiPolicyCeilingView>;
  /**
   * The caller's own Assistant switches in this academy (ACA-2755): WhatsApp, Telegram, email,
   * Apple and the morning brief, each with whether the academy allows it now (its AI switch and the
   * channel's ceiling, `ai.channels.*` / `ai.morningBrief`, off in production), the current answer,
   * when and how it was recorded, and for a chat channel whether a link is live. All from the
   * server; never recompute `available` client-side.
   */
  aiChannelConsents(): Promise<AiChannelConsents>;
  /**
   * Switch one on (failed_precondition while the academy doesn't allow it, or AI isn't for this
   * member) or off (never refused). Each change is a consent record (who, when, how).
   */
  setAiChannelConsent(input: SetAiChannelConsentInput): Promise<AiChannelConsents>;
  /** Unlink a chat channel: its live links are revoked and its consent withdrawn (never refused). */
  unlinkAiChannel(input: { channel: AiAssistantChannel }): Promise<AiChannelConsents>;
  /**
   * The academy's switch for staff outside assistants (`ai.connectors.staff`, ACA-2716): owners and
   * admins read it; not_found while the flag is off. `canChange` is the server's answer.
   */
  connectorStaffSwitch(): Promise<ConnectorStaffSwitch>;
  /** Turn staff outside assistants on or off for the academy: its owner only; audited. */
  setConnectorStaffSwitch(input: SetConnectorStaffSwitchInput): Promise<ConnectorStaffSwitch>;
  /**
   * Writes an outside assistant asked for and the person still has to approve (ACA-2723,
   * `ai.approvals.outside`; not_found while off): the caller's own, still waiting, newest first.
   * Read only from the person's own first-party session (permission_denied otherwise).
   */
  outsideApprovals(): Promise<{ approvals: readonly OutsideApproval[] }>;
  /** One of the caller's own approvals in any state (opened from the push); not_found otherwise. */
  outsideApproval(input: { id: string }): Promise<{ approval: OutsideApproval }>;
  /**
   * Approve exactly the card the person saw (`previewHash` of the read). Never from the session
   * that asked. Every refusal answers the same fixed words (failed_precondition); where the
   * academy's sign-in policy marks writes it may answer `step_up_required` (confirm it's you, then
   * press again). No idempotency key on purpose: a second press answers the fixed words.
   */
  approveOutsideApproval(input: OutsideApprovalPressInput): Promise<{ approval: OutsideApproval }>;
  /** Decline: the assistant's confirmation is dropped, so nothing it holds can run. */
  declineOutsideApproval(
    input: OutsideApprovalDeclineInput,
  ): Promise<{ approval: OutsideApproval }>;
  /**
   * Linking a chat (ACA-2718), the page `/link/chat#r=<token>` on the sign-in host: what the
   * sign-in link would link (the chat's channel and hint), the academy it lands in (the session's;
   * switch it with `useSwitchTenant`), whether it may be linked there now, and the phone check.
   * The token is the URL fragment's; not_found when it is unknown, used or expired.
   */
  channelLinkRequest(input: { token: string }): Promise<ChannelLinkRequestView>;
  /** Confirm: the 6-digit code to type back in the chat (shown once; never stored). */
  confirmChannelLinkRequest(input: { token: string }): Promise<ChannelLinkCode>;
  /** Connected apps: the caller's live chat links in the session's academy. */
  channelLinks(): Promise<ChannelLinks>;
  /** Revoke one of the caller's chat links (as unlinking its channel); anyone else's: not_found. */
  revokeChannelLink(input: { id: string }): Promise<ChannelLinks>;
  /** Move the caller's link for a channel from another of their academies to the session's one. */
  moveChannelLink(input: { channel: AiAssistantChannel }): Promise<ChannelLinks>;
  /**
   * ACA-2748, a WhatsApp or Telegram connect button pressed: the deeplink that opens the
   * assistant's chat with a start code in it, for the session's academy (open it once; never cache
   * it). WhatsApp needs the member's verified phone. Refused when the academy's AI, the channel's
   * flag, the person or the academy's AI policy says no (the server decides; rule 5).
   */
  startChannelLink(input: { channel: AiChatStartChannel; locale?: string }): Promise<ChatStartLink>;
  /** Where the caller's start stands: waiting for the chat, or claimed by a chat (its •••hint). */
  channelLinkStart(input: { channel: AiChatStartChannel }): Promise<ChatStartStatus>;
  /** Confirm the chat that claimed the start: it is linked (once); not_found when gone or expired. */
  confirmChannelLinkStart(input: { channel: AiChatStartChannel }): Promise<ChannelLinks>;
  /** The page `/link/chat#s=<token>`: what a step-up link is for (the caller's own, else not_found). */
  channelStepUp(input: { token: string }): Promise<ChannelStepUpView>;
  /** Step up a link (a fresh second factor on this session; step_up_required otherwise). */
  confirmChannelStepUp(input: { token: string }): Promise<ChannelStepUpDone>;
  /**
   * The academy's saved AI guides for one app (`ai.guides`; not_found while off), each narrowed to
   * the caller by the server (steps they may not take are dropped; `stale` = anchors gone).
   */
  savedGuides(input: { app: UiApp }): Promise<{ guides: readonly SavedGuide[] }>;
  /** Save a reviewed AI guide as a curated walkthrough (owners / admins; anchors checked). */
  saveGuide(input: SaveGuideInput): Promise<{ guide: SavedGuide }>;
  /**
   * The PLATFORM scope of the guides store (ACA-1540): the tours Ops manages for every academy, for
   * one app; the switched-off ones as `enabled: false` with no slides, so the apps hide them. Any
   * signed-in person of an academy; not an AI feature (no flag). The apps merge them over their code
   * catalogues and keep the code's tour where there is no record.
   */
  platformGuides(input: { app: UiApp }): Promise<{ tours: readonly PlatformTour[] }>;
  /** Ops: every tour, the code seed overlaid with the stored records (operators; `canEdit` = `platform_config`). */
  operatorPlatformGuides(): Promise<{ tours: readonly PlatformTourRecord[]; canEdit: boolean }>;
  /** Ops: save one tour (`platform_config`, a fresh second factor, a reason of 10–500 characters). */
  savePlatformGuide(input: SavePlatformGuideInput): Promise<PlatformTourRecord>;
  /** Ops: give a tour back to the code (deletes its record; a tour the code lacks disappears). */
  resetPlatformGuide(input: ResetPlatformGuideInput): Promise<{ tour: PlatformTourRecord | null }>;
  /** Ops: store every code tour that has no record yet (never overwrites a record). */
  seedPlatformGuides(input: {
    idempotencyKey: string;
    reason: string;
  }): Promise<{ added: number; total: number }>;
  /**
   * Ops > AI > Assistant apps (ACA-2746, kill switch level 5): the outside assistant apps an
   * operator blocked in every academy (operators; `canEdit` = `platform_config`).
   */
  operatorAiClientBlocks(): Promise<{ blocks: readonly AiClientBlock[]; canEdit: boolean }>;
  /**
   * Ops: block one app by its client id (`platform_config`, a fresh second factor, a reason of
   * 10–500 characters). The app's next request in any academy answers the fixed words; blocking a
   * blocked app keeps the first block.
   */
  blockAiClient(input: AiClientBlockInput): Promise<{ block: AiClientBlock }>;
  /** Ops: take a block off (same rules); not_found when the app is not blocked. */
  unblockAiClient(input: AiClientBlockInput): Promise<{ clientId: string }>;
}

/** An outside assistant app an operator blocked (ACA-2746). */
export interface AiClientBlock {
  /** The app's client id as blocked (trimmed, lower case): a connector id or an OAuth client id. */
  clientId: string;
  /** The operator's reason. */
  reason: string;
  /** usr_… the operator who blocked it. */
  blockedBy: string;
  /** ISO time of the block. */
  blockedAt: string;
}

export interface AiClientBlockInput {
  idempotencyKey: string;
  clientId: string;
  reason: string;
}

export interface SavePlatformGuideInput {
  idempotencyKey: string;
  /** The tour's id (the address); it must equal `tour.id`. */
  id: string;
  tour: PlatformTour;
  reason: string;
}

export interface ResetPlatformGuideInput {
  idempotencyKey: string;
  id: string;
  reason: string;
}

/** An AI guide the guide player runs (manifest anchors and route ids only; `@academorix/domain`). */
export type AssistantGuide = GuidePlan;

export interface SavedGuide {
  id: string;
  app: UiApp;
  title: string;
  guide: AssistantGuide;
  stale: boolean;
  createdAt: Iso;
}

export interface SaveGuideInput {
  idempotencyKey: string;
  app: UiApp;
  guide: AssistantGuide;
}

/** One row of the Permissions tab (the server's answer). */
export interface AiPermissionRow {
  id: AiPermissionId;
  kind: AiPermissionKind;
  /** The person's own choice. */
  chosen: boolean;
  /** What the AI may do: academy ceiling ∩ role ∩ choice. */
  allowed: boolean;
  /** "academy" when the academy switched the area off (the row can't be turned on). */
  locked: string | null;
}

export interface AiPermissionGroup {
  id: AiPermissionGroupId;
  allowed: number;
  total: number;
  permissions: readonly AiPermissionRow[];
}

export interface AiPermissionsView {
  preset: AiPermissionPreset;
  groups: readonly AiPermissionGroup[];
  allowed: number;
  total: number;
  lockedByAcademy: number;
  /** Never on any setting. */
  never: readonly AiNeverAction[];
}

export interface SetAiPermissionsInput {
  idempotencyKey: string;
  preset: AiPermissionPreset;
  /** Custom switches, merged over the stored ones. */
  custom?: Partial<Record<AiPermissionId, boolean>>;
}

export interface SetAcademyAiFeaturesInput {
  idempotencyKey: string;
  features: Partial<AiAcademyFeatures>;
}

export interface ConnectorConsent {
  clientId: string;
  clientName: string;
  /** Which catalogue the scopes come from: legacy (a guardian's billing scopes) or area. */
  catalogue: AiConnectorCatalogue;
  /** What the server offers now (empty = nothing to offer this person here). */
  scopes: readonly AiConnectorScope[];
  /** The academy the grant would be for: always the session's (switch academy to choose another). */
  academy: { id: string; name: string };
  expiresInDays: number;
  /** A live grant for this app exists in this academy (Allow replaces it). */
  connected: boolean;
  /**
   * The academy connects outside assistants with OAuth (ACA-2726): no pasted token is minted any
   * more; the person adds Academorix in the assistant and approves it in the app's consent sheet.
   */
  pastedTokenRetired: boolean;
}

export interface ConnectorGrant {
  id: string;
  clientId: string;
  clientName: string;
  /** What the person allowed (an earlier guardian grant keeps its billing scopes). */
  scopes: readonly AiConnectorScope[];
  /** family (`ai.connectors.consent`) or staff (`ai.connectors.staff`). */
  kind: AiConnectorSide;
  /** What is in force now: the server's overlap of the four layers, never recomputed here. */
  scopesInEffect: readonly AiConnectorAreaScope[];
  createdAt: Iso;
  expiresAt: Iso;
  lastUsedAt: Iso | null;
}

/** An assistant chat channel (ACA-2717). */
export type AiAssistantChannel = "whatsapp" | "telegram" | "email" | "apple";

/** Why AI data may not go somewhere (services/academorix/assistant/src/modules/ai_consent/functions/residency.ts, in rule order). */
export type AiResidencyRefusal =
  | "region_unknown"
  | "region_not_open"
  | "storage_elsewhere"
  | "legal_version_unknown"
  | "no_approved_provider"
  | "provider_not_approved"
  | "channel_provider_not_in_register"
  | "channel_location_unconfirmed"
  | "channel_provider_not_recorded"
  | "channel_provider_changed"
  | "children_switch_off"
  | "children_consent_missing";

/** A name in every catalogue locale, from the server's registry. */
export interface AiLocalisedName {
  en: string;
  ar: string;
  ru: string;
}

/** One place our own model may process for the academy (an approved provider ∩ the region). */
export interface AiDataFlowRoute {
  provider: "anthropic" | "bedrock";
  /** Amazon Bedrock: the AWS Region. The Claude API: its inference location. */
  location: string;
  /** Where the legal text says it processes, in its own words. */
  place: string;
}

/** One chat channel and the provider its messages pass through. */
export interface AiDataFlowChannel {
  channel: AiAssistantChannel;
  provider: string;
  processorKey: string;
  /** The provider is on the processor register. */
  inRegister: boolean;
  /** Where it processes as the register says (`unconfirmed` until confirmed); null = not listed. */
  where: string | null;
  location: string | null;
  recordedAt: Iso | null;
  /** The channel may carry AI messages for this academy now (as far as residency goes). */
  allowed: boolean;
  refusal: AiResidencyRefusal | null;
  /** What has to happen before its place is known (an owner step, a provider read). */
  pending: string;
}

/** Where an academy's AI data goes (`aiDataFlow`). */
export interface AiDataFlow {
  region: {
    id: string;
    known: boolean;
    open: boolean;
    servedHere: boolean;
    name: AiLocalisedName | null;
  };
  /** Where everything the AI surface keeps is stored; null = nowhere (unknown or closed region). */
  storage: { country: string; name: AiLocalisedName } | null;
  legalVersion: string | null;
  inference: readonly AiDataFlowRoute[];
  channels: readonly AiDataFlowChannel[];
  children: { academySwitchOn: boolean; guardianConsentRequired: boolean };
  /** The residency answer for the in-app chat right now. */
  chat: { allowed: boolean; refusal: AiResidencyRefusal | null };
  /** The caller may record channel providers (settings.tenant.edit). */
  canEdit: boolean;
}

export interface RecordAiChannelProviderInput {
  idempotencyKey: string;
  channel: AiAssistantChannel;
}

/** A generated tool an admin can switch on by role in the AI policy (ACA-2721's table). */
export interface AiPolicyTool {
  name: string;
  /** The catalogue's service (`attendance`). */
  service: string;
  kind: AiGeneratedToolKind;
}

/** The academy's AI policy page (`aiPolicy`, ACA-2744). */
export interface AiPolicyView {
  /** `ai.policies` is on for this academy (nothing can be changed otherwise). */
  available: boolean;
  /** 0 = never saved (the default policy). Send it back with a change. */
  version: number;
  updatedAt: Iso | null;
  /** What the academy chose. */
  policy: AiPolicy;
  /** What applies now: the choice inside the organization's ceiling. */
  effective: AiPolicy;
  /** The organization's ceiling, or null when the academy has none. */
  ceiling: AiPolicyCeiling | null;
  /** The parts of the choice the ceiling does not allow (`channels.whatsapp`, `approvalMode` …). */
  locks: readonly string[];
  tools: readonly AiPolicyTool[];
  transcriptDaysMin: number;
  transcriptDaysMax: number;
}

/** Only the parts to change. */
export interface AiPolicyPatchInput {
  channels?: Partial<Record<AiPolicyChannel, boolean>>;
  connectRoles?: AiPolicyRole[];
  tools?: { role: AiPolicyRole; tools: string[] }[];
  approvalMode?: AiApprovalMode;
  brief?: { enabled?: boolean; roles?: AiPolicyRole[] };
  transcriptDays?: number;
}

export interface SetAiPolicyInput {
  idempotencyKey: string;
  /** The version the page loaded (0 when never saved). */
  version: number;
  policy: AiPolicyPatchInput;
}

/** The connect buttons for outside assistants (`aiConnectOptions`, ACA-2748). */
export interface AiConnectOptions {
  /** Whether any button shows. */
  available: boolean;
  /** Why none shows (null when they do); say only that it is not switched on here. */
  hiddenReason: AiConnectHiddenReason | null;
  /** The address the buttons point at (null when none shows). */
  mcpUrl: string | null;
  /** Claude, ChatGPT, Cursor and Codex, in that order; each host's main button first. */
  hosts: readonly AiConnectHostOption[];
  /**
   * ACA-2748: the WhatsApp and Telegram buttons the person may use here, in that order, whatever
   * the MCP hosts' answer (`available` and `hiddenReason` are theirs only). Draw exactly these.
   */
  chats: readonly AiChatStartOption[];
}

/** A chat with an app-started link (ACA-2748): the other chats link from the chat only. */
export type AiChatStartChannel = "whatsapp" | "telegram";

/** A WhatsApp or Telegram connect button (`aiConnectOptions.chats`). */
export interface AiChatStartOption {
  channel: AiChatStartChannel;
  /** `verify_phone`: WhatsApp waits on the member's verified phone (link to the profile). */
  state: "ready" | "verify_phone";
  /** The person already has a live link for this channel here (a new one replaces it). */
  linked: boolean;
}

/** The deeplink a WhatsApp or Telegram connect button opens (`startChannelLink`). */
export interface ChatStartLink {
  channel: AiChatStartChannel;
  /** `https://t.me/…?start=lk_…` or `https://wa.me/…?text=…`: open it once, never store it. */
  url: string;
  /** Send it in the chat and confirm here before this. */
  expiresAt: Iso;
  /** The academy the link will be made in: the session's. */
  academyId: string;
}

/** Where the caller's start stands (`channelLinkStart`). */
export interface ChatStartStatus {
  channel: AiChatStartChannel;
  /** `none`: no live start; `waiting`: send it in the chat; `claimed`: confirm the chat below. */
  state: "none" | "waiting" | "claimed";
  /** The claiming chat's last four characters (•••4567), once claimed; never more. */
  chatHint: string | null;
  /** The caller's live link for this channel here (another chat) would be replaced. */
  replaces: boolean;
  expiresAt: Iso | null;
}

/** An organization's AI ceiling page (`aiPolicyCeiling`, ACA-2744). */
export interface AiPolicyCeilingView {
  /** `ai.policies` is on in at least one academy of the organization the caller reaches. */
  available: boolean;
  /** 0 = never saved (no ceiling). */
  version: number;
  updatedAt: Iso | null;
  ceiling: AiPolicyCeiling;
  /** The academies of the organization the caller reaches (ids). */
  academies: readonly string[];
  transcriptDaysMin: number;
  transcriptDaysMax: number;
}

export interface SetAiPolicyCeilingInput {
  idempotencyKey: string;
  accountId: string;
  /** The version the page loaded (0 when never saved). */
  version: number;
  /** The whole ceiling (every part). */
  ceiling: AiPolicyCeiling;
}

/** A member's Assistant switch (ACA-2755): a chat channel or the morning brief. */
export type AiConsentChannel = AiAssistantChannel | "morning_brief";

/** How a switch's current answer came about: the app's switch, STOP typed in the chat, unlink. */
export type AiChannelConsentSource = "settings" | "stop_reply" | "unlink";

/** One of the caller's Assistant switches (`aiChannelConsents`). */
export interface AiChannelConsent {
  channel: AiConsentChannel;
  /** The academy allows it now (its AI switch and the channel's ceiling) for this member. */
  available: boolean;
  /** The member's current answer (never answered = off). */
  on: boolean;
  recordedAt: Iso | null;
  source: AiChannelConsentSource | null;
  /** A chat channel: a live, verified link exists. Null for the morning brief. */
  linked: boolean | null;
  /** The linked sender's last four characters (•••4567), for the member to recognise it. */
  linkHint: string | null;
}

/** Why a chat can't be linked in the session's academy now (the server's answer). */
export type ChannelLinkClosedReason = "academy_ai_off" | "channel_off" | "person_ai_off";

/** Phone channels: whether the chat's number is the member's verified phone (never the number). */
export type ChannelLinkPhoneCheck = "not_needed" | "match" | "mismatch" | "unverified";

/** What a sign-in link would link (`channelLinkRequest`). */
export interface ChannelLinkRequestView {
  channel: AiAssistantChannel;
  /** The chat's last four characters (•••4567), for the person to recognise it. */
  senderHint: string;
  /** The academy the link would be made in: the session's. */
  academyId: string;
  /** This member may link this channel in this academy now. */
  available: boolean;
  closedReason: ChannelLinkClosedReason | null;
  phone: ChannelLinkPhoneCheck;
  /** The member's live link for this channel here (another chat) would be replaced. */
  replaces: boolean;
  /** When the sign-in link stops working. */
  expiresAt: Iso;
}

/** The code to type back in the chat (shown once). */
export interface ChannelLinkCode {
  code: string;
  expiresAt: Iso;
  academyId: string;
}

/** One of the caller's live chat links (Connected apps). */
export interface ChannelLink {
  id: string;
  channel: AiAssistantChannel;
  /** •••4567: never the full number or address. */
  hint: string;
  linkedAt: Iso;
  expiresAt: Iso;
  lastUsedAt: Iso | null;
  steppedUpAt: Iso | null;
}

export interface ChannelLinks {
  links: readonly ChannelLink[];
}

/** What a step-up link is for (`channelStepUp`). */
export interface ChannelStepUpView {
  channel: AiAssistantChannel;
  /** The academy the link is in (the caller's own). */
  academyId: string;
  /** The session is in that academy (otherwise switch to it first). */
  sameAcademy: boolean;
  /** The session proved a second factor in the last few minutes (otherwise confirm it first). */
  fresh: boolean;
  expiresAt: Iso;
}

export interface ChannelStepUpDone {
  steppedUpAt: Iso;
}

/** The caller's Assistant switches in this academy. */
export interface AiChannelConsents {
  channels: readonly AiChannelConsent[];
  /** The academy's AI switch. */
  academyAiOn: boolean;
  /** Academorix AI is for this member at all (not an athlete under 18, not a role without AI). */
  eligible: boolean;
}

export interface SetAiChannelConsentInput {
  idempotencyKey: string;
  channel: AiConsentChannel;
  on: boolean;
}

/** Where an approval press came from: the list or page (card) or the "waiting" push (push). */
export type OutsideApprovalVia = "card" | "push";

/** The server-built card of a write an outside assistant asked for (never written by the model). */
export interface OutsideApprovalPreview {
  title: string;
  lines: readonly string[];
  /** What the write charges, in integer minor units (show it with `formatMoney`); null = nothing. */
  amount: Money | null;
}

/** A write an outside assistant asked for, waiting on (or decided by) the person (ACA-2723). */
export interface OutsideApproval {
  id: string;
  /** The write the assistant asked for (book_session, cancel_booking, …). */
  tool: string;
  /** Where it was asked: mcp (an outside assistant). */
  channel: string;
  /** The outside app's name, as the person connected it. */
  clientName: string | null;
  /** The card; null once decided or expired. */
  preview: OutsideApprovalPreview | null;
  /** What the press sends back; null once decided or expired. */
  previewHash: string | null;
  state: "pending" | "approved" | "declined" | "expired";
  /** The academy's sign-in policy may ask the person to confirm it's them at the press (a hint). */
  needsStepUp: boolean;
  createdAt: Iso;
  expiresAt: Iso;
  decidedAt: Iso | null;
}

export interface OutsideApprovalPressInput {
  id: string;
  /** The hash of the card the person saw (`previewHash` of the read). */
  previewHash: string;
  via?: OutsideApprovalVia;
}

export interface OutsideApprovalDeclineInput {
  id: string;
  via?: OutsideApprovalVia;
}

export interface CreateConnectorGrantInput {
  idempotencyKey: string;
  clientId: string;
  clientName?: string;
  scopes: readonly AiConnectorScope[];
  /** legacy (default) or area. */
  catalogue?: AiConnectorCatalogue;
}

export interface ConnectorStaffSwitch {
  on: boolean;
  /** When it last changed; null = never set (off). */
  changedAt: Iso | null;
  /** The caller is the academy's owner, who alone may change it (the server's answer). */
  canChange: boolean;
}

export interface SetConnectorStaffSwitchInput {
  idempotencyKey: string;
  on: boolean;
}

export interface ConnectorGrantCreated {
  grant: ConnectorGrant;
  /** Shown once: hand it to the outside assistant. Only its hash is kept. */
  token: string;
}

/** The Sidekick settings tabs (plan ai-full-scope §4), in the order the server lists them. */
export type SidekickTab = "me" | "permissions" | "academy" | "usage" | "history";

export type AiTone = "friendly" | "formal";
export type AiLength = "short" | "detailed";
export type AiReplyLanguage = "auto" | "en" | "ar" | "ru";

/** The person's own answer preferences (never inferred; read by the server on every turn). */
export interface AiPreferences {
  tone: AiTone;
  length: AiLength;
  /** `auto` = the app's language. */
  language: AiReplyLanguage;
}

export interface SidekickSettings {
  tabs: readonly SidekickTab[];
  /** null while `ai.preferences` is off. */
  preferences: AiPreferences | null;
  /** The mobile composer mic; null while `ai.dictation` is off. */
  dictation: boolean | null;
  /** "Suggest AI on tasks"; null while `ai.hints` is off. */
  suggestHints: boolean | null;
  /** A guardian: the Me tab shows their children's AI consent summary. */
  guardian: boolean;
}

export interface SetAiPreferencesInput {
  idempotencyKey: string;
  tone?: AiTone;
  length?: AiLength;
  language?: AiReplyLanguage;
  dictation?: boolean;
  suggestHints?: boolean;
}

export interface AiHints {
  /** "Suggest AI on tasks". */
  suggest: boolean;
  state: AiHintState;
  /** Today (UTC), the day the per-day cap counts. */
  day: string;
}

export interface AiHintPressInput {
  idempotencyKey: string;
  kind: AiHintKind;
}

/** The approval card's Edit: where the person finishes the change by hand (server-built). */
export interface AssistantApprovalEdit {
  /** expo-router path. */
  mobile: string;
  /** Console path; null = no console flow (the card shows no Edit there). */
  console: string | null;
}

export type AssistantWorkflowKind = "coach_brief" | "family_weekly" | "term_report";

export interface AssistantWorkflow {
  kind: AssistantWorkflowKind | (string & {});
  /** The server says the caller may receive it here (flag on, eligible); never decided client-side. */
  available: boolean;
  optedIn: boolean;
  /** en | ar | ru — the language it is written in (null when not opted in). */
  locale: string | null;
}

export type TermDraftStatus = "draft" | "kept" | "discarded" | "shared";

export interface TermDraft {
  /** `aid_…` */
  id: string;
  athleteId: string;
  athleteFirstName: string;
  /** For example 2026-T1. */
  termKey: string;
  text: string;
  status: TermDraftStatus;
  createdAt: string;
  updatedAt: string;
}

export interface EditTermDraftInput {
  idempotencyKey: string;
  id: string;
  text: string;
}

export interface SetTermDraftStatusInput {
  idempotencyKey: string;
  id: string;
  status: "kept" | "discarded";
}

export interface ShareTermDraftInput {
  idempotencyKey: string;
  id: string;
}

export interface SetAssistantWorkflowInput {
  idempotencyKey: string;
  kind: AssistantWorkflowKind;
  optedIn: boolean;
  locale?: "en" | "ar" | "ru";
}

/** Thumbs up = `useful`, thumbs down = `wrong` (optionally `not_needed` / `tone`). */
export type AssistantFeedbackVerdict = "useful" | "wrong" | "not_needed" | "tone";

export interface AssistantDraftFeedbackInput {
  idempotencyKey: string;
  /** The draft (`aid_…`). */
  id: string;
  verdict: AssistantFeedbackVerdict;
  /** Optional, at most 500 characters; never health or safeguarding details. */
  note?: string | null;
}

// --- saved conversations (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 6, §2.7) -------------

/** One saved conversation in the caller's list. */
export interface AssistantThreadSummary {
  id: Id<"aiThread">;
  title: string;
  updatedAt: Iso;
  lastMessageAt: Iso;
  messageCount: number;
}

export interface AssistantThreadPage {
  threads: readonly AssistantThreadSummary[];
  /** Pass as `before` for the next page; null on the last page. */
  nextCursor: string | null;
}

export interface AssistantThread {
  id: Id<"aiThread">;
  title: string;
  /** The first question's words, a model title (later), or the owner's own name. */
  titleSource: "question" | "model" | "user";
  createdAt: Iso;
  updatedAt: Iso;
}

/**
 * One message of a saved conversation. Only a `done` message has text: a refused question (it
 * held health or safeguarding words) and a held / failed / cancelled answer are empty; the apps
 * show their own line for those.
 */
export interface AssistantThreadMessage {
  id: Id<"aiMessage">;
  role: "user" | "assistant";
  /** message, or the question picker's question (ask) and the person's answer (answer). */
  kind: "message" | "ask" | "answer";
  text: string;
  blocks: readonly AssistantBlock[] | null;
  status: "done" | "held" | "refused" | "failed" | "cancelled";
  /** Tool names only (for the "Worked for" line and sources), never arguments or results. */
  toolNames: readonly string[];
  /** The answer's AI draft: thumbs up / down go to the drafts feedback endpoint. */
  draftId: string | null;
  /** The caller's own verdict on that draft. */
  feedback: string | null;
  createdAt: Iso;
}

export interface AssistantThreadDetail {
  thread: AssistantThread;
  messages: readonly AssistantThreadMessage[];
}

export interface RenameAssistantThreadInput {
  idempotencyKey: string;
  id: string;
  title: string;
}

export interface DeleteAssistantThreadInput {
  idempotencyKey: string;
  id: string;
}

// --- the chat agent (protocol v2, cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.3–2.6) ----------

/** The question picker and the answer block catalogue (zod schemas live in the domain). */
export {
  ASK_LIMIT_PER_TURN,
  ASK_MAX_OPTIONS,
  ASK_MODES,
  ASK_RECORD_KINDS,
  ASK_TEXT_MAX,
  AskUserInput,
  BLOCK_ACTIONS,
  BLOCK_CHARTS,
  BLOCK_KINDS,
  BLOCK_UNITS,
  BLOCK_WIRE_KINDS,
  BlockInput,
  DRAFT_AUDIENCES,
  DRAFT_BODY_MAX,
  DRAFT_CHANNELS,
  DRAFT_TITLE_MAX,
  MAX_BLOCKS,
  MAX_BLOCK_ITEMS,
  ShowBlocksInput,
  type AskMode,
  type AskRecordKind,
  type BlockAction,
  type BlockKind,
  type DraftAudience,
  type DraftChannel,
} from "@academorix/domain";

/** One record in an answer block; clients build the link from `{ kind, id }` through their routes. */
export interface AssistantBlockItem {
  /**
   * team | athlete | session | invoice | booking | board | event | tool (source blocks: a tool's
   * name) | web (web sources)
   */
  kind: string;
  id: string;
  label: string;
  sub?: string | null;
  at?: Iso | null;
}

/** A next step an answer block offers; the app runs it through its own hook and screen. */
export type AssistantBlockAction =
  | { kind: "pay_invoice"; invoiceId: string; number: string; amountDue: Money }
  | { kind: "open_record"; record: AssistantBlockItem }
  /**
   * Open the board (`record.kind` "board") in Coach Studio with `instruction` (≤ 500 characters)
   * in the Studio AI box. The editor runs the proposal on the board on screen; the coach previews
   * and applies or rejects it there. Never send it automatically.
   */
  | { kind: "studio_proposal"; record: AssistantBlockItem; instruction: string };

/**
 * A resolved answer block. Every number was read on the server from a tool result (never typed
 * by the model); `money` is integer minor units (show it with `formatMoney`); a trend chip
 * carries an arrow and a sign, never colour alone. A `sample` block (server-built, first) means
 * the answer used the demo engine's video output: show the "Sample result" notice. A
 * `processed_in` block (server-built, next) means it used video output processed in the EU or the
 * US: show `ProcessedInNotice` from its `processedIn`.
 */
export interface AssistantBlock {
  kind:
    | "kpi"
    | "trend"
    | "record_list"
    | "timeline"
    | "action"
    | "source"
    | "guide"
    | "message_draft"
    | "sample"
    | "processed_in";
  label?: string;
  title?: string;
  value?: number;
  money?: Money;
  unit?: "count" | "percent" | "minutes" | "money";
  delta?: number;
  chart?: "line" | "area" | "bar";
  series?: readonly { x: string; y: number }[];
  items?: readonly AssistantBlockItem[];
  action?: AssistantBlockAction;
  /** guide: an AI guide for the app's guide player (`ai.guides`; already filtered for the person). */
  guide?: AssistantGuide;
  /**
   * message_draft (ACA-2434): a message the AI wrote for staff, with the audience and channels it
   * suggests. Show it labelled as an AI draft, editable; Use opens the announcement composer
   * prefilled. Nothing is sent from the assistant.
   */
  draft?: AssistantMessageDraft;
  /** processed_in: where the video output the answer used was processed (the server's, never Doha). */
  processedIn?: "eu" | "us";
}

/** An AI-written message draft for an announcement (title, body, suggested audience and channels). */
export interface AssistantMessageDraft {
  title: string;
  body: string;
  audience: readonly ("guardian" | "athlete" | "coach" | "staff")[];
  channels: readonly ("push" | "email")[];
}

/** The checked arguments of a `ui` frame; `record` is the resolved record (never a handle). */
export interface AssistantUiArgs {
  route?: string;
  drawer?: string;
  record?: { kind: string; id: string; label: string };
  list?: string;
  filter?: string;
  value?: string;
  text?: string;
  anchor?: string;
  /** spotlight: the control's name (i18n key from the guide manifest). */
  labelKey?: string;
  flow?: string;
  mode?: string;
  density?: string;
  state?: string;
  locale?: string;
}

/** The server-built approval card for a write (book, cancel); never written by the model. */
export interface AssistantApprovalPreview {
  title: string;
  lines: readonly string[];
  amount?: Money | null;
}

/** Server → client frames of a v2 chat turn (`/assistant/chat`, `ask` with `v: 2`). */
export type AssistantChatFrame =
  /** `ai.threads` on: the saved conversation this question belongs to (sent first). */
  | { t: "thread"; turnId: string; threadId: string; title: string }
  | {
      t: "step";
      turnId: string;
      step: number;
      phase: "start" | "end";
      tools: readonly string[];
      ms?: number;
    }
  | {
      t: "ask";
      turnId: string;
      askId: string;
      question: string;
      mode: "single" | "multiple" | "yes_no" | "text";
      /** Record options: `id` is a per-question handle the server re-checks on answer. */
      options: readonly { id: string; label: string }[];
      defaultValues?: readonly string[];
      maxLength?: number;
    }
  | {
      t: "approval";
      turnId: string;
      /** Send back only from the person's press on the card (`approve` / `deny`). */
      token: string;
      tool: string;
      preview: AssistantApprovalPreview;
      expiresAt: Iso;
      /** The card's Edit (denies the token, then opens this flow); absent = no Edit. */
      edit?: AssistantApprovalEdit | null;
    }
  /**
   * ADR 0037 (`ai.uiTools`): run one catalogued UI action with the person's own session. Check the
   * tier against the domain catalogue (`checkUiFrame`) and refuse a mismatch; answer `uiResult`
   * with a status word. Ask-first actions arrive only after the person's yes.
   */
  | {
      t: "ui";
      turnId: string;
      uiId: string;
      action: UiActionName;
      tier: UiTier;
      args: AssistantUiArgs;
    }
  | { t: "delta"; turnId?: string; text: string }
  | { t: "blocks"; turnId: string; blocks: readonly AssistantBlock[] }
  | ({
      t: "done";
      turnId?: string;
      id: string;
      model: string;
      draftId?: string;
      /** `ai.threads` on: the conversation and this answer's message. */
      threadId?: string;
      messageId?: string;
      /**
       * `ai.credits.tokenPriced` on (ADR 0038): the question's credits, what the person has left
       * this month and what that is "of", from the ledger. Absent while it is off.
       */
    } & AiTurnCredits)
  /** `cancelled` after Stop; `invalid_argument` leaves an ask / approval open. */
  | { t: "error"; turnId?: string; code: string; message: string };

/** Client → server frames of a v2 turn. */
export type AssistantChatRequest =
  | {
      t: "ask" | "regenerate";
      v: 2;
      question: string;
      history: readonly { role: "user" | "assistant"; text: string }[];
      context: AssistantChatContext;
      locale: AssistantLocale;
      /**
       * `ai.threads` on: the conversation to continue (null or absent starts a new one). A
       * `regenerate` with it re-runs that conversation's last question (question / history are
       * then ignored).
       */
      threadId?: string | null;
      /**
       * "web" (an `ask` only, `features.webSearch` true): the question alone goes to the model in
       * the no-record web mode (no page record, no history, no tools); the answer carries a
       * `source` block of web links (items of kind "web", the id is the URL) and is not saved in
       * a conversation. Don't send a web answer back as `history`: the server drops it anyway.
       */
      mode?: "web";
      /**
       * An `ask` only (`features.attachments` true, ACA-1513): up to five ids of clean files the
       * person uploaded for the assistant (purpose `assistant_attachment`). Never on a web
       * question; a `regenerate` re-sends the stored question's own ids on the server.
       */
      attachments?: readonly string[];
      /**
       * `features.qualityModes` true (ACA-1515): the person's mode for this question, a mode word
       * (never a model). Absent = the academy's default; a mode the academy locked out is refused
       * (`failed_precondition`) before the question runs.
       */
      qualityMode?: AssistantQualityMode;
    }
  | {
      t: "answer";
      turnId: string;
      askId: string;
      values?: readonly string[];
      text?: string;
      skip?: boolean;
    }
  | { t: "approve" | "deny"; turnId: string; token: string }
  /** What the app did with a `ui` frame: a status word only (never a permission). */
  | {
      t: "uiResult";
      turnId: string;
      uiId: string;
      status: UiResult;
      /** The UI actions the screen registers now (after a navigate). */
      uiActions?: readonly string[];
    }
  | { t: "cancel"; turnId: string };

/** What the chat is told about the screen (sanitized record + what it can run, ADR 0037). */
export interface AssistantChatContext {
  route: string;
  kind: string | null;
  recordId: string | null;
  /** The UI actions this screen can run now (catalogue names); absent = none (no UI tools). */
  uiActions?: readonly string[];
  /** Which app's routes and guide anchors apply. */
  app?: UiApp;
}

// --- the context registry (shared by every client) ---------------------------------------

/** What a page tells the assistant it is showing. */
export interface AssistantContext {
  route: string;
  kind: string | null;
  recordId: string | null;
  /** A human label for the record ("Omar Haddad", "U10 Boys"), for prompts only. */
  label: string | null;
}

export type AssistantContextInput = Partial<Omit<AssistantContext, "route">> & { route?: string };

/** Routes whose records are never context, whatever kind a page claims. */
const DENIED_ROUTES = [
  /^\/health\/(safeguarding|medical|incidents|access-log)(\/|$)/,
  /^\/settings\/safeguarding(\/|$)/,
];

/**
 * The context the assistant may receive: a denied kind or route drops the record (kind,
 * id and label) and keeps only a neutral route, so nothing about the record leaks.
 */
export function sanitizeAssistantContext(ctx: AssistantContextInput): AssistantContext {
  const route = ctx.route?.split(/[?#]/)[0] || "/";
  const deniedRoute = DENIED_ROUTES.some((re) => re.test(route));
  if (deniedRoute || isDeniedAssistantKind(ctx.kind))
    return { route: deniedRoute ? "/" : route, kind: null, recordId: null, label: null };
  return {
    route,
    kind: ctx.kind?.trim() || null,
    recordId: ctx.recordId?.trim() || null,
    label: ctx.label?.trim() || null,
  };
}

/**
 * A tiny store: pages `set` what they show (innermost wins — a drawer over a page), and
 * the assistant reads `current()`. Every write goes through `sanitizeAssistantContext`.
 */
export function createAssistantContextRegistry() {
  const stack: { token: symbol; ctx: AssistantContextInput }[] = [];
  const listeners = new Set<() => void>();
  let route = "/";
  let snapshot: AssistantContext = sanitizeAssistantContext({ route });
  const emit = () => {
    // Sanitized on every read-out, against the route as it is now (a drawer registers
    // before the router's effects tell us its path).
    snapshot = sanitizeAssistantContext({ route, ...stack.at(-1)?.ctx });
    for (const l of listeners) l();
  };
  return {
    /** The current route (the fallback context when no page registered one). */
    setRoute(next: string) {
      route = next;
      emit();
    },
    /** Registers a page's context; returns the unregister function. */
    set(ctx: AssistantContextInput): () => void {
      const token = Symbol("assistant-context");
      stack.push({ token, ctx });
      emit();
      return () => {
        const i = stack.findIndex((e) => e.token === token);
        if (i >= 0) stack.splice(i, 1);
        emit();
      };
    },
    current: (): AssistantContext => snapshot,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

export type AssistantContextRegistry = ReturnType<typeof createAssistantContextRegistry>;
