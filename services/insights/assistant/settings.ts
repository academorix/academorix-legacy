import { EMPTY_AI_HINT_STATE, validateAiHintState } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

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
} as const;

const oneOf =
  (allowed: readonly string[], what: string) =>
  (v: unknown): string | null =>
    typeof v === "string" && allowed.includes(v) ? null : `${what} is ${allowed.join(" | ")}`;

export const toneError = oneOf(AI_TONES, "tone");
export const lengthError = oneOf(AI_LENGTHS, "length");
export const languageError = oneOf(AI_REPLY_LANGUAGES, "language");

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
});
