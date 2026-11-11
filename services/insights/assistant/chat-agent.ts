import { randomUUID } from "node:crypto";

import { ASSISTANT_MAX_PROMPT } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { ai, config } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { guard } from "../../lib/errors";
import { remoteModel, type RemoteStepSocket } from "../../lib/ai/remote-model";
import { askOptionsFor } from "./agent/ask-options";
import { Handles, type HandleRecord } from "./agent/handles";
import { agentInstructions } from "./agent/instructions";
import { profileOf } from "./agent/profile";
import { toolsFor } from "./agent/tools";
import {
  advance,
  answer,
  approve,
  newTurn,
  sentText,
  TurnInputError,
  type TurnDeps,
  type TurnOutcome,
  type TurnState,
} from "./agent/turn";
import { blockWords, resolveBlocks } from "./blocks";
import { agentTurns } from "./cache";
import { ASSISTANT_LOCALES, chatContext, type AssistantLocale } from "./capabilities";
import {
  CHAT_HELD,
  STOPPED,
  type ChatInFrame,
  type ChatOutFrame,
  type ChatSession,
} from "./chat-dispatch";
import { checkDraft, specialTerms } from "./checks";
import { consumeConfirmation, dropConfirmation, issueConfirmation } from "./confirmations";
import { saveDraft } from "./drafts";
import { assertNotMinorAthlete } from "./minors";

/*
 * The chat agent over `/assistant/chat` protocol v2 (docs/plans/ai-assistant-phases-2026-11-11.md
 * items 1–5, §2.3), behind `ai.agent`. The loop core is agent/turn.ts; this file wires it to the
 * caller and the platform:
 *
 * - the caller's AuthData from the socket's session; persona = their grants (agent/profile.ts),
 *   never a client field; athletes under 18 get no AI (minors.ts), before anything is read;
 * - a question holding special-category words (checks.ts `specialTerms`, EN / AR / RU) is
 *   answered locally with the standard line: no model call, nothing stored (C6);
 * - the page's record through the same allow-listed builder as v1 (`chatContext`: safeguarding /
 *   medical kinds refused, athletes without AI consent read as nothing);
 * - every model step through `ai.step` (the remote adapter): kill switch, academy switch,
 *   inference_geo "us", redaction, the question's budget and metering stay in the engine;
 * - write tools only with `ai.agent.writeTools` on, each behind the approval card
 *   (confirmations.ts); a paused question is kept 15 minutes in `assistant/turn/…` (the
 *   person's own key), deleted when it ends;
 * - the answer is stored as an `ai_drafts` row (capability `assistant.chat`) so thumbs up / down
 *   use the existing feedback endpoint; blocks are resolved from the tools' raw results.
 */

type Caller = AuthData & { tenantID: string; userID: string };

const MAX_TURNS = 12;
export const CAPABILITY = "assistant.chat";

/**
 * The local answer to a health / safeguarding question (no model call). The ar / ru lines are
 * DRAFT for native read.
 */
export const CANT_HELP: Record<AssistantLocale, string> = {
  en: "Academorix AI can't help with health, injury or safeguarding questions. Please contact the academy directly.",
  // DRAFT for native read
  ar: "لا يستطيع Academorix AI المساعدة في الأسئلة المتعلقة بالصحة أو الإصابات أو حماية الأطفال. يُرجى التواصل مع الأكاديمية مباشرة.",
  // DRAFT for native read
  ru: "Academorix AI не может помочь с вопросами о здоровье, травмах или защите детей. Пожалуйста, обратитесь в академию напрямую.",
};

interface TurnMeta {
  kind: string | null;
  recordId: string | null;
}

interface Saved {
  state: TurnState;
  meta: TurnMeta;
}

const key = (a: Caller, turn: string) => ({ tenant: a.tenantID, user: a.userID, turn });
const TURN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function load(a: Caller, turnId: unknown): Promise<Saved | null> {
  if (typeof turnId !== "string" || !TURN_ID.test(turnId)) return null;
  const v = await agentTurns.get(key(a, turnId)).catch(() => undefined);
  if (!v) return null;
  try {
    return JSON.parse(v.state) as Saved;
  } catch {
    return null;
  }
}

const save = (a: Caller, s: Saved) =>
  agentTurns.set(key(a, s.state.turnId), { state: JSON.stringify(s) });

const forget = (a: Caller, turnId: string) =>
  agentTurns.delete(key(a, turnId)).catch(() => undefined);

const flagOn = async (a: Caller, k: string) =>
  (await config.capabilityFlag({ key: k }, { authData: a })).on;

/** `ai.agent` for the caller. */
export const agentFlag = (a: Caller) => flagOn(a, "ai.agent");

/** The validated question and the conversation so far (text only, at most 12 turns). */
export function questionOf(f: ChatInFrame): {
  question: string;
  history: { role: "user" | "assistant"; text: string }[];
} {
  const question = (f.question ?? "").trim();
  if (!question || question.length > ASSISTANT_MAX_PROMPT)
    throw APIError.invalidArgument(`Ask a question under ${ASSISTANT_MAX_PROMPT} characters`);
  const history = (f.history ?? [])
    .slice(-MAX_TURNS)
    .filter(
      (h): h is { role: "user" | "assistant"; text: string } =>
        (h.role === "user" || h.role === "assistant") && typeof h.text === "string" && !!h.text,
    )
    .map((h) => ({ role: h.role, text: h.text.slice(0, ASSISTANT_MAX_PROMPT) }));
  return { question, history };
}

/** The first user message: the page record's allow-listed facts (if any), then the question. */
export function firstMessage(
  question: string,
  ctx: { facts: unknown } | null,
  onScreen: string | null,
): string {
  return [
    ...(ctx
      ? [
          `Facts about the record on screen${onScreen ? ` (handle ${onScreen})` : ""} (JSON): ${JSON.stringify(ctx.facts)}`,
        ]
      : []),
    `Question: ${question}`,
  ].join("\n\n");
}

/** The record on screen as a handle the tools can use (only when its facts were readable). */
function onScreenRecord(
  kind: string | null,
  recordId: string | null,
  facts: unknown,
): HandleRecord | null {
  if (!kind || !recordId || !facts || typeof facts !== "object") return null;
  const f = facts as {
    athlete?: { firstName?: string };
    session?: { title?: string };
    athleteWithoutAiConsent?: boolean;
  };
  if (kind === "athlete" && f.athlete?.firstName)
    return { kind: "athlete", id: recordId, label: f.athlete.firstName };
  if ((kind === "event" || kind === "register") && f.session?.title)
    return { kind: "session", id: recordId, label: f.session.title };
  return null;
}

const errorFrame = (e: unknown): ChatOutFrame => {
  if (e instanceof TurnInputError) return { t: "error", code: e.code, message: e.message };
  const err = e instanceof APIError ? e : APIError.internal("the assistant failed");
  return { t: "error", code: err.code, message: err.message };
};

/** The v2 half of a chat socket for this caller. */
export function agentSession(
  a: Caller,
  send: (f: ChatOutFrame) => Promise<void>,
): Pick<ChatSession, "startTurn" | "resume" | "cancel"> {
  const profile = profileOf(a);

  async function deps(s: TurnState, meta: TurnMeta, signal: AbortSignal) {
    const writes = profile.family && (await flagOn(a, "ai.agent.writeTools"));
    let last = { id: "", model: "" };
    const model = remoteModel({
      open: () => ai.step({ authData: a }) as unknown as Promise<RemoteStepSocket>,
      capability: CAPABILITY,
      turnId: s.turnId,
      stepsUsed: s.steps,
      contextRecords: () => s.records,
      onStepDone: (d) => {
        last = { id: d.id, model: d.model };
      },
    });
    const d: TurnDeps = {
      model,
      tools: toolsFor(a, profile, writes),
      send,
      signal,
      issueConfirmation: (b) => issueConfirmation(a, b),
      consumeConfirmation: (token, b) => consumeConfirmation(a, token, b),
      dropConfirmation: (token) => dropConfirmation(a, token),
      askOptions: askOptionsFor(a, profile),
      specialTerms,
      check: (out, sent, attempt) => checkDraft(out, sent, s.locale, attempt).pass,
    };
    return { d, meta, last: () => last };
  }

  async function finish(
    o: TurnOutcome,
    meta: TurnMeta,
    last: () => { id: string; model: string },
  ): Promise<void> {
    const s = o.state;
    if (o.kind === "paused") {
      await save(a, { state: s, meta });
      return;
    }
    await forget(a, s.turnId);
    if (o.kind === "failed") {
      if (s.pending?.kind === "approval") await dropConfirmation(a, s.pending.token);
      await send(
        o.code === "aborted"
          ? { t: "error", turnId: s.turnId, code: "cancelled", message: STOPPED }
          : { t: "error", turnId: s.turnId, code: o.code, message: o.message },
      );
      return;
    }
    const text = o.kind === "answered" ? o.text : "";
    const blocks = o.kind === "answered" ? o.blocks : null;
    const checks = checkDraft(
      [text, blockWords(blocks)].filter(Boolean).join("\n"),
      sentText(s),
      s.locale,
      o.attempts,
    );
    const draftId = await saveDraft(a, {
      capability: CAPABILITY,
      subjectKind: meta.kind,
      subjectId: meta.recordId,
      locale: s.locale,
      status: o.kind === "answered" ? "generated" : "held",
      content: text,
      checks: o.kind === "answered" ? checks : { ...checks, pass: false },
      model: last().model,
      callId: last().id || null,
    });
    if (o.kind === "held") {
      await send({
        t: "error",
        turnId: s.turnId,
        code: "failed_precondition",
        message: CHAT_HELD,
      });
      return;
    }
    const resolved = resolveBlocks(blocks, s.raws, new Handles(s.handles), s.tools);
    await send({ t: "delta", turnId: s.turnId, text });
    if (resolved.blocks.length)
      await send({ t: "blocks", turnId: s.turnId, blocks: resolved.blocks });
    await send({ t: "done", turnId: s.turnId, id: last().id, model: last().model, draftId });
  }

  return {
    async startTurn(f, signal) {
      try {
        const locale = (f.locale ?? "en").slice(0, 2) as AssistantLocale;
        if (!ASSISTANT_LOCALES.includes(locale))
          throw APIError.invalidArgument("locale must be en, ar or ru");
        const { question, history } = questionOf(f);
        await assertNotMinorAthlete(a); // DPIA C10: no AI for athletes under 18
        const turnId = randomUUID();
        if (specialTerms(question).length) {
          // C6: never sent to a model, never stored.
          await send({ t: "delta", turnId, text: CANT_HELP[locale] });
          await send({ t: "done", turnId, id: "", model: "" });
          return;
        }
        const kind = f.context?.kind?.trim() || null;
        const recordId = f.context?.recordId?.trim() || null;
        const ctx = await guard(() => chatContext(kind, recordId));
        const screen = ctx ? onScreenRecord(kind, recordId, ctx.facts) : null;
        const s = newTurn({
          turnId,
          locale,
          system: agentInstructions({
            locale,
            profile,
            writes: profile.family && (await flagOn(a, "ai.agent.writeTools")),
          }),
          history,
          question: firstMessage(question, ctx, screen ? "r1" : null),
          handles: screen ? [["r1", screen]] : [],
        });
        s.records = ctx?.records ?? 0;
        const meta = { kind, recordId };
        const x = await deps(s, meta, signal);
        await finish(await advance(x.d, s), meta, x.last);
      } catch (e) {
        await send(errorFrame(e));
      }
    },

    async resume(f, signal) {
      const saved = await load(a, f.turnId);
      if (!saved) {
        await send({
          t: "error",
          code: "not_found",
          message: "This question has expired; ask it again",
        });
        return;
      }
      const s = saved.state;
      try {
        // The kill switch and the academy's switch hold for a paused question too: an approved
        // write never runs once AI is off (the next model step would be refused anyway).
        const on = await ai.availability({ authData: a });
        if (!on.on) {
          await forget(a, s.turnId);
          if (s.pending?.kind === "approval") await dropConfirmation(a, s.pending.token);
          await send({
            t: "error",
            turnId: s.turnId,
            code: "failed_precondition",
            message: on.message ?? "Academorix AI is not available right now",
          });
          return;
        }
        await assertNotMinorAthlete(a);
        const x = await deps(s, saved.meta, signal);
        const o =
          f.t === "answer"
            ? await answer(x.d, s, {
                askId: String(f.askId ?? ""),
                ...(Array.isArray(f.values) ? { values: f.values.map(String) } : {}),
                ...(typeof f.text === "string" ? { text: f.text } : {}),
                ...(f.skip === true ? { skip: true } : {}),
              })
            : await approve(x.d, s, String(f.token ?? ""), f.t === "approve");
        await finish(o, saved.meta, x.last);
      } catch (e) {
        // A refused answer or token leaves the question open as it was.
        await send({ ...errorFrame(e), turnId: s.turnId });
      }
    },

    async cancel(turnId) {
      const saved = await load(a, turnId);
      if (!saved) return;
      await forget(a, saved.state.turnId);
      if (saved.state.pending?.kind === "approval")
        await dropConfirmation(a, saved.state.pending.token);
      await send({ t: "error", turnId: saved.state.turnId, code: "cancelled", message: STOPPED });
    },
  };
}
