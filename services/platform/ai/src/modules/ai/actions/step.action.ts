import { fromPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { parseAllowedDomains } from "#lib/ai/web-domains";
import {
  admit,
  fallbackFor,
  gate,
  logFailure,
  meterRow,
  rememberModel,
  type Admitted,
  type MeterOptions,
} from "./api.action";
import { isTestEnv } from "../services/config.service";
import { CHANNEL_INVALID, usageChannelOf } from "../functions/channel-metering-rule";
import { callKeyOf } from "../functions/academy-keys.function";
import { ModelRefusedError, stepModelFor, stepProviderOptions } from "../functions/engine.function";
import { flags, withFlagReads } from "../functions/flag-reads.function";
import { getOrm } from "../../../database/orm";
import { supports } from "../../provider/functions/provider-features.function";
import { tierOf } from "../functions/routing.function";
import {
  admitStep,
  assembleStep,
  checkTurnFrame,
  checkWebCall,
  isServerToolUse,
  parseCachedContext,
  outPart,
  parseStepAttachments,
  parseStepCall,
  StepCallError,
  stepModeOf,
  stepUsage,
  turnBudgetOf,
  turnTokenCapFrom,
  WEB_NO_ATTACHMENTS,
  WEB_OFF,
  webTools,
  withAttachments,
  type StepStreamPart,
  type StepUsage,
  type TurnBudget,
} from "../functions/step-call.function";

/*
 * `ai.step` (internal streamInOut, cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.1, ADR 0007
 * amendment): ONE model step of a product's tool loop. The loop itself (the AI SDK's streamText
 * with tools) runs in the product service, as the caller, over a remote model adapter
 * (services/platform/service-kit/ai/remote-model.ts) that sends each step here. This engine still owns everything
 * that must hold on every step: the platform kill switch and the academy's switch, the provider,
 * model and `inference_geo`, the allow-list and redaction of everything sent (tool results
 * included), the question's budget (steps in order, at most 6, tokens under
 * `ai.agent.turnTokenCap`), the limits and the credit (C2 / C3: once per question), one
 * `ai_usage` row and one audit record per step (ids + counts). It never executes a tool: the
 * model's tool calls go back to the product as stream parts.
 *
 * Client → ai: one `step` frame. ai → client: `part` frames (JSON of one allow-listed stream
 * part), then `done` (the step's ai_usage id, model and usage) or `error` (stable code + message).
 * Closing the stream early (the person pressed Stop) aborts the provider call; the step is
 * metered `aborted` and costs no credit.
 *
 * Provider fallback (AI-D9, ACA-1388; fallback.ts, `fallbackFor` in api.ts): a step whose
 * provider fails with a timeout, an overload or a server error before any part of its answer
 * reached the product runs once more on the other provider, through the same checks as the
 * first pick (web mode needs web search, so it never moves to a provider without it). The
 * failed attempt is metered `error` with the question's hold kept; the fallback is metered and
 * audited on its own provider with `fallbackFrom` / `fallbackTrigger`. A fallback's own failure
 * is final, and a step that already sent part of its answer never falls back.
 */

export interface StepRequestFrame {
  /** "step" */
  t: string;
  /** Which product capability asked ("assistant.chat"); metered and audited. */
  capability: string;
  /** A UUID the product picks per question; the steps of one question share it. */
  turnId: string;
  /** 1..6, in order. Step 1 is the question's credit. */
  step: number;
  /** JSON of the call options: prompt, tools, toolChoice, maxOutputTokens (step-call.ts). */
  call: string;
  /** How many records the product's tools read so far (audited as a count). */
  contextRecords?: number;
  /**
   * "main" (default) or "small" (item 8). The engine picks the model: the small one only while
   * the operator's `ai.routing.smallModel` flag is on; otherwise the main one.
   */
  tier?: string;
  /**
   * The Assistant's quality mode for this question (ACA-1515): "fast", "balanced" or "smart",
   * never a model. Read only for the Assistant's own answers while `ai.assistant.qualityModes` is
   * on; absent = the academy's default. A mode the academy locked out refuses the step
   * (`ai_quality_mode_locked`) before anything is spent. Web mode always runs on main.
   */
  qualityMode?: string | null;
  /**
   * Reference text the engine adds as a system block after the product's instructions (item 7:
   * the public help corpus), ≤ 120 000 characters, redacted; marked for the prompt cache while
   * `ai.promptCaching` is on. Never academy records.
   */
  cachedContext?: string | null;
  /**
   * "records" (default) or "web" (item 11, the no-record mode): the engine adds the provider's
   * web search + fetch limited to the operator's `ai.webSearch.allowedDomains`, and refuses the
   * step unless `ai.webSearch` is on for the academy, the provider in effect has web search (the
   * Claude API only; otherwise "not available with this AI provider"), and the
   * call carries only instructions and one question (no function tools, history or tool results).
   */
  mode?: string;
  /**
   * The product's conversation for this question, as a UUID (the assistant thread), when there
   * is one: stored on the step's `ai_usage` row so credits can be shown per conversation (ADR
   * 0038). Anything that is not a UUID is ignored.
   */
  conversationId?: string | null;
  /**
   * The question's attachments (ACA-1513): up to five file ids the caller uploaded for the
   * assistant (`assistant_attachment`). For every step the engine asks the files service, as the
   * caller, for a two-minute signed URL per file (every rule checked again: the caller's own, clean,
   * image or PDF, never a care-service or special-category file) and adds the files to the
   * question. Refused in web mode, and with a provider that can't read images and PDFs (Bedrock):
   * "… is not available with this AI provider", before the credit. The URLs are never stored,
   * logged or audited; the usage row counts the files' tokens like any input.
   */
  attachments?: string[] | null;
  /**
   * The channel this question serves (ACA-2751): "in_app" (default), "whatsapp", "telegram",
   * "email", "apple" or "brief", named by the product on every step of the question; stored on
   * each step's `ai_usage` row. The credit, caps, limits and platform budget check are the in-app
   * ones. Any other word is refused (`ai_channel_invalid`) before anything is spent.
   */
  channel?: string | null;
}

export interface StepFrame {
  /** part | done | error */
  t: string;
  part?: string;
  id?: string;
  model?: string;
  usage?: StepUsage;
  /** done: the credits this step was charged (ADR 0038; from the ledger). */
  credits?: number;
  code?: string;
  message?: string;
}

/** Prompt caching (item 8): the operator's `ai.promptCaching` flag, global. */
async function promptCaching(): Promise<boolean> {
  return (await flags.capabilityFlag({ key: "ai.promptCaching" })).on;
}

/**
 * Web mode (item 11): the domains the provider's web tools may open, or null when web mode is
 * off for this academy (`ai.webSearch`, tenant-overridable) or the operator's list is empty.
 */
async function webDomains(): Promise<string[] | null> {
  if (!(await flags.capabilityFlag({ key: "ai.webSearch" })).on) return null;
  const domains = parseAllowedDomains(
    (await flags.capabilityText({ key: "ai.webSearch.allowedDomains" })).value,
  );
  return domains.length ? domains : null;
}

/** The question's token cap: the operator's `ai.agent.turnTokenCap` (default 60 000). */
async function turnTokenCap(): Promise<number> {
  return turnTokenCapFrom((await flags.capabilityText({ key: "ai.agent.turnTokenCap" })).value);
}

/**
 * The question's budget so far, read from its metered steps (`ai_usage`: every step that reached
 * the provider is one row, ok / error / aborted, written before the step answers). Durable on
 * purpose: a best-effort cache that dropped or failed to read the entry used to refuse the next
 * step ("steps must come in order") mid-question. Tokens count as `turnBudgetOf` does (at most
 * a handful of rows per question).
 */
async function turnBudget(
  a: AuthData & { tenantID: string },
  turnId: string,
): Promise<TurnBudget | undefined> {
  const rows = await withTenant(await getOrm(), a, (em) =>
    em.execute<
      {
        step: number | string;
        provider: string;
        input_tokens: number | string;
        output_tokens: number | string;
        cache_read_tokens: number | string;
      }[]
    >(
      `SELECT step, provider, input_tokens, output_tokens, cache_read_tokens
         FROM ai_usage
        WHERE tenant_id = ? AND turn_id = ? AND user_id = ? AND step IS NOT NULL
        ORDER BY step, created_at`,
      [fromPublicId("tenant", a.tenantID), turnId, fromPublicId("user", a.userID)],
    ),
  );
  return turnBudgetOf(
    rows.map((r) => ({
      step: Number(r.step),
      provider: String(r.provider),
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cacheReadTokens: Number(r.cache_read_tokens),
    })),
  );
}

/** A step with nothing counted yet. */
const NO_STEP_USAGE: StepUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  serverToolUses: 0,
};

/**
 * The parts that open a provider's stream before any of the answer: held until the first part
 * of the answer, so a step that fails before answering sent the product nothing and its
 * fallback (AI-D9) opens a stream of its own.
 */
const OPENING_PARTS: ReadonlySet<string> = new Set(["stream-start", "response-metadata"]);

/** The refusal for attachments the files service would not sign (nothing says which or why). */
export const ATTACHMENT_REFUSED = "An attachment can't be sent to Academorix AI";

/**
 * The signed links for a step's attachments, from the files service as the caller (two minutes
 * each). Any refusal there refuses the step before the credit: `ai_attachment_refused`.
 */
async function attachmentLinks(ids: readonly string[]): Promise<{ mime: string; url: string }[]> {
  try {
    return (await files.assistantAttachmentUrls({ fileIds: [...ids] })).files;
  } catch {
    throw coded.failedPrecondition("ai_attachment_refused", ATTACHMENT_REFUSED);
  }
}

const asApiError = (e: unknown): APIError =>
  e instanceof APIError
    ? e
    : e instanceof StepCallError
      ? coded.invalidArgument("ai_step_call_invalid", e.message)
      : APIError.internal("the step failed");

/**
 * One step from its request frame to its last frame: every check, the provider call, the meter
 * and the answer. `send` answers false once the product went away; `closed()` says the same.
 * Shared by the stream (`step`) and the buffered test entry (`stepOnce`), so both run one path.
 */
async function runStep(
  req: StepRequestFrame,
  send: (f: StepFrame) => Promise<boolean>,
  abort: AbortController,
  closed: () => boolean,
): Promise<void> {
  try {
    const a = await guard(() => gate(req.capability));
    const channel = usageChannelOf(req.channel);
    if (channel === null) throw coded.invalidArgument("ai_channel_invalid", CHANNEL_INVALID);
    const { turnId, step: n } = checkTurnFrame(req.turnId, req.step);
    const call = parseStepCall(req.call);
    const reference = parseCachedContext(req.cachedContext);
    const mode = stepModeOf(req.mode);
    const attachments = parseStepAttachments(req.attachments);
    if (mode === "web" && attachments.length) throw new StepCallError(WEB_NO_ATTACHMENTS);
    let domains: string[] | null = null;
    if (mode === "web") {
      // Checked before the budget, the limits and the credit: refused = nothing spent.
      domains = await webDomains();
      if (!domains) throw coded.failedPrecondition("ai_web_off", WEB_OFF);
      checkWebCall(call, reference.text, {
        capability: req.capability,
        contextRecords: req.contextRecords ?? 0,
      });
    }
    const ok = admitStep(await turnBudget(a, turnId), n, await turnTokenCap());
    if (!ok.ok) throw coded.resourceExhausted("ai_turn_budget_exhausted", ok.message);
    // ACA-1513: the attachments' links for this step only, every file rule checked again as the
    // caller. A refusal is one fixed sentence (never which file, its name or its link).
    const attached = attachments.length ? await attachmentLinks(attachments) : [];
    const x = await guard(() =>
      admit(a, {
        chargesCredit: n === 1,
        userLimit: n === 1,
        turnId,
        // Web mode always runs on the main model (the web tools need it, C13).
        tier: mode === "web" ? "main" : tierOf(req.tier),
        capability: req.capability,
        // A web step runs on main whatever mode the question asked for (C13).
        ...(mode === "web" ? {} : { qualityMode: req.qualityMode }),
        // Web search is the Claude API's (provider-features.ts): with Bedrock in effect the step
        // is refused here, before the credit and before any provider is called, with a clear
        // "not available with this AI provider" — never answered without the web.
        // Attachments need a provider that reads images and PDFs (the Claude API; never Bedrock).
        needs: mode === "web" ? ["webSearch"] : attachments.length ? ["vision"] : [],
      }),
    );
    const redactions = call.redactions + reference.redactions;
    const what = {
      capability: req.capability,
      // A web step reads no records (checkWebCall): metered as 0 whatever was sent.
      contextRecords: mode === "web" ? 0 : Math.max(0, Math.trunc(req.contextRecords ?? 0)),
      channel,
    };
    const engine: { provider: string; model: string } = {
      provider: x.provider,
      model: x.model,
    };
    const turn = { id: turnId, step: n };
    const conversation = req.conversationId ?? null;
    // What the step runs on: the first pick, or its one fallback's (AI-D9).
    let y: Admitted = x;
    let moved: MeterOptions = {};
    const meter = (u: StepUsage, outcome: "ok" | "error" | "aborted", opts: MeterOptions = moved) =>
      meterRow({ ...y, redactions }, what, engine, u, outcome, turn, conversation, opts);
    let usage: StepUsage = NO_STEP_USAGE;
    // Parts of the answer the product has seen: once any has, the step never falls back.
    let answered = 0;
    /** One provider attempt: true when it ran to its end, false when the product stopped it. */
    const attempt = async (): Promise<boolean> => {
      usage = NO_STEP_USAGE;
      // Prompt caching is the Claude API's: on Bedrock no cache marker is sent.
      const caching = supports(y.provider, "promptCaching") && (await promptCaching());
      const assembled = assembleStep(call, reference.text, caching);
      // ACA-1513: the question's attachments, the same signed links for the first pick and its
      // fallback (both admitted with `vision`).
      const sent = { ...assembled, prompt: withAttachments(assembled.prompt, attached) };
      const tools = domains ? webTools(domains) : sent.tools;
      const model = stepModelFor(y.provider, y.model, y.region ?? undefined, callKeyOf(y));
      engine.provider = model.provider === "test" ? "test" : y.provider;
      engine.model = model.modelId;
      const res = await model.doStream({
        prompt: sent.prompt,
        ...(tools.length
          ? { tools, toolChoice: domains ? { type: "auto" } : call.toolChoice }
          : {}),
        maxOutputTokens: call.maxOutputTokens,
        providerOptions: stepProviderOptions(y.provider, y.inferenceGeo, y.model),
        abortSignal: abort.signal,
      });
      const reader = res.stream.getReader();
      let finish: Extract<StepStreamPart, { type: "finish" }> | null = null;
      let serverToolUses = 0;
      const opening: StepStreamPart[] = [];
      /** Sends the held opening parts, then `p`; false once the product went away. */
      const flush = async (p?: StepStreamPart): Promise<boolean> => {
        for (const q of [...opening.splice(0), ...(p ? [p] : [])])
          if (!(await send({ t: "part", part: JSON.stringify(q) }))) return false;
        return true;
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          await flush();
          break;
        }
        if (value.type === "error") throw value.error;
        if (isServerToolUse(value)) serverToolUses++;
        if (value.type === "finish") {
          finish = value;
          usage = { ...stepUsage(value.usage), serverToolUses };
        }
        const p = outPart(value, mode);
        if (!p) continue;
        if (answered === 0 && OPENING_PARTS.has(p.type)) {
          opening.push(p);
          continue;
        }
        answered++;
        if (!(await flush(p))) break;
      }
      if (closed() || abort.signal.aborted) {
        await reader.cancel().catch(() => undefined);
        return false;
      }
      if (finish?.finishReason.unified === "content-filter") throw new ModelRefusedError();
      return true;
    };
    let fellBack = false;
    for (;;) {
      try {
        if (!(await attempt())) {
          await meter(usage, "aborted");
          return;
        }
        break;
      } catch (e) {
        if (abort.signal.aborted) {
          await meter(usage, "aborted");
          return;
        }
        const err = logFailure(e, engine, req.capability, y.keySource === "academy");
        // AI-D9: once, and only while the product has seen none of the answer; a fallback's own
        // failure is final.
        const fb = fellBack || answered > 0 ? null : await fallbackFor(x, e, req.capability);
        if (!fb) {
          await meter(usage, "error");
          await send({ t: "error", code: err.code, message: err.message });
          return;
        }
        // The failed attempt: an error row that keeps the question's credit hold for the fallback.
        await meter(usage, "error", { keepHold: true });
        moved = { fallback: { from: x.provider, fromModel: engine.model, trigger: fb.trigger } };
        y = { ...x, ...fb.pick };
        fellBack = true;
      }
    }
    if (y.keySource !== "academy")
      void rememberModel(engine.provider, engine.model, "callable", 200);
    const row = await meter(usage, "ok");
    await send({ t: "done", id: row.id, model: engine.model, usage, credits: row.credits });
  } catch (e) {
    const err = asApiError(e);
    await send({ t: "error", code: err.code, message: err.message });
  }
}

export const step = api.streamInOut<StepRequestFrame, StepFrame>(
  { expose: false, auth: true, path: "/ai/step", sensitive: true },
  async (s) => {
    const it = s[Symbol.asyncIterator]();
    const abort = new AbortController();
    let closed = false;
    const send = async (f: StepFrame): Promise<boolean> => {
      if (closed) return false;
      try {
        await s.send(f);
        return true;
      } catch {
        closed = true; // the product went away (Stop): end the provider call
        abort.abort();
        return false;
      }
    };
    try {
      const first = await it.next();
      if (first.done || first.value.t !== "step") return;
      const req = first.value;
      // Anything after the step frame, or the product closing its side, means "stop".
      void (async () => {
        try {
          while (!(await it.next()).done) abort.abort();
        } catch {
          // dropped
        }
        abort.abort();
      })();
      // One flag-store read for the whole step (flag-reads.ts).
      await withFlagReads(() => runStep(req, send, abort, () => closed));
    } finally {
      abort.abort();
      await s.close().catch(() => undefined);
    }
  },
);

export interface StepOnceResponse {
  /** Every frame the stream would have sent, in order (`part`…, then `done` or `error`). */
  frames: StepFrame[];
}

/** Tests only: the buffered twin of `step` refuses outside `encore test`. */
export const STEP_ONCE_TESTS_ONLY = "ai.stepOnce is for tests only";

/*
 * `ai.stepOnce` (internal, tests only): the same step as `ai.step` through the same `runStep`,
 * its frames returned together. `encore test` (v1.58) can't open an authenticated streaming
 * endpoint from a test ("401 Unauthorized" on the websocket), so the product's tool loop is
 * tested over this entry (platform/service-kit/ai/remote-model.ts `bufferedStepSocket`). Anywhere else it is
 * refused before anything is read, so production keeps the one streaming path.
 */
export const stepOnce = api<StepRequestFrame, StepOnceResponse>(
  { expose: false, auth: true, method: "POST", path: "/ai/step-once", sensitive: true },
  async (req) => {
    if (!isTestEnv())
      throw coded.failedPrecondition("ai_step_once_tests_only", STEP_ONCE_TESTS_ONLY);
    const frames: StepFrame[] = [];
    const abort = new AbortController();
    try {
      if (req.t !== "step") return { frames };
      await withFlagReads(() =>
        runStep(
          req,
          async (f) => {
            frames.push(f);
            return true;
          },
          abort,
          () => false,
        ),
      );
      return { frames };
    } finally {
      abort.abort();
    }
  },
);
