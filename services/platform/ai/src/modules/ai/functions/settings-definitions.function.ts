import {
  ASSISTANT_QUALITY_MODES,
  DEFAULT_AI_MEMBER_CAP,
  DEFAULT_ASSISTANT_QUALITY_MODE,
  MAX_AI_MEMBER_CAP,
  isAssistantQualityMode,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Academorix AI switches (row 2.8) as spec 049 keys: data only (the Settings Service's registry and
 * `pnpm academorix gen settings` import it). They replace ai's former `ai_settings` table. The engine stays off
 * until an admin turns it on; `ai.monthlyCap` is calls per calendar month, -1 = no academy cap.
 *
 * `ai.credits.memberCap` (ADR 0038 §6): AI credits each member may use per calendar month in this
 * academy, 0 = no member cap. Read by the engine's credit gate only while
 * `ai.credits.tokenPriced` is on; an owner can set a different cap for one member
 * (`PUT /ai/credits/member-caps/:userId`). Top-ups never lift it.
 */

export const MEMBER_CAP_KEY = "ai.credits.memberCap";

export const memberCapError = (v: unknown): string | null =>
  Number.isInteger(v) && Number(v) >= 0 && Number(v) <= MAX_AI_MEMBER_CAP
    ? null
    : `Choose a whole number from 0 to ${MAX_AI_MEMBER_CAP}`;

const EDIT = { tenant: "settings.tenant.edit" } as const;

/** "default" follows the platform's `ai.provider.default` (provider-policy.ts PROVIDER_CHOICES). */
export const AI_PROVIDER_IDS = ["default", "anthropic", "bedrock"] as const;

/** The cap as the console and API see it: null = no cap (stored as -1). */
export const capFromSetting = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
export const capToSetting = (cap: number | null): number => (cap === null ? -1 : cap);

/** The endpoint that alone writes the switch and the accepted notice (it checks the notice). */
const WRITTEN_BY = "PUT /ai/settings";

/**
 * Match video AI outside the US (CTO decision 26 Nov 2026 on ACA-1422, from the owner's 17 Nov
 * exception): "Ask about this match" and video summaries for an academy whose data region is not
 * the US. An academy setting, off by default; an owner or admin turns it on in Settings → AI after
 * reading the words (`setting.ai.video.ask.outsideUs.description`), and PUT /ai/settings alone
 * writes it, together with the words version accepted (settings-read.ts
 * `VIDEO_OUTSIDE_US_WORDING_VERSION`). Per-child guardian consent still applies to every child.
 */
export const VIDEO_OUTSIDE_US_KEY = "ai.video.ask.outsideUs";
export const VIDEO_WORDING_KEY = "ai.video.ask.outsideUs.wordingAccepted";

/*
 * Assistant quality as named modes (AI-L7, ACA-1515; quality-modes.ts): the academy's default mode
 * (Fast, Balanced or Smart; never a model name) and whether it is locked for every member. Read by
 * the engine on every Assistant question while `ai.assistant.qualityModes` is on; written only by
 * PUT /ai/quality-modes (owners / admins, `settings.tenant.edit`), which checks the flag first.
 */
export const QUALITY_MODE_KEY = "ai.assistant.qualityMode";
export const QUALITY_MODE_LOCKED_KEY = "ai.assistant.qualityMode.locked";
const QUALITY_WRITTEN_BY = "PUT /ai/quality-modes";

export const qualityModeError = (v: unknown): string | null =>
  isAssistantQualityMode(v) ? null : `Choose ${ASSISTANT_QUALITY_MODES.join(", ")}`;

export default defineSettings("ai", {
  "ai.enabled": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: EDIT,
    // Turning AI on needs the notice accepted, which only PUT /ai/settings checks (DPIA).
    writtenBy: WRITTEN_BY,
    sensitivity: "public",
    i18n: { label: "setting.ai.enabled", description: "setting.ai.enabled.description" },
    keywords: ["ai", "assistant", "kill switch"],
    page: "ai",
    group: "engine",
    order: 1,
    ui: { customPage: "ai" },
    surfaces: ["console"],
  },
  /**
   * The AI notice version an admin accepted when turning AI on (AI_NOTICE_VERSION). AI runs only
   * while it equals the current version, so a new notice version needs a new acceptance.
   */
  "ai.noticeAccepted": {
    type: "string",
    default: "",
    scopes: ["tenant"],
    permission: EDIT,
    writtenBy: WRITTEN_BY,
    sensitivity: "public",
    i18n: {
      label: "setting.ai.noticeAccepted",
      description: "setting.ai.noticeAccepted.description",
    },
    keywords: ["ai", "notice"],
    page: "ai",
    group: "engine",
    order: 4,
    ui: { customPage: "ai" },
    surfaces: ["console"],
  },
  "ai.provider": {
    type: "enum",
    default: "default",
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "setting.ai.provider", description: "setting.ai.provider.description" },
    keywords: ["ai", "provider", "model"],
    page: "ai",
    group: "engine",
    order: 2,
    ui: {
      customPage: "ai",
      options: AI_PROVIDER_IDS.map((id) => ({ id, i18n: `setting.option.aiProvider.${id}` })),
    },
    surfaces: ["console"],
  },
  "ai.monthlyCap": {
    type: "integer",
    default: -1,
    scopes: ["tenant"],
    permission: EDIT,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= -1 && Number(v) <= 1_000_000
        ? null
        : "Use -1 (no cap) or 0 to 1000000",
    sensitivity: "public",
    i18n: { label: "setting.ai.monthlyCap", description: "setting.ai.monthlyCap.description" },
    keywords: ["ai", "cap", "limit", "calls"],
    page: "ai",
    group: "engine",
    order: 3,
    ui: { customPage: "ai", min: -1, max: 1_000_000 },
    surfaces: ["console"],
  },
  [VIDEO_OUTSIDE_US_KEY]: {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: EDIT,
    // Turning it on needs the words accepted, which only PUT /ai/settings checks (ACA-1422).
    writtenBy: WRITTEN_BY,
    sensitivity: "public",
    i18n: {
      label: "setting.ai.video.ask.outsideUs",
      description: "setting.ai.video.ask.outsideUs.description",
    },
    keywords: ["ai", "video", "match", "region", "consent"],
    page: "ai",
    group: "engine",
    order: 5,
    ui: { customPage: "ai" },
    surfaces: ["console"],
  },
  /**
   * The version of the words an admin accepted when turning match video AI outside the US on.
   * The switch works only while it equals the current version, so new words need a new acceptance.
   */
  [VIDEO_WORDING_KEY]: {
    type: "string",
    default: "",
    scopes: ["tenant"],
    permission: EDIT,
    writtenBy: WRITTEN_BY,
    sensitivity: "public",
    i18n: {
      label: "setting.ai.video.ask.outsideUs.wordingAccepted",
      description: "setting.ai.video.ask.outsideUs.wordingAccepted.description",
    },
    keywords: ["ai", "video", "consent"],
    page: "ai",
    group: "engine",
    order: 6,
    ui: { customPage: "ai" },
    surfaces: ["console"],
  },
  [QUALITY_MODE_KEY]: {
    type: "enum",
    default: DEFAULT_ASSISTANT_QUALITY_MODE,
    scopes: ["tenant"],
    permission: EDIT,
    writtenBy: QUALITY_WRITTEN_BY,
    validate: qualityModeError,
    sensitivity: "public",
    i18n: {
      label: "setting.ai.assistant.qualityMode",
      description: "setting.ai.assistant.qualityMode.description",
    },
    keywords: ["ai", "assistant", "quality", "mode", "fast", "balanced", "smart"],
    page: "ai",
    group: "assistant",
    order: 1,
    ui: {
      customPage: "ai",
      options: ASSISTANT_QUALITY_MODES.map((id) => ({
        id,
        i18n: `setting.option.aiQualityMode.${id}`,
      })),
    },
    surfaces: ["console"],
  },
  [QUALITY_MODE_LOCKED_KEY]: {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: EDIT,
    writtenBy: QUALITY_WRITTEN_BY,
    sensitivity: "public",
    i18n: {
      label: "setting.ai.assistant.qualityMode.locked",
      description: "setting.ai.assistant.qualityMode.locked.description",
    },
    keywords: ["ai", "assistant", "quality", "mode", "lock"],
    page: "ai",
    group: "assistant",
    order: 2,
    ui: { customPage: "ai" },
    surfaces: ["console"],
  },
  [MEMBER_CAP_KEY]: {
    type: "integer",
    default: DEFAULT_AI_MEMBER_CAP,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: memberCapError,
    sensitivity: "public",
    i18n: {
      label: "setting.ai.credits.memberCap",
      description: "setting.ai.credits.memberCap.description",
    },
    keywords: ["ai", "credits", "cap", "limit", "member"],
    page: "billing",
    group: "credits",
    order: 4,
    ui: { control: "number", min: 0, max: MAX_AI_MEMBER_CAP, unit: "setting.unit.credits" },
    surfaces: ["console"],
  },
  /*
   * The academy's own AI key (AI-D11, ACA-1390; academy-keys.ts): a `secret` key per provider,
   * sealed under the academy data key by settings, written by Settings → AI (`PUT
   * /ai/academy-key`, its custom page) and readable in plaintext by this module only. The value
   * is the provider's API key. Calls on it are billed by the academy's provider account.
   */
  "ai.academyKey.anthropic": {
    type: "string",
    default: null,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "secret",
    i18n: {
      label: "setting.ai.academyKey.anthropic",
      description: "setting.ai.academyKey.description",
    },
    keywords: ["ai", "api key", "claude", "provider", "own key"],
    page: "ai",
    group: "engine",
    order: 5,
    ui: { customPage: "ai" },
    surfaces: ["console"],
  },
});
