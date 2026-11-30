import {
  DEFAULT_AI_ACADEMY_FEATURES,
  DEFAULT_AI_PERMISSIONS,
  EMPTY_AI_HINT_STATE,
  validateAiAcademyFeatures,
  validateAiHintState,
  validateAiPermissions,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

import { DEFAULT_ACADEMY_TOOL_POLICY, validateAcademyToolPolicy } from "./mcp/catalogue";
import { AI_LIMIT_SETTING, aiLimitSettingError } from "./policy/limits-rule";
import { AI_RATE_DEFAULTS } from "./security/exfiltration-rules";
import {
  DEFAULT_OUTSIDE_APPROVAL_MODE,
  OUTSIDE_APPROVAL_MODE_KEY,
  outsideApprovalModeError,
} from "./approvals/outside-rule";

/*
 * assistant's settings (spec 049 Definitions File: data and pure validators only, never an Encore
 * primitive; the Settings Service's registry and `pnpm settings:gen` import it).
 *
 * The person's own Sidekick preferences (plan ai-full-scope §4, §5). User scope only: each member
 * sets their own, on every device; nobody else reads them. Set in the Sidekick settings drawer
 * (`PUT /assistant/preferences`, `POST /assistant/hints/...`), never inferred.
 *
 *   ai.preferences.tone      friendly | formal          (read per turn while `ai.preferences` is on)
 *   ai.preferences.length    short | detailed           (same)
 *   ai.preferences.language  auto | en | ar | ru        (same; auto = the app's language)
 *   ai.dictation             mobile composer mic         (shown while `ai.dictation` is on)
 *   ai.hints.suggest         "Suggest AI on tasks"        (hints shown while `ai.hints` is on)
 *   ai.hints.state           per-kind hint counters (validated, coded kinds and counts only)
 *   ai.permissions           what Academorix AI may do for me: preset + custom switches (§14;
 *                            read per turn while `ai.permissions` is on)
 *
 *   ai.consent.answeredAt    when the person answered the Assistant's first-open choice (Read only /
 *                            Read and act / Custom): asked once, on every device. The choice itself is
 *                            `ai.permissions` (the server reads it per turn); this key only records
 *                            that the question was answered, so the console does not ask again.
 *
 * And one academy setting (tenant scope, owners / admins through `PUT /assistant/academy-features`):
 *
 *   ai.academy.features      the academy's AI ceiling: chat & page drafts, family billing help,
 *                            Studio drafts, scheduled briefs, web search, UI tools, guides (§14)
 *   ai.academy.tools         the MCP server's tool switch for outside assistants (ACA-2725,
 *                            mcp/tool-policy.ts): `{ on, off }`: generated tools the academy
 *                            switched on (off by default, ADR 0054) and hand-written ones it
 *                            switched off; read on every message
 *   ai.approvals.mode        how the person approves a change an outside assistant asked for
 *                            (ACA-2723, read on the server at every request and press):
 *                            elicitation_or_app (the host's own form or Academorix, default),
 *                            app_only (Academorix only) or off (outside assistants change nothing)
 *   ai.limits.perMinute      the academy's policy for outside assistants and chat channels (ACA-2746,
 *   ai.limits.perDay         read on the server at every counted call): calls per grant or channel
 *                            link a minute (1–60) and a day (1–2,000). The plan's numbers are the
 *                            defaults and the most an academy gets; it may only lower them
 *   stories.autoPublishScoreCards   auto stories (plan ai-full-scope §17, read by
 *                            stories/generator.ts): a score card with no child in it (no tag, no
 *                            photo, no name) posts to the team's community stories without waiting
 *                            for a coach. Off by default; everything with a child always waits for
 *                            the team's coach or a media admin.
 */

// Explicit unions (not `(typeof X)[number]`): the Encore parser reads these wire types.
export type AiTone = "friendly" | "formal";
export type AiLength = "short" | "detailed";
export type AiReplyLanguage = "auto" | "en" | "ar" | "ru";
export const AI_TONES: readonly AiTone[] = ["friendly", "formal"];
export const AI_LENGTHS: readonly AiLength[] = ["short", "detailed"];
export const AI_REPLY_LANGUAGES: readonly AiReplyLanguage[] = ["auto", "en", "ar", "ru"];

export const PREFERENCE_KEYS = {
  tone: "ai.preferences.tone",
  length: "ai.preferences.length",
  language: "ai.preferences.language",
  dictation: "ai.dictation",
  suggest: "ai.hints.suggest",
  hints: "ai.hints.state",
  permissions: "ai.permissions",
  consent: "ai.consent.answeredAt",
} as const;

/** The academy's AI ceiling (tenant scope). */
export const ACADEMY_FEATURES_KEY = "ai.academy.features";
/** The academy's tool switch for outside assistants (tenant scope, ACA-2725). */
export const ACADEMY_TOOLS_KEY = "ai.academy.tools";

const oneOf =
  (allowed: readonly string[], what: string) =>
  (v: unknown): string | null =>
    typeof v === "string" && allowed.includes(v) ? null : `${what} is ${allowed.join(" | ")}`;

export const toneError = oneOf(AI_TONES, "tone");
export const lengthError = oneOf(AI_LENGTHS, "length");
export const languageError = oneOf(AI_REPLY_LANGUAGES, "language");

/** `ai.consent.answeredAt`: empty (not asked yet) or the moment the person answered (an ISO time). */
export const consentAnsweredError = (v: unknown): string | null =>
  typeof v === "string" &&
  (v === "" || (v.length <= 40 && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v))))
    ? null
    : "ai.consent.answeredAt is empty or an ISO time";

const common = {
  permission: {},
  sensitivity: "public" as const,
  page: "assistant",
  group: "preferences",
};

export default defineSettings("assistant", {
  [PREFERENCE_KEYS.tone]: {
    ...common,
    scopes: ["user"],
    surfaces: ["console", "mobile"],
    type: "enum",
    default: "friendly",
    validate: toneError,
    i18n: {
      label: "setting.ai.preferences.tone",
      description: "setting.ai.preferences.tone.description",
    },
    keywords: ["ai", "tone", "formal", "friendly"],
    order: 1,
    ui: {
      customPage: "sidekick",
      options: [
        { id: "friendly", i18n: "setting.option.aiTone.friendly" },
        { id: "formal", i18n: "setting.option.aiTone.formal" },
      ],
    },
  },
  [PREFERENCE_KEYS.length]: {
    ...common,
    scopes: ["user"],
    surfaces: ["console", "mobile"],
    type: "enum",
    default: "short",
    validate: lengthError,
    i18n: {
      label: "setting.ai.preferences.length",
      description: "setting.ai.preferences.length.description",
    },
    keywords: ["ai", "length", "short", "detailed"],
    order: 2,
    ui: {
      customPage: "sidekick",
      options: [
        { id: "short", i18n: "setting.option.aiLength.short" },
        { id: "detailed", i18n: "setting.option.aiLength.detailed" },
      ],
    },
  },
  [PREFERENCE_KEYS.language]: {
    ...common,
    scopes: ["user"],
    surfaces: ["console", "mobile"],
    type: "enum",
    default: "auto",
    validate: languageError,
    i18n: {
      label: "setting.ai.preferences.language",
      description: "setting.ai.preferences.language.description",
    },
    keywords: ["ai", "language", "arabic", "english", "russian"],
    order: 3,
    ui: {
      customPage: "sidekick",
      options: [
        { id: "auto", i18n: "setting.option.aiLanguage.auto" },
        { id: "en", i18n: "setting.option.locale.en" },
        { id: "ar", i18n: "setting.option.locale.ar" },
        { id: "ru", i18n: "setting.option.locale.ru" },
      ],
    },
  },
  [PREFERENCE_KEYS.dictation]: {
    ...common,
    scopes: ["user"],
    surfaces: ["mobile"],
    type: "boolean",
    default: true,
    i18n: { label: "setting.ai.dictation", description: "setting.ai.dictation.description" },
    keywords: ["ai", "dictation", "voice", "microphone", "speech"],
    order: 4,
    ui: { customPage: "sidekick" },
  },
  [PREFERENCE_KEYS.suggest]: {
    ...common,
    scopes: ["user"],
    surfaces: ["console", "mobile"],
    type: "boolean",
    default: true,
    i18n: {
      label: "setting.ai.hints.suggest",
      description: "setting.ai.hints.suggest.description",
    },
    keywords: ["ai", "hints", "suggest", "tasks"],
    order: 5,
    ui: { customPage: "sidekick" },
  },
  [PREFERENCE_KEYS.hints]: {
    ...common,
    scopes: ["user"],
    surfaces: ["console", "mobile"],
    type: "json",
    default: EMPTY_AI_HINT_STATE,
    validate: validateAiHintState,
    i18n: { label: "setting.ai.hints.state" },
    keywords: ["ai", "hints"],
    order: 6,
    ui: { customPage: "sidekick" },
  },
  [PREFERENCE_KEYS.permissions]: {
    ...common,
    scopes: ["user"],
    surfaces: ["console", "mobile"],
    type: "json",
    default: DEFAULT_AI_PERMISSIONS,
    validate: validateAiPermissions,
    i18n: {
      label: "setting.ai.permissions",
      description: "setting.ai.permissions.description",
    },
    keywords: ["ai", "permissions", "read only", "ask before acting"],
    order: 7,
    ui: { customPage: "sidekick" },
  },
  [PREFERENCE_KEYS.consent]: {
    ...common,
    scopes: ["user"],
    surfaces: ["console"],
    type: "string",
    default: "",
    validate: consentAnsweredError,
    i18n: {
      label: "setting.ai.consent.answeredAt",
      description: "setting.ai.consent.answeredAt.description",
    },
    keywords: ["ai", "consent", "first open", "choice"],
    order: 9,
    ui: { customPage: "sidekick" },
  },
  [ACADEMY_FEATURES_KEY]: {
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    page: "assistant",
    group: "academy",
    scopes: ["tenant"],
    surfaces: ["console"],
    type: "json",
    default: DEFAULT_AI_ACADEMY_FEATURES,
    validate: validateAiAcademyFeatures,
    i18n: {
      label: "setting.ai.academy.features",
      description: "setting.ai.academy.features.description",
    },
    keywords: ["ai", "academy", "features", "web search", "studio", "briefs"],
    order: 8,
    ui: { customPage: "sidekick" },
  },
  [OUTSIDE_APPROVAL_MODE_KEY]: {
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    page: "assistant",
    group: "academy",
    scopes: ["tenant"],
    surfaces: ["console"],
    type: "enum",
    default: DEFAULT_OUTSIDE_APPROVAL_MODE,
    validate: outsideApprovalModeError,
    i18n: {
      label: "setting.ai.approvals.mode",
      description: "setting.ai.approvals.mode.description",
    },
    keywords: ["ai", "approvals", "outside assistants", "mcp", "elicitation", "connected apps"],
    order: 10,
    ui: {
      customPage: "sidekick",
      options: [
        { id: "elicitation_or_app", i18n: "setting.option.aiApprovalMode.elicitation_or_app" },
        { id: "app_only", i18n: "setting.option.aiApprovalMode.app_only" },
        { id: "off", i18n: "setting.option.aiApprovalMode.off" },
      ],
    },
  },
  [AI_LIMIT_SETTING.perMinute]: {
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    page: "assistant",
    group: "limits",
    scopes: ["tenant"],
    surfaces: ["console"],
    type: "integer",
    default: AI_RATE_DEFAULTS.perMinute,
    validate: aiLimitSettingError("perMinute"),
    i18n: {
      label: "setting.ai.limits.perMinute",
      description: "setting.ai.limits.perMinute.description",
    },
    keywords: ["ai", "limits", "rate", "outside assistants", "mcp", "channels", "per minute"],
    order: 11,
    ui: { min: 1, max: AI_RATE_DEFAULTS.perMinute },
  },
  [AI_LIMIT_SETTING.perDay]: {
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    page: "assistant",
    group: "limits",
    scopes: ["tenant"],
    surfaces: ["console"],
    type: "integer",
    default: AI_RATE_DEFAULTS.perDay,
    validate: aiLimitSettingError("perDay"),
    i18n: {
      label: "setting.ai.limits.perDay",
      description: "setting.ai.limits.perDay.description",
    },
    keywords: ["ai", "limits", "quota", "outside assistants", "mcp", "channels", "per day"],
    order: 12,
    ui: { min: 1, max: AI_RATE_DEFAULTS.perDay },
  },
  [ACADEMY_TOOLS_KEY]: {
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    page: "assistant",
    group: "academy",
    scopes: ["tenant"],
    surfaces: ["console"],
    type: "json",
    default: DEFAULT_ACADEMY_TOOL_POLICY,
    validate: validateAcademyToolPolicy,
    i18n: {
      label: "setting.ai.academy.tools",
      description: "setting.ai.academy.tools.description",
    },
    keywords: ["ai", "academy", "tools", "mcp", "claude", "chatgpt", "outside assistants"],
    order: 13,
    ui: { customPage: "sidekick" },
  },
  "stories.autoPublishScoreCards": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.stories.autoPublishScoreCards",
      description: "setting.stories.autoPublishScoreCards.description",
    },
    keywords: ["stories", "score card", "community", "auto", "publish", "full time"],
    page: "general",
    group: "stories",
    order: 1,
    surfaces: ["console"],
  },
});
