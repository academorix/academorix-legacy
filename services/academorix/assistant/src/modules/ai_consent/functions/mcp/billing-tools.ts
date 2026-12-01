import type { AiConnectorAreaScope, AiPermissionId } from "@academorix/domain";
import { commerce, people, scheduling } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { AI_CONSENT_MISSING, aiAllowedAthletes } from "../ai-consent.function";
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
} from "../../../agent/functions/billing.function";
import {
  ELICITATION_WAIT_MS,
  elicitationAllowed,
  OUTSIDE_DECLINED,
  OUTSIDE_WRITES_OFF,
  requesterKey,
  type McpOAuthStanding,
  type OutsideApprovalMode,
  type OutsidePreview,
  type OutsideStanding,
} from "../approvals/outside-rule";
import {
  awaitOutsideDecision,
  mcpSessionElicits,
  openOutsideApproval,
  outsideApprovalMode,
  outsideApprovalsOn,
  startElicitation,
} from "../approvals/outside-store";
import { canonicalArgs, type ConfirmBinding } from "../../../chat/functions/confirm-rule.function";
import {
  CONFIRM_UNAVAILABLE,
  confirmationState,
  consumeConfirmation,
  isConfirmationUnavailable,
  issueConfirmation,
  type ConfirmedWrite,
} from "../../../chat/services/confirmations.service";
import { billingFacts, familyNames } from "../../../assistant/functions/context.function";
import { APPROVE_IN_ACADEMORIX } from "../security/approval-source";
import { guardModelFacts } from "../security/tool-output";
import type { JsonSchemaObject, McpToolDef } from "./catalogue";
import { INVALID_PARAMS, RpcError, toolError, toolText, type ToolResult } from "./protocol";

/*
 * The hand-written billing tools (spec 058 E.42), moved here from mcp.ts by ACA-2725 and served by
 * both the OAuth MCP server (server.ts) and the session endpoint it replaces (legacy.ts, retired by
 * ACA-2726). Every tool calls the product's endpoints AS THE PERSON, with the same answers and
 * permission checks as the app:
 *
 *   child_balances    each child's sessions left, reservations and deadlines   (read)
 *   explain_charges   the payer's invoices with their lines, or one by number  (read)
 *   booking_quote     what would pay for a session booking, before booking     (read)
 *   book_session      book a session for a child                               (write)
 *   cancel_booking    cancel a session booking                                 (write)
 *
 * Writes never run on the first call: the tool answers a preview and a single-use confirmation
 * token (15 minutes, this person only, these exact arguments, this resolved write). The model holds
 * that token, so it approves nothing (threat SA, apps/academorix/docs/src/internal/security/threat-model-ai-surface.md): the
 * write runs only after the person approved it from a control the model can't operate
 * (`pressConfirmation`: the in-app approval, an elicitation form, a channel button; ACA-2723 /
 * ACA-2724), and the client then calls again with the token. Until that press a second call answers
 * "still waiting" and nothing changes. The confirmations are the chat agent's (confirmations.ts);
 * the writes and their previews are agent/tools/billing.ts, shared too.
 *
 * Approvals the model can't fake (ACA-2723, `ai.approvals.outside`; off = exactly the above): a
 * write's preview also opens one pending approval bound to that exact preview
 * (approvals/outside-*.ts) for whoever asks (`CallContext.standing`: an OAuth grant on the MCP
 * server, a connector grant or the person's own session on the session endpoint). The person
 * approves it in Academorix (the console's `/ai/approvals` card or the app's, never from the asking
 * credential), or, where the academy's mode (`ai.approvals.mode`, read on the server) allows it, no
 * write step-up applies and the call has an event stream (the session endpoint only; the OAuth
 * server answers one JSON body per POST), in the host's elicitation form: the call then waits up to
 * two minutes for the person and, once they approved, runs the write in the same call. Mode `off`:
 * outside assistants make no changes (no preview token is issued).
 *
 * Reads copy the assistant's allow-list (`billingFacts`): children by first name, no payer / lot /
 * card ids, and only children with an AI "yes" (C9). Writes answer only the booking's id, status
 * and cancel time. Every result passes `guardModelFacts` (no free text written by others, no hidden
 * characters, pages of at most 50 rows).
 */

type Caller = AuthData & { tenantID: string; userID: string };

const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;

/** The billing tools' listing (unchanged since spec 058 E.42; the session endpoint lists exactly this). */
export const MCP_TOOLS = [
  {
    name: "child_balances",
    description:
      "Each child's session balance: sessions available and reserved, this cycle's allowance, pack sessions with expiry, and upcoming reservations with their cancellation deadlines.",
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

export type BillingToolName = (typeof MCP_TOOLS)[number]["name"];

/** Each tool's AI permission (the chat agent's billing tools use the same two); every tool has one. */
export const MCP_TOOL_PERMISSION: Readonly<Record<BillingToolName, AiPermissionId>> = {
  child_balances: "billing.read",
  explain_charges: "billing.read",
  booking_quote: "billing.read",
  book_session: "billing.book",
  cancel_booking: "billing.book",
};

/**
 * Each tool's connector scope, an area scope (`@academorix/domain` AI_CONNECTOR_TOOL_SCOPE says the
 * same). Connector grants v2 (ACA-2716) made the area scopes the only ones an OAuth grant holds and
 * what a connector grant's v1 scopes count as in force (billing.read = family.read,
 * bookings.with_confirmation = family.book), so both endpoints check these (ACA-2726 merge).
 */
export const BILLING_TOOL_SCOPE: Readonly<Record<BillingToolName, AiConnectorAreaScope>> = {
  child_balances: "family.read",
  explain_charges: "family.read",
  booking_quote: "family.read",
  book_session: "family.book",
  cancel_booking: "family.book",
};

const TITLES: Readonly<Record<BillingToolName, string>> = {
  child_balances: "Children's session balances",
  explain_charges: "Explain charges",
  booking_quote: "Booking quote",
  book_session: "Book a session",
  cancel_booking: "Cancel a booking",
};

export const isBillingTool = (name: string): name is BillingToolName =>
  MCP_TOOLS.some((t) => t.name === name);

/** A listing's schema as the catalogue's JSON Schema (a fresh copy, never the shared constant). */
function schemaOf(s: (typeof MCP_TOOLS)[number]["inputSchema"]): JsonSchemaObject {
  const properties: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s.properties)) properties[k] = { ...v };
  return {
    type: "object",
    properties,
    ...("required" in s ? { required: [...s.required] } : {}),
    additionalProperties: false,
  };
}

/** The billing tools as catalogue definitions (for guardians: the `family` audience). */
export const BILLING_TOOL_DEFS: readonly McpToolDef[] = MCP_TOOLS.map((t) => ({
  name: t.name,
  title: TITLES[t.name],
  description: t.description,
  inputSchema: schemaOf(t.inputSchema),
  annotations: {
    readOnlyHint: t.annotations.readOnlyHint,
    ...("destructiveHint" in t.annotations
      ? { destructiveHint: t.annotations.destructiveHint }
      : {}),
    openWorldHint: false,
  },
  kind: t.annotations.readOnlyHint ? "read" : "write",
  scope: BILLING_TOOL_SCOPE[t.name],
  permission: MCP_TOOL_PERMISSION[t.name],
  audiences: ["family"],
  optIn: false,
}));

/** Facts as an outside assistant may read them (security/tool-output.ts). */
const guarded = (v: unknown): unknown => guardModelFacts(v).value;

const arg = (args: Record<string, unknown>, k: string): string | undefined => {
  const v = args[k];
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};

/** The preview's first line when the client sent a token that did not confirm (ACA-2893). */
export const TOKEN_NOT_ACCEPTED =
  "That confirmationToken was not accepted: it expired, was already used, or was for other details. Nothing has changed.";

/**
 * ACA-2893: the confirmation store could not hold or check the token (the strict cache is full,
 * or a read failed). A tool error the client can retry; never a preview, never a write.
 */
export const confirmUnavailableResult = (): ToolResult => ({
  content: [{ type: "text", text: CONFIRM_UNAVAILABLE }],
  isError: true,
  structuredContent: { code: "assistant_confirmation_unavailable", retryable: true },
});

/**
 * A tool call's thrown product error as the tool's answer. The confirmation store's refusal
 * (ACA-2893) stays retryable and is never caught into "not confirmed" or a fresh preview.
 */
export const toolErrorOf = (e: unknown): ToolResult =>
  isConfirmationUnavailable(e)
    ? confirmUnavailableResult()
    : toolError(e instanceof Error ? e.message : "The request failed");

/**
 * A pending write as the outside assistant sees it: the preview and the id it waits under. With
 * `notAccepted` (ACA-2893), the token the client sent did not confirm (expired, used, other
 * details): said first, never silently replaced by the fresh preview.
 */
export const waitingResult = (
  token: string,
  message: string,
  structured: unknown,
  notAccepted = false,
): ToolResult =>
  toolText(
    `${notAccepted ? `${TOKEN_NOT_ACCEPTED}\n\n` : ""}${message} confirmationToken "${token}" works once, for 15 minutes.`,
    {
      preview: guarded(structured),
      confirmationToken: token,
      needsConfirmation: true,
      approveIn: "academorix",
      ...(notAccepted ? { tokenNotAccepted: true } : {}),
    },
  );

/** The binding of an MCP write: the channel, the tool, its exact arguments and the resolved write. */
export const mcpBinding = (
  tool: string,
  args: Record<string, unknown>,
  subject: Record<string, unknown>,
): ConfirmBinding => ({
  channel: "mcp",
  tool,
  args: canonicalArgs(args),
  subject: canonicalArgs(subject),
});

/** The call's event stream (the session endpoint's raw response), for an elicitation. */
export interface McpStream {
  /** Open the call's event stream (once) and send one server message; false when it can't. */
  send(message: unknown): boolean;
  /** A keep-alive comment while the person decides. */
  keepAlive(): void;
}

/**
 * The transport around one message. An outside approval's elicitation needs the call's event
 * stream (`stream`) and the MCP session id the client sends back (`mcpSession`); the session
 * endpoint (legacy.ts) sets them, the OAuth server (server.ts) never does (one JSON body per POST).
 */
export interface McpTransport {
  connectorToken?: string;
  /**
   * The OAuth access token's standing, from identity's introspection (never from the request): the
   * grant, its client and the academy's write step-up (ACA-2715). An approval it asks for is bound
   * to the grant, carries the step-up, and is pressed only after `identity.oauthWriteStepUp`. The
   * session endpoint takes no OAuth token, so only tests set it there.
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

/** The asking credential an approval is bound to (null = none: no outside approval is opened). */
export interface CallContext {
  standing: OutsideStanding | null;
  transport: McpTransport;
}

/** No asker known: a write stays at the preview, approved in Academorix only (exactly as before). */
export const NO_CALL_CONTEXT: CallContext = { standing: null, transport: {} };

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Outside approvals for this call: off (null), or on with the academy's mode read now. */
export async function outsidePolicy(
  a: Caller,
  ctx: CallContext,
): Promise<OutsideApprovalMode | null> {
  if (!ctx.standing || !(await outsideApprovalsOn(a))) return null;
  return outsideApprovalMode(a);
}

/**
 * Issues the pending write and answers its preview (the person approves it in Academorix). With
 * outside approvals on it also opens the approval bound to this preview and, where the mode and
 * the connection allow it, asks the host's elicitation form and runs the write once approved.
 */
export async function askToConfirm(
  a: Caller,
  ctx: CallContext,
  mode: OutsideApprovalMode | null,
  tool: string,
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
  // ACA-2893: a store that refuses the token throws here, before any preview is shown (a preview
  // whose token was never stored could not be confirmed).
  const { token, expiresAt } = await issueConfirmation(a, binding);
  // A token the client sent that did not confirm (expired, used, other details) is said, never
  // silently replaced by a fresh preview.
  const sent = arg(args, "confirmationToken") !== undefined;
  const waiting = waitingResult(token, `${preview}\n\n${APPROVE_IN_ACADEMORIX}`, structured, sent);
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
  if (decided === "declined") return toolText(OUTSIDE_DECLINED, { declined: true });
  if (decided === "approved") {
    const yes = await consumeConfirmation(a, token, binding);
    if (yes) return run(yes);
  }
  return waiting;
}

/** The book card the person approves: their child's first name, the session and the quote. */
async function bookingCard(
  a: Caller,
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
async function cancelCard(a: Caller, athleteId: string): Promise<OutsidePreview> {
  const fam = await people.family({ authData: a }).catch(() => null);
  const child = fam?.children.find((c) => c.athlete.id === athleteId)?.athlete.firstName;
  return {
    title: child ? `Cancel ${child}'s booking?` : "Cancel this booking?",
    lines: [CANCEL_PREVIEW],
    amount: null,
  };
}

/**
 * The write's approval for this call: the confirmed write when the presented token is this
 * binding's and the person approved it in Academorix (consumed), `waiting` when they haven't yet,
 * null when there is no such token (a new preview is due).
 */
export async function mcpApproval(
  a: Caller,
  tool: string,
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

/** One billing tool call, as the signed-in person. Product errors are thrown for the caller to map. */
export async function callBillingTool(
  a: Caller,
  name: BillingToolName,
  args: Record<string, unknown>,
  ctx: CallContext = NO_CALL_CONTEXT,
): Promise<ToolResult> {
  const as = { authData: a };
  switch (name) {
    case "child_balances": {
      const ent = await commerce.myEntitlements(as);
      // C9: an outside AI assistant gets only children with AI consent.
      const allowed = await aiAllowedAthletes(
        ent.children.map((c) => c.athleteId),
        a,
      );
      const facts = billingFacts(ent.children, [], allowed).facts;
      const children = guarded(Reflect.get(Object(facts), "children"));
      return toolText(JSON.stringify(children), { children });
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
      const facts = Object(billingFacts(ent.children, inv.invoices, allowed, family).facts);
      const invoices: unknown = Reflect.get(facts, "invoices");
      const list = Array.isArray(invoices) ? invoices : [];
      const withheldRaw: unknown = Reflect.get(facts, "invoicesWithoutAiConsent");
      const withheld = typeof withheldRaw === "number" ? withheldRaw : 0;
      const n = arg(args, "invoiceNumber");
      const matching = n
        ? list.filter((i: unknown) => Reflect.get(Object(i), "number") === n)
        : list;
      if (n && !matching.length)
        return toolError(
          inv.invoices.some((i) => i.number === n)
            ? AI_CONSENT_MISSING
            : `No invoice ${n} for this payer.`,
        );
      const shown = guarded(matching);
      return toolText(JSON.stringify(shown), {
        invoices: shown,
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
      if (name === "booking_quote") return toolText(quoteText(q), guarded(q));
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
        return toolText(`Booked (${b.id}).`, writeResult(b));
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
        return toolText(`Cancelled (${b.id}).`, writeResult(b));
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
    default: {
      const never: never = name;
      throw new RpcError(INVALID_PARAMS, `Unknown tool: ${String(never)}`);
    }
  }
}
