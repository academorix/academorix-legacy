import type { OpenSocket, SocketOpener } from "@academorix/collaboration";

import type { AssistantQualityMode, UiResult } from "@academorix/domain";

import type {
  AssistantBlock,
  AssistantChatContext,
  AssistantChatFrame,
  AssistantChatRequest,
  AssistantLocale,
} from "../insights/assistant";

/*
 * The console Assistant's chat over `/assistant/chat` (services/academorix/assistant, api.streamInOut).
 *
 * v1 — `ask()`: one socket per question: send `ask` (the question, the conversation so far, the
 * page's sanitized context), receive `delta` text, then `done` or `error`. Nothing is stored
 * server-side — the conversation lives in the client.
 *
 * v2 — `turn()` (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.3): the same socket, `ask` with
 * `v: 2`. While `ai.agent` is on the server runs the tool-calling agent and the turn can pause on a
 * question (`ask`) or a server-built approval card (`approval`); the socket stays open until the
 * turn ends. The controller sends the person's `answer`, `approve` / `deny` (only from a press on
 * the card) and `cancel` (Stop). With `ai.agent` off the server answers the v2 `ask` exactly as v1
 * (`delta` + `done`, no turn id), so a client can always start with `turn()`. A `regenerate` is
 * only sent for a turn the agent answered (the server ignores it otherwise).
 *
 * UI tools (ADR 0037, `ai.uiTools`): with `context.uiActions` set, the turn may pause on a `ui`
 * frame. The app checks it (`checkUiFrame` in `@academorix/domain`: catalogued, the catalogue's
 * tier, valid arguments), runs it with the person's own session and answers `uiResult` with a
 * status word. A client that sends no `uiActions` never gets one.
 */

export interface AssistantChatAsk {
  question: string;
  history: readonly { role: "user" | "assistant"; text: string }[];
  context: AssistantChatContext;
  locale: AssistantLocale;
}

export interface AssistantChatHandlers {
  delta(text: string): void;
  done(info: { id: string; model: string }): void;
  /** `code` is the server's error code ("failed_precondition", "resource_exhausted", …). */
  error(info: { code: string; message: string }): void;
}

type Frame<T extends AssistantChatFrame["t"]> = Extract<AssistantChatFrame, { t: T }>;

/** A v2 question: the v1 fields plus the saved conversation and whether it re-runs the last one. */
export interface AssistantTurnStart extends AssistantChatAsk {
  /** `ai.threads` on: the conversation to continue (null starts a new one). */
  threadId?: string | null;
  /** Re-run the conversation's last question (`regenerate`): only for a turn the agent answered. */
  regenerate?: boolean;
  /** Ask on the web (no-record mode, `features.webSearch`): never kept in a conversation. */
  web?: boolean;
  /**
   * The ids of clean files attached to the question (`features.attachments`, ACA-1513). Sent on
   * an `ask` only, never with `web`; the server checks each one again.
   */
  attachments?: readonly string[];
  /**
   * The person's Assistant mode for this question (`features.qualityModes`, ACA-1515). Sent with
   * an `ask` or a `regenerate`, never with `web` (a web question always runs one way).
   */
  qualityMode?: AssistantQualityMode;
}

export interface AssistantTurnHandlers {
  thread?(f: Frame<"thread">): void;
  step?(f: Frame<"step">): void;
  ask?(f: Frame<"ask">): void;
  approval?(f: Frame<"approval">): void;
  /** Run one catalogued UI action, then call `turn.uiResult` (ADR 0037). */
  ui?(f: Frame<"ui">): void;
  delta(text: string): void;
  blocks?(blocks: readonly AssistantBlock[]): void;
  /** The turn ended with an answer (`turnId` is absent when the v1 path answered). */
  done(f: Frame<"done">): void;
  /**
   * The turn ended without an answer — or, with `open: true`, the server refused the person's
   * answer / approval (`invalid_argument`) and the question or card is still waiting.
   * `cancelled` follows Stop.
   */
  error(info: { code: string; message: string; open: boolean }): void;
}

export interface AssistantTurn {
  /** The server's id for this turn, once a frame has carried it (null on the v1 path). */
  readonly turnId: string | null;
  /** Answer the open question (option ids, free text, or skip). */
  answer(a: { askId: string; values?: readonly string[]; text?: string; skip?: boolean }): void;
  /** The person pressed Approve on the server-built card (never called by anything else). */
  approve(token: string): void;
  deny(token: string): void;
  /** What the app did with a `ui` frame (a status word; the screen's actions after a navigate). */
  uiResult(uiId: string, status: UiResult, uiActions?: readonly string[]): void;
  /** Stop: the server aborts the step and drops a paused question; reported as `cancelled`. */
  cancel(): void;
}

export interface AssistantChat {
  /** Ask one question (v1); returns a cancel function (closes the socket). */
  ask(q: AssistantChatAsk, h: AssistantChatHandlers): () => void;
  /** Start one v2 turn. */
  turn(q: AssistantTurnStart, h: AssistantTurnHandlers): AssistantTurn;
}

/** How long Stop waits for the server's `cancelled` before closing the socket anyway. */
const CANCEL_GRACE_MS = 3000;

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The frame as its typed shape, or null when it is not one the client knows. */
function parseFrame(data: unknown): AssistantChatFrame | null {
  if (typeof data !== "object" || data === null) return null;
  const f = data as Record<string, unknown>;
  // Read as the frame only after a case below has checked the fields its kind needs.
  const frame = f as unknown as AssistantChatFrame;
  switch (f.t) {
    case "thread":
    case "step":
    case "ask":
    case "approval":
    case "blocks":
      return typeof f.turnId === "string" ? frame : null;
    case "ui":
      return typeof f.turnId === "string" &&
        typeof f.uiId === "string" &&
        typeof f.action === "string"
        ? frame
        : null;
    case "delta":
      return typeof f.text === "string" ? frame : null;
    case "done":
    case "error":
      return frame;
    default:
      return null;
  }
}

export function createAssistantChat(open: SocketOpener, path = "/assistant/chat"): AssistantChat {
  return {
    ask(q, h) {
      let settled = false;
      const finish = () => {
        settled = true;
        socket.close();
      };
      const socket = open(path, {
        onOpen: () => undefined,
        onMessage: (data) => {
          if (settled || typeof data !== "object" || data === null) return;
          const f = data as Record<string, unknown>;
          if (f.t === "delta" && typeof f.text === "string") h.delta(f.text);
          else if (f.t === "done") {
            finish();
            h.done({ id: String(f.id ?? ""), model: String(f.model ?? "") });
          } else if (f.t === "error") {
            finish();
            h.error({ code: String(f.code ?? "unknown"), message: String(f.message ?? "") });
          }
        },
        onClose: ({ final }) => {
          if (settled) return;
          settled = true;
          h.error({ code: final ? "unauthenticated" : "unavailable", message: "" });
        },
      });
      socket.send({
        t: "ask",
        question: q.question,
        history: q.history,
        context: q.context,
        locale: q.locale,
      });
      return () => {
        if (!settled) finish();
      };
    },

    turn(q, h) {
      let turnId: string | null = null;
      let settled = false;
      /** A question or approval card is waiting for the person (the socket may close meanwhile). */
      let paused = false;
      let socket: OpenSocket | null = null;
      let graceTimer: ReturnType<typeof setTimeout> | null = null;

      const close = () => {
        if (graceTimer) clearTimeout(graceTimer);
        graceTimer = null;
        const s = socket;
        socket = null;
        s?.close();
      };
      const settle = (end: () => void) => {
        if (settled) return;
        settled = true;
        paused = false;
        close();
        end();
      };

      const onMessage = (data: unknown) => {
        const f = parseFrame(data);
        if (!f) return;
        if ("turnId" in f && typeof f.turnId === "string") turnId = f.turnId;
        if (settled) {
          // Stop already ended the turn here; the server's own `cancelled` closes the socket.
          if (f.t === "error" || f.t === "done") close();
          return;
        }
        switch (f.t) {
          case "thread":
            h.thread?.(f);
            return;
          case "step":
            paused = false;
            h.step?.(f);
            return;
          case "ask":
            paused = true;
            h.ask?.(f);
            return;
          case "approval":
            paused = true;
            h.approval?.(f);
            return;
          case "ui":
            paused = true;
            if (h.ui) h.ui(f);
            // A client that can't run UI actions says so (the server never waits forever).
            else if (turnId) send({ t: "uiResult", turnId, uiId: f.uiId, status: "unavailable" });
            return;
          case "delta":
            h.delta(f.text);
            return;
          case "blocks":
            h.blocks?.(Array.isArray(f.blocks) ? f.blocks : []);
            return;
          case "done":
            settle(() =>
              h.done({
                ...f,
                id: str(f.id),
                model: str(f.model),
              }),
            );
            return;
          case "error": {
            const code = str(f.code) || "unknown";
            const message = str(f.message);
            // A refused answer or token leaves the question / card open (the server says so).
            if (paused && code === "invalid_argument") {
              h.error({ code, message, open: true });
              return;
            }
            settle(() => h.error({ code, message, open: false }));
            return;
          }
        }
      };

      const connect = (): OpenSocket => {
        const s = open(path, {
          onOpen: () => undefined,
          onMessage,
          onClose: ({ final }) => {
            if (socket !== s) return;
            socket = null;
            if (settled) return;
            // A paused turn waits in the server's cache: the next answer reconnects.
            if (paused && !final) return;
            settle(() =>
              h.error({
                code: final ? "unauthenticated" : "unavailable",
                message: "",
                open: false,
              }),
            );
          },
        });
        socket = s;
        return s;
      };

      const send = (m: AssistantChatRequest) => {
        if (settled) return;
        (socket ?? connect()).send(m);
      };

      const start: AssistantChatRequest = {
        t: q.regenerate ? "regenerate" : "ask",
        v: 2,
        question: q.question,
        history: q.history,
        context: q.context,
        locale: q.locale,
        ...(q.threadId && !q.web ? { threadId: q.threadId } : {}),
        ...(q.web && !q.regenerate ? { mode: "web" as const } : {}),
        ...(q.attachments?.length && !q.web && !q.regenerate
          ? { attachments: [...q.attachments] }
          : {}),
        ...(q.qualityMode && !q.web ? { qualityMode: q.qualityMode } : {}),
      };
      connect().send(start);

      return {
        get turnId() {
          return turnId;
        },
        answer(a) {
          if (!turnId || !paused) return;
          send({
            t: "answer",
            turnId,
            askId: a.askId,
            ...(a.values ? { values: [...a.values] } : {}),
            ...(a.text !== undefined ? { text: a.text } : {}),
            ...(a.skip ? { skip: true } : {}),
          });
        },
        approve(token) {
          if (turnId && paused) send({ t: "approve", turnId, token });
        },
        deny(token) {
          if (turnId && paused) send({ t: "deny", turnId, token });
        },
        uiResult(uiId, status, uiActions) {
          if (!turnId || !paused) return;
          send({
            t: "uiResult",
            turnId,
            uiId,
            status,
            ...(uiActions ? { uiActions: [...uiActions] } : {}),
          });
        },
        cancel() {
          if (settled) return;
          const id = turnId;
          settled = true;
          paused = false;
          h.error({ code: "cancelled", message: "", open: false });
          if (!id) {
            // Nothing identifies the turn yet: closing the socket stops the step (metered aborted).
            close();
            return;
          }
          // Tell the server (it aborts the step, or drops the paused question and its token),
          // then close once it answers — or after a short grace.
          const s = socket ?? connect();
          s.send({ t: "cancel", turnId: id });
          graceTimer = setTimeout(close, CANCEL_GRACE_MS);
        },
      };
    },
  };
}
