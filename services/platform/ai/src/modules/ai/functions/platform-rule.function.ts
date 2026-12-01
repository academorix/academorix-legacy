/*
 * Platform AI calls (phase 4), the pure rules: model calls made for no academy — the operator's
 * assist (platform operators only, behind `ai.operator.assist`), the public website's help
 * chat (behind `ai.publicHelp`) and the Help Centre Assistant (`public.help.docs`, behind
 * `ai.publicHelp` and `ai.publicHelp.docs`; ACA-2732). Each is a bucket with its own capabilities, output cap and
 * hourly limit, metered in `ai_platform_usage` (counts only). No tools, ever: a platform call
 * never reads or changes records. No Encore.
 *
 * ACA-2892 fix round (CTO, 30 Nov 2026): a platform call runs on the Claude API only, outside the
 * provider decision (provider-policy.ts `resolveProvider`, where athlete data never reaches the
 * Claude API unless the academy chose it). So no platform call may carry the athlete-data class:
 * each capability states why its caller sends none (`PLATFORM_NO_ATHLETE_DATA`); any other is
 * athlete data (`platformDataClass`, fails closed), and a system or prompt text holding an athlete
 * or person record id is refused (`platformAthleteDataRefusal`) before anything is sent.
 *
 * ACA-2896 (HIGH, flag `support.ai.redaction`): the two capabilities whose text a person wrote
 * about people (`PLATFORM_PEOPLE_TEXT`: a support ticket's thread, an operator's question) run on
 * Amazon Bedrock by default. The Claude API takes one only when the caller removed people's
 * details first (@academorix/domain `peopleRedactor`, checked here with `peopleDataLeft`) and
 * Bedrock is off; otherwise it is refused (`platformProviderFor` → null), so a child's plain name
 * never reaches the Claude API. Every other platform capability keeps the Claude API.
 */
import { ID_PREFIX, peopleDataLeft } from "@academorix/domain";

import type { AiDataClass } from "../../provider/functions/provider-policy.function";

export const PLATFORM_BUCKETS = ["operator", "public"] as const;
export type PlatformBucket = (typeof PLATFORM_BUCKETS)[number];

/** The capabilities each bucket may meter (a closed list). */
export const PLATFORM_CAPABILITIES: Record<PlatformBucket, readonly string[]> = {
  operator: ["operator.ticket-triage", "operator.academy-health", "operator.assistant"],
  public: ["public.help", "public.help.docs"],
};

/**
 * Capabilities whose call carries one academy's data (its members' ticket text, its roll-up
 * counts): they name that academy (`tenantId`), so the engine checks the academy's data region
 * before anything is sent (ACA-2747 D3, residency-gate.ts `assertTenantResidency`). The operator's
 * assistant names the academy when one is chosen on the page; the public help chat never does.
 */
export const ACADEMY_DATA_CAPABILITIES: readonly string[] = [
  "operator.ticket-triage",
  "operator.academy-health",
];

/** Calls per hour for the whole bucket in this region (the public one is also per visitor). */
export const PLATFORM_HOURLY: Record<PlatformBucket, number> = { operator: 300, public: 600 };

export const PLATFORM_MAX_OUTPUT: Record<PlatformBucket, number> = { operator: 900, public: 500 };
export const PLATFORM_MAX_SYSTEM = 130_000;
export const PLATFORM_MAX_PROMPT = 8_000;

export const isPlatformBucket = (v: unknown): v is PlatformBucket =>
  typeof v === "string" && (PLATFORM_BUCKETS as readonly string[]).includes(v);

/**
 * Why each platform capability carries no athlete data, by construction of its caller. A
 * capability is added here only with its reason, and only when its caller provably sends no
 * athlete's or child's record (platform-rule.test.ts holds every `ai.generatePlatform` call site to
 * this list).
 */
export const PLATFORM_NO_ATHLETE_DATA: Readonly<Record<string, string>> = {
  "operator.ticket-triage":
    "a support ticket's thread, as the academy's staff wrote it; refused with no model call when it holds a health, injury or safeguarding word or the academy has AI off; no record is read (support ai-assist.ts)",
  "operator.academy-health":
    "the academy's roll-up counts and integer minor units only (support ai-assist-rule.ts healthFacts)",
  "operator.assistant":
    "the operator's question and the academy's name, status and plan; refused on a health, injury or safeguarding word (support ops-assistant.ts)",
  "public.help":
    "a website visitor's question and the public Help Centre corpus; refused locally on a special-category word (insights assistant public-help.ts)",
  "public.help.docs":
    "a Help Centre visitor's question and the public Help Centre articles it cites; health and safeguarding words, email addresses and phone numbers are answered locally with no model call (insights assistant docs-help.ts, docs-help-rule.ts)",
};

/** A platform capability's data class: "none" only for a declared one, else athlete data (fails closed). */
export function platformDataClass(capability: unknown): AiDataClass {
  return typeof capability === "string" && Object.hasOwn(PLATFORM_NO_ATHLETE_DATA, capability)
    ? "none"
    : "athlete";
}

/** The id kinds that name an athlete, a person or their special-category records. */
export const ATHLETE_ID_KINDS = [
  "athlete",
  "person",
  "personLink",
  "athleteStatusChange",
  "injury",
  "injuryEntry",
  "incident",
  "safeguardingCase",
  "pickupAuthorisation",
  "pickupCode",
  "pickupEvent",
  "dataConsent",
  "consentEntry",
  "highlightPerson",
] as const satisfies readonly (keyof typeof ID_PREFIX)[];

/** A public id of one of `ATHLETE_ID_KINDS` (`ath_` + 26 characters, …) anywhere in a text. */
export const ATHLETE_RECORD_ID = new RegExp(
  `(?<![0-9a-z])(?:${ATHLETE_ID_KINDS.map((k) => ID_PREFIX[k]).join("|")})_[0-9a-z]{26}(?![0-9a-z])`,
  "i",
);

/** What the engine answers when a platform call would carry athlete data (nothing is sent). */
export const PLATFORM_ATHLETE_DATA_REFUSED =
  "This request can't use Academorix AI: a platform call never carries athlete data";

/**
 * Why a platform call is refused for carrying the athlete-data class, or null: its capability is
 * not declared free of athlete data (`platformDataClass`), or its system or prompt text holds an
 * athlete or person record id (`ATHLETE_RECORD_ID`). Checked by `ai.generatePlatform` after
 * `platformRefusal` and before anything is spent or sent.
 */
export function platformAthleteDataRefusal(req: {
  capability: unknown;
  system: unknown;
  prompt: unknown;
}): string | null {
  if (platformDataClass(req.capability) !== "none") return PLATFORM_ATHLETE_DATA_REFUSED;
  for (const text of [req.system, req.prompt])
    if (typeof text === "string" && ATHLETE_RECORD_ID.test(text))
      return PLATFORM_ATHLETE_DATA_REFUSED;
  return null;
}

/**
 * The platform capabilities whose text a person wrote and may name people: a support ticket's
 * thread (`operator.ticket-triage`) and an operator's question (`operator.assistant`).
 */
export const PLATFORM_PEOPLE_TEXT: readonly string[] = [
  "operator.ticket-triage",
  "operator.assistant",
];

/** What the engine answers when support text can reach neither Bedrock nor a redacted route. */
export const PLATFORM_PEOPLE_TEXT_REFUSED =
  "This request can't use Academorix AI right now: support text goes to Amazon Bedrock, or to the Claude API only with people's details removed";

/**
 * Whether a platform call that says its people's details were removed holds none of a provable
 * shape (e-mail, phone, person id) in its system or prompt text. Names have no provable shape:
 * the caller's redactor is trusted for those (support ai-assist.ts, ops-assistant.ts).
 */
export function platformRedacted(req: {
  redacted?: unknown;
  system: unknown;
  prompt: unknown;
}): boolean {
  if (req.redacted !== true) return false;
  for (const text of [req.system, req.prompt])
    if (typeof text === "string" && peopleDataLeft(text).length > 0) return false;
  return true;
}

/**
 * The provider a platform call runs on (ACA-2896), or null when it must be refused with
 * `ai_platform_people_text_needs_bedrock`: support text runs on Amazon Bedrock while Bedrock is
 * allowed; with Bedrock off, on the Claude API only when redacted. Every other platform capability
 * runs on the Claude API, as before.
 */
export function platformProviderFor(i: {
  capability: string;
  bedrockAllowed: boolean;
  redacted: boolean;
}): "bedrock" | "anthropic" | null {
  if (!PLATFORM_PEOPLE_TEXT.includes(i.capability)) return "anthropic";
  if (i.bedrockAllowed) return "bedrock";
  return i.redacted ? "anthropic" : null;
}

/** Why a platform request is refused, or null. */
export function platformRefusal(req: {
  bucket: unknown;
  capability: unknown;
  system: unknown;
  prompt: unknown;
  tenantId?: unknown;
}): string | null {
  if (!isPlatformBucket(req.bucket)) return "unknown bucket";
  if (
    typeof req.capability !== "string" ||
    !PLATFORM_CAPABILITIES[req.bucket].includes(req.capability)
  )
    return "unknown capability for this bucket";
  if (
    typeof req.system !== "string" ||
    !req.system.trim() ||
    req.system.length > PLATFORM_MAX_SYSTEM
  )
    return "system text is required and bounded";
  if (
    typeof req.prompt !== "string" ||
    !req.prompt.trim() ||
    req.prompt.length > PLATFORM_MAX_PROMPT
  )
    return `prompt must be 1–${PLATFORM_MAX_PROMPT} characters`;
  const named = req.tenantId !== undefined && req.tenantId !== null;
  if (named && (typeof req.tenantId !== "string" || !req.tenantId || req.tenantId.length > 64))
    return "tenantId must be an academy id";
  if (ACADEMY_DATA_CAPABILITIES.includes(req.capability) && !named)
    return "this capability carries an academy's data, so it names the academy (tenantId)";
  if (req.bucket === "public" && named) return "the public help chat is about no academy";
  return null;
}
