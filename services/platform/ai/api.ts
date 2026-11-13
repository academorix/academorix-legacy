import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION, aiCreditAllowance, aiTokenCreditAllowance } from "@academorix/domain";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { randomUUID } from "node:crypto";
import { config, tenancy } from "~encore/clients";
import {
  byCapabilityFrom,
  capabilityExceptions,
  choiceOf,
  defaultProviderFrom,
  noticeNamesBedrock,
  resolveProvider,
  PROVIDER_CHOICES,
  selectableChoices,
  selectableProviders,
} from "./provider-policy";
import {
  NOT_WITH_PROVIDER,
  featureNotes,
  missingFeature,
  parseNeeds,
  type RequirableFeature,
} from "./provider-features";
import {
  bedrockModelFrom,
  bedrockModelRefused,
  bedrockRegionFrom,
  bedrockRegionRefused,
} from "./bedrock-policy";
import { inferenceGeoFrom, type InferenceGeo } from "./inference-geo";
import {
  AI_MODEL_UNAVAILABLE,
  AI_REFUSED,
  classifyProviderFailure,
  statusAfter,
  type ModelStatus,
} from "./provider-status";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "../../lib/support-access";
import { getAuthData } from "~encore/auth";

import { can, tenantCaller } from "../../lib/authz";
import type { AuthData } from "../../lib/auth-data";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { hit } from "../../lib/rate-limit";
import { recordAudit } from "./audit-publish";
import { callCounter, idempotencyStore, modelStatusStore } from "./cache";
import {
  AI_PROVIDERS,
  MODEL_ID,
  PROVIDER_SECRET,
  isTestEnv,
  providerConfigured,
  type AiProvider,
} from "./config";
import {
  ModelRefusedError,
  engineFor,
  providerFailure,
  type EngineTool,
  type EngineUsage,
} from "./engine";
import { AiSettingsRow, AiUsageRow } from "./entities";
import { getOrm } from "./orm";
import { redactPii } from "./redact";
import { pickModel, tierOf, type ModelTier } from "./routing";
import { CREDIT_ROWS, countsAsCredit } from "./usage-fold";
import { paidFrom, rowCredits } from "./credits";
import {
  academyMemberCap,
  capabilityOff,
  creditsThisMonth,
  holdCredit,
  lockPeriod,
  maybeAlert,
  releaseHold,
  tokenPricedOn,
} from "./ledger";
import { costMicros, isPriced, modelNotConfigured } from "./prices";

/*
 * The engine's surface:
 *
 *   ai.generate      internal (expose: false) — one model call for a product capability
 *   ai.stream        internal streamInOut — the same, streamed as text deltas
 *   GET  /ai/settings   whether AI is on here, and (staff with settings.tenant.view) the
 *                       provider, which secrets are set, the cap and this month's usage
 *   PUT  /ai/settings   turn AI on/off, pick the provider, set the monthly cap
 *                       (settings.tenant.edit; idempotent; audited)
 *
 * Every call: the caller's tenant (AuthData), the academy's switch on, the provider's secret
 * set, per-user and per-academy rate limits, the monthly cap, PII redaction of everything sent,
 * one ai_usage row (counts only) and one audit record (ids + counts, never text).
 */

export const AI_OFF = "Academorix AI is turned off for this academy";
/** The platform kill switch (`ai.engine` flag) is off: no academy gets AI until it is back. */
export const AI_PLATFORM_OFF = "Academorix AI is not available right now";

/**
 * The platform kill switch (docs/AI.md §2.12): the `ai.engine` capability flag in the config
 * service, which a Platform Operator turns off globally without a deploy. Checked first, before
 * the academy's own switch and before any provider is contacted. Fails closed: if the flag
 * cannot be read, no call is made.
 */
export async function platformAiOn(): Promise<boolean> {
  return (await config.capabilityFlag({ key: "ai.engine" })).on;
}

/**
 * Owner decision 2026-11-11: Academorix AI launches on the Claude API (Anthropic). Amazon Bedrock
 * may be used or chosen only while the operator-only `ai.provider.bedrock` flag is on (off) AND
 * the current AI notice names Bedrock (provider-policy.ts `noticeNamesBedrock`): until the notice
 * and the guardians' consent say Bedrock in the EU, the flag has no effect and saving "bedrock"
 * is refused. Every provider decision (calls, Settings → AI, a save) goes through here.
 */
async function bedrockAllowed(): Promise<boolean> {
  return noticeNamesBedrock(AI_NOTICE_VERSION) && (await bedrockFlagOn());
}

/** The operator's `ai.provider.bedrock` flag alone (only to word a refusal; never to route). */
async function bedrockFlagOn(): Promise<boolean> {
  return (await config.capabilityFlag({ key: "ai.provider.bedrock" })).on;
}

/**
 * Everything the provider decision reads, per call (switchable without a deploy): Bedrock allowed,
 * the platform default (`ai.provider.default`) and the per-capability overrides
 * (`ai.provider.byCapability`). With Bedrock off the other two are not even read.
 */
async function providerFlags(): Promise<{
  bedrockAllowed: boolean;
  platformDefault: AiProvider;
  byCapability: Record<string, AiProvider>;
}> {
  if (!(await bedrockAllowed()))
    return { bedrockAllowed: false, platformDefault: "anthropic", byCapability: {} };
  const [d, c] = await Promise.all([
    config.capabilityText({ key: "ai.provider.default" }),
    config.capabilityText({ key: "ai.provider.byCapability" }),
  ]);
  return {
    bedrockAllowed: true,
    platformDefault: defaultProviderFrom(d.value),
    byCapability: byCapabilityFrom(c.value),
  };
}

/** The Bedrock Region (`ai.bedrock.region`): eu-north-1 only; anything else is refused. */
async function bedrockRegion(): Promise<string> {
  const value = (await config.capabilityText({ key: "ai.bedrock.region" })).value;
  const region = bedrockRegionFrom(value);
  if (!region) throw APIError.failedPrecondition(bedrockRegionRefused(value.trim()));
  return region;
}

/**
 * The model id a provider is called with: the operator's `ai.<provider>.model` flag, read per
 * call (switchable without a deploy), else the code default (config.ts MODEL_ID).
 */
async function modelIdFor(p: AiProvider): Promise<string> {
  const flag =
    p === "bedrock"
      ? await config.capabilityText({ key: "ai.bedrock.model" })
      : await config.capabilityText({ key: "ai.anthropic.model" });
  return flag.value.trim() || MODEL_ID[p];
}

/**
 * The model for a tier (item 8): the main model, unless the product asked for the small tier AND
 * the operator's `ai.routing.smallModel` flag is on AND a small model id is set (routing.ts).
 * With routing off the small-model flags are not even read.
 */
export async function routedModel(p: AiProvider, tier: ModelTier): Promise<string> {
  const mainId = await modelIdFor(p);
  let id = mainId;
  if (tier === "small" && (await config.capabilityFlag({ key: "ai.routing.smallModel" })).on) {
    // Literal keys (one per provider) so the flag catalogue check sees both reads.
    const smallId = (
      p === "bedrock"
        ? await config.capabilityText({ key: "ai.bedrock.smallModel" })
        : await config.capabilityText({ key: "ai.anthropic.smallModel" })
    ).value;
    id = pickModel({ tier, routingOn: true, mainId, smallId }).modelId;
  }
  // Bedrock runs GLM-5 only (bedrock-policy.ts): any other id from a flag is refused, never run.
  if (p === "bedrock" && bedrockModelFrom(id) === null)
    throw APIError.failedPrecondition(bedrockModelRefused(id));
  return id;
}

/** Which provider, model, location and Region a call runs on, and that it can do what it needs. */
export interface ProviderPick {
  provider: AiProvider;
  model: string;
  inferenceGeo: InferenceGeo;
  /** The Bedrock Region (eu-north-1); null for the Claude API (its location is `inferenceGeo`). */
  region: string | null;
}

/**
 * The provider decision for one call (provider-policy.ts `resolveProvider`), then the checks that
 * hold whichever provider it is, before anything is spent or sent: what the product needs
 * (web search, vision) is there, the model and Region are allowed, the secret is set.
 */
export async function pickProvider(
  stored: string | null | undefined,
  capability: string | null,
  tier: ModelTier,
  needs: readonly RequirableFeature[] = [],
): Promise<ProviderPick> {
  const { provider } = resolveProvider({ stored, ...(await providerFlags()), capability });
  const missing = missingFeature(provider, needs);
  if (missing) throw APIError.failedPrecondition(NOT_WITH_PROVIDER[missing]);
  const model = await routedModel(provider, tier);
  const region = provider === "bedrock" ? await bedrockRegion() : null;
  if (!providerConfigured(provider))
    throw APIError.failedPrecondition(
      `AI provider ${provider} is not configured: set the ${PROVIDER_SECRET[provider]} secret`,
    );
  return { provider, model, inferenceGeo: await inferenceGeo(), region };
}

/** Where Claude API inference runs: the operator's `ai.anthropic.inferenceGeo` (default "us"). */
export async function inferenceGeo(): Promise<InferenceGeo> {
  return inferenceGeoFrom(
    (await config.capabilityText({ key: "ai.anthropic.inferenceGeo" })).value,
  );
}

/** Remember a provider + model's last lasting outcome (best effort; never fails a call). */
export async function rememberModel(
  provider: string,
  model: string,
  status: Exclude<ModelStatus, "unknown">,
  httpStatus: number,
) {
  if (provider === "test") return;
  await modelStatusStore
    .set({ provider, model }, { status, httpStatus, checkedAt: new Date().toISOString() })
    .catch(() => undefined);
}

async function modelStatusOf(provider: string, model: string): Promise<ModelStatus> {
  const s = await modelStatusStore.get({ provider, model }).catch(() => undefined);
  return s?.status ?? "unknown";
}

export const BEDROCK_OFF =
  "Amazon Bedrock is not available as a provider: Academorix AI runs on the Claude API";
export const BEDROCK_NOTICE_FIRST =
  "Amazon Bedrock can't be chosen until the Academorix AI notice names it: Academorix AI runs on the Claude API";
export const AI_CAP_REACHED = "This academy has used this month's AI allowance";

const USER_RULE = { bucket: "ai-user", max: 20, windowMs: 60_000 };
const TENANT_RULE = { bucket: "ai-tenant", max: 600, windowMs: 3_600_000 };
const CAPABILITY = /^[a-z][a-z0-9.-]{1,59}$/;
const MAX_SYSTEM = 8_000;
const MAX_PROMPT = 24_000;

/** Send on a stream that may already be closing (the reader is gone; nothing to do). */
async function trySend(send: () => Promise<void>): Promise<void> {
  try {
    await send();
  } catch {
    // client went away
  }
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";
/**
 * Whether this month's call may go ahead (row 20.32): `plan` inside the plan's allowance (or no
 * plan limit), `top_up` past it — spent from purchased credits when any are left — and `stop` at
 * the admin's monthlyCap, which top-ups never lift.
 */
export function creditSource(
  plan: string | null,
  monthlyCap: number | null,
  used: number,
): "plan" | "top_up" | "stop" {
  if (monthlyCap !== null && used >= monthlyCap) return "stop";
  const allowance = plan === null ? null : aiCreditAllowance(plan);
  return allowance === null || used < allowance ? "plan" : "top_up";
}

/** Purchased AI credits left; a tenancy failure counts as none (the plan allowance holds). */
async function topUpRemaining(): Promise<number> {
  try {
    return (await tenancy.aiTopUpBalance()).remaining;
  } catch {
    return 0;
  }
}

/** The caller's plan; a tenancy failure never blocks (as settings' plan gates do). */
async function currentPlan(): Promise<string | null> {
  try {
    return (await tenancy.planLimits()).plan;
  } catch {
    return null;
  }
}

const monthStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

export interface GenerateRequest {
  /** Which product capability asked ("coach.brief"); metered and audited. */
  capability: string;
  system: string;
  prompt: string;
  /** Default 800, at most 2000. */
  maxOutputTokens?: number;
  /** How many records the product put in the context (audited as a count). */
  contextRecords?: number;
  /**
   * "main" (default) or "small" (item 8: short tasks such as a title). The engine picks the
   * model: the small one only while the operator's routing flag is on; otherwise the main one.
   */
  tier?: string;
  /**
   * Tools the product defines for this call (generate only, not stream). With tools the model
   * must answer with a tool call; nothing here executes it — the product validates the input
   * and shows it as a proposal before anything changes.
   */
  tools?: AiToolDefinition[];
  /**
   * Provider features the call can't do without ("webSearch", "vision"). When the provider in
   * effect lacks one, the call is refused ("… is not available with this AI provider") before
   * anything is spent or sent, never answered without it.
   */
  needs?: string[];
}

export interface AiToolDefinition {
  /** `propose_board_changes` — lower snake case, ≤ 64 characters. */
  name: string;
  description: string;
  /** The tool's input as a JSON Schema object, serialised (≤ 16 000 characters). */
  inputSchema: string;
}

export interface AiToolCall {
  name: string;
  /** The model's tool input as JSON — untrusted; the product parses and validates it. */
  input: string;
}

export interface GenerateResult {
  /** The metered call (`aic_…`). */
  id: string;
  text: string;
  /** Always true: every output is labelled AI-generated by the clients. */
  aiGenerated: boolean;
  provider: string;
  model: string;
  /** Values replaced by `[email]` / `[number]` / `[iban]` before the provider saw them. */
  redactions: number;
  /** The model's tool calls when `tools` were sent; [] otherwise. */
  toolCalls: AiToolCall[];
  /** Credits this call was charged (ADR 0038; from the ledger, never the model's text). */
  credits: number;
}

interface Prepared extends Admitted {
  system: string;
  prompt: string;
  maxOutputTokens: number;
  redactions: number;
  tools?: EngineTool[];
}

const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_TOOLS = 8;
const MAX_TOOL_SCHEMA = 16_000;

/** Validates product tool definitions and parses their schemas (exported for the test). */
export function parseTools(
  tools: readonly AiToolDefinition[] | undefined,
): EngineTool[] | undefined {
  if (!tools?.length) return undefined;
  if (tools.length > MAX_TOOLS) throw APIError.invalidArgument(`at most ${MAX_TOOLS} tools`);
  const seen = new Set<string>();
  return tools.map((t) => {
    if (!TOOL_NAME.test(t.name ?? "") || seen.has(t.name))
      throw APIError.invalidArgument("tool names are unique lower snake case");
    seen.add(t.name);
    if (typeof t.description !== "string" || !t.description.trim() || t.description.length > 2_000)
      throw APIError.invalidArgument("a tool needs a description of at most 2000 characters");
    if (typeof t.inputSchema !== "string" || t.inputSchema.length > MAX_TOOL_SCHEMA)
      throw APIError.invalidArgument(`a tool schema is at most ${MAX_TOOL_SCHEMA} characters`);
    let schema: unknown;
    try {
      schema = JSON.parse(t.inputSchema);
    } catch {
      throw APIError.invalidArgument("a tool schema must be JSON");
    }
    if (!schema || typeof schema !== "object" || Array.isArray(schema))
      throw APIError.invalidArgument("a tool schema must be a JSON Schema object");
    return {
      name: t.name,
      description: t.description,
      inputSchema: schema as Record<string, unknown>,
    };
  });
}

/** What every model call needs before it may go ahead (generate, stream and each step). */
export interface Admitted {
  a: AuthData & { tenantID: string };
  provider: AiProvider;
  model: string;
  inferenceGeo: InferenceGeo;
  /** The Bedrock Region the call ran in; null on the Claude API. Stored on the ai_usage row. */
  region: string | null;
  fromTopUp: boolean;
  /**
   * Token-priced credits (ADR 0038, `ai.credits.tokenPriced`) were on when the call was admitted:
   * the ledger paid from the plan then top-ups, sends the alerts, and released the turn's hold.
   * Off (the default): the legacy one-credit-per-question count was the gate.
   */
  tokenPriced?: boolean;
  /** The 1-credit hold this call (or its question) took at the gate; null when none. */
  holdId?: string | null;
  /** The plan's token-priced allowance and the academy's own cap, for paying and alerts. */
  allowance?: number | null;
  academyCap?: number | null;
}

/** First of all: a tenant, the platform kill switch, a known capability name. */
export async function gate(capability: string): Promise<AuthData & { tenantID: string }> {
  const a = tenantCaller();
  if (!(await platformAiOn())) throw APIError.failedPrecondition(AI_PLATFORM_OFF);
  if (!CAPABILITY.test(capability ?? "")) throw APIError.invalidArgument("unknown capability");
  // The operator's per-capability switch (`ai.capabilities.off`): the AI-off answer, nothing spent.
  if (await capabilityOff(capability)) throw APIError.failedPrecondition(AI_PLATFORM_OFF);
  return a;
}

/**
 * The checks every model call passes after `gate` and its own input validation: the academy's
 * switch, the provider and its secret, the month's credit (C2: only for a question's first
 * step), then the rate limits (C3: the per-user limit once per question, the academy's on every
 * step). The same stable errors for generate, stream and each step.
 */
export async function admit(
  a: AuthData & { tenantID: string },
  opts: {
    chargesCredit: boolean;
    userLimit: boolean;
    tier?: ModelTier;
    /** The product tool loop's question (ai.step); the hold is released on its first meter. */
    turnId?: string | null;
    /** The product capability (for `ai.provider.byCapability`). */
    capability?: string | null;
    /** Provider features the call needs (refused before the credit when missing). */
    needs?: readonly RequirableFeature[];
  } = {
    chargesCredit: true,
    userLimit: true,
  },
): Promise<Admitted> {
  if (await tokenPricedOn()) return admitPriced(a, opts);
  const { settings, used } = await withTenant(await getOrm(), a, async (em) => ({
    settings: await em.findOne(AiSettingsRow, {}),
    // One credit per question: one-shot calls and the first step of a tool loop (C2).
    used: await em.count(AiUsageRow, {
      createdAt: { $gte: monthStart() },
      outcome: "ok",
      ...CREDIT_ROWS,
    }),
  }));
  if (!settings?.enabled) throw APIError.failedPrecondition(AI_OFF);
  // An academy stored as "bedrock" runs on the Claude API while Bedrock is not allowed.
  const pick = await pickProvider(
    settings.provider,
    opts.capability ?? null,
    opts.tier ?? "main",
    opts.needs,
  );
  let fromTopUp = false;
  if (opts.chargesCredit) {
    const source = creditSource(await currentPlan(), settings.monthlyCap ?? null, used);
    if (source === "stop" || (source === "top_up" && (await topUpRemaining()) <= 0))
      throw APIError.resourceExhausted(AI_CAP_REACHED);
    fromTopUp = source === "top_up";
  }
  if (opts.userLimit) await hit(callCounter, USER_RULE, `${a.tenantID}:${a.userID}`);
  await hit(callCounter, TENANT_RULE, a.tenantID);
  return { a, ...pick, fromTopUp };
}

/**
 * `admit` with token-priced credits on (ADR 0038 §6–§8): the same switches, provider and limits,
 * plus a priced model (an unpriced one is "not configured"), then — for a question's first step
 * or a one-shot call — the credit gate under the (tenant, month) lock: member cap → academy cap →
 * plan allowance → top-ups, with a 1-credit hold until the step is metered. The limits run after
 * the gate, so a paused member never spends their rate limit.
 */
async function admitPriced(
  a: AuthData & { tenantID: string },
  opts: {
    chargesCredit: boolean;
    userLimit: boolean;
    tier?: ModelTier;
    turnId?: string | null;
    capability?: string | null;
    needs?: readonly RequirableFeature[];
  },
): Promise<Admitted> {
  const settings = await withTenant(await getOrm(), a, (em) => em.findOne(AiSettingsRow, {}));
  if (!settings?.enabled) throw APIError.failedPrecondition(AI_OFF);
  const pick = await pickProvider(
    settings.provider,
    opts.capability ?? null,
    opts.tier ?? "main",
    opts.needs,
  );
  const { model, region } = pick;
  if (!isPriced(model, new Date(), region))
    throw APIError.failedPrecondition(modelNotConfigured(model));
  // A tenancy failure reads as the trial's allowance (never "no limit").
  const allowance = aiTokenCreditAllowance(await currentPlan());
  const academyCap = settings.monthlyCap ?? null;
  let fromTopUp = false;
  let holdId: string | null = null;
  if (opts.chargesCredit) {
    const hold = await holdCredit(a, {
      academyCap,
      allowance,
      topUpsLeft: await topUpRemaining(),
      academyMemberCap: await academyMemberCap(a.tenantID),
      turnId: opts.turnId ?? null,
    });
    fromTopUp = hold.fromTopUp;
    holdId = hold.id;
  }
  try {
    if (opts.userLimit) await hit(callCounter, USER_RULE, `${a.tenantID}:${a.userID}`);
    await hit(callCounter, TENANT_RULE, a.tenantID);
  } catch (e) {
    // A rate-limited call never runs: give its hold back at once (not after 10 minutes).
    if (holdId) {
      const id = holdId;
      await withTenant(await getOrm(), a, (em) => releaseHold(em, { holdId: id, turnId: null }));
    }
    throw e;
  }
  return {
    a,
    ...pick,
    fromTopUp,
    tokenPriced: true,
    holdId,
    allowance,
    academyCap,
  };
}

async function prepare(req: GenerateRequest): Promise<Prepared> {
  const a = await gate(req.capability);
  const tools = parseTools(req.tools);
  if (typeof req.system !== "string" || req.system.length > MAX_SYSTEM)
    throw APIError.invalidArgument(`system must be at most ${MAX_SYSTEM} characters`);
  if (typeof req.prompt !== "string" || !req.prompt.trim() || req.prompt.length > MAX_PROMPT)
    throw APIError.invalidArgument(`prompt must be 1–${MAX_PROMPT} characters`);
  const maxOutputTokens = Math.min(Math.max(64, Math.trunc(req.maxOutputTokens ?? 800)), 2000);
  let needs: RequirableFeature[];
  try {
    needs = parseNeeds(req.needs);
  } catch {
    throw APIError.invalidArgument("needs lists webSearch or vision only");
  }
  // Web search runs only in ai.step's web mode (step.ts); a one-shot call can't ask for it.
  if (needs.includes("webSearch"))
    throw APIError.invalidArgument("web search runs in ai.step's web mode only");
  const x = await admit(a, {
    chargesCredit: true,
    userLimit: true,
    tier: tierOf(req.tier),
    capability: req.capability,
    needs,
  });

  const s = redactPii(req.system);
  const p = redactPii(req.prompt);
  return {
    ...x,
    system: s.text,
    prompt: p.text,
    maxOutputTokens,
    redactions: s.count + p.count,
    ...(tools ? { tools } : {}),
  };
}

/** One ai_usage row + one audit record. Counts only — never the prompt or the output. */
export async function meter(
  x: Admitted & { redactions: number },
  req: Pick<GenerateRequest, "capability" | "contextRecords">,
  e: { provider: string; model: string },
  usage: EngineUsage,
  outcome: "ok" | "error" | "aborted",
  /** A product tool loop's question and step (ai.step); absent for a one-shot call. */
  turn?: { id: string; step: number },
  /** The assistant conversation (a UUID) the question belongs to, when there is one. */
  conversationId?: string | null,
): Promise<string> {
  return (await meterRow(x, req, e, usage, outcome, turn, conversationId)).id;
}

/** What one metered row cost and was charged (ADR 0038). */
export interface MeteredRow {
  id: string;
  costMicros: number;
  credits: number;
}

/**
 * One ai_usage row + one audit record. Counts only — never the prompt or the output. The row's
 * provider cost (prices.ts: the model the engine picked; the test fake is priced as that model)
 * and its credits (credits.ts: its share of the question's rounded charge, `ok` rows only) are
 * written whatever `ai.credits.tokenPriced` says; with it on, the row is also paid from the plan
 * then top-ups under the (tenant, month) lock, the turn's hold is released and alerts may follow.
 */
export async function meterRow(
  x: Admitted & { redactions: number },
  req: Pick<GenerateRequest, "capability" | "contextRecords">,
  e: { provider: string; model: string },
  usage: EngineUsage,
  outcome: "ok" | "error" | "aborted",
  turn?: { id: string; step: number },
  conversationId?: string | null,
): Promise<MeteredRow> {
  const id = newPublicId("aiCall");
  const contextRecords = Math.max(0, Math.trunc(req.contextRecords ?? 0));
  const priced = isPriced(e.model, new Date(), x.region) ? e.model : x.model;
  const cost = costMicros(priced, usage, {
    provider: x.provider,
    geo: x.inferenceGeo,
    region: x.region,
  });
  const conversation =
    conversationId && /^[0-9a-f-]{36}$/i.test(conversationId) ? conversationId : null;
  let charged = { credits: 0, fromTopUp: 0, source: "plan" as "plan" | "top_up" };
  await withTenant(await getOrm(), x.a, async (em) => {
    // The usage retention job (retention.ts) visits every academy that has usage rows.
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", x.a.tenantID)],
    );
    // The question's earlier answered rows: this row is charged its share of the rounded total.
    const before = turn
      ? (
          await em.execute<{ cost: string | number; n: string | number }[]>(
            `SELECT COALESCE(SUM(cost_micros), 0) AS cost, COUNT(*) AS n
               FROM ai_usage WHERE turn_id = ? AND outcome = 'ok'`,
            [turn.id],
          )
        )[0]
      : undefined;
    const credits = rowCredits(
      { okCostMicros: Number(before?.cost ?? 0), answered: Number(before?.n ?? 0) > 0 },
      { costMicros: cost.costMicros, outcome },
    );
    charged = { credits, fromTopUp: 0, source: "plan" };
    if (x.tokenPriced) {
      // Paid from the plan while any is left, then top-ups (decided under the period lock).
      if (credits > 0 && x.allowance != null) {
        await lockPeriod(em, x.a.tenantID);
        const { academy } = await creditsThisMonth(em, null);
        const p = paidFrom(academy, credits, x.allowance);
        charged = { credits, fromTopUp: p.fromTopUp, source: p.source };
      }
      await releaseHold(em, { holdId: x.holdId ?? null, turnId: turn?.id ?? null });
    }
    em.create(AiUsageRow, {
      id,
      tenantId: x.a.tenantID,
      userId: x.a.userID,
      capability: req.capability,
      provider: e.provider,
      model: e.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      redactions: x.redactions,
      contextRecords,
      outcome,
      createdAt: new Date(),
      turnId: turn?.id ?? null,
      step: turn?.step ?? null,
      cacheReadTokens: usage.cacheReadTokens ?? 0,
      cacheWriteTokens: usage.cacheWriteTokens ?? 0,
      serverToolUses: usage.serverToolUses ?? 0,
      costMicros: cost.costMicros,
      credits: charged.credits,
      priceVersion: cost.priceVersion,
      conversationId: conversation,
      source: charged.source,
      region: x.region,
    });
    await em.flush();
  });
  if (x.tokenPriced) {
    // ADR 0038 §8: the part past the plan allowance comes out of top-ups, oldest-expiring first.
    if (charged.fromTopUp > 0) {
      const spent = await tenancy
        .consumeAiTopUp({ count: charged.fromTopUp })
        .catch(() => ({ consumed: false }));
      if (!spent.consumed) warn("ai top-up credits not spent", { capability: req.capability });
    }
    if (charged.credits > 0)
      await maybeAlert(x.a, { academyCap: x.academyCap ?? null, allowance: x.allowance ?? null });
  } else if (outcome === "ok" && x.fromTopUp && countsAsCredit(turn?.step)) {
    // Legacy (flag off): a question costs one credit, spent on its first answered step (C2).
    // A race may have spent the last credit meanwhile; the call already ran, so it is kept.
    const spent = await tenancy.consumeAiTopUp({}).catch(() => ({ consumed: false }));
    if (!spent.consumed) warn("ai top-up credit not spent", { capability: req.capability });
  }
  await recordAudit(x.a, x.a.tenantID, {
    action: "ai.generated",
    scopePath: rootOf(x.a),
    target: { type: "ai_call", id, label: req.capability },
    changes: [
      { field: "capability", after: req.capability, class: "internal" },
      { field: "model", after: e.model, class: "internal" },
      { field: "outcome", after: outcome, class: "internal" },
      { field: "contextRecords", after: contextRecords, class: "internal" },
      { field: "redactions", after: x.redactions, class: "internal" },
      { field: "inputTokens", after: usage.inputTokens, class: "internal" },
      { field: "outputTokens", after: usage.outputTokens, class: "internal" },
      ...(turn
        ? [
            { field: "turnId", after: turn.id, class: "internal" as const },
            { field: "step", after: turn.step, class: "internal" as const },
          ]
        : []),
      { field: "credits", after: charged.credits, class: "internal" },
    ],
  });
  return { id, costMicros: cost.costMicros, credits: charged.credits };
}

const PROVIDER_FAILED = "The AI provider didn't answer; try again in a moment";

/**
 * Logs why the provider failed (status + its message) and returns what the caller sees:
 * PROVIDER_FAILED plus that reason (launch feedback #46: "couldn't answer" alone hid a 404
 * bad-model error). The reason is the provider's own error text, PII-redacted and capped —
 * never the prompt or output.
 */
export const logFailure = (
  e: unknown,
  engine: { provider: string; model: string },
  capability: string,
) => {
  const f = providerFailure(e);
  const kind = classifyProviderFailure(f);
  warn("ai provider call failed", {
    provider: engine.provider,
    model: engine.model,
    capability,
    kind,
    ...f,
  });
  // The model declined (stop_reason "refusal"): one stable code the apps show as "can't help".
  if (e instanceof ModelRefusedError) return APIError.failedPrecondition(AI_REFUSED);
  // A rejected key, no credit, or a model this account can't use: one stable code and message,
  // never the provider's text, so the apps show a localised "AI isn't available right now";
  // Settings → AI says which (from the remembered status).
  const lasting = statusAfter(kind);
  if (lasting) {
    void rememberModel(engine.provider, engine.model, lasting, f.status);
    return APIError.failedPrecondition(AI_MODEL_UNAVAILABLE);
  }
  return APIError.unavailable(
    `${PROVIDER_FAILED} (${f.status ? `${f.status}: ` : ""}${f.message})`,
  );
};

export const generate = api(
  { expose: false, auth: true },
  async (req: GenerateRequest): Promise<GenerateResult> =>
    guard(async () => {
      const x = await prepare(req);
      const engine = engineFor(x.provider, x.model, x.inferenceGeo, x.region ?? undefined);
      let res: Awaited<ReturnType<typeof engine.generate>>;
      try {
        res = await engine.generate(x);
      } catch (e) {
        const err = logFailure(e, engine, req.capability);
        await meter(x, req, engine, { inputTokens: 0, outputTokens: 0 }, "error");
        throw err;
      }
      void rememberModel(engine.provider, engine.model, "callable", 200);
      const row = await meterRow(x, req, engine, res.usage, "ok");
      return {
        id: row.id,
        credits: row.credits,
        text: res.text.trim(),
        aiGenerated: true,
        provider: engine.provider,
        model: engine.model,
        redactions: x.redactions,
        toolCalls: res.toolCalls,
      };
    }),
);

/**
 * Whether Academorix AI may run for the caller's academy right now: the platform kill switch
 * (`ai.engine`) and the academy's own switch. For AI surfaces that make no model call themselves
 * (the MCP billing tools, DPIA C11), so they obey the same two switches. Not metered.
 */
export const availability = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/availability" },
  async (): Promise<{
    on: boolean;
    reason: "platform_off" | "academy_off" | null;
    message: string | null;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await platformAiOn()))
        return { on: false, reason: "platform_off", message: AI_PLATFORM_OFF };
      const settings = await withTenant(await getOrm(), a, (em) => em.findOne(AiSettingsRow, {}));
      return settings?.enabled
        ? { on: true, reason: null, message: null }
        : { on: false, reason: "academy_off", message: AI_OFF };
    }),
);

export interface ProviderFeaturesRequest {
  /** The product capability asking ("assistant.web"), for `ai.provider.byCapability`. */
  capability: string;
}

export interface ProviderFeaturesResult {
  /** The provider a call for this capability would run on now. */
  provider: string;
  webSearch: boolean;
  vision: boolean;
  promptCaching: boolean;
}

/**
 * Which provider a capability runs on for the caller's academy, and what it can do (the
 * capability matrix, provider-features.ts), so a product can hide what would only be refused
 * (the assistant's web choice with Bedrock in effect). Not metered; the engine still checks
 * again on every call.
 */
export const providerFeatures = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/provider-features" },
  async (req: ProviderFeaturesRequest): Promise<ProviderFeaturesResult> =>
    guard(async () => {
      const a = tenantCaller();
      if (!CAPABILITY.test(req.capability ?? ""))
        throw APIError.invalidArgument("unknown capability");
      const settings = await withTenant(await getOrm(), a, (em) => em.findOne(AiSettingsRow, {}));
      const { provider } = resolveProvider({
        stored: settings?.provider,
        ...(await providerFlags()),
        capability: req.capability,
      });
      const f = featureNotes(provider);
      return { provider, webSearch: f.webSearch, vision: f.vision, promptCaching: f.promptCaching };
    }),
);

/** Streamed generation: send one request frame, receive `delta`s then `done` (or `error`). */
export interface StreamRequestFrame extends GenerateRequest {
  t: string;
}

export interface StreamFrame {
  /** delta | done | error */
  t: string;
  text?: string;
  id?: string;
  provider?: string;
  model?: string;
  redactions?: number;
  code?: string;
  message?: string;
}

export const stream = api.streamInOut<StreamRequestFrame, StreamFrame>(
  { expose: false, auth: true, path: "/ai/stream" },
  async (s) => {
    for await (const req of s) {
      if (req.t !== "generate") continue;
      try {
        if (req.tools?.length) throw APIError.invalidArgument("tools are for ai.generate only");
        const x = await guard(() => prepare(req));
        const engine = engineFor(x.provider, x.model, x.inferenceGeo, x.region ?? undefined);
        const out = engine.stream(x);
        try {
          for await (const d of out.deltas) await s.send({ t: "delta", text: d });
          await out.done; // a refusal surfaces here, after any partial text (chat holds it unseen)
        } catch (e) {
          const err = logFailure(e, engine, req.capability);
          await meter(x, req, engine, { inputTokens: 0, outputTokens: 0 }, "error");
          await trySend(() => s.send({ t: "error", code: err.code, message: err.message }));
          break;
        }
        void rememberModel(engine.provider, engine.model, "callable", 200);
        const id = await meter(x, req, engine, await out.usage, "ok");
        await s.send({
          t: "done",
          id,
          provider: engine.provider,
          model: engine.model,
          redactions: x.redactions,
        });
      } catch (e) {
        const err = e instanceof APIError ? e : APIError.internal("generation failed");
        await trySend(() => s.send({ t: "error", code: err.code, message: err.message }));
      }
      break; // one generation per stream
    }
    await s.close();
  },
);

// --- settings -------------------------------------------------------------------------------

export interface AiSettingsWire {
  enabled: boolean;
  /** The caller may change these settings (settings.tenant.edit). */
  canManage: boolean;
  /**
   * The provider calls run on now (provider-policy.ts: Bedrock off → the Claude API). This and
   * the rest are for staff with settings.tenant.view; null / [] / false for everyone else.
   */
  provider: string | null;
  /** What the academy saved: "default" (follow the platform), "anthropic" or "bedrock". */
  providerChoice: string | null;
  /**
   * Capabilities the operator's `ai.provider.byCapability` runs on another provider than
   * `provider` for this academy (provider-policy.ts `capabilityExceptions`), sorted by name.
   */
  capabilityProviders: { capability: string; provider: string }[];
  /** The platform default (`ai.provider.default`, Claude API unless Bedrock is allowed). */
  defaultProvider: string | null;
  /**
   * The academy may choose a provider (owners / admins, only while the operator's
   * `ai.provider.bedrock` is on); otherwise the choice is hidden and a save keeps what is stored.
   */
  canChooseProvider: boolean;
  /** The choices a save may send right now. */
  choices: string[];
  monthlyCap: number | null;
  providers: {
    id: string;
    configured: boolean;
    secretName: string;
    /** The model id calls use (operator flag, else the default). Shown read-only. */
    model: string;
    /** Bedrock: the Region every call runs in (eu-north-1); null for the Claude API. */
    region: string | null;
    /** The capability matrix for this provider (provider-features.ts), shown as notes. */
    features: {
      webSearch: boolean;
      vision: boolean;
      promptCaching: boolean;
      inferenceGeo: boolean;
    };
    /**
     * From the last real call or the operator's check: "not_callable" when the account can't
     * use the model (Settings → AI then says so instead of "Ready"). "unknown" before any call.
     */
    modelStatus: ModelStatus;
  }[];
  usage: {
    since: string;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    /** This month's answered calls per capability (Billing → AI credits), most used first. */
    byCapability: { capability: string; calls: number }[];
  } | null;
}

/** Calls per capability, most used first (ties by name, so the order is stable). */
export function callsByCapability(
  rows: readonly { capability: string }[],
): { capability: string; calls: number }[] {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.capability, (n.get(r.capability) ?? 0) + 1);
  return [...n]
    .map(([capability, calls]) => ({ capability, calls }))
    .sort((x, y) => y.calls - x.calls || x.capability.localeCompare(y.capability));
}

async function settingsWire(a: AuthData & { tenantID: string }): Promise<AiSettingsWire> {
  const root = rootOf(a);
  const canView = can(a, "settings.tenant.view", root);
  const since = monthStart();
  // Read outside the transaction (no service call while it is open).
  const flags = canView
    ? await providerFlags()
    : { bedrockAllowed: false, platformDefault: "anthropic" as AiProvider, byCapability: {} };
  const allowBedrock = flags.bedrockAllowed;
  const region = allowBedrock
    ? bedrockRegionFrom((await config.capabilityText({ key: "ai.bedrock.region" })).value)
    : null;
  const providers = canView
    ? await Promise.all(
        selectableProviders(AI_PROVIDERS, allowBedrock).map(async (id) => {
          const model = await modelIdFor(id);
          return {
            id,
            configured: providerConfigured(id),
            secretName: PROVIDER_SECRET[id],
            model,
            region: id === "bedrock" ? region : null,
            features: featureNotes(id),
            // A refused Bedrock model or Region can't be called: say so instead of "Ready".
            modelStatus:
              id === "bedrock" && (bedrockModelFrom(model) === null || region === null)
                ? ("not_callable" as const)
                : await modelStatusOf(id, model),
          };
        }),
      )
    : [];
  return withTenant(await getOrm(), a, async (em) => {
    const row = await em.findOne(AiSettingsRow, {});
    const canManage = can(a, "settings.tenant.edit", root);
    const base = { enabled: !!row?.enabled, canManage };
    if (!canView)
      return {
        ...base,
        provider: null,
        providerChoice: null,
        capabilityProviders: [],
        defaultProvider: null,
        canChooseProvider: false,
        choices: [],
        monthlyCap: null,
        providers: [],
        usage: null,
      };
    const rows = await em.find(AiUsageRow, { createdAt: { $gte: since }, outcome: "ok" });
    // Calls are credits (one per question); tokens are every step's (C2).
    const credits = rows.filter((r) => countsAsCredit(r.step));
    return {
      ...base,
      // What calls actually use: the Claude API while Bedrock is not allowed.
      provider: resolveProvider({ stored: row?.provider, ...flags }).provider,
      providerChoice: choiceOf(row?.provider),
      capabilityProviders: capabilityExceptions({ stored: row?.provider, ...flags }),
      defaultProvider: flags.platformDefault,
      canChooseProvider: canManage && allowBedrock,
      choices: canManage && allowBedrock ? selectableChoices(true) : [],
      monthlyCap: row?.monthlyCap ?? null,
      providers,
      usage: {
        since: since.toISOString(),
        calls: credits.length,
        inputTokens: rows.reduce((n, r) => n + r.inputTokens, 0),
        outputTokens: rows.reduce((n, r) => n + r.outputTokens, 0),
        byCapability: callsByCapability(credits),
      },
    };
  });
}

export const aiSettings = api(
  { expose: true, auth: true, method: "GET", path: "/ai/settings" },
  async (): Promise<AiSettingsWire> => guard(async () => settingsWire(tenantCaller())),
);

interface UpdateAiSettingsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  enabled: boolean;
  /**
   * "default" (follow the platform), "anthropic" or "bedrock" ("bedrock" only while the operator
   * allows it). Absent: keep what is stored (the choice is hidden while Bedrock is off).
   */
  provider?: string | null;
  /** Calls per calendar month; null = no academy cap. */
  monthlyCap: number | null;
  /** Turning AI on: the version of the notice the admin accepted (AI_NOTICE_VERSION). */
  acceptedNotice?: string | null;
}

export const AI_NOTICE_REQUIRED =
  "Read and accept the Academorix AI notice before turning AI on for this academy";

export const updateAiSettings = api(
  { expose: true, auth: true, method: "PUT", path: "/ai/settings" },
  async (req: UpdateAiSettingsRequest): Promise<AiSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.tenant.edit", rootOf(a)))
        throw APIError.permissionDenied("missing permission settings.tenant.edit");
      const asked = req.provider ?? null;
      if (asked !== null && !PROVIDER_CHOICES.some((p) => p === asked))
        throw APIError.invalidArgument("provider must be default, anthropic or bedrock");
      if (asked === "bedrock" && !(await bedrockFlagOn()))
        throw APIError.failedPrecondition(BEDROCK_OFF);
      if (asked === "bedrock" && !(await bedrockAllowed()))
        throw APIError.failedPrecondition(BEDROCK_NOTICE_FIRST);
      const cap = req.monthlyCap;
      if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > 1_000_000))
        throw APIError.invalidArgument("monthlyCap must be a whole number from 0 to 1000000");
      if (typeof req.enabled !== "boolean") throw APIError.invalidArgument("enabled is required");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "updateAiSettings", key: req.idempotencyKey },
        async () => {
          let accepted: string | null = null;
          const before = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(AiSettingsRow, {});
            // Turning AI on needs the current notice accepted (owner decision, DPIA); the
            // acceptance is recorded below in the audit event (who, when, which version).
            if (req.enabled && !row?.enabled) {
              if (req.acceptedNotice !== AI_NOTICE_VERSION)
                throw APIError.failedPrecondition(AI_NOTICE_REQUIRED);
              accepted = AI_NOTICE_VERSION;
            }
            const prev = row
              ? { enabled: row.enabled, provider: row.provider, monthlyCap: row.monthlyCap ?? null }
              : null;
            // No provider sent: keep the stored choice (a new row follows the platform).
            const provider = asked ?? row?.provider ?? "default";
            const next = {
              enabled: req.enabled,
              provider,
              monthlyCap: cap,
              updatedBy: a.userID,
              updatedAt: new Date(),
            };
            if (row) Object.assign(row, next);
            else em.create(AiSettingsRow, { id: randomUUID(), tenantId: a.tenantID, ...next });
            await em.flush();
            return prev;
          });
          await recordAudit(a, a.tenantID, {
            action: "ai_settings.changed",
            scopePath: rootOf(a),
            target: { type: "ai_settings", id: a.tenantID, label: "Academorix AI" },
            changes: [
              {
                field: "enabled",
                before: before?.enabled ?? false,
                after: req.enabled,
                class: "public",
              },
              {
                field: "provider",
                before: before?.provider ?? null,
                after: asked ?? before?.provider ?? "default",
                class: "public",
              },
              {
                field: "monthlyCap",
                before: before?.monthlyCap ?? null,
                after: cap,
                class: "public",
              },
              ...(accepted
                ? [
                    {
                      field: "noticeAccepted",
                      before: null,
                      after: accepted,
                      class: "public" as const,
                    },
                  ]
                : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return settingsWire(a);
        },
      );
    }),
);

// --- operator: check the configured models ----------------------------------------------------

export interface ModelCheckWire {
  results: {
    provider: string;
    model: string;
    /**
     * callable · key_rejected (401 authentication_error) · no_credit (402 billing_error) ·
     * not_callable (403 / 404: the model isn't available to this key) · not_configured (no
     * secret) · failed (anything else, e.g. rate limit or overload: try again).
     */
    status:
      | "callable"
      | "key_rejected"
      | "no_credit"
      | "not_callable"
      | "not_configured"
      | "failed";
    httpStatus: number;
    /** The provider's error type (e.g. "billing_error"), never its message; null when none. */
    errorType: string | null;
  }[];
}

/**
 * Platform Operators only: make one tiny real call per provider whose secret is set, with the
 * model id calls use now, and record whether it is callable (Settings → AI reads the result).
 * The log carries provider / model / status only — never a key or the provider's text. No
 * academy data is sent (the prompt is a fixed word). Never run in tests: the test environment
 * refuses it.
 */
export const checkModels = api(
  { expose: true, auth: true, method: "POST", path: "/ai/operator/check-models" },
  async (): Promise<ModelCheckWire> =>
    guard(async () => {
      const a = getAuthData() as AuthData | null;
      if (!a?.operator || a.actingFor) throw APIError.permissionDenied("platform operators only");
      if (!operatorFactorSatisfied(a)) throw APIError.permissionDenied(OPERATOR_FACTOR_REQUIRED);
      if (isTestEnv()) throw APIError.failedPrecondition("the model check never runs in tests");
      const results: ModelCheckWire["results"] = [];
      for (const provider of AI_PROVIDERS) {
        const model = await modelIdFor(provider);
        // Bedrock: GLM-5 in eu-north-1 only; a refused flag value is never called.
        const region =
          provider === "bedrock"
            ? bedrockRegionFrom((await config.capabilityText({ key: "ai.bedrock.region" })).value)
            : null;
        if (provider === "bedrock" && (bedrockModelFrom(model) === null || region === null)) {
          results.push({ provider, model, status: "not_callable", httpStatus: 0, errorType: null });
          continue;
        }
        if (!providerConfigured(provider)) {
          results.push({
            provider,
            model,
            status: "not_configured",
            httpStatus: 0,
            errorType: null,
          });
          continue;
        }
        try {
          await engineFor(provider, model, await inferenceGeo(), region ?? undefined).generate({
            system: "Reply with one word.",
            prompt: "ping",
            maxOutputTokens: 16,
          });
          await rememberModel(provider, model, "callable", 200);
          results.push({ provider, model, status: "callable", httpStatus: 200, errorType: null });
        } catch (e) {
          // A refusal of "ping" still proves the key, credit and model work.
          if (e instanceof ModelRefusedError) {
            await rememberModel(provider, model, "callable", 200);
            results.push({ provider, model, status: "callable", httpStatus: 200, errorType: null });
          } else {
            const f = providerFailure(e);
            const lasting = statusAfter(classifyProviderFailure(f));
            if (lasting) await rememberModel(provider, model, lasting, f.status);
            results.push({
              provider,
              model,
              status: lasting ?? "failed",
              httpStatus: f.status,
              errorType: f.type,
            });
          }
        }
        const last = results.at(-1)!;
        // Provider / model / status / error type only: never a key or the provider's message.
        warn("ai model check", {
          provider,
          model,
          status: last.status,
          httpStatus: last.httpStatus,
          errorType: last.errorType,
        });
      }
      return { results };
    }),
);
