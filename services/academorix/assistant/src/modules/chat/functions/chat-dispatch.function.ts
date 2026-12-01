import type { AgentOutFrame } from "./types.function";

/*
 * `/assistant/chat` frame routing (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.3). Pure, so
 * the flag-off behaviour is tested without a socket.
 *
 * - v1 (today's clients: an `ask` without `v`): one question, answered whole after the checks —
 *   unchanged.
 * - v2 (`ask` with `v: 2`, `regenerate`, `answer`, `approve`, `deny`, `uiResult`, `cancel`): the tool-calling
 *   agent, only while `ai.agent` is on for the caller. With it off, a v2 `ask` runs the v1 path
 *   exactly as before and every other v2 frame is ignored (as v1 always ignored unknown frames),
 *   so no new endpoint behaviour and no model step happen.
 *
 * One turn runs at a time per socket; `cancel` aborts the running one (its signal reaches the
 * engine step, which meters it `aborted`) and drops a paused one.
 */

export interface ChatInFrame {
  /** ask | regenerate | answer | approve | deny | uiResult | cancel */
  t: string;
  /** 2 = the agent protocol; absent = v1. */
  v?: number;
  question?: string;
  history?: { role: string; text: string }[];
  context?: {
    route?: string;
    kind?: string | null;
    recordId?: string | null;
    /**
     * The UI actions this screen can run now (ADR 0037; catalogue names). Read only while
     * `ai.uiTools` is on; old clients send none and get no UI tools.
     */
    uiActions?: string[];
    /** "console" | "mobile": which app's routes and guide anchors apply. */
    app?: string;
  };
  locale?: string;
  /**
   * ask (v2): "web" asks the question in the no-record web mode (item 11), honoured only while
   * `ai.webSearch` is on for the academy; otherwise ignored. Absent or "records": as before.
   */
  mode?: string;
  /**
   * ask (v2, `ai.attachments` on, ACA-1513): up to five file ids the person uploaded for the
   * assistant (purpose `assistant_attachment`). Checked before the question starts (attachments.ts)
   * and by the engine on every step; refused on a web question. A regenerate in a saved
   * conversation re-sends the stored question's own ids (checked again).
   */
  attachments?: string[];
  /**
   * ask / regenerate (`ai.assistant.qualityModes` on, ACA-1515): the person's mode for this
   * question, "fast", "balanced" or "smart" (never a model). Absent = the academy's default. The
   * engine refuses a mode the academy locked out (`ai_quality_mode_locked`) before anything is
   * stored or spent; while modes are off it is ignored.
   */
  qualityMode?: string | null;
  /**
   * ask / regenerate (v2, `ai.threads` on): the saved conversation to continue; absent or null
   * starts a new one. A regenerate with it re-runs that conversation's last question.
   */
  threadId?: string | null;
  /** answer / approve / deny / cancel: the turn they belong to. */
  turnId?: string;
  /** answer */
  askId?: string;
  values?: string[];
  text?: string;
  skip?: boolean;
  /** approve / deny: the token on the approval card. */
  token?: string;
  /** uiResult (ADR 0037): the `ui` frame it answers and what happened (a status word only). */
  uiId?: string;
  status?: string;
  /** uiResult: the UI actions the screen registers now (after a navigate). */
  uiActions?: string[];
}

export type ChatOutFrame = AgentOutFrame;

export interface ChatSession {
  /** `ai.agent` for the caller, read per frame (an operator can turn it off mid-session). */
  agentOn(): Promise<boolean>;
  /** The v1 single answer (frames to send). */
  v1(f: ChatInFrame): Promise<ChatOutFrame[]>;
  /** A v2 question (`ask` v2 or `regenerate`). */
  startTurn(f: ChatInFrame, signal: AbortSignal): Promise<void>;
  /** An `answer`, `approve`, `deny` or `uiResult` for a paused turn. */
  resume(f: ChatInFrame, signal: AbortSignal): Promise<void>;
  /** Drop a paused turn (and its pending approval token). */
  cancel(turnId: string | undefined): Promise<void>;
}

/** The answer failed the output checks twice: nothing of it is shown. */
export const CHAT_HELD =
  "Academorix AI couldn't answer that safely. Try asking another way, or look it up in the app";

export const CHAT_BUSY = "Wait for this answer first, or stop it";
export const STOPPED = "Stopped";

const V2_RESUME = new Set(["answer", "approve", "deny", "uiResult"]);

/** Whether a frame starts a v2 turn (with the flag on). */
export const isV2Start = (f: ChatInFrame): boolean =>
  (f.t === "ask" && f.v === 2) || (f.t === "regenerate" && f.v === 2);

export async function dispatchChat(
  frames: AsyncIterable<ChatInFrame>,
  send: (f: ChatOutFrame) => Promise<void>,
  s: ChatSession,
): Promise<void> {
  let running: Promise<void> | null = null;
  let ctl: AbortController | null = null;
  /**
   * A `uiResult` that arrived while its turn was still pausing (an app can answer a UI action
   * faster than the paused turn is stored): it resumes the turn as soon as that job ends.
   */
  let queued: ChatInFrame | null = null;
  const run = (job: (signal: AbortSignal) => Promise<void>) => {
    const c = new AbortController();
    ctl = c;
    running = job(c.signal).finally(() => {
      if (ctl === c) ctl = null;
      running = null;
      const next = queued;
      queued = null;
      if (next) run((signal) => s.resume(next, signal));
    });
  };
  for await (const f of frames) {
    if (f.t === "ask" && f.v !== 2) {
      for (const out of await s.v1(f)) await send(out);
      continue;
    }
    const v2 = isV2Start(f) || V2_RESUME.has(f.t) || f.t === "cancel";
    if (!v2) continue;
    if (!(await s.agentOn())) {
      // Flag off: exactly the v1 behaviour (a v2 ask is answered by v1; the rest is ignored).
      if (f.t === "ask") for (const out of await s.v1(f)) await send(out);
      continue;
    }
    if (f.t === "cancel") {
      queued = null;
      (ctl as AbortController | null)?.abort();
      await s.cancel(f.turnId);
      continue;
    }
    if (running) {
      if (f.t === "uiResult" && !queued) {
        queued = f;
        continue;
      }
      await send({ t: "error", code: "failed_precondition", message: CHAT_BUSY });
      continue;
    }
    if (isV2Start(f)) run((signal) => s.startTurn(f, signal));
    else run((signal) => s.resume(f, signal));
  }
  // The client went away mid-step: stop the step (metered `aborted`); a paused turn stays
  // in its 15-minute cache for a reconnecting client.
  (ctl as AbortController | null)?.abort();
  await (running as Promise<void> | null);
  // A queued resume started by the job's end runs to its own end too.
  await (running as Promise<void> | null);
}
