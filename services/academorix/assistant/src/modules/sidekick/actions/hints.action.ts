import {
  AI_HINT_KINDS,
  aiHintDay,
  canShowHint,
  EMPTY_AI_HINT_STATE,
  hintKindAllowed,
  isDeniedHintSource,
  parseAiHintState,
  recordHintDismissed,
  recordHintShown,
  recordHintUsed,
  type AiHintKind,
  type AiHintState,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { ai, config, iam, safety, settings } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { profileOf } from "../../chat/functions/profile.function";
import { callerIsMinorAthlete } from "../../ai_consent/functions/minors.function";
import { aiRoleExcluded } from "../../ai_consent/functions/role-rule.function";
import { PREFERENCE_KEYS } from "../functions/settings.function";

/*
 * "Let AI draft this" hints (plan ai-full-scope §5, `ai.hints`; every endpoint not_found while it
 * is off).
 *
 *   GET  /assistant/hints                  the caller's own counters and "Suggest AI on tasks"
 *   POST /assistant/hints/:kind/shown      the app is about to show a hint: answers `show` from the
 *                                          frequency rules (3 unused showings, 3 a day, stopped
 *                                          after "Don't suggest this" or 2 uses) and counts it
 *   POST /assistant/hints/:kind/used       the person opened the Sidekick from it
 *   POST /assistant/hints/:kind/dismissed  "Don't suggest this"
 *   POST /assistant/hints/reset            Settings → Me → Reset: every counter back to zero
 *   assistant.aiHintAllowed                internal, for the notification service: may an inbox
 *                                          item for this recipient carry this hint?
 *
 * The counters are the caller's own user setting `ai.hints.state` (written as the caller, so
 * another member's counters are never reachable); they hold coded kinds and counts only, never a
 * record, a name or a child. A hint never goes into push, email, SMS or WhatsApp.
 */

export interface AiHintCounterWire {
  shown: number;
  used: number;
  off: boolean;
}

/** `ai.hints.state` on the wire (domain `AiHintState`): coded kinds and counts only. */
export interface AiHintStateWire {
  v: number;
  kinds: Record<string, AiHintCounterWire>;
  day: string;
  today: number;
}

export interface AiHintWire {
  kind: string;
  capability: string;
  recordRef: string | null;
}

export interface AiHintsWire {
  /** "Suggest AI on tasks" (Settings → Me). */
  suggest: boolean;
  state: AiHintStateWire;
  /** Today (UTC), the day the per-day cap counts. */
  day: string;
}

const wireState = (s: AiHintState): AiHintStateWire => s as unknown as AiHintStateWire;

const hintsOn = async (authData?: AuthData) =>
  (authData
    ? await config.capabilityFlag({ key: "ai.hints" }, { authData })
    : await config.capabilityFlag({ key: "ai.hints" })
  ).on;

/** not_found while `ai.hints` is off, or AI is not for this member at all. */
async function assertHints(a: AuthData): Promise<void> {
  if (!(await hintsOn()) || aiRoleExcluded(a.grants) || (await callerIsMinorAthlete()))
    throw coded.notFound("assistant_not_found", "not found");
}

async function readHints(): Promise<{ suggest: boolean; state: AiHintState }> {
  const { entries } = await settings.userValuesInternal({
    keys: [PREFERENCE_KEYS.suggest, PREFERENCE_KEYS.hints],
  });
  const v = Object.fromEntries(entries.map((e) => [e.key, e.value]));
  return {
    suggest: v[PREFERENCE_KEYS.suggest] !== false,
    state: parseAiHintState(v[PREFERENCE_KEYS.hints]),
  };
}

const writeState = (idempotencyKey: string, state: AiHintState) =>
  settings.putValue({ idempotencyKey, scope: "user", key: PREFERENCE_KEYS.hints, value: state });

function kindOf(raw: string): AiHintKind {
  if (!hintKindAllowed(raw)) throw coded.notFound("assistant_not_found", "not found");
  return raw;
}

export const aiHints = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/hints" },
  async (): Promise<AiHintsWire> =>
    guard(async () => {
      await assertHints(tenantCaller());
      const h = await readHints();
      return { suggest: h.suggest, state: wireState(h.state), day: aiHintDay() };
    }),
);

interface HintPress {
  idempotencyKey: Header<"Idempotency-Key">;
  kind: string;
}

export const aiHintShown = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/hints/:kind/shown",
  },
  async (req: HintPress): Promise<AiHintsWire & { show: boolean }> =>
    guard(async () => {
      await assertHints(tenantCaller());
      const kind = kindOf(req.kind);
      const day = aiHintDay();
      const h = await readHints();
      if (!h.suggest || !canShowHint(h.state, kind, day))
        return { suggest: h.suggest, state: wireState(h.state), day, show: false };
      const state = recordHintShown(h.state, kind, day);
      await writeState(req.idempotencyKey, state);
      return { suggest: h.suggest, state: wireState(state), day, show: true };
    }),
);

export const aiHintUsed = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/hints/:kind/used",
  },
  async (req: HintPress): Promise<AiHintsWire> =>
    guard(async () => {
      await assertHints(tenantCaller());
      const kind = kindOf(req.kind);
      const h = await readHints();
      const state = recordHintUsed(h.state, kind);
      await writeState(req.idempotencyKey, state);
      return { suggest: h.suggest, state: wireState(state), day: aiHintDay() };
    }),
);

export const aiHintDismissed = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/hints/:kind/dismissed",
  },
  async (req: HintPress): Promise<AiHintsWire> =>
    guard(async () => {
      await assertHints(tenantCaller());
      const kind = kindOf(req.kind);
      const h = await readHints();
      const state = recordHintDismissed(h.state, kind);
      await writeState(req.idempotencyKey, state);
      return { suggest: h.suggest, state: wireState(state), day: aiHintDay() };
    }),
);

export const resetAiHints = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/assistant/hints/reset" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<AiHintsWire> =>
    guard(async () => {
      await assertHints(tenantCaller());
      const h = await readHints();
      await writeState(req.idempotencyKey, EMPTY_AI_HINT_STATE);
      return { suggest: h.suggest, state: wireState(EMPTY_AI_HINT_STATE), day: aiHintDay() };
    }),
);

// --- internal: may this inbox item carry the hint? -----------------------------------------------

export interface AiHintAllowedRequest {
  recipientUserId: string;
  kind: string;
  /** The record the draft is about (a public id), if any. */
  recordRef?: string | null;
  /** The child the notification is about: needs a current guardian "yes" for AI. */
  athleteId?: string | null;
  /** The notification's category and kind (never on safeguarding / medical / emergency items). */
  category: string;
  notificationKind: string;
}

/**
 * Internal (the notification service, with its system AuthData for the academy): the hint the
 * inbox item may carry, or null. Yes only when `ai.hints` is on for the academy, Academorix AI is
 * on there, the item is not about safeguarding / medical / emergency matters, the recipient's own
 * grants offer the hint's capability (never medical / safeguarding staff only), and a child the
 * item is about has a current guardian "yes" for AI. The frequency rules apply when the app shows
 * it (`POST /assistant/hints/:kind/shown`); "Suggest AI on tasks" when the inbox is read.
 */
export const aiHintAllowed = api(
  { expose: false, auth: true, method: "POST", path: "/internal/assistant/hint-allowed" },
  async (req: AiHintAllowedRequest): Promise<{ ai: AiHintWire | null }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!hintKindAllowed(req.kind) || isDeniedHintSource(req.category, req.notificationKind))
        return { ai: null };
      if (!(await hintsOn())) return { ai: null };
      if (!(await ai.availability()).on) return { ai: null };
      const def = AI_HINT_KINDS[req.kind];
      const { grants } = await iam.resolve({ userID: req.recipientUserId, tenantID: a.tenantID });
      if (aiRoleExcluded(grants) || !profileOf({ grants })[def.audience]) return { ai: null };
      if (req.athleteId) {
        const { allowed } = await safety.aiConsents({ athleteIds: [req.athleteId] });
        if (!allowed.includes(req.athleteId)) return { ai: null };
      }
      const recordRef = req.recordRef?.trim() || null;
      if (recordRef && (recordRef.length > 64 || !/^[a-z]+_[A-Za-z0-9]+$/.test(recordRef)))
        return { ai: null };
      return { ai: { kind: req.kind, capability: def.capability, recordRef } };
    }),
);
