import { api, type Header } from "encore.dev/api";
import { ai, config, settings } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import type { AgentPreferences } from "../../chat/functions/instructions.function";
import { callerIsMinorAthlete } from "../../ai_consent/functions/minors.function";
import { aiRoleExcluded } from "../../ai_consent/functions/role-rule.function";
import {
  AI_LENGTHS,
  AI_REPLY_LANGUAGES,
  AI_TONES,
  PREFERENCE_KEYS,
  type AiLength,
  type AiReplyLanguage,
  type AiTone,
} from "../functions/settings.function";

/*
 * The Sidekick settings drawer and the person's answer preferences (plan ai-full-scope §4).
 *
 *   GET /assistant/sidekick      the drawer's answer: which tabs this person gets (Me,
 *                                Permissions, Academy, Usage, History) and their own preferences; `ai.sidekick.settings`
 *                                off = not_found. Tabs are decided here, never by a client role
 *                                check.
 *   PUT /assistant/preferences   set tone / length / reply language (`ai.preferences`), dictation
 *                                (`ai.dictation`) and "Suggest AI on tasks" (`ai.hints`); a field
 *                                whose flag is off is refused (not_found). Each is a user-scope
 *                                setting (settings.ts), written as the caller.
 *
 * `readPreferences` is what the chat agent reads on every turn (never inferred): null while
 * `ai.preferences` is off, so the system text stays exactly as before.
 */

export interface AiPreferencesWire {
  tone: AiTone;
  length: AiLength;
  language: AiReplyLanguage;
}

export type SidekickTab = "me" | "permissions" | "academy" | "usage" | "history";

export interface SidekickSettingsWire {
  /** The tabs this person gets, in order (the server's answer). */
  tabs: SidekickTab[];
  /** Tone, length and reply language; null while `ai.preferences` is off. */
  preferences: AiPreferencesWire | null;
  /** The mobile composer mic; null while `ai.dictation` is off. */
  dictation: boolean | null;
  /** "Suggest AI on tasks"; null while `ai.hints` is off. */
  suggestHints: boolean | null;
  /** The person is a guardian: the app shows their children's AI consent summary (Me tab). */
  guardian: boolean;
}

const FAMILY = new Set(["guardian", "parent_guardian"]);

const flags = async (authData?: AuthData) => {
  const keys = [
    "ai.sidekick.settings",
    "ai.preferences",
    "ai.dictation",
    "ai.hints",
    "ai.threads",
    "ai.permissions",
  ];
  const { on } = authData
    ? await config.capabilityFlags({ keys }, { authData })
    : await config.capabilityFlags({ keys });
  return on;
};

async function userValues(keys: string[], authData?: AuthData): Promise<Record<string, unknown>> {
  const { entries } = authData
    ? await settings.userValuesInternal({ keys }, { authData })
    : await settings.userValuesInternal({ keys });
  return Object.fromEntries(entries.map((e) => [e.key, e.value]));
}

const pick = <T extends string>(allowed: readonly T[], v: unknown, fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

function preferencesOf(v: Record<string, unknown>): AiPreferencesWire {
  return {
    tone: pick(AI_TONES, v[PREFERENCE_KEYS.tone], "friendly"),
    length: pick(AI_LENGTHS, v[PREFERENCE_KEYS.length], "short"),
    language: pick(AI_REPLY_LANGUAGES, v[PREFERENCE_KEYS.language], "auto"),
  };
}

/**
 * The caller's answer preferences for this turn, or null while `ai.preferences` is off (the
 * system text then stays exactly as before). Read on every turn, so a change applies at once.
 */
export async function readPreferences(authData: AuthData): Promise<AiPreferencesWire | null> {
  const on = await config.capabilityFlag({ key: "ai.preferences" }, { authData });
  if (!on.on) return null;
  return preferencesOf(
    await userValues(
      [PREFERENCE_KEYS.tone, PREFERENCE_KEYS.length, PREFERENCE_KEYS.language],
      authData,
    ),
  );
}

/** What the system text takes from the preferences (the reply language goes into the locale). */
export const instructionPreferences = (p: AiPreferencesWire): AgentPreferences => ({
  tone: p.tone,
  length: p.length,
});

/** The reply language: the person's choice, else the app's language. */
export const replyLocale = <L extends string>(
  p: AiPreferencesWire | null,
  appLocale: L,
): L | AiReplyLanguage => (p && p.language !== "auto" ? p.language : appLocale);

/** AI is not for this member at all (minor athlete, medical / safeguarding staff only). */
async function aiNotForCaller(a: AuthData): Promise<boolean> {
  return aiRoleExcluded(a.grants) || (await callerIsMinorAthlete());
}

async function sidekickAnswer(
  a: AuthData,
  on: Record<string, boolean>,
): Promise<SidekickSettingsWire> {
  const values = await userValues([
    PREFERENCE_KEYS.tone,
    PREFERENCE_KEYS.length,
    PREFERENCE_KEYS.language,
    PREFERENCE_KEYS.dictation,
    PREFERENCE_KEYS.suggest,
  ]);
  // Academy: whoever may edit the academy's AI settings (the engine's own answer).
  const academy = (await ai.aiSettings()).canManage;
  const tabs: SidekickTab[] = ["me"];
  // What Academorix AI may do for me (`ai.permissions`, plan §14).
  if (on["ai.permissions"]) tabs.push("permissions");
  if (academy) tabs.push("academy");
  tabs.push("usage");
  if (on["ai.threads"]) tabs.push("history");
  return {
    tabs,
    preferences: on["ai.preferences"] ? preferencesOf(values) : null,
    dictation: on["ai.dictation"] ? values[PREFERENCE_KEYS.dictation] !== false : null,
    suggestHints: on["ai.hints"] ? values[PREFERENCE_KEYS.suggest] !== false : null,
    guardian: a.grants.some((g) => !!g.role && FAMILY.has(g.role)),
  };
}

/** The flags, or not_found while the drawer is off or AI is not for this member. */
async function drawerFlags(a: AuthData): Promise<Record<string, boolean>> {
  const on = await flags();
  if (!on["ai.sidekick.settings"] || (await aiNotForCaller(a)))
    throw coded.notFound("assistant_not_found", "not found");
  return on;
}

export const sidekickSettings = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/sidekick" },
  async (): Promise<SidekickSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      return sidekickAnswer(a, await drawerFlags(a));
    }),
);

interface PreferencesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  tone?: string;
  length?: string;
  language?: string;
  dictation?: boolean;
  suggestHints?: boolean;
}

export const setAiPreferences = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/assistant/preferences" },
  async (req: PreferencesRequest): Promise<SidekickSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      const on = await drawerFlags(a);
      const writes: [string, unknown][] = [];
      const answer =
        req.tone !== undefined || req.length !== undefined || req.language !== undefined;
      if (answer && !on["ai.preferences"]) throw coded.notFound("assistant_not_found", "not found");
      if (req.dictation !== undefined && !on["ai.dictation"])
        throw coded.notFound("assistant_not_found", "not found");
      if (req.suggestHints !== undefined && !on["ai.hints"])
        throw coded.notFound("assistant_not_found", "not found");
      if (req.tone !== undefined) writes.push([PREFERENCE_KEYS.tone, req.tone]);
      if (req.length !== undefined) writes.push([PREFERENCE_KEYS.length, req.length]);
      if (req.language !== undefined) writes.push([PREFERENCE_KEYS.language, req.language]);
      if (req.dictation !== undefined) writes.push([PREFERENCE_KEYS.dictation, req.dictation]);
      if (req.suggestHints !== undefined) writes.push([PREFERENCE_KEYS.suggest, req.suggestHints]);
      if (!writes.length)
        throw coded.invalidArgument(
          "assistant_choose_something_to_change",
          "Choose something to change",
        );
      // The settings service validates each value (settings.ts) and audits the write.
      for (const [i, [key, value]] of writes.entries())
        await settings.putValue({
          idempotencyKey: `${req.idempotencyKey}:${i}`,
          scope: "user",
          key,
          value,
        });
      return sidekickAnswer(a, on);
    }),
);
