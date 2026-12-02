import { ASSISTANT_MAX_PROMPT } from "@academorix/domain";
import { api, APIError } from "encore.dev/api";
import { ai, identity } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import {
  ConnectionGuard,
  guardFrames,
  guardOptionsFor,
  type SocketRefusal,
} from "../../../../../../platform/service-kit/realtime/sync-socket";
import { agentFlag, agentSession } from "../services/chat-agent.service";
import {
  CHAT_HELD,
  dispatchChat,
  type ChatInFrame,
  type ChatOutFrame,
} from "../functions/chat-dispatch.function";
import { checkDraft } from "../../capabilities/functions/checks.function";
import { assertNotMinorAthlete } from "../../ai_consent/functions/minors.function";
import { assertAiResidency } from "../../ai_consent/functions/policy/residency-api";
import { assertCapabilityPermitted } from "../../sidekick/actions/permissions.action";
import { guard, coded } from "#lib/errors";
import {
  ASK_TASK,
  ASSISTANT_LOCALES,
  chatContext,
  systemPrompt,
  type AssistantLocale,
} from "../../capabilities/functions/capabilities.function";
import type { BuiltContext } from "../../assistant/functions/context.function";
import { inAppAdapter } from "../../ai_consent/functions/channels/adapter";
import { inAppInbound, recordingEmit } from "../../ai_consent/functions/channels/brain";
import { logTurn } from "../../ai_consent/functions/channels/turn-log";

/*
 * `/assistant/chat` — the console Assistant's streaming chat (api.streamInOut: a WebSocket after
 * the handshake; the console's session cookie authenticates it). The client sends one `ask`
 * frame per question (with the conversation so far, kept by the client — nothing is stored
 * here) and receives the answer once it has passed the output checks (checks.ts, as
 * `assistantRun`): one `delta` with the text, then `done` (the metered call id + model), or
 * `error` (a stable code + message; CHAT_HELD when the answer failed the checks twice).
 *
 * The page's record (athlete / session) is added through the same allow-listed
 * builders as the cards; safeguarding and medical kinds are refused.
 *
 * Protocol v2 (`ask` with `v: 2` and the agent frames, chat-dispatch.ts / chat-agent.ts) runs
 * the tool-calling agent while `ai.agent` is on; with it off — and for every client that sends
 * no `v` — this v1 path answers exactly as before.
 */

export { CHAT_HELD, type ChatInFrame, type ChatOutFrame };

const MAX_TURNS = 12;
/** The engine's prompt limit (platform/ai MAX_PROMPT): the chat prompt never passes it. */
export const ENGINE_MAX_PROMPT = 24_000;

/** One generation from the engine: the full text, then its `done` frame, or an `error` frame. */
export type ChatAttempt = { text: string; done: ChatOutFrame } | { error: ChatOutFrame };

/**
 * The chat's answer through the same output checks as `assistantRun` (checks.ts, apps/academorix/docs/src/internal/standards/ai.md
 * §2.6): special-category terms the model introduced, rating phrases, the wrong language. The
 * engine's text is held until it is complete and checked, then sent as one `delta` + `done`;
 * an answer that fails is regenerated once, then refused with CHAT_HELD (nothing of it shown).
 * Pure apart from `attempt`, so it is tested without a provider.
 */
export async function checkedAnswer(
  attempt: () => Promise<ChatAttempt>,
  sent: string,
  locale: string,
): Promise<ChatOutFrame[]> {
  for (let n = 1; n <= 2; n++) {
    const a = await attempt();
    if ("error" in a) return [a.error];
    if (checkDraft(a.text, sent, locale, n).pass) return [{ t: "delta", text: a.text }, a.done];
  }
  return [{ t: "error", code: "failed_precondition", message: CHAT_HELD }];
}

/** The chat prompt: the task, the page's allow-listed facts (if any), then the conversation. */
export function chatPrompt(ask: string, ctx: { facts: unknown } | null): string {
  return [
    `Task: ${ASK_TASK}`,
    ...(ctx ? [`Facts about the record on screen (JSON): ${JSON.stringify(ctx.facts)}`] : []),
    ask,
  ].join("\n\n");
}

/**
 * The question with the conversation so far (validated; at most 12 earlier turns). `budget`: the
 * characters the transcript may use; the oldest turns are dropped first so the whole chat prompt
 * stays within the engine's limit (a long conversation never turns into an error).
 */
export function transcript(f: ChatInFrame, budget = Number.POSITIVE_INFINITY): string {
  const question = (f.question ?? "").trim();
  if (!question || question.length > ASSISTANT_MAX_PROMPT)
    throw coded.invalidArgument(
      "assistant_ask_question_under",
      `Ask a question under ${ASSISTANT_MAX_PROMPT} characters`,
    );
  const all = (f.history ?? [])
    .slice(-MAX_TURNS)
    .filter((h) => (h.role === "user" || h.role === "assistant") && typeof h.text === "string")
    .map(
      (h) =>
        `${h.role === "user" ? "User" : "Assistant"}: ${h.text.slice(0, ASSISTANT_MAX_PROMPT)}`,
    );
  // Newest first while they fit (the framing below is counted generously).
  let left = budget - question.length - 64;
  const turns: string[] = [];
  for (let i = all.length - 1; i >= 0; i--) {
    left -= all[i]!.length + 1;
    if (left < 0) break;
    turns.unshift(all[i]!);
  }
  return [
    ...(turns.length ? [`Conversation so far:\n${turns.join("\n")}`] : []),
    `Question: ${question}`,
  ].join("\n\n");
}

/** One engine generation for the chat (the live one streams through `ai.stream`). */
export type ChatGenerate = (req: {
  system: string;
  prompt: string;
  contextRecords: number;
  /** The person's quality mode (ACA-1515); the engine decides and enforces the lock. */
  qualityMode?: string | null;
}) => Promise<ChatAttempt>;

/** What one `ask` needs from outside; the handler passes the live ones, tests pass fakes. */
export interface ChatDeps {
  /** DPIA C10: throws for an athlete under 18. */
  notMinor: () => Promise<void>;
  /** AI permissions: throws when the academy's `chat` ceiling or the person's `answers.ask` is off. */
  permitted: () => Promise<void>;
  /** The page's record through the allow-listed builders (C9 inside). */
  context: (kind: string | null, recordId: string | null) => Promise<BuiltContext | null>;
  generate: ChatGenerate;
}

/** The live engine call: one `ai.stream` generation, collected whole. */
const streamGenerate: ChatGenerate = async ({ system, prompt, contextRecords, qualityMode }) => {
  const up = await ai.stream();
  try {
    await up.send({
      t: "generate",
      capability: "assistant.chat",
      system,
      prompt,
      maxOutputTokens: 1200,
      contextRecords,
      ...(qualityMode ? { qualityMode } : {}),
    });
    let text = "";
    for await (const out of up) {
      if (out.t === "delta") {
        text += out.text ?? "";
        continue;
      }
      if (out.t === "done")
        return {
          text,
          done: {
            t: "done",
            ...(out.id !== undefined ? { id: out.id } : {}),
            ...(out.model !== undefined ? { model: out.model } : {}),
          },
        };
      return {
        error: {
          t: "error",
          code: out.code ?? "internal",
          message: out.message ?? "the assistant failed",
        },
      };
    }
    return { error: { t: "error", code: "unavailable", message: "the assistant failed" } };
  } finally {
    await up.close();
  }
};

const LIVE: ChatDeps = {
  notMinor: async () => {
    await assertNotMinorAthlete();
    await assertAiResidency(tenantCaller(), "chat"); // ACA-2747: the academy's data region
  },
  permitted: () => assertCapabilityPermitted(tenantCaller(), "assistant.chat"),
  context: (kind, recordId) => guard(() => chatContext(kind, recordId)),
  generate: streamGenerate,
};

/**
 * One `ask` frame → the frames the person receives. In order: the locale and question are
 * validated, the minors rule (C10) refuses before anything is read, the record's facts are built
 * (C9), the prompt is capped to the engine's limit, and the answer passes the output checks (C2,
 * `checkedAnswer`) before any of it is sent. Every failure is one `error` frame.
 */
export async function answerAsk(f: ChatInFrame, deps: ChatDeps = LIVE): Promise<ChatOutFrame[]> {
  try {
    const locale = (f.locale ?? "en").slice(0, 2) as AssistantLocale;
    if (!ASSISTANT_LOCALES.includes(locale))
      throw coded.invalidArgument(
        "assistant_locale_must_be_en_ar_or_ru",
        "locale must be en, ar or ru",
      );
    transcript(f); // validate the question before anything is read
    await deps.notMinor(); // DPIA C10: no AI for athletes under 18
    await deps.permitted(); // AI permissions: before the record is read or anything is sent
    const ctx = await deps.context(
      f.context?.kind?.trim() || null,
      f.context?.recordId?.trim() || null,
    );
    // The conversation gets what the task and the record's facts leave of the engine's limit.
    const prompt = chatPrompt(transcript(f, ENGINE_MAX_PROMPT - chatPrompt("", ctx).length), ctx);
    const system = systemPrompt(locale);
    return await checkedAnswer(
      () =>
        deps.generate({
          system,
          prompt,
          contextRecords: ctx?.records ?? 0,
          ...(f.qualityMode ? { qualityMode: f.qualityMode } : {}),
        }),
      prompt,
      locale,
    );
  } catch (e) {
    const err = e instanceof APIError ? e : APIError.internal("the assistant failed");
    return [{ t: "error", code: err.code, message: err.message }];
  }
}

/** ACA-2769: what a chat whose credential ended is told before it closes. */
const CHAT_REFUSALS: Record<SocketRefusal, { code: string; message: string }> = {
  signed_out: { code: "unauthenticated", message: "the session ended; sign in again" },
  unavailable: { code: "unavailable", message: "the assistant is unavailable; try again" },
};

/**
 * ACA-2769: a chat socket can run agent tools that write as the member, so it follows the sync
 * sockets' rules (lib/realtime/sync-socket.ts): it closes after 30 minutes, and identity is asked
 * before the first frame, before each later one and while quiet on each expiry (at most every 60 s)
 * whether the credential still stands; revoked = the frame is dropped, `error` `unauthenticated`,
 * closed.
 */
export const assistantChat = api.streamInOut<ChatInFrame, ChatOutFrame>(
  { expose: true, auth: true, path: "/assistant/chat", sensitive: true },
  async (stream) => {
    const write = async (f: ChatOutFrame) => {
      try {
        await stream.send(f);
      } catch {
        // the client went away
      }
    };
    // ACA-2717: the in-app adapter renders each reply part (as it is) and every turn is recorded
    // with its channel; each frame in goes through the adapter and the brain's checks first.
    const send = recordingEmit(
      "in_app",
      async (part) => {
        for (const f of inAppAdapter.render(part, null)) await write(f);
      },
      logTurn,
    );
    let stopGuard: () => void = () => undefined;
    try {
      const a = tenantCaller() as ReturnType<typeof tenantCaller> & { userID: string };
      const openedAt = Date.now();
      // Asked as the member (the stream's AuthData rides along); the open time only narrows it.
      const guarded = guardFrames(
        {
          frames: stream,
          refuse: (code) => void write({ t: "error", ...CHAT_REFUSALS[code] }),
          close: () => {
            try {
              void Promise.resolve(stream.close()).catch(() => undefined);
            } catch {
              // already closed by the client
            }
          },
        },
        // Under support access no outage grace: an operator's socket fails closed (g2).
        new ConnectionGuard(
          async () => (await identity.connectionLive({ openedAt })).verdict,
          Date.now,
          guardOptionsFor(a),
        ),
      );
      stopGuard = guarded.stop;
      const agent = agentSession(a, send);
      await dispatchChat(inAppInbound(inAppAdapter, guarded.frames, send), send, {
        // Read per frame: an operator can turn the agent off mid-session.
        agentOn: () => agentFlag(a).catch(() => false),
        v1: (f) => answerAsk(f),
        ...agent,
      });
    } catch {
      // dropped connection / no tenant
    } finally {
      stopGuard();
    }
  },
);
