import { randomUUID } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { ASSISTANT_MAX_PROMPT, isId } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";
import { info as logInfo, warn as logWarn } from "encore.dev/log";
import { ai, config, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { remoteModel, type RemoteStepSocket } from "#lib/ai/remote-model";
import { parseAllowedDomains } from "#lib/ai/web-domains";
import { askOptionsFor } from "../../agent/functions/ask-options.function";
import { CANT_HELP } from "../functions/local-answers.function";
import { Handles, type HandleRecord } from "../functions/handles.function";
import { agentInstructions } from "../functions/instructions.function";
import { permittedTools, profileOf } from "../functions/profile.function";
import { videoSummariesOn } from "../../agent/functions/video.function";
import { videoAskOn } from "../../agent/functions/video-ask.function";
import { PLANNER_PAGE_KINDS } from "../../agent/functions/planner-rule.function";
import { toolsFor } from "../../agent/functions";
import { anchorCatalogue, GUIDE_TOOL, guideTool } from "../../agent/functions/guide.function";
import { uiToolsFor } from "../../agent/functions/ui.function";
import {
  PRODUCT_TOOL_BUDGET,
  reportDropped,
  selectForRequest,
} from "../functions/tool-cap.function";
import {
  CLASSIFY_CAPABILITY,
  CLASSIFY_SYSTEM,
  classifyWithModel,
  helpByKind,
  parseQuestionKind,
} from "../../help/functions/question-kind.function";
import {
  NO_PERSONAS,
  PERSONA_FLAG,
  PERSONA_KEYS,
  personasOn,
  ROLE_SET_FLAG,
  type PersonaKey,
} from "../../agent/functions/names.function";
import {
  advance,
  answer,
  approve,
  MAX_STEPS,
  newTurn,
  sentText,
  TurnInputError,
  uiResult,
  type TurnDeps,
  type TurnOutcome,
  type TurnState,
} from "../functions/turn.function";
import {
  guardClientHistory,
  rememberWebAnswer,
  runWebTurn,
  WEB_CAPABILITY,
  wantsWeb,
  webSourceBlock,
} from "../functions/web-turn.function";
import { blockWords, guideBlock, resolveBlocks } from "../functions/blocks.function";
import { agentTurns, webAnswers } from "../../../infra/cache";
import {
  ASSISTANT_LOCALES,
  chatContext,
  type AssistantLocale,
} from "../../capabilities/functions/capabilities.function";
import {
  CHAT_HELD,
  STOPPED,
  type ChatInFrame,
  type ChatOutFrame,
  type ChatSession,
} from "../functions/chat-dispatch.function";
import { checkDraft, specialTerms } from "../../capabilities/functions/checks.function";
import { consumeConfirmation, dropConfirmation, issueConfirmation } from "./confirmations.service";
import { parseAcademyInstructions } from "../../ai_consent/functions/academy-instructions-rule";
import { draftAcademyName } from "../../assistant/functions/draft-placeholders.function";
import { saveDraft } from "../../drafts/actions/drafts.action";
import { assertNotMinorAthlete } from "../../ai_consent/functions/minors.function";
import {
  assertAiResidency,
  residencyRefusal,
} from "../../ai_consent/functions/policy/residency-api";
import {
  AttachmentRefusedError,
  checkAttachments,
  frameAttachments,
} from "../../assistant/functions/attachments.function";
import {
  aiPermissionsFor,
  aiPermits,
  assertCapabilityPermitted,
} from "../../sidekick/actions/permissions.action";
import {
  instructionPreferences,
  readPreferences,
  replyLocale,
} from "../../sidekick/actions/preferences.action";
import { ACADEMY_INSTRUCTIONS_KEY } from "../../sidekick/functions/settings.function";
import {
  answerMessage,
  answerToAsk,
  askMessage,
  beginThreadTurn,
  sampleMarks,
  ThreadInputError,
  turnAthletes,
  type NewThreadMessage,
  type ThreadStore,
} from "../../threads/functions/thread-turns.function";
import { HELP_FLAG, helpContext, wantsHelp } from "../../help/functions/help.function";
import { threadsFlag, threadStore } from "../../threads/actions/threads.action";
import {
  modelTitle,
  TITLE_CAPABILITY,
  titleRequest,
  wantsModelTitle,
} from "../../threads/functions/title.function";
import {
  chatTurnSources,
  toolsForSources,
  writesAllowedWith,
  type TurnSource,
} from "../../ai_consent/functions/security/turn-sources";
import { confirmChannelFor, type TurnChannel } from "../../ai_consent/functions/channels/adapter";
import type { TurnExtras } from "../../ai_consent/functions/channels/brain";

/*
 * The chat agent over `/assistant/chat` protocol v2 (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md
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
 *   use the existing feedback endpoint; blocks are resolved from the tools' raw results;
 * - with `ai.threads` on, the question, the checked answer (with its blocks), the question
 *   picker's asks and answers go to the caller's saved conversation (thread-turns.ts, threads.ts)
 *   and the model's history comes from that conversation; with it off nothing is stored and the
 *   frames are exactly as before.
 *
 * ACA-2717: this is the one brain every turn channel runs (channels/adapter.ts). The in-app socket
 * (`channel` absent = "in_app") and a chat channel (WhatsApp, Telegram, email, Apple through
 * channels/brain.ts `runChannelMessage`, the person and academy from the live link) get the same
 * tools, rules, consent, minors rule, residency, redaction, approvals and audit. The channel only
 * binds the approval cards (`confirmChannelFor`: a channel's card waits for its button's press),
 * asks residency for the channel, and is recorded on the answer (`ai_drafts.channel`) and the
 * conversation (`assistant_threads.channel`). A paused question resumes only on its own channel.
 */

type Caller = AuthData & { tenantID: string; userID: string };

const MAX_TURNS = 12;
export const CAPABILITY = "assistant.chat";

export { CANT_HELP } from "../functions/local-answers.function";

interface TurnMeta {
  kind: string | null;
  recordId: string | null;
  /** The saved conversation (only while `ai.threads` was on when the question started). */
  threadId?: string | null;
  /** The question that created that conversation (for a model-written title, item 8). */
  newThreadQuestion?: string | null;
  /** The stored question's message id: the turn's messages are tagged with its athletes (C9). */
  questionId?: string | null;
  /**
   * The public help goes with every step of this question (item 7, `ai.helpDocs`): the sections
   * relevant to `helpQuery` (ACA-2879, help-retrieval.ts), never the whole corpus.
   */
  help?: boolean;
  /**
   * The question the help is retrieved for (as the person typed it, already in the messages of
   * this turn). A turn saved before ACA-2879 has none and gets the head of the help instead.
   */
  helpQuery?: string;
  /** The page the question was asked on (a route path), only to choose its tools (ACA-2131). */
  route?: string | null;
  /**
   * An earlier answer of the saved conversation used sample facts (the thread's mark, read when
   * the question started): this answer keeps the "Sample result" block too.
   */
  threadSample?: boolean;
  /** The question's attachments (file ids, ACA-1513): every step names them to the engine. */
  attachments?: string[];
  /** The channel the question came in on (ACA-2717); absent = in the app. */
  channel?: TurnChannel;
  /** Content someone else wrote that a channel adapter marked (threat PI: no write tools). */
  untrusted?: TurnSource[];
  /**
   * The question's quality mode (ACA-1515), decided by the engine when the question started:
   * every step (a resumed one too) names it, and the engine checks the academy's lock again.
   */
  qualityMode?: string;
}

interface Saved {
  state: TurnState;
  meta: TurnMeta;
}

type StepOpener = (a: Caller) => Promise<RemoteStepSocket>;

/** Every model step: one `ai.step` stream, opened as the caller. */
const streamStep: StepOpener = (a) =>
  ai.step({ authData: a }) as unknown as Promise<RemoteStepSocket>;
let stepOpener: StepOpener = streamStep;
const openStep: StepOpener = (a) => stepOpener(a);

/**
 * Tests only: open each step another way (`encore test` can't open the authenticated `ai.step`
 * stream; the tests use `ai.stepOnce` through `bufferedStepSocket`, the same engine path).
 * `null` restores the stream.
 */
export function setStepOpenerForTests(f: StepOpener | null): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setStepOpenerForTests is for tests only");
  stepOpener = f ?? streamStep;
}

const key = (a: Caller, turn: string) => ({ tenant: a.tenantID, user: a.userID, turn });

/**
 * ADR 0038 §11: the question's credits and the person's remaining figure for the `done` frame,
 * from the ledger (`ai.turnCredits`, as the caller). Empty while `ai.credits.tokenPriced` is off
 * (the frame is exactly as before) or when the ledger can't be read (the answer still goes out).
 */
export async function creditFields(
  a: Caller,
  turnId: string,
): Promise<{
  credits?: number;
  remaining?: number | null;
  allowance?: number | null;
  nearCap?: boolean;
}> {
  try {
    const c = await ai.turnCredits({ turnId }, { authData: a });
    if (!c.tokenPriced || c.credits === null) return {};
    return {
      credits: c.credits,
      remaining: c.remaining,
      allowance: c.allowance,
      ...(c.nearCap ? { nearCap: true } : {}),
    };
  } catch {
    return {};
  }
}

/** A saved conversation's id as the engine's conversation UUID (null when none or unreadable). */
const conversationOf = (threadId: string | null | undefined): string | null => {
  if (!threadId) return null;
  try {
    return fromPublicId("aiThread", threadId);
  } catch {
    return null;
  }
};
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

/** ACA-2717: a question paused on one channel is answered, approved or cancelled only there. */
async function loadOn(a: Caller, turnId: unknown, channel: TurnChannel): Promise<Saved | null> {
  const saved = await load(a, turnId);
  return saved && (saved.meta.channel ?? "in_app") === channel ? saved : null;
}

const save = (a: Caller, s: Saved) =>
  agentTurns.set(key(a, s.state.turnId), { state: JSON.stringify(s) });

const forget = (a: Caller, turnId: string) =>
  agentTurns.delete(key(a, turnId)).catch(() => undefined);

/**
 * The pending approval of the person's own paused question (ACA-2724, approvals/store.ts): the
 * confirmation token and the model's tool call, read server-side so a chat app's approval control
 * can be checked against the preview it was drawn for. Never sent anywhere; null when the question
 * is gone, expired, or waits on something else.
 */
export async function pendingApprovalOf(
  a: Caller,
  turnId: string,
): Promise<{ token: string; toolCallId: string } | null> {
  const saved = await load(a, turnId);
  const p = saved?.state.pending;
  return p?.kind === "approval" ? { token: p.token, toolCallId: p.toolCallId } : null;
}

const flagOn = async (a: Caller, k: string) =>
  (await config.capabilityFlag({ key: k }, { authData: a })).on;

/** `ai.agent` for the caller. */
export const agentFlag = (a: Caller) => flagOn(a, "ai.agent");

/**
 * Web questions (item 11) for the caller: `ai.webSearch` on for the academy AND the operator
 * listed domains (the engine checks both again on every web step).
 */
export async function webSearchOn(a: Caller): Promise<boolean> {
  if (!(await flagOn(a, "ai.webSearch"))) return false;
  const text = (
    await config.capabilityText({ key: "ai.webSearch.allowedDomains" }, { authData: a })
  ).value;
  // AI permissions (plan §14; flag off = allowed): the academy's ceiling and the person's choice.
  return parseAllowedDomains(text).length > 0 && (await aiPermits(a, "web.search"));
}

/**
 * Whether the provider in effect for web questions has web search (the Claude API does; Amazon
 * Bedrock does not — services/platform/ai/src/modules/provider/functions/provider-features.function.ts). Only hides the web choice: a web
 * question that still arrives is refused by the engine with "not available with this AI
 * provider", never answered without the web. Fails closed.
 */
export async function webProviderOn(a: Caller): Promise<boolean> {
  try {
    return (await ai.providerFeatures({ capability: WEB_CAPABILITY }, { authData: a })).webSearch;
  } catch {
    return false;
  }
}

/** Client UI tools (ADR 0037): AI drives the interface through the catalogue. */
export const UI_TOOLS_FLAG = "ai.uiTools";
/** AI guides from guide anchors (plan §15). */
export const GUIDES_FLAG = "ai.guides";

/** `ai.uiTools` for the caller's academy (off everywhere by default). */
export const uiToolsOn = (a: Caller) => flagOn(a, UI_TOOLS_FLAG).catch(() => false);

/**
 * AI guides for the caller: `ai.guides` on for the academy and their AI permissions allow guides
 * (`app.guides`; flag off = allowed). Off: no compose_guide tool, no guide block, and the saved
 * guide endpoints answer not_found (guides.ts).
 */
export async function guidesOn(a: Caller): Promise<boolean> {
  return (await flagOn(a, GUIDES_FLAG).catch(() => false)) && (await aiPermits(a, "app.guides"));
}

/** The app a question comes from (guide anchors and routes): "console", "mobile" or unknown. */
const appOf = (v: unknown): "console" | "mobile" | null =>
  v === "console" || v === "mobile" ? v : null;

/** Coach Studio proposals from the assistant (item 13). */
export const STUDIO_FLAG = "ai.studio.agent";

/**
 * Coach Studio proposals (item 13) for the caller: `ai.studio.agent` on and a staff member (Studio
 * is staff-only). Off: no `my_boards` tool, no instruction line, every studio action dropped.
 */
export async function studioOn(a: Caller): Promise<boolean> {
  return (
    profileOf(a).staff && (await flagOn(a, STUDIO_FLAG)) && (await aiPermits(a, "studio.drafts"))
  );
}

/**
 * Message drafts in the answer (ACA-2434): staff in the console (the app with the composer the
 * draft opens), with `messages.drafts` allowed. Off: no instruction line, every draft dropped.
 */
export async function draftsOn(a: Caller, app: string | null): Promise<boolean> {
  return app === "console" && profileOf(a).staff && (await aiPermits(a, "messages.drafts"));
}

/**
 * The academy's name for a message draft's sign-off (owner screenshot, 27 Nov: "[Your Academy
 * Team]"): the caller's active tenant as tenancy resolves it from AuthData, never from the request.
 * Null when it can't be read; the draft then simply has no named sign-off.
 */
export async function draftAcademyNameFor(a: Caller): Promise<string | null> {
  try {
    return draftAcademyName((await tenancy.context({ authData: a })).tenant.name);
  } catch (e) {
    logWarn("assistant: academy name unavailable for message drafts", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return null;
  }
}

/**
 * `ai.tools.roleSet` for the caller (ACA-2722): the hand-written role tool set. Off in every
 * environment; read on every question, so turning it off removes the tools at once. A failed
 * read is off.
 */
export const roleSetOn = (a: Caller): Promise<boolean> =>
  flagOn(a, ROLE_SET_FLAG).catch(() => false);

/**
 * The academy-wide assistant instructions (ACA-2711, `ai.academy.instructions`), read per turn as
 * the academy (the tenant is the caller's session tenant, never the request) so an admin's change
 * applies at once. Null when none are set, the stored value fails the validator (fail closed) or
 * the settings service can't be read: the system text is then exactly as before.
 */
export async function academyInstructionsFor(a: Caller): Promise<string | null> {
  try {
    const { entries } = await settings.tenantValuesInternal({
      tenantId: a.tenantID,
      prefix: "ai.",
    });
    return parseAcademyInstructions(entries.find((e) => e.key === ACADEMY_INSTRUCTIONS_KEY)?.value);
  } catch (e) {
    logWarn("assistant: academy instructions unavailable", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return null;
  }
}

/**
 * Writes on the person's behalf (book / cancel behind the approval card): a family member,
 * `ai.agent.writeTools` on, and their AI permissions allow it (Read only removes it; flag off =
 * allowed). The approval itself always stays server-side.
 */
export async function agentWrites(
  a: Caller,
  profile: ReturnType<typeof profileOf>,
  personas: Readonly<Record<PersonaKey, boolean>> = NO_PERSONAS,
): Promise<boolean> {
  if (!(await flagOn(a, "ai.agent.writeTools"))) return false;
  if (profile.family && (await aiPermits(a, "billing.book"))) return true;
  // Phase 4 writes (each still filtered by the person's AI permissions, plan §14).
  return (
    (profile.coach && personas.coach) ||
    (profile.athlete && personas.athlete) ||
    (profile.finance && personas.finance) ||
    // The role tool set's front desk writes (book_trial, register_lead; ACA-2722).
    (profile.frontdesk && personas.frontdesk && (await roleSetOn(a)))
  );
}

/**
 * Item 7 + 8: whether the public help goes with this question. With `ai.helpDocs` and the
 * operator's `ai.routing.smallModel` both on, the small tier classifies the question alone (one
 * word, question-kind.ts) as a side task of the same question (`turnId`: metered as its step 0,
 * so it costs no credit or rate limit of its own); otherwise, or on any failure, the local
 * `looksLikeHowTo` guess.
 */
async function helpFor(
  a: Caller,
  question: string,
  turnId: string,
  channel: TurnChannel,
): Promise<boolean> {
  const helpOn = await flagOn(a, HELP_FLAG);
  if (!helpOn) return false;
  if (!classifyWithModel({ helpOn, routingOn: await flagOn(a, "ai.routing.smallModel") }))
    return wantsHelp(true, question);
  try {
    const r = await ai.generate(
      {
        capability: CLASSIFY_CAPABILITY,
        system: CLASSIFY_SYSTEM,
        prompt: question,
        maxOutputTokens: 64,
        tier: "small",
        // A side task of this question (ADR 0038): folded into its credit, not one of its own.
        turnId,
        // ACA-2751: metered on the channel the question came in on.
        channel,
      },
      { authData: a },
    );
    return helpByKind(question, parseQuestionKind(r.text));
  } catch {
    return wantsHelp(true, question);
  }
}

/**
 * The phase 4 persona flags for the caller (plan ai-full-scope §2): each `ai.personas.*` is off
 * everywhere by default; a flag is read only for a persona the caller's grants give them. Off:
 * exactly today's tool list and instructions.
 */
export async function personaFlags(
  a: Caller,
  profile: ReturnType<typeof profileOf>,
): Promise<Record<PersonaKey, boolean>> {
  const out = { ...NO_PERSONAS };
  await Promise.all(
    PERSONA_KEYS.map(async (k) => {
      if (profile[k]) out[k] = await flagOn(a, PERSONA_FLAG[k]).catch(() => false);
    }),
  );
  return out;
}

const webKey = (a: Caller) => ({ tenant: a.tenantID, user: a.userID });

/** Special-category words in a text (C6). */
const special = (text: string): boolean => specialTerms(text).length > 0;

/** The person's recent web answers (fingerprints only); empty when the cache can't answer. */
const webHashes = async (a: Caller): Promise<string[]> =>
  (await webAnswers.get(webKey(a)).catch(() => undefined))?.hashes ?? [];

/** The validated question and the conversation so far (text only, at most 12 turns). */
export function questionOf(f: ChatInFrame): {
  question: string;
  history: { role: "user" | "assistant"; text: string }[];
} {
  const question = (f.question ?? "").trim();
  if (!question || question.length > ASSISTANT_MAX_PROMPT)
    throw coded.invalidArgument(
      "assistant_ask_question_under",
      `Ask a question under ${ASSISTANT_MAX_PROMPT} characters`,
    );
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
  matchOnScreen: string | null = null,
  planOnScreen: string | null = null,
): string {
  return [
    ...(ctx
      ? [
          `Facts about the record on screen${onScreen ? ` (handle ${onScreen})` : ""} (JSON): ${JSON.stringify(ctx.facts)}`,
        ]
      : []),
    // "Ask about this match" (`ai.video.ask`): only the handle, never the fixture id.
    ...(matchOnScreen ? [`The match on screen is handle ${matchOnScreen}.`] : []),
    // Planner advice (ACA-1310): only the handle, never the plan id, name or a figure.
    ...(planOnScreen ? [`The plan on screen is handle ${planOnScreen}.`] : []),
    `Question: ${question}`,
  ].join("\n\n");
}

/**
 * The fixture on screen as a handle for `video_match_events`, only while that tool is offered
 * (`ai.video.ask` on for a US-region academy). No facts are read here: the tool reads as the caller.
 */
async function matchOnScreenRecord(
  a: AuthData,
  kind: string | null,
  recordId: string | null,
): Promise<HandleRecord | null> {
  if (kind !== "fixture" || !recordId || !isId("fixture", recordId)) return null;
  return (await videoAskOn(a)) ? { kind: "fixture", id: recordId, label: "this match" } : null;
}

/**
 * The venue plan on screen as a handle for `planner_advise_options` (ACA-1310). No figure is read here: the tool asks the
 * planner, as the caller, whether they may read plans before anything is loaded.
 */
function planOnScreenRecord(kind: string | null, recordId: string | null): HandleRecord | null {
  if (!kind || !PLANNER_PAGE_KINDS.includes(kind) || !recordId || !isId("venuePlan", recordId))
    return null;
  return { kind: "plan", id: recordId, label: "this plan" };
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
  if (
    e instanceof TurnInputError ||
    e instanceof ThreadInputError ||
    e instanceof AttachmentRefusedError
  )
    return { t: "error", code: e.code, message: e.message };
  const err = e instanceof APIError ? e : APIError.internal("the assistant failed");
  return { t: "error", code: err.code, message: err.message };
};

/**
 * Append one message to the saved conversation, best effort: a failed save never costs the
 * person their answer (logged without content).
 */
async function record(
  store: ThreadStore | null,
  threadId: string | null | undefined,
  m: NewThreadMessage,
): Promise<string | null> {
  if (!store || !threadId) return null;
  try {
    return await store.append(threadId, m);
  } catch (e) {
    logWarn("assistant conversation message not saved", {
      error: e instanceof APIError ? e.code : "unknown",
    });
    return null;
  }
}

/**
 * A model-written title for a new conversation (item 8): one more step of the same question on
 * the small tier (no extra credit, inside the question's budget), only while the operator's
 * `ai.routing.smallModel` is on. Best effort: any failure keeps the first-question title.
 */
async function titleStep(
  a: Caller,
  s: TurnState,
  question: string,
  answerText: string,
  channel: TurnChannel,
): Promise<string | null> {
  try {
    if (
      !wantsModelTitle({
        routingOn: await flagOn(a, "ai.routing.smallModel"),
        newThread: true,
        stepsUsed: s.steps,
        maxSteps: MAX_STEPS,
      })
    )
      return null;
    const r = titleRequest(question, answerText, s.locale);
    const model = remoteModel({
      open: () => openStep(a),
      capability: TITLE_CAPABILITY,
      // Folded into the question it serves (ADR 0038): one more step of the same turn.
      turnId: s.turnId,
      stepsUsed: s.steps,
      tier: "small",
      // ACA-2751: metered on the channel the question came in on.
      channel,
    });
    const res = await model.doStream({
      prompt: [
        { role: "system", content: r.system },
        { role: "user", content: [{ type: "text", text: r.user }] },
      ],
      maxOutputTokens: 64,
    });
    const reader = res.stream.getReader();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.type === "text-delta") text += value.delta;
      if (value.type === "error") return null;
    }
    return modelTitle(text, (t) => specialTerms(t).length > 0);
  } catch {
    return null;
  }
}

export interface AgentSessionOptions {
  /** The channel the caller is on (ACA-2717); absent = "in_app", the console / mobile socket. */
  channel?: TurnChannel;
}

/** The agent session for this caller: the in-app socket's v2 half, or a chat channel's turns. */
export function agentSession(
  a: Caller,
  send: (f: ChatOutFrame) => Promise<void>,
  opts: AgentSessionOptions = {},
): {
  startTurn(f: ChatInFrame, signal: AbortSignal, extras?: TurnExtras): Promise<void>;
  resume: ChatSession["resume"];
  cancel: ChatSession["cancel"];
} {
  const profile = profileOf(a);
  const channel: TurnChannel = opts.channel ?? "in_app";
  /** A chat channel (null in the app): residency is asked for it, its conversations carry it. */
  const chatChannel = channel === "in_app" ? null : channel;
  /** ACA-2747: the academy's data region for this surface, before anything is sent. */
  const assertResidency = () =>
    chatChannel
      ? assertAiResidency(a, "channel", { channel: chatChannel })
      : assertAiResidency(a, "chat");
  /** The same rule as a tool result's sentence (every tool call, every approved write). */
  const residencyNow = () =>
    chatChannel
      ? residencyRefusal(a, "channel", { channel: chatChannel })
      : residencyRefusal(a, "chat");
  /** The caller's thread store while `ai.threads` is on, else null (nothing stored). */
  const threads = async (): Promise<ThreadStore | null> =>
    (await threadsFlag(a)) ? threadStore(a, chatChannel ? { channel: chatChannel } : {}) : null;
  /** The store for a question that started in a thread (and only while the flag stays on). */
  const threadsFor = async (meta: TurnMeta) => (meta.threadId ? threads() : null);

  async function deps(s: TurnState, meta: TurnMeta, signal: AbortSignal) {
    const personas = await personaFlags(a, profile);
    // Threat PI: a question carrying attachments (content someone else may have written) is
    // offered no write tool (security/turn-sources.ts).
    const writes =
      writesAllowedWith(chatTurnSources(meta)) && (await agentWrites(a, profile, personas));
    const studio = await studioOn(a);
    // AI permissions (plan §14): null while `ai.permissions` is off (the tool list is unchanged).
    const allowed = (await aiPermissionsFor(a))?.allowed ?? null;
    // The caller's own IAM grants decide which guide anchors and spotlight targets they get.
    const holds = (permission: string) => can(a, permission as Parameters<typeof can>[1], null);
    const app = s.app ?? null;
    // ADR 0037: catalogue ∩ the screen's list ∩ App control permissions, only with `ai.uiTools` on.
    const ui = uiToolsFor({
      on: await uiToolsOn(a),
      web: false,
      screen: s.screen ?? [],
      allowed,
      anchors: anchorCatalogue(app, holds),
    });
    const guide = (await guidesOn(a))
      ? permittedTools([guideTool({ can: holds, app, specialTerms })], allowed)
      : [];
    const video = await videoSummariesOn(a);
    const videoAsk = await videoAskOn(a);
    const roleSet = await roleSetOn(a);
    let last = { id: "", model: "" };
    // ACA-2879: only the help relevant to the question, the same text on every step of it.
    const helpText = meta.help ? helpContext(s.locale, meta.helpQuery ?? "") : null;
    const model = remoteModel({
      open: () => openStep(a),
      capability: CAPABILITY,
      turnId: s.turnId,
      stepsUsed: s.steps,
      // ACA-2751: every step is metered on this session's channel, in credits as in the app.
      channel,
      contextRecords: () => s.records,
      conversationId: conversationOf(meta.threadId),
      ...(helpText ? { cachedContext: helpText } : {}),
      ...(meta.attachments?.length ? { attachments: meta.attachments } : {}),
      ...(meta.qualityMode ? { qualityMode: meta.qualityMode } : {}),
      onStepDone: (d) => {
        last = { id: d.id, model: d.model };
      },
    });
    // ACA-2131: the engine refuses a request with too many tools. What the caller may use is
    // decided above; this only removes, page tools first, then the core set (agent/tool-cap.ts).
    const offeredTools = toolsForSources(
      [
        ...toolsFor(a, profile, writes, {
          studio,
          video,
          videoAsk,
          allowed,
          personas,
          roleSet,
          // ACA-1310: planner advice only on a planner page.
          page: { kind: meta.kind, route: meta.route ?? null },
        }),
        ...ui,
        ...guide,
      ],
      chatTurnSources(meta),
    );
    const picked = selectForRequest(
      offeredTools,
      { kind: meta.kind, route: meta.route ?? null },
      PRODUCT_TOOL_BUDGET,
    );
    // Names only: never the question, a record id, the route or the person.
    reportDropped(picked, logInfo);
    const d: TurnDeps = {
      model,
      tools: picked.kept,
      send,
      signal,
      issueConfirmation: (b) => issueConfirmation(a, b),
      consumeConfirmation: (token, b) => consumeConfirmation(a, token, b),
      dropConfirmation: (token) => dropConfirmation(a, token),
      askOptions: askOptionsFor(a, profile),
      specialTerms,
      check: (out, sent, attempt) => checkDraft(out, sent, s.locale, attempt).pass,
      can: holds,
      // ACA-2747: every tool call asks the one residency rule (residency.ts).
      residency: residencyNow,
      // ACA-2717: the card is bound to this channel (a chat channel's waits for its button).
      confirmChannel: confirmChannelFor(channel),
    };
    return { d, meta, last: () => last };
  }

  /**
   * C9: every message this turn kept carries the athletes whose records it read, so a later
   * withdrawal of a child's AI consent deletes them (threads.ts `forgetWithdrawn`). Best effort,
   * logged without content.
   */
  async function tagTurn(store: ThreadStore | null, meta: TurnMeta, s: TurnState) {
    const ids = turnAthletes(s.handles);
    if (!store || !meta.threadId || !meta.questionId || !ids.length) return;
    await store.tagTurn(meta.threadId, meta.questionId, ids).catch((e: unknown) =>
      logWarn("assistant conversation athletes not tagged", {
        error: e instanceof APIError ? e.code : "unknown",
      }),
    );
  }

  /**
   * G-15: once a question used sample facts, its saved conversation is marked (whatever the
   * question's outcome, a pause included: marking again is a no-op), so every later answer in it
   * keeps the "Sample result" block. Best effort, logged without content.
   */
  async function markSample(store: ThreadStore | null, meta: TurnMeta, s: TurnState) {
    if (!store || !meta.threadId) return;
    if (!sampleMarks(s.sample === true, meta.threadSample === true).markThread) return;
    await store.markSample(meta.threadId).catch((e: unknown) =>
      logWarn("assistant conversation sample mark not saved", {
        error: e instanceof APIError ? e.code : "unknown",
      }),
    );
  }

  async function finish(
    o: TurnOutcome,
    meta: TurnMeta,
    last: () => { id: string; model: string },
    store: ThreadStore | null,
  ): Promise<void> {
    try {
      await settle(o, meta, last, store);
    } finally {
      await tagTurn(store, meta, o.state);
      await markSample(store, meta, o.state);
    }
  }

  async function settle(
    o: TurnOutcome,
    meta: TurnMeta,
    last: () => { id: string; model: string },
    store: ThreadStore | null,
  ): Promise<void> {
    const s = o.state;
    if (o.kind === "paused") {
      await save(a, { state: s, meta });
      // The question picker's question is kept with the conversation (never an approval card).
      if (s.pending?.kind === "ask")
        await record(store, meta.threadId, askMessage(s.pending.question));
      return;
    }
    await forget(a, s.turnId);
    if (o.kind === "failed") {
      if (s.pending?.kind === "approval") await dropConfirmation(a, s.pending.token);
      await record(
        store,
        meta.threadId,
        answerMessage({
          status: o.code === "aborted" ? "cancelled" : "failed",
          toolNames: s.tools,
          callId: last().id || null,
        }),
      );
      await send(
        o.code === "aborted"
          ? { t: "error", turnId: s.turnId, code: "cancelled", message: STOPPED }
          : { t: "error", turnId: s.turnId, code: o.code, message: o.message },
      );
      return;
    }
    const text = o.kind === "answered" ? o.text : "";
    const blocks = o.kind === "answered" ? o.blocks : null;
    // G-15: this question's own mark (any tool result of it, never only the latest per tool) or
    // its conversation's.
    const sample = sampleMarks(s.sample === true, meta.threadSample === true).block;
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
      sample,
      channel,
    });
    if (o.kind === "held") {
      await record(
        store,
        meta.threadId,
        answerMessage({
          status: "held",
          toolNames: s.tools,
          draftId,
          callId: last().id || null,
        }),
      );
      await send({
        t: "error",
        turnId: s.turnId,
        code: "failed_precondition",
        message: CHAT_HELD,
      });
      return;
    }
    // Item 13: a studio action resolves only while the flag is still on (read only when asked for).
    const studio =
      !!blocks?.some((b) => b.kind === "action" && b.action === "studio_proposal") &&
      (await studioOn(a));
    // ACA-2434: a message draft resolves only for staff in the console with drafts allowed.
    const drafts =
      !!blocks?.some((b) => b.kind === "message_draft") && (await draftsOn(a, s.app ?? null));
    const resolved = resolveBlocks(blocks, s.raws, new Handles(s.handles), s.tools, {
      studio,
      drafts,
      sample,
      disclosure: s.disclosure,
    });
    // Plan §15: the guide compose_guide built (only while `ai.guides` is still on for the caller).
    if (Object.hasOwn(s.raws, GUIDE_TOOL) && (await guidesOn(a))) {
      const g = guideBlock(s.raws[GUIDE_TOOL]);
      if (g) resolved.blocks.push(g);
    }
    const messageId = await record(
      store,
      meta.threadId,
      answerMessage({
        status: "done",
        text,
        blocks: resolved.blocks,
        toolNames: s.tools,
        draftId,
        callId: last().id || null,
      }),
    );
    await send({ t: "delta", turnId: s.turnId, text });
    if (resolved.blocks.length)
      await send({ t: "blocks", turnId: s.turnId, blocks: resolved.blocks });
    if (store && meta.threadId && meta.newThreadQuestion) {
      // Item 8: the new conversation's title from the small model (flag off: no call at all).
      const title = await titleStep(a, s, meta.newThreadQuestion, text, channel);
      if (title && (await store.retitle(meta.threadId, title).catch(() => false)))
        await send({ t: "thread", turnId: s.turnId, threadId: meta.threadId, title });
    }
    await send({
      t: "done",
      turnId: s.turnId,
      id: last().id,
      model: last().model,
      draftId,
      ...(meta.threadId ? { threadId: meta.threadId } : {}),
      ...(messageId ? { messageId } : {}),
      ...(await creditFields(a, s.turnId)),
    });
  }

  /**
   * A web question (item 11): the question alone, in the engine's no-record mode. No page facts,
   * no history, no tools; never kept in a saved conversation; the answer's fingerprint is kept so
   * a later question drops it from a client-kept history.
   */
  async function webTurn(f: ChatInFrame, locale: AssistantLocale, signal: AbortSignal) {
    const { question } = questionOf(f); // the client's history is ignored here
    await assertNotMinorAthlete(a); // DPIA C10: no AI for athletes under 18
    await assertResidency(); // ACA-2747: the academy's data region, before anything
    const turnId = randomUUID();
    if (specialTerms(question).length) {
      // C6: never sent to a model (not even to search), never stored.
      await send({ t: "delta", turnId, text: CANT_HELP[locale] });
      await send({ t: "done", turnId, id: "", model: "" });
      return;
    }
    let last = { id: "", model: "" };
    const model = remoteModel({
      open: () => openStep(a),
      capability: WEB_CAPABILITY,
      turnId,
      mode: "web",
      // ACA-2751: metered on this session's channel.
      channel,
      onStepDone: (d) => {
        last = { id: d.id, model: d.model };
      },
    });
    const o = await runWebTurn(
      {
        model,
        send,
        signal,
        check: (out, sent, attempt) => checkDraft(out, sent, locale, attempt).pass,
      },
      { turnId, locale, question },
    );
    if (o.kind === "failed") {
      await send(
        o.code === "aborted"
          ? { t: "error", turnId, code: "cancelled", message: STOPPED }
          : { t: "error", turnId, code: o.code, message: o.message },
      );
      return;
    }
    const text = o.kind === "answered" ? o.text : "";
    const sent = JSON.stringify([{ role: "user", content: [{ type: "text", text: question }] }]);
    const checks = checkDraft(text, sent, locale, o.attempts);
    const draftId = await saveDraft(a, {
      capability: WEB_CAPABILITY,
      subjectKind: null,
      subjectId: null,
      locale,
      status: o.kind === "answered" ? "generated" : "held",
      content: text,
      checks: o.kind === "answered" ? checks : { ...checks, pass: false },
      model: last.model,
      callId: last.id || null,
      channel,
    });
    if (o.kind === "held") {
      await send({ t: "error", turnId, code: "failed_precondition", message: CHAT_HELD });
      return;
    }
    await webAnswers
      .set(webKey(a), { hashes: rememberWebAnswer(await webHashes(a), text) })
      .catch(() => undefined);
    await send({ t: "delta", turnId, text });
    const sources = webSourceBlock(o.sources);
    if (sources) await send({ t: "blocks", turnId, blocks: [sources] });
    await send({
      t: "done",
      turnId,
      id: last.id,
      model: last.model,
      draftId,
      ...(await creditFields(a, turnId)),
    });
  }

  return {
    async startTurn(f, signal, extras = {}) {
      // Set once the question is stored, until the turn's own ending records the answer.
      let open: { store: ThreadStore; threadId: string } | null = null;
      try {
        const appLocale = (f.locale ?? "en").slice(0, 2) as AssistantLocale;
        if (!ASSISTANT_LOCALES.includes(appLocale))
          throw coded.invalidArgument(
            "assistant_locale_must_be_en_ar_or_ru",
            "locale must be en, ar or ru",
          );
        // AI permissions (`ai.permissions`; off = no change): the academy's `chat` ceiling and the
        // person's own `answers.ask` hold for the whole chat, before the question, the record on
        // screen or the history reach any model call (web, classifier or agent).
        await assertCapabilityPermitted(a, CAPABILITY);
        // The person's own answer preferences (`ai.preferences`; null while off): read on every
        // turn, never inferred. A chosen reply language replaces the app's language.
        const prefs = await readPreferences(a);
        const locale = replyLocale(prefs, appLocale) as AssistantLocale;
        // ACA-1513: the question's attachments (file ids only). A regenerate re-sends the stored
        // question's own ids instead (saved conversations).
        const attached = f.t === "ask" ? frameAttachments(f.attachments) : [];
        // Item 11: a web question only while the academy allows it; otherwise `mode` is ignored
        // and the question is answered exactly as before.
        if (f.t === "ask" && wantsWeb(f.mode, f.mode === "web" && (await webSearchOn(a)))) {
          // A web page and a person's file never share a step.
          if (attached.length) throw new AttachmentRefusedError("assistant_attachment_web");
          await webTurn(f, locale, signal);
          return;
        }
        // ACA-1515: the question's quality mode, decided by the engine as the caller before
        // anything is stored: a mode the academy locked out is refused here (the engine checks
        // every step again); null while modes are off, so the question runs as before.
        const quality = await ai.resolveQualityMode(
          { capability: CAPABILITY, requested: f.qualityMode ?? null },
          { authData: a },
        );
        const kind = f.context?.kind?.trim() || null;
        const recordId = f.context?.recordId?.trim() || null;
        const attachmentRule = (ids: readonly string[]) =>
          checkAttachments(a, { ids, capability: CAPABILITY, profile, kind, recordId });
        let attachments: string[] = attached;
        const store = await threads();
        let question: string;
        let history: { role: "user" | "assistant"; text: string }[];
        let turnId: string;
        let created = false;
        let questionId: string | null = null;
        let threadSample = false;
        if (!store) {
          // `ai.threads` off: exactly the behaviour before saved conversations, except that the
          // client's history passes the server's guards: a web answer (item 11) never comes back
          // as history for a records question, nor an entry with special-category words (C6).
          ({ question, history } = questionOf(f));
          history = guardClientHistory(history, await webHashes(a), special);
          await assertNotMinorAthlete(a); // DPIA C10: no AI for athletes under 18
          await assertResidency(); // ACA-2747: residency before anything is sent
          turnId = randomUUID();
          if (specialTerms(question).length) {
            // C6: never sent to a model, never stored.
            await send({ t: "delta", turnId, text: CANT_HELP[locale] });
            await send({ t: "done", turnId, id: "", model: "" });
            return;
          }
          await attachmentRule(attachments);
        } else {
          const regenerating = f.t === "regenerate" && !!f.threadId;
          // A new conversation's first question may carry the client's history: the same guards
          // as with saved conversations off (a continued one reads its own stored messages).
          // The kill switch and the academy's switch before anything is stored: with AI off a
          // question is never written to a saved conversation (the first step would be refused).
          const on = await ai.availability({ authData: a });
          if (!on.on)
            throw coded.failedPrecondition(
              "assistant_ai_unavailable",
              on.message ?? "Academorix AI is not available right now",
            );
          const asked = regenerating ? null : questionOf(f);
          const parsed = asked && {
            question: asked.question,
            history: guardClientHistory(asked.history, await webHashes(a), special),
          };
          await assertNotMinorAthlete(a); // before anything is stored
          await assertResidency(); // ACA-2747: and residency, before anything is stored
          // A question's attachments are checked before it is stored (a regenerate's below).
          if (!regenerating) await attachmentRule(attachments);
          turnId = randomUUID();
          const t = await beginThreadTurn(store, {
            t: f.t,
            threadId: f.threadId ?? null,
            locale,
            parsed,
            special,
            attachmentIds: regenerating ? [] : attachments,
          });
          open = { store, threadId: t.threadId };
          await send({ t: "thread", turnId, threadId: t.threadId, title: t.title });
          if (t.refused) {
            // C6: no model call; the question is an empty placeholder, the answer too.
            open = null;
            const messageId = await record(store, t.threadId, answerMessage({ status: "refused" }));
            await send({ t: "delta", turnId, text: CANT_HELP[locale] });
            await send({
              t: "done",
              turnId,
              id: "",
              model: "",
              threadId: t.threadId,
              ...(messageId ? { messageId } : {}),
            });
            return;
          }
          ({ question, history, created, questionId } = t);
          threadSample = t.sample;
          if (regenerating) {
            attachments = t.attachmentIds;
            await attachmentRule(attachments);
          }
        }
        const ctx = await guard(() => chatContext(kind, recordId));
        const onScreen = ctx ? onScreenRecord(kind, recordId, ctx.facts) : null;
        const match = onScreen ? null : await matchOnScreenRecord(a, kind, recordId);
        const planOnScreen = onScreen || match ? null : planOnScreenRecord(kind, recordId);
        // Item 7: a how-to question gets the public help (flag off: nothing changes).
        const help = await helpFor(a, question, turnId, channel);
        const personas = await personaFlags(a, profile);
        const uiOn = await uiToolsOn(a);
        const screen = uiOn && Array.isArray(f.context?.uiActions) ? f.context.uiActions : [];
        const app = appOf(f.context?.app);
        const guides = await guidesOn(a);
        const drafts = await draftsOn(a, app);
        const academyName = drafts ? await draftAcademyNameFor(a) : null;
        const academyInstructions = await academyInstructionsFor(a);
        const s = newTurn({
          turnId,
          locale,
          system: agentInstructions({
            locale,
            profile,
            writes:
              writesAllowedWith(
                chatTurnSources({ attachments, untrusted: extras.untrusted, channel: chatChannel }),
              ) && (await agentWrites(a, profile, personas)),
            personas: personasOn(personas),
            roleSet: await roleSetOn(a),
            help,
            studio: await studioOn(a),
            drafts,
            ...(academyName ? { academyName } : {}),
            ...(academyInstructions ? { academyInstructions } : {}),
            ...(prefs ? { preferences: instructionPreferences(prefs) } : {}),
            ...(uiOn && screen.length ? { ui: true } : {}),
            ...(guides ? { guides: true } : {}),
            // G-15: an earlier answer of this conversation used sample facts (still in history).
            ...(threadSample ? { sample: true } : {}),
          }),
          history,
          question: firstMessage(
            question,
            ctx,
            onScreen ? "r1" : null,
            match ? "r1" : null,
            planOnScreen ? "r1" : null,
          ),
          handles: onScreen
            ? [["r1", onScreen]]
            : match
              ? [["r1", match]]
              : planOnScreen
                ? [["r1", planOnScreen]]
                : [],
          screen,
          app,
          academyName,
        });
        s.records = ctx?.records ?? 0;
        const meta: TurnMeta = {
          kind,
          recordId,
          threadId: open?.threadId ?? null,
          newThreadQuestion: open && created ? question : null,
          questionId: open ? questionId : null,
          ...(help ? { help: true, helpQuery: question } : {}),
          route: f.context?.route?.trim() || null,
          ...(threadSample ? { threadSample: true } : {}),
          ...(attachments.length ? { attachments } : {}),
          ...(chatChannel ? { channel: chatChannel } : {}),
          ...(extras.untrusted?.length ? { untrusted: [...extras.untrusted] } : {}),
          ...(quality.mode ? { qualityMode: quality.mode } : {}),
        };
        const x = await deps(s, meta, signal);
        const o = await advance(x.d, s);
        const turnStore = open?.store ?? null;
        open = null; // finish records the answer
        await finish(o, meta, x.last, turnStore);
      } catch (e) {
        if (open) await record(open.store, open.threadId, answerMessage({ status: "failed" }));
        await send(errorFrame(e));
      }
    },

    async resume(f, signal) {
      const saved = await loadOn(a, f.turnId, channel);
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
        // A paused question continues only while the chat is still permitted (checked again, so
        // switching `chat` / `answers.ask` off applies to the next step).
        await assertCapabilityPermitted(a, CAPABILITY);
        // The kill switch and the academy's switch hold for a paused question too: an approved
        // write never runs once AI is off (the next model step would be refused anyway).
        const on = await ai.availability({ authData: a });
        if (!on.on) {
          await forget(a, s.turnId);
          if (s.pending?.kind === "approval") await dropConfirmation(a, s.pending.token);
          await record(
            await threadsFor(saved.meta),
            saved.meta.threadId,
            answerMessage({ status: "failed", toolNames: s.tools }),
          );
          await send({
            t: "error",
            turnId: s.turnId,
            code: "failed_precondition",
            message: on.message ?? "Academorix AI is not available right now",
          });
          return;
        }
        await assertNotMinorAthlete(a);
        await assertResidency(); // ACA-2747: residency holds for a paused question too
        const store = await threadsFor(saved.meta);
        if (saved.meta.attachments?.length) {
          // ACA-1513: the attachments again (a withdrawn AI yes, an expired file) before the next
          // step; a refusal ends the question.
          try {
            await checkAttachments(a, {
              ids: saved.meta.attachments,
              capability: CAPABILITY,
              profile,
              kind: saved.meta.kind,
              recordId: saved.meta.recordId,
            });
          } catch (e) {
            await forget(a, s.turnId);
            if (s.pending?.kind === "approval") await dropConfirmation(a, s.pending.token);
            await record(
              store,
              saved.meta.threadId,
              answerMessage({ status: "failed", toolNames: s.tools }),
            );
            throw e;
          }
        }
        const x = await deps(s, saved.meta, signal);
        let o: TurnOutcome;
        if (f.t === "answer") {
          const pending = s.pending?.kind === "ask" ? s.pending : null;
          const reply = {
            askId: String(f.askId ?? ""),
            ...(Array.isArray(f.values) ? { values: f.values.map(String) } : {}),
            ...(typeof f.text === "string" ? { text: f.text } : {}),
            ...(f.skip === true ? { skip: true } : {}),
          };
          o = await answer(x.d, s, reply); // throws (nothing stored) for a refused answer
          const kept = pending ? answerToAsk(pending, reply) : null;
          if (kept) await record(store, saved.meta.threadId, kept);
        } else if (f.t === "uiResult")
          // ADR 0037: the app's status word only; nothing else it sent enters the turn.
          o = await uiResult(x.d, s, {
            uiId: String(f.uiId ?? ""),
            status: f.status,
            ...(Array.isArray(f.uiActions) ? { uiActions: f.uiActions } : {}),
          });
        else o = await approve(x.d, s, String(f.token ?? ""), f.t === "approve");
        await finish(o, saved.meta, x.last, store);
      } catch (e) {
        // A refused answer or token leaves the question open as it was.
        await send({ ...errorFrame(e), turnId: s.turnId });
      }
    },

    async cancel(turnId) {
      const saved = await loadOn(a, turnId, channel);
      if (!saved) return;
      await forget(a, saved.state.turnId);
      if (saved.state.pending?.kind === "approval")
        await dropConfirmation(a, saved.state.pending.token);
      await record(
        await threadsFor(saved.meta),
        saved.meta.threadId,
        answerMessage({ status: "cancelled", toolNames: saved.state.tools }),
      );
      await send({ t: "error", turnId: saved.state.turnId, code: "cancelled", message: STOPPED });
    },
  };
}
