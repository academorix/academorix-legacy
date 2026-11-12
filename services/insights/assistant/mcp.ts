import { createHash, randomBytes } from "node:crypto";
import { coded } from "../../lib/errors";
import type { IncomingMessage } from "node:http";

import { formatMoney, money } from "@academorix/domain";
import { api } from "encore.dev/api";
import { ai, commerce, people, scheduling } from "~encore/clients";
import { getAuthData } from "~encore/auth";

import type { AuthData } from "../../lib/auth-data";
import { mcpConfirmations } from "./cache";
import { callerIsMinorAthlete, MINOR_AI_OFF } from "./minors";
import { aiAllowedAthletes, AI_CONSENT_MISSING } from "./ai-consent";
import { billingFacts, familyNames } from "./context";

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
 * token (15 minutes, this person only, these exact arguments). The client shows the preview,
 * asks the person, and calls again with the token; only then does the write run, through the
 * same endpoint and idempotency the app uses. Reads copy the assistant's allow-list
 * (`billingFacts`): children by first name, no payer / lot / card ids. Writes answer only the
 * booking's id, status and cancel time, and need the child's AI consent like the reads (C9).
 * Nothing is stored except the pending confirmation.
 */

export const MCP_PROTOCOL_VERSION = "2025-06-18";
/** JSON-RPC error code when Academorix AI is off (platform or academy switch). */
export const MCP_AI_OFF = -32003;
const MAX_BODY = 64 * 1024;
const CONFIRM_MS = 15 * 60_000;

interface RpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

type RpcResponse =
  | { jsonrpc: "2.0"; id: string | number | null; result: unknown }
  | { jsonrpc: "2.0"; id: string | number | null; error: { code: number; message: string } };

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
      "Book a session for a child. The first call returns a preview and a confirmationToken; show the preview to the person and call again with the token only after they say yes.",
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
      "Cancel a session booking. Before the deadline the session comes back; after it the academy's late-cancel rule applies. The first call returns a preview and a confirmationToken; call again with it only after the person says yes.",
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
const toolError = (t: string): ToolResult => ({
  content: [{ type: "text", text: t }],
  isError: true,
});

const arg = (args: Record<string, unknown>, k: string): string | undefined => {
  const v = args[k];
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};

/** The arguments a confirmation is bound to: everything but the token, keys sorted. */
const canonicalArgs = (args: Record<string, unknown>) =>
  JSON.stringify(
    Object.keys(args)
      .filter((k) => k !== "confirmationToken" && args[k] !== undefined)
      .sort()
      .map((k) => [k, args[k]]),
  );

async function askToConfirm(
  a: AuthData & { tenantID: string; userID: string },
  tool: ToolName,
  args: Record<string, unknown>,
  preview: string,
  structured: unknown,
): Promise<ToolResult> {
  const token = randomBytes(18).toString("base64url");
  await mcpConfirmations.set(
    { tenant: a.tenantID, user: a.userID, token },
    { tool, args: canonicalArgs(args), expiresAt: Date.now() + CONFIRM_MS },
  );
  return text(
    `${preview}\n\nNothing has changed yet. Ask the person to confirm, then call ${tool} again with the same arguments and confirmationToken "${token}". The token works once, for 15 minutes.`,
    { preview: structured, confirmationToken: token, needsConfirmation: true },
  );
}

/** A valid, unused token for exactly these arguments — consumed on success. */
async function consumeConfirmation(
  a: AuthData & { tenantID: string; userID: string },
  tool: ToolName,
  args: Record<string, unknown>,
): Promise<string | null> {
  const token = arg(args, "confirmationToken");
  if (!token) return null;
  const key = { tenant: a.tenantID, user: a.userID, token };
  const found = await mcpConfirmations.get(key).catch(() => undefined);
  if (!found || found.tool !== tool || found.expiresAt < Date.now()) return null;
  if (found.args !== canonicalArgs(args)) return null;
  await mcpConfirmations.delete(key).catch(() => undefined);
  return token;
}

/** The write's Idempotency-Key, derived from the single-use token: a retried call replays. */
const writeKey = (token: string) =>
  `mcp-${createHash("sha256").update(token).digest("hex").slice(0, 40)}`;

/** The parts of scheduling's booking quote the preview reads. */
interface QuoteForText {
  funded: boolean;
  quote: {
    source: string;
    reason: string | null;
    units: number;
    amountMinor: number | null;
    currency: string | null;
    remainingAfter: number;
    cancelDeadline: string;
    listMinor: number | null;
    promotionMessage: string | null;
  } | null;
}

const quoteText = (q: QuoteForText) => {
  if (!q.funded || !q.quote)
    return "This academy takes bookings without session credits: booking only takes a place.";
  const c = q.quote;
  const deadline = `Cancel before ${c.cancelDeadline} to get it back.`;
  if (c.source === "none")
    return c.reason === "payg_not_allowed"
      ? "No plan sessions or credits cover it; it can be booked pay-as-you-go only if the payer agrees."
      : "No plan sessions or credits cover this session, and it can't be paid as you go.";
  if (c.source === "payg" && c.amountMinor !== null && c.currency) {
    const parts = [`Pay as you go: ${formatMoney(money(c.amountMinor, c.currency))}`];
    if (c.listMinor !== null && c.listMinor !== c.amountMinor)
      parts.push(`(list ${formatMoney(money(c.listMinor, c.currency))})`);
    if (c.promotionMessage) parts.push(`— code not applied: ${c.promotionMessage}`);
    return `${parts.join(" ")}. ${deadline}`;
  }
  return `Paid from ${c.source === "allowance" ? "the plan's sessions" : "credits"}: ${c.units} session${c.units === 1 ? "" : "s"}, ${c.remainingAfter} left after. ${deadline}`;
};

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
      return text(JSON.stringify(facts.children), { children: facts.children });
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
      const list = n ? facts.invoices.filter((i) => i.number === n) : facts.invoices;
      if (n && !list.length)
        return toolError(
          inv.invoices.some((i) => i.number === n)
            ? AI_CONSENT_MISSING
            : `No invoice ${n} for this payer.`,
        );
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
      const paygAuthorized = args.paygAuthorized === true;
      const promoCode = arg(args, "promoCode");
      const q = await scheduling.sessionBookingQuote(
        { id: sessionId, athleteId, paygAuthorized, ...(promoCode ? { promoCode } : {}) },
        as,
      );
      if (name === "booking_quote") return text(quoteText(q), q);
      const token = await consumeConfirmation(a, "book_session", args);
      if (!token)
        return askToConfirm(a, "book_session", args, `Book this session? ${quoteText(q)}`, q);
      const b = await scheduling.bookSession(
        {
          idempotencyKey: writeKey(token),
          id: sessionId,
          athleteId,
          paygAuthorized,
          promoCode: promoCode ?? null,
        },
        as,
      );
      return text(`Booked (${b.id}).`, writeResult(b));
    }
    case "cancel_booking": {
      const bookingId = arg(args, "bookingId");
      if (!bookingId) return toolError("bookingId is required.");
      // C9: no cancel through an outside AI assistant for a child without AI consent. Checked on
      // every call, so the preview is never shown and an earlier token cancels nothing once the
      // consent is gone. Someone else's booking answers not_found before any consent is read.
      const { athleteId } = await scheduling.sessionBookingAthlete({ id: bookingId }, as);
      if (!(await aiAllowedAthletes([athleteId], a)).has(athleteId))
        return toolError(AI_CONSENT_MISSING);
      const token = await consumeConfirmation(a, "cancel_booking", args);
      if (!token)
        return askToConfirm(
          a,
          "cancel_booking",
          args,
          "Cancel this booking? Before its cancellation deadline the session comes back; after it the academy's late-cancel rule applies.",
          { bookingId },
        );
      const b = await scheduling.cancelSessionBooking(
        { idempotencyKey: writeKey(token), id: bookingId },
        as,
      );
      return text(`Cancelled (${b.id}).`, writeResult(b));
    }
    default:
      throw new RpcError(-32602, `Unknown tool: ${name}`);
  }
}

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * One JSON-RPC message → its response (null for a notification). Product errors from a tool
 * (not found, refused, permission) come back as a tool result with `isError`, as MCP expects.
 */
export async function handleMcp(a: AuthData, msg: RpcRequest): Promise<RpcResponse | null> {
  const id = msg.id ?? null;
  const isNotification = msg.id === undefined;
  try {
    if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string")
      throw new RpcError(-32600, "Invalid request");
    if (!a.tenantID || !a.userID) throw new RpcError(-32001, "Sign in to an academy first");
    const caller = a as AuthData & { tenantID: string; userID: string };
    // DPIA C11: the billing tools are Academorix AI, so they obey the platform kill switch and
    // the academy's own switch like every other AI surface (checked on every message).
    if (msg.method !== "ping" && !msg.method.startsWith("notifications/")) {
      const on = await ai.availability({ authData: a });
      if (!on.on) throw new RpcError(MCP_AI_OFF, on.message ?? "Academorix AI is turned off");
      // DPIA C10: no AI for athletes under 18, whatever the switches say.
      if (await callerIsMinorAthlete(a)) throw new RpcError(MCP_AI_OFF, MINOR_AI_OFF);
    }
    let result: unknown;
    switch (msg.method) {
      case "initialize":
        result = {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "academorix-billing", version: "1.0.0" },
          instructions:
            "Billing tools for one family at one academy. Never book or cancel without the person's explicit yes: call the write tool, show its preview, and only then call it again with the confirmationToken.",
        };
        break;
      case "ping":
        result = {};
        break;
      case "tools/list":
        result = { tools: MCP_TOOLS };
        break;
      case "tools/call": {
        const name = msg.params?.name;
        if (typeof name !== "string") throw new RpcError(-32602, "params.name is required");
        const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
        if (typeof args !== "object" || Array.isArray(args))
          throw new RpcError(-32602, "params.arguments must be an object");
        try {
          result = await callTool(caller, name, args);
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
    return { jsonrpc: "2.0", id, error: { code: err.code, message: err.message } };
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
    const send = (status: number, body: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, no-store",
      });
      res.end(body === null ? "" : JSON.stringify(body));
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
    const r = await handleMcp(a, parsed as RpcRequest);
    if (!r) {
      res.writeHead(202);
      res.end();
      return;
    }
    send(200, r);
  },
);
