import type { IncomingMessage } from "node:http";

import { AI_CONNECTOR_TOOL_SCOPE, type AiPermissionId } from "@academorix/domain";
import { api } from "encore.dev/api";
import { ai, commerce, people, scheduling } from "~encore/clients";

import { coded } from "../../lib/errors";
import { getAuthData } from "~encore/auth";

import type { AuthData } from "../../lib/auth-data";
import { callerIsMinorAthlete, MINOR_AI_OFF } from "./minors";
import { residencyRefusal } from "./policy/residency-api";
import { aiAllowedAthletes, AI_CONSENT_MISSING } from "./ai-consent";
import {
  assertCancelAllowed,
  bookingQuote,
  bookingSubject,
  CANCEL_PREVIEW,
  cancelSubject,
  quoteAmount,
  quoteText,
  runBooking,
  runCancel,
} from "./agent/tools/billing";
import {
  canonicalArgs,
  confirmationState,
  consumeConfirmation,
  issueConfirmation,
  type ConfirmBinding,
  type ConfirmedWrite,
} from "./confirmations";
import {
  connectorsOn,
  liveConnectorGrant,
  recordConnectorUse,
  type LiveConnectorGrant,
} from "./connectors";
import { billingFacts, familyNames } from "./context";
import { aiClientBlocked, takeAiLimit } from "./limits";
import { aiPermissionsFor, NOT_PERMITTED } from "./permissions";
import {
  acceptsEventStream,
  clientSupportsElicitation,
  MCP_SESSION_HEADER,
  rpcResponseMessage,
  sseEvent,
  SSE_KEEPALIVE,
} from "./approvals/elicitation-rule";
import {
  ELICITATION_WAIT_MS,
  OUTSIDE_DECLINED,
  OUTSIDE_WRITES_OFF,
  elicitationAllowed,
  outsideStandingOf,
  requesterKey,
  type McpOAuthStanding,
  type OutsideApprovalMode,
  type OutsidePreview,
  type OutsideStanding,
} from "./approvals/outside-rule";
import {
  answerElicitation,
  awaitOutsideDecision,
  mcpSessionElicits,
  openMcpSession,
  openOutsideApproval,
  outsideApprovalMode,
  outsideApprovalsOn,
  startElicitation,
} from "./approvals/outside-store";
import { AI_KILL_MESSAGE, availabilityLevel, mcpLimitSubject } from "./policy/limits-rule";
import { APPROVE_IN_ACADEMORIX } from "./security/approval-source";
import { ARGUMENT_REFUSED, undeclaredArguments } from "./security/deputy-rules";
import { guardModelFacts } from "./security/tool-output";

/*
 * Spec 058 E.42 — the billing assistant's MCP tool server: `POST /assistant/mcp`, JSON-RPC 2.0
 * over MCP's streamable-HTTP transport (one JSON response per request; no server-sent stream).
 * An MCP client (an AI assistant the family uses) signs in with the person's own session, and
 * every tool calls the product's endpoints AS THAT PERSON — the same answers and the same
 * permission checks as the app:
 *
 *   child_balances    each child's sessions left, reservations and deadlines   (read)
 *   explain_charges   the payer's invoices with their lines, or one by number  (read)
 *   booking_quote     what would pay for a session booking, before booking     (read)
 *   book_session      book a session for a child                               (write)
 *   cancel_booking    cancel a session booking                                 (write)
 *
 * Writes never run on the first call: the tool answers a preview and a single-use confirmation
 * token (15 minutes, this person only, these exact arguments). The model holds that token, so it
 * approves nothing (threat SA, docs/security/threat-model-ai-surface.md): the write runs only after
 * the person approved it from a control the model can't operate (`pressConfirmation`: the in-app
 * approval, an elicitation form, a channel button; ACA-2723 / ACA-2724), and the client then calls
 * again with the token, through the same endpoint and idempotency the app uses. Until that press,
 * a second call answers "still waiting" and nothing changes. Reads copy the assistant's allow-list
 * (`billingFacts`): children by first name, no payer / lot / card ids. Writes answer only the
 * booking's id, status and cancel time, and need the child's AI consent like the reads (C9).
 * Nothing is stored except the pending confirmation (confirmations.ts, shared with the chat
 * agent's approval card; the writes and their previews are agent/tools/billing.ts, shared too).
 *
 * Every result passes `guardModelFacts` (no free text written by others, no hidden characters,
 * pages of at most 50 rows), and a call with an argument its schema doesn't declare (a tenant, an
 * academy or a scope above all) is refused: the academy is the session's (AGENTS.md rule 10).
 *
 * Outside assistant consent (`ai.connectors.consent`, plan ai-full-scope §14; off = exactly the
 * above): every message but ping also needs the connector token of a live, unexpired, unrevoked
 * grant the person gave this app (connectors.ts), sent as `X-Academorix-Connector`. tools/list
 * shows only the tools its scopes cover; a call outside them is refused; each call is audited.
 *
 * Approvals the model can't fake (ACA-2723, `ai.approvals.outside`; off = exactly the above): a
 * write's preview opens one pending approval bound to that exact preview (approvals/outside-*.ts)
 * and tells the person ("waiting for your approval" push and inbox item). The person approves it
 * in Academorix (the console's `/ai/approvals` card or the app's, never from the asking
 * credential), or, where the academy's mode (`ai.approvals.mode`, read on the server) allows it
 * and the client declared elicitation at `initialize` (the MCP session id the server issued), in
 * the host's own elicitation form: the tool call then answers on an event stream, sends
 * `elicitation/create` with the server's card, waits up to two minutes for the person and, once
 * they approved, runs the write in the same call. The host's answer is a JSON-RPC response of its
 * own (never tool input): only `accept` with the tick approves, on the asking connection, once.
 * Mode `off`: outside assistants make no changes (no preview token is issued). Who asks is one
 * answer for the tool call and the host's reply (`mcpStanding`): an OAuth token's grant (with the
 * academy's write step-up, ACA-2715: where writes need a fresh factor there is no host form, and
 * the press in Academorix goes through `identity.oauthWriteStepUp`), a connector grant, or the
 * person's own session.
 *
 * Limits and kill switches (ACA-2746, `limits.ts`; no flag, always on): every message but ping
 * reads the five switches top to bottom (the platform's `ai.engine` and the academy's switch, the
 * grant, the operator's block list for the app) and the first one off answers its fixed words
 * (`AI_KILL_MESSAGE`) on that very request; every tools/call is counted against the grant (or the
 * person's own session), the academy and the app, and over an allowance answers MCP_RATE_LIMITED
 * with the seconds to wait. Lists are cut to pages of 50 rows (`guardModelFacts`).
 *
 * AI permissions (`ai.permissions`, plan §14; off = no change): each tool needs its permission
 * (MCP_TOOL_PERMISSION: reads `billing.read`, writes `billing.book`), resolved like the chat's —
 * the academy's `familyBilling` ceiling, the caller's grants, their own choice. tools/list leaves
 * out what is not allowed and a call to it is refused, on every message.
 */

export const MCP_PROTOCOL_VERSION = "2025-06-18";

/** Each tool's AI permission (the chat agent's billing tools use the same two); every tool has one. */
export const MCP_TOOL_PERMISSION: Readonly<Record<ToolName, AiPermissionId>> = {
  child_balances: "billing.read",
  explain_charges: "billing.read",
  booking_quote: "billing.read",
  book_session: "billing.book",
  cancel_booking: "billing.book",
};
/** JSON-RPC error code when Academorix AI is off (platform or academy switch). */
export const MCP_AI_OFF = -32003;
/** JSON-RPC error code when consent is required and no live grant matches (`ai.connectors.consent`). */
export const MCP_CONSENT_REQUIRED = -32004;
/** Kill switch level 4 (the person's revoke, an expired grant, none at all): the fixed words. */
export const CONSENT_REQUIRED = AI_KILL_MESSAGE.grant;
/** JSON-RPC error code over an allowance (ACA-2746); `data.retryAfter` holds the seconds to wait. */
export const MCP_RATE_LIMITED = -32005;
/** JSON-RPC error code when an operator blocked this app (kill switch level 5, ACA-2746). */
export const MCP_CLIENT_BLOCKED = -32006;
export const SCOPE_MISSING =
  "This assistant isn't allowed to do that. The person can connect it again with more access.";
/** The header an outside assistant sends its connector token in. */
export const CONNECTOR_HEADER = "x-academorix-connector";
const MAX_BODY = 64 * 1024;

interface RpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const rpcIdOf = (v: unknown): string | number | null | undefined => {
  if (!isRecord(v) || !("id" in v)) return undefined;
  const id = v.id;
  return typeof id === "string" || typeof id === "number" ? id : null;
};

/** A JSON-RPC request or notification, or null when the message is not one. */
function rpcRequestOf(v: unknown): RpcRequest | null {
  if (!isRecord(v) || v.jsonrpc !== "2.0" || typeof v.method !== "string") return null;
  const id = rpcIdOf(v);
  return {
    jsonrpc: "2.0",
    ...(id === undefined ? {} : { id }),
    method: v.method,
    ...(isRecord(v.params) ? { params: v.params } : {}),
  };
}

/**
 * The transport around one message (the raw endpoint). An outside approval's elicitation needs the
 * call's event stream (`stream`) and the MCP session id the client sends back (`mcpSession`).
 */
export interface McpTransport {
  connectorToken?: string;
  /**
   * The OAuth access token's standing, from identity's introspection (never from the request):
   * the OAuth path at /assistant/mcp sets it (ACA-2725, w4 join). An approval it asks for is bound
   * to the grant, carries the academy's write step-up, and is pressed only after
   * `identity.oauthWriteStepUp` (ACA-2715).
   */
  oauth?: McpOAuthStanding | null;
  /** The `Mcp-Session-Id` the client sent. */
  mcpSession?: string;
  /** Called at `initialize` with a new session id to send back in `Mcp-Session-Id`. */
  onSession?: (id: string) => void;
  /** The call's event stream; null / absent when the client takes JSON only. */
  stream?: McpStream | null;
  /** Tests: the wait between reads while the person decides. */
  sleep?: (ms: number) => Promise<void>;
}

export interface McpStream {
  /** Open the call's event stream (once) and send one server message; false when it can't. */
  send(message: unknown): boolean;
  /** A keep-alive comment while the person decides. */
  keepAlive(): void;
}

/** The asking credential an approval is bound to (null = none: no outside approval is opened). */
interface CallContext {
  standing: OutsideStanding | null;
  transport: McpTransport;
}

/**
 * The connector consent and the asking credential of one message (ACA-2723 D3): the tool call and
 * the host's reply to an elicitation both read it here, so they never disagree about who asks.
 */
async function mcpStanding(
  a: AuthData & { tenantID: string; userID: string },
  opts: McpTransport,
): Promise<{
  consentOn: boolean;
  grant: LiveConnectorGrant | null;
  standing: OutsideStanding | null;
}> {
  const consentOn = await connectorsOn(a);
  const grant = consentOn ? await liveConnectorGrant(a, opts.connectorToken) : null;
  return {
    consentOn,
    grant,
    standing: outsideStandingOf({
      oauth: opts.oauth ?? null,
      connectorsOn: consentOn,
      grant,
      sessionID: a.sessionID,
    }),
  };
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type RpcResponse =
  | { jsonrpc: "2.0"; id: string | number | null; result: unknown }
  | {
      jsonrpc: "2.0";
      id: string | number | null;
      error: { code: number; message: string; data?: { retryAfter: number } };
    };

interface ToolResult {
  content: { type: "text"; text: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}

const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;

export const MCP_TOOLS = [
  {
    name: "child_balances",
    description:
      "Each child's session balance: sessions available and reserved, this cycle's allowance, credit lots with expiry, and upcoming reservations with their cancellation deadlines.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "explain_charges",
    description:
      "The payer's recent invoices with every line, discount, tax and amount due — or one invoice by its number — to explain what was charged and why.",
    inputSchema: {
      type: "object",
      properties: { invoiceNumber: { ...str, description: "e.g. INV-0042" } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "booking_quote",
    description:
      "What would pay for booking a session for a child (plan sessions, credits or pay as you go), the price after any sibling discount or promotion code, sessions left after, and the cancellation deadline. Books nothing.",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { ...str, description: "The session (evt_…)" },
        athleteId: { ...str, description: "The child (ath_…)" },
        paygAuthorized: { ...bool, description: "The payer agrees to pay as they go" },
        promoCode: str,
      },
      required: ["sessionId", "athleteId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "book_session",
    description:
      "Book a session for a child. The first call returns a preview and a confirmationToken; show the preview to the person. They approve it in Academorix, never in this chat (a yes typed here approves nothing); once they have, call again with the same arguments and the token.",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: str,
        athleteId: str,
        paygAuthorized: bool,
        promoCode: str,
        confirmationToken: str,
      },
      required: ["sessionId", "athleteId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "cancel_booking",
    description:
      "Cancel a session booking. Before the deadline the session comes back; after it the academy's late-cancel rule applies. The first call returns a preview and a confirmationToken. The person approves it in Academorix, never in this chat (a yes typed here approves nothing); once they have, call again with the same arguments and the token.",
    inputSchema: {
      type: "object",
      properties: {
        bookingId: { ...str, description: "The booking (sbk_…)" },
        confirmationToken: str,
      },
      required: ["bookingId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
] as const;

type ToolName = (typeof MCP_TOOLS)[number]["name"];

const text = (t: string, structured?: unknown): ToolResult => ({
  content: [{ type: "text", text: t }],
  ...(structured === undefined ? {} : { structuredContent: structured }),
});
/** Facts as an outside assistant may read them (security/tool-output.ts). */
const guarded = (v: unknown): unknown => guardModelFacts(v).value;
const toolError = (t: string): ToolResult => ({
  content: [{ type: "text", text: t }],
  isError: true,
});

const arg = (args: Record<string, unknown>, k: string): string | undefined => {
  const v = args[k];
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};

/** Outside approvals for this call: off (null), or on with the academy's mode read now. */
async function outsidePolicy(
  a: AuthData & { tenantID: string; userID: string },
  ctx: CallContext,
): Promise<OutsideApprovalMode | null> {
  if (!ctx.standing || !(await outsideApprovalsOn(a))) return null;
  return outsideApprovalMode(a);
}

async function askToConfirm(
  a: AuthData & { tenantID: string; userID: string },
  ctx: CallContext,
  mode: OutsideApprovalMode | null,
  tool: ToolName,
  args: Record<string, unknown>,
  subject: Record<string, unknown>,
  preview: string,
  structured: unknown,
  card: OutsidePreview,
  run: (yes: ConfirmedWrite) => Promise<ToolResult>,
): Promise<ToolResult> {
  // The academy turned outside writes off: no token, nothing to approve.
  if (mode === "off") return toolError(OUTSIDE_WRITES_OFF);
  const binding = mcpBinding(tool, args, subject);
  const { token, expiresAt } = await issueConfirmation(a, binding);
  const waiting = waitingResult(token, `${preview}\n\n${APPROVE_IN_ACADEMORIX}`, structured);
  const standing = ctx.standing;
  if (!mode || !standing) return waiting;
  const opened = await openOutsideApproval(a, {
    tool,
    token,
    tokenExpiresAt: expiresAt,
    binding,
    preview: card,
    requester: standing.requester,
    askerSession: standing.askerSession,
    clientName: standing.clientName,
    oauthGrantId: standing.oauthGrantId,
    stepUpRequired: standing.stepUpRequired,
  });
  const stream = ctx.transport.stream;
  const elicits =
    !!stream &&
    (await mcpSessionElicits(a, ctx.transport.mcpSession, requesterKey(standing.requester)));
  // Where the connection's policy marks writes (an OAuth grant, ACA-2715), the host's form can't
  // prove the fresh factor: the person approves in Academorix, where identity checks it.
  if (
    !stream ||
    !elicitationAllowed(mode, {
      clientSupports: elicits,
      stepUpRequired: standing.stepUpRequired,
    })
  )
    return waiting;
  // The host shows the person the server's card; the answer comes back as its own message.
  const el = await startElicitation(a, opened);
  if (!stream.send({ jsonrpc: "2.0", id: el.id, method: "elicitation/create", params: el.params }))
    return waiting;
  const decided = await awaitOutsideDecision(a, opened.id, {
    until: Date.now() + ELICITATION_WAIT_MS,
    sleep: ctx.transport.sleep ?? pause,
    tick: () => stream.keepAlive(),
  });
  if (decided === "declined") return text(OUTSIDE_DECLINED, { declined: true });
  if (decided === "approved") {
    const yes = await consumeConfirmation(a, token, binding);
    if (yes) return run(yes);
  }
  return waiting;
}

/** The book card the person approves: their child's first name, the session and the quote. */
async function bookingCard(
  a: AuthData & { tenantID: string; userID: string },
  booking: { sessionId: string; athleteId: string },
  q: Parameters<typeof quoteText>[0],
): Promise<OutsidePreview> {
  const as = { authData: a };
  const [fam, ev] = await Promise.all([
    people.family(as).catch(() => null),
    scheduling.event({ id: booking.sessionId }, as).catch(() => null),
  ]);
  const child = fam?.children.find((c) => c.athlete.id === booking.athleteId)?.athlete.firstName;
  const amount = quoteAmount(q);
  return {
    title: child ? `Book a session for ${child}?` : "Book this session?",
    lines: [
      ...(ev ? [`${ev.team.name}: ${ev.event.title}, starts ${ev.event.startsAt}`] : []),
      quoteText(q),
    ],
    amount: amount ? { amountMinor: amount.amountMinor, currency: amount.currency } : null,
  };
}

/** The cancel card: the child's first name and what cancelling does. */
async function cancelCard(
  a: AuthData & { tenantID: string; userID: string },
  athleteId: string,
): Promise<OutsidePreview> {
  const fam = await people.family({ authData: a }).catch(() => null);
  const child = fam?.children.find((c) => c.athlete.id === athleteId)?.athlete.firstName;
  return {
    title: child ? `Cancel ${child}'s booking?` : "Cancel this booking?",
    lines: [CANCEL_PREVIEW],
    amount: null,
  };
}

/** A pending write as the outside assistant sees it: the preview and the id it waits under. */
const waitingResult = (token: string, message: string, structured: unknown): ToolResult =>
  text(`${message} confirmationToken "${token}" works once, for 15 minutes.`, {
    preview: guarded(structured),
    confirmationToken: token,
    needsConfirmation: true,
    approveIn: "academorix",
  });

const mcpBinding = (
  tool: ToolName,
  args: Record<string, unknown>,
  subject: Record<string, unknown>,
): ConfirmBinding => ({
  channel: "mcp",
  tool,
  args: canonicalArgs(args),
  subject: canonicalArgs(subject),
});

/**
 * The write's approval for this call: the confirmed write when the presented token is this
 * binding's and the person approved it in Academorix (consumed), `waiting` when they haven't yet,
 * null when there is no such token (a new preview is due).
 */
async function mcpApproval(
  a: AuthData & { tenantID: string; userID: string },
  tool: ToolName,
  args: Record<string, unknown>,
  subject: Record<string, unknown>,
): Promise<ConfirmedWrite | "waiting" | null> {
  const token = arg(args, "confirmationToken");
  const binding = mcpBinding(tool, args, subject);
  const state = await confirmationState(a, token, binding);
  if (state === "waiting") return "waiting";
  return state === "approved" ? consumeConfirmation(a, token, binding) : null;
}

/**
 * What a write tool hands back to the outside AI client (C9): the booking id, its status and
 * when it was cancelled. Never the child's name, id or a cancel reason.
 */
const writeResult = (b: { id: string; status: string; cancelledAt: string | null }) => ({
  id: b.id,
  status: b.status,
  cancelledAt: b.cancelledAt,
});

/** One tool call, as the signed-in person. */
async function callTool(
  a: AuthData & { tenantID: string; userID: string },
  name: string,
  args: Record<string, unknown>,
  ctx: CallContext = { standing: null, transport: {} },
): Promise<ToolResult> {
  const as = { authData: a };
  switch (name as ToolName) {
    case "child_balances": {
      const ent = await commerce.myEntitlements(as);
      // C9: an outside AI assistant gets only children with AI consent.
      const allowed = await aiAllowedAthletes(
        ent.children.map((c) => c.athleteId),
        a,
      );
      const facts = billingFacts(ent.children, [], allowed).facts as { children: unknown[] };
      const children = guarded(facts.children);
      return text(JSON.stringify(children), { children });
    }
    case "explain_charges": {
      // The children are read too (balances and the family), so a held-back child's name is
      // removed from line text (C9).
      const [inv, ent, fam] = await Promise.all([
        commerce.myInvoices(as),
        commerce.myEntitlements(as),
        people.family(as),
      ]);
      const family = familyNames(fam);
      const allowed = await aiAllowedAthletes(
        [
          ...ent.children.map((c) => c.athleteId),
          ...inv.invoices.map((i) => i.athleteId).filter((x): x is string => !!x),
          ...family.map((c) => c.athleteId),
        ],
        a,
      );
      // C9: an invoice about a child without AI consent is dropped whole and counted; on a
      // family-level invoice a line naming such a child is left out (review R3).
      const facts = billingFacts(ent.children, inv.invoices, allowed, family).facts as {
        invoices: { number: string }[];
        invoicesWithoutAiConsent?: number;
      };
      const withheld = facts.invoicesWithoutAiConsent ?? 0;
      const n = arg(args, "invoiceNumber");
      const matching = n ? facts.invoices.filter((i) => i.number === n) : facts.invoices;
      if (n && !matching.length)
        return toolError(
          inv.invoices.some((i) => i.number === n)
            ? AI_CONSENT_MISSING
            : `No invoice ${n} for this payer.`,
        );
      const list = guarded(matching);
      return text(JSON.stringify(list), {
        invoices: list,
        ...(withheld ? { invoicesWithoutAiConsent: withheld } : {}),
      });
    }
    case "booking_quote":
    case "book_session": {
      const sessionId = arg(args, "sessionId");
      const athleteId = arg(args, "athleteId");
      if (!sessionId || !athleteId) return toolError("sessionId and athleteId are required.");
      // C9: no booking through an outside AI assistant for a child without AI consent.
      if (!(await aiAllowedAthletes([athleteId], a)).has(athleteId))
        return toolError(AI_CONSENT_MISSING);
      const booking = {
        sessionId,
        athleteId,
        paygAuthorized: args.paygAuthorized === true,
        promoCode: arg(args, "promoCode") ?? null,
      };
      const q = await bookingQuote(a, booking);
      if (name === "booking_quote") return text(quoteText(q), guarded(q));
      // The amount this quote shows is part of what a token approves: a changed price makes the
      // old token not match, and the person is asked again with the new one.
      const quoted = quoteAmount(q);
      const subject = bookingSubject(booking, quoted);
      const ask = `Book this session? ${quoteText(q)}`;
      const mode = await outsidePolicy(a, ctx);
      // Switched off since the preview: an earlier token books nothing either.
      if (mode === "off") return toolError(OUTSIDE_WRITES_OFF);
      const yes = await mcpApproval(a, "book_session", args, subject);
      if (yes === "waiting")
        return waitingResult(
          arg(args, "confirmationToken") ?? "",
          `${ask}\n\nStill waiting. ${APPROVE_IN_ACADEMORIX}`,
          q,
        );
      const book = async (confirmed: ConfirmedWrite) => {
        const b = await runBooking(a, booking, quoted, confirmed);
        return text(`Booked (${b.id}).`, writeResult(b));
      };
      if (!yes)
        return askToConfirm(
          a,
          ctx,
          mode,
          "book_session",
          args,
          subject,
          ask,
          q,
          mode ? await bookingCard(a, booking, q) : { title: ask, lines: [], amount: null },
          book,
        );
      return book(yes);
    }
    case "cancel_booking": {
      const bookingId = arg(args, "bookingId");
      if (!bookingId) return toolError("bookingId is required.");
      // C9: no cancel through an outside AI assistant for a child without AI consent. Checked on
      // every call, so the preview is never shown and an earlier token cancels nothing once the
      // consent is gone. Someone else's booking answers not found before any consent is read.
      const athleteId = await assertCancelAllowed(a, bookingId);
      const subject = cancelSubject(bookingId);
      const mode = await outsidePolicy(a, ctx);
      if (mode === "off") return toolError(OUTSIDE_WRITES_OFF);
      const yes = await mcpApproval(a, "cancel_booking", args, subject);
      if (yes === "waiting")
        return waitingResult(
          arg(args, "confirmationToken") ?? "",
          `${CANCEL_PREVIEW}\n\nStill waiting. ${APPROVE_IN_ACADEMORIX}`,
          { bookingId },
        );
      const cancel = async (confirmed: ConfirmedWrite) => {
        const b = await runCancel(a, bookingId, confirmed);
        return text(`Cancelled (${b.id}).`, writeResult(b));
      };
      if (!yes)
        return askToConfirm(
          a,
          ctx,
          mode,
          "cancel_booking",
          args,
          subject,
          CANCEL_PREVIEW,
          { bookingId },
          mode
            ? await cancelCard(a, athleteId)
            : { title: CANCEL_PREVIEW, lines: [], amount: null },
          cancel,
        );
      return cancel(yes);
    }
    default:
      throw new RpcError(-32602, `Unknown tool: ${name}`);
  }
}

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: { retryAfter: number },
  ) {
    super(message);
  }
}

/**
 * The host's answer to an `elicitation/create` the server sent (ACA-2723): recorded only on the
 * connection that was asked, for the person's own pending approval, once (outside-store.ts).
 */
async function answerReply(
  a: AuthData,
  reply: NonNullable<ReturnType<typeof rpcResponseMessage>>,
  opts: McpTransport,
): Promise<void> {
  const tenantID = a.tenantID;
  if (!tenantID || !a.userID) return;
  const caller = { ...a, tenantID, userID: a.userID };
  if (!(await ai.availability({ authData: a })).on) return;
  // The same answer as the tool call's (mcpStanding): who asks, or nobody.
  const { standing } = await mcpStanding(caller, opts);
  if (!standing) return;
  await answerElicitation(caller, reply, requesterKey(standing.requester));
}

/**
 * One JSON-RPC message → its response (null for a notification). Product errors from a tool
 * (not found, refused, permission) come back as a tool result with `isError`, as MCP expects.
 */
export async function handleMcp(
  a: AuthData,
  input: unknown,
  opts: McpTransport = {},
): Promise<RpcResponse | null> {
  // The host's answer to an elicitation (a JSON-RPC response of its own, never tool input).
  const reply = rpcResponseMessage(input);
  if (reply && (await outsideApprovalsOn(a))) {
    await answerReply(a, reply, opts).catch(() => undefined);
    return null;
  }
  const rawId = rpcIdOf(input);
  const id = rawId ?? null;
  const isNotification = rawId === undefined;
  try {
    const msg = rpcRequestOf(input);
    if (!msg) throw new RpcError(-32600, "Invalid request");
    if (!a.tenantID || !a.userID) throw new RpcError(-32001, "Sign in to an academy first");
    const caller = a as AuthData & { tenantID: string; userID: string };
    /** The person's consent for this app while `ai.connectors.consent` is on; null = not in force. */
    let grant: LiveConnectorGrant | null = null;
    /** Who asks for a write (ACA-2723): read once per message with the grant (mcpStanding). */
    let standing: OutsideStanding | null = null;
    // DPIA C11: the billing tools are Academorix AI, so they obey the platform kill switch and
    // the academy's own switch like every other AI surface (checked on every message).
    /** The app asking (a connector grant's or an OAuth client's id), for the block list and its allowance. */
    let clientId: string | null = null;
    if (msg.method !== "ping" && !msg.method.startsWith("notifications/")) {
      // ACA-2746 kill switches 1 and 2: the platform's `ai.engine`, then the academy's switch.
      const level = availabilityLevel(await ai.availability({ authData: a }));
      if (level) throw new RpcError(MCP_AI_OFF, AI_KILL_MESSAGE[level]);
      // DPIA C10: no AI for athletes under 18, whatever the switches say.
      if (await callerIsMinorAthlete(a)) throw new RpcError(MCP_AI_OFF, MINOR_AI_OFF);
      // ACA-2747: the academy's data region, on every message (each tool call included): an
      // unknown, closed or elsewhere-served region is refused (residency.ts).
      const away = await residencyRefusal(a, "mcp");
      if (away) throw new RpcError(MCP_AI_OFF, away);
      // Plan §14: with consent in force, a live grant the person gave this app, or nothing.
      const s = await mcpStanding(caller, opts);
      // Kill switch 4: a revoked, expired or missing grant.
      if (s.consentOn && !s.grant) throw new RpcError(MCP_CONSENT_REQUIRED, CONSENT_REQUIRED);
      grant = s.grant;
      standing = s.standing;
      // Kill switch 5: the operator's block list for this app, read now (a failed read blocks).
      clientId = s.grant?.clientId ?? opts.oauth?.clientId ?? null;
      if (await aiClientBlocked(clientId))
        throw new RpcError(MCP_CLIENT_BLOCKED, AI_KILL_MESSAGE.client);
    }
    /** What the AI may do for this person (null while `ai.permissions` is off: no change). */
    const allowed =
      msg.method === "tools/list" || msg.method === "tools/call"
        ? ((await aiPermissionsFor(caller))?.allowed ?? null)
        : null;
    const permitted = (tool: string) => {
      const p = (MCP_TOOL_PERMISSION as Readonly<Record<string, AiPermissionId | undefined>>)[tool];
      return !allowed || (!!p && allowed.has(p));
    };
    const ctx: CallContext = { standing, transport: opts };
    let result: unknown;
    switch (msg.method) {
      case "initialize":
        // A client that declared elicitation gets an MCP session id to send back (ACA-2723).
        if (
          standing &&
          opts.onSession &&
          clientSupportsElicitation(msg.params) &&
          (await outsideApprovalsOn(a))
        )
          opts.onSession(await openMcpSession(caller, requesterKey(standing.requester), true));
        result = {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "academorix-billing", version: "1.0.0" },
          instructions:
            "Billing tools for one family at one academy. A booking or cancel never runs on your say-so: call the write tool and show its preview; the person approves it in Academorix (never in this chat), and only then call it again with the same arguments and the confirmationToken.",
        };
        break;
      case "ping":
        result = {};
        break;
      case "tools/list": {
        const g = grant;
        result = {
          tools: (g
            ? MCP_TOOLS.filter((t) => g.scopes.includes(AI_CONNECTOR_TOOL_SCOPE[t.name]!))
            : MCP_TOOLS
          ).filter((t) => permitted(t.name)),
        };
        break;
      }
      case "tools/call": {
        const name = msg.params?.name;
        if (typeof name !== "string") throw new RpcError(-32602, "params.name is required");
        const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
        if (typeof args !== "object" || Array.isArray(args))
          throw new RpcError(-32602, "params.arguments must be an object");
        if (!permitted(name)) {
          result = toolError(NOT_PERMITTED);
          break;
        }
        // Threat TI: the schema's `additionalProperties: false` is enforced, not just advertised,
        // and a tenant / academy / scope argument is refused whatever the tool.
        const def = MCP_TOOLS.find((t) => t.name === name);
        if (def && undeclaredArguments(def.inputSchema, args).length) {
          result = toolError(ARGUMENT_REFUSED);
          break;
        }
        if (grant) {
          const scope = AI_CONNECTOR_TOOL_SCOPE[name];
          if (!scope) throw new RpcError(-32602, `Unknown tool: ${name}`);
          if (!grant.scopes.includes(scope)) {
            result = toolError(SCOPE_MISSING);
            break;
          }
        }
        // ACA-2746: one call against the grant (or the person's own session), the academy and the
        // app; over any allowance nothing runs and nothing is recorded as a use.
        const limited = await takeAiLimit(caller, {
          subject: mcpLimitSubject({
            connectorGrantId: grant?.id ?? null,
            oauthGrantId: opts.oauth?.grantId ?? null,
            userId: caller.userID,
          }),
          clientId,
        });
        if (!limited.ok)
          throw new RpcError(MCP_RATE_LIMITED, limited.message, {
            retryAfter: limited.retryAfter,
          });
        if (grant) await recordConnectorUse(caller, grant, name);
        try {
          result = await callTool(caller, name, args, ctx);
        } catch (e) {
          if (e instanceof RpcError) throw e;
          result = toolError(e instanceof Error ? e.message : "The request failed");
        }
        break;
      }
      default:
        if (msg.method.startsWith("notifications/")) return null;
        throw new RpcError(-32601, `Method not found: ${msg.method}`);
    }
    return isNotification ? null : { jsonrpc: "2.0", id, result };
  } catch (e) {
    if (isNotification) return null;
    const err =
      e instanceof RpcError
        ? e
        : new RpcError(-32603, e instanceof Error ? e.message : "Internal error");
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: err.code,
        message: err.message,
        ...(err.data ? { data: err.data } : {}),
      },
    };
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(c as string);
    size += b.length;
    if (size > MAX_BODY)
      throw coded.resourceExhausted("assistant_request_too_large", "Request too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** `POST /assistant/mcp` — the MCP endpoint (signed-in families; tenant from the session). */
export const mcp = api.raw(
  { expose: true, auth: true, method: "POST", path: "/assistant/mcp", sensitive: true },
  async (req, res) => {
    /** The MCP session id issued at `initialize` (ACA-2723), sent back in `Mcp-Session-Id`. */
    let session: string | null = null;
    /** The call answers on an event stream once an elicitation went out on it. */
    let streaming = false;
    const sessionHeader = (): Record<string, string> =>
      session ? { [MCP_SESSION_HEADER]: session } : {};
    const send = (status: number, body: unknown) => {
      if (streaming) {
        if (body !== null && !res.writableEnded) res.write(sseEvent(body));
        res.end();
        return;
      }
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, no-store",
        ...sessionHeader(),
      });
      res.end(body === null ? "" : JSON.stringify(body));
    };
    const acceptsStream = acceptsEventStream(req.headers.accept);
    const stream: McpStream = {
      send: (message) => {
        if (!acceptsStream || res.writableEnded) return false;
        if (!streaming) {
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "private, no-store",
            "X-Accel-Buffering": "no",
            ...sessionHeader(),
          });
          streaming = true;
        }
        res.write(sseEvent(message));
        return true;
      },
      keepAlive: () => {
        if (streaming && !res.writableEnded) res.write(SSE_KEEPALIVE);
      },
    };
    const a = getAuthData() as AuthData | null;
    if (!a)
      return send(401, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: "Sign in first" },
      });
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readBody(req));
    } catch {
      return send(400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
    }
    // MCP 2025-06-18 dropped JSON-RPC batching; a batch would also fan out unbounded on the 512 MiB instance.
    if (Array.isArray(parsed))
      return send(400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Batching not supported" },
      });
    const header = req.headers[CONNECTOR_HEADER];
    const connectorToken = typeof header === "string" ? header.trim() : undefined;
    const sessionIn = req.headers[MCP_SESSION_HEADER];
    const r = await handleMcp(a, parsed, {
      connectorToken,
      mcpSession: typeof sessionIn === "string" ? sessionIn.trim() : undefined,
      onSession: (id) => {
        session = id;
      },
      stream,
    });
    if (!r) {
      if (streaming) return send(200, null);
      res.writeHead(202, sessionHeader());
      res.end();
      return;
    }
    send(200, r);
  },
);
