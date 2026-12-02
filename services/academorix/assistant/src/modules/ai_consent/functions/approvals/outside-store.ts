import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { stricterApprovalMode } from "@academorix/domain";
import type { InferEntity } from "@mikro-orm/core";
import { config, identity, notifications, settings } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { recordAudit } from "../../../assistant/functions/audit-publish.function";
import {
  dropConfirmation,
  pressConfirmation,
  type ConfirmBinding,
} from "../../../chat/services/confirmations.service";
import { AssistantOutsideApprovalRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { policyApprovalModeFor } from "../policy/store";
import {
  elicitationAnswerOf,
  elicitationIdShape,
  elicitationParams,
  mcpSessionIdShape,
  newElicitationId,
  newMcpSessionId,
  type RpcResponseMessage,
} from "./elicitation-rule";
import { elicitations, mcpSessions, outsideApprovalTokens } from "./outside-cache";
import {
  ELICITATION_MS,
  OUTSIDE_APPROVAL_KEEP_MS,
  OUTSIDE_APPROVAL_MODE_KEY,
  OUTSIDE_APPROVAL_NOTICE,
  acceptedSource,
  boundedPreview,
  channelButtonHash,
  newChannelButtonId,
  outsideApprovalExpiry,
  outsidePressVerdict,
  outsidePreviewHash,
  parseOutsideApprovalMode,
  requesterKey,
  sessionKeyShape,
  tokenHash,
  type OutsideApprovalMode,
  type OutsidePress,
  type OutsidePreview,
  type OutsideRequester,
  type OutsideVerdict,
} from "./outside-rule";

/*
 * The store and wiring of approvals for writes an outside assistant asks for (ACA-2723):
 * assistant_outside_approvals (23_outside_approvals.up.sql, RLS by the caller's academy), the
 * confirmation store (confirmations.ts: only `pressConfirmation` makes a confirmation approved),
 * the short-lived keys in outside-cache.ts, the academy's mode (`ai.approvals.mode`, read on the
 * server at every request and press), the "waiting for your approval" notice and the audit log.
 * The checks are outside-rule.ts's; nothing here decides on its own.
 *
 *   openOutsideApproval        mcp.ts, when a write tool previews: one pending row + the notice
 *   approveOutside             a press: the app's card (outside-api.ts), the host's elicitation form
 *                              (answerElicitation), a channel button (ACA-2724's sets, w6 join),
 *                              which counts only with the id `issueOutsideChannelButton` gave
 *   issueOutsideChannelButton  a single-use button id for one pending approval (stored as a hash)
 *   declineOutside             the person said no: the confirmation is dropped
 *   answerElicitation          the host's JSON-RPC answer to `elicitation/create`
 *   awaitOutsideDecision       the tool call's wait on the person, bounded
 *
 * Everything sits behind the flag `ai.approvals.outside` (off in every environment, out of every
 * all-on list). The academy is always the caller's (AGENTS.md rule 10): the row is read under RLS
 * for the caller's tenant and must be the caller's own; no request names a tenant.
 *
 * Where the confirmation token lives: Postgres keeps only its SHA-256 (`token_hash`). The press
 * needs the token itself to mark the confirmation approved, so the cache keeps it for as long as
 * the confirmation lives, at most 15 minutes (`outsideApprovalTokens`, outside-cache.ts), deleted
 * on the decision; the confirmation store already holds the same token as its own key for the
 * same time (cache.ts `confirmations`). Neither is ever returned to the app, logged or audited.
 */

type Caller = AuthData & { tenantID: string; userID: string };
type Row = InferEntity<typeof AssistantOutsideApprovalRow>;

/** The flag: off in every environment and out of every all-on list. */
export const OUTSIDE_APPROVALS_FLAG = "ai.approvals.outside";

/** Whether approvals for outside assistants are on for this academy (a failed read = off). */
export async function outsideApprovalsOn(a: AuthData): Promise<boolean> {
  return config
    .capabilityFlag({ key: OUTSIDE_APPROVALS_FLAG }, { authData: a })
    .then((r) => r.on === true)
    .catch(() => false);
}

/**
 * The academy's approval mode, read as the academy on every request and press: its own setting,
 * held to the stricter of that and the academy's AI policy in effect (ACA-2744, with its
 * organization's ceiling; never more open). A failed read of either = at most the strict app_only.
 */
export async function outsideApprovalMode(a: Caller): Promise<OutsideApprovalMode> {
  let mode: OutsideApprovalMode;
  try {
    const { entries } = await settings.tenantValuesInternal({
      tenantId: a.tenantID,
      prefix: "ai.", // a module prefix (the endpoint refuses a longer one); the key is picked below
    });
    mode = parseOutsideApprovalMode(
      entries.find((e) => e.key === OUTSIDE_APPROVAL_MODE_KEY)?.value,
    );
  } catch {
    mode = "app_only";
  }
  try {
    const policy = await policyApprovalModeFor(a);
    return policy === null ? mode : stricterApprovalMode(mode, policy);
  } catch {
    return stricterApprovalMode(mode, "app_only");
  }
}

const scopePath = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";
const person = (a: Caller) => ({ tenant: a.tenantID, user: a.userID });

async function audit(
  a: Caller,
  action: "requested" | "approved" | "declined" | "refused",
  id: string,
  tool: string,
  fields: Record<string, string>,
): Promise<void> {
  await recordAudit(a, a.tenantID, {
    action: `assistant.outside_approval_${action}`,
    scopePath: scopePath(a),
    target: { type: "ai_outside_approval", id, label: tool },
    // Ids, the tool, the control and the outcome only: never the card, the token or a name.
    changes: [
      { field: "tool", after: tool, class: "internal" },
      ...Object.entries(fields).map(([field, after]) => ({ field, after, class: "internal" })),
    ],
  }).catch(() => undefined);
}

// --- open ------------------------------------------------------------------------------------------

export interface OpenOutsideApproval {
  tool: string;
  /** The confirmation token the outside assistant holds (stored only as its hash). */
  token: string;
  tokenExpiresAt: number;
  binding: ConfirmBinding;
  preview: OutsidePreview;
  requester: OutsideRequester;
  /**
   * The key of the session the asking message came on (`OutsideStanding.askerSession`): that
   * session never presses this approval in Academorix (ACA-2723 D8).
   */
  askerSession?: string | null;
  clientName: string | null;
  /** An OAuth grant asked: the press in the app proves a fresh factor where the policy says so. */
  oauthGrantId?: string | null;
  /** The connection's policy marks writes (ACA-2715): the host's form can't approve. */
  stepUpRequired?: boolean;
}

export interface OpenedOutsideApproval {
  id: string;
  previewHash: string;
  expiresAt: number;
  requester: string;
  preview: OutsidePreview;
}

/** One pending approval for a write an outside assistant previewed, and the notice to the person. */
export async function openOutsideApproval(
  a: Caller,
  i: OpenOutsideApproval,
  now = Date.now(),
): Promise<OpenedOutsideApproval> {
  const preview = boundedPreview(i.preview);
  const previewHash = outsidePreviewHash({
    tool: i.tool,
    args: i.binding.args,
    subject: i.binding.subject,
    preview,
  });
  const expiresAt = outsideApprovalExpiry(now, i.tokenExpiresAt);
  const requester = requesterKey(i.requester);
  const id = newPublicId("aiOutsideApproval");
  await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
    // The sweep and member erasure visit every academy listed here.
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", a.tenantID)],
    );
    em.create(AssistantOutsideApprovalRow, {
      id,
      tenantId: a.tenantID,
      userId: a.userID,
      channel: "mcp",
      tool: i.tool,
      clientName: i.clientName ? [...i.clientName].slice(0, 120).join("") : null,
      requester,
      askerSession: sessionKeyShape(i.askerSession) ? i.askerSession : null,
      oauthGrantId: i.oauthGrantId ?? null,
      stepUpRequired: i.stepUpRequired === true,
      channelButtonHash: null,
      tokenHash: tokenHash(i.token),
      previewHash,
      previewTitle: preview.title,
      previewLines: [...preview.lines],
      previewAmountMinor: preview.amount?.amountMinor ?? null,
      previewCurrency: preview.amount?.currency ?? null,
      state: "pending",
      decidedSource: null,
      createdAt: new Date(now),
      expiresAt: new Date(expiresAt),
      decidedAt: null,
    });
    await em.flush();
  });
  await outsideApprovalTokens.set(
    { ...person(a), approval: id },
    { token: i.token, expiresAt: i.tokenExpiresAt },
  );
  await audit(a, "requested", id, i.tool, { channel: "mcp" });
  // The push and the inbox item say only that something waits: never the card or a child's name.
  // The notifications service renders them in the person's language (family-copy.ts).
  const copy = OUTSIDE_APPROVAL_NOTICE;
  const base = {
    category: "account",
    kind: "ai_approval_waiting",
    recipientUserId: a.userID,
    data: { approvalId: id, expiresAt: new Date(expiresAt).toISOString() },
    title: copy.title,
    body: copy.body,
  };
  await notifications
    .emitIntents(
      {
        intents: [
          { ...base, dedupeKey: `ai-approval:${id}:inbox`, channels: ["in_app"] },
          { ...base, dedupeKey: `ai-approval:${id}:push`, channels: ["push"] },
        ],
      },
      { authData: a },
    )
    .catch(() => undefined);
  return { id, previewHash, expiresAt, requester, preview };
}

// --- read ------------------------------------------------------------------------------------------

export interface OutsideApprovalView {
  id: string;
  tool: string;
  channel: string;
  clientName: string | null;
  preview: OutsidePreview | null;
  previewHash: string | null;
  state: "pending" | "approved" | "declined" | "expired";
  needsStepUp: boolean;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

const STATES = ["pending", "approved", "declined", "expired"] as const;

function view(r: Row, now: number): OutsideApprovalView {
  const stored = STATES.find((s) => s === r.state) ?? "expired";
  const state = stored === "pending" && r.expiresAt.getTime() <= now ? "expired" : stored;
  const open = state === "pending";
  return {
    id: r.id,
    tool: r.tool,
    channel: r.channel,
    clientName: r.clientName ?? null,
    preview:
      open && r.previewTitle
        ? {
            title: r.previewTitle,
            lines: [...(r.previewLines ?? [])],
            amount:
              r.previewAmountMinor !== null &&
              r.previewAmountMinor !== undefined &&
              r.previewCurrency
                ? { amountMinor: r.previewAmountMinor, currency: r.previewCurrency }
                : null,
          }
        : null,
    previewHash: open ? r.previewHash : null,
    state,
    needsStepUp: r.oauthGrantId !== null && r.oauthGrantId !== undefined,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
  };
}

/** The row when the id is well formed and the caller's own; null otherwise (never another's). */
async function ownRow(a: Caller, id: string): Promise<Row | null> {
  if (typeof id !== "string" || !tryFromPublicId("aiOutsideApproval", id)) return null;
  return withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.findOne(AssistantOutsideApprovalRow, { id, userId: a.userID }),
  );
}

/** The person's own approvals still waiting (at most 50, newest first). */
export async function listOutsideApprovals(
  a: Caller,
  now = Date.now(),
): Promise<OutsideApprovalView[]> {
  const rows = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.find(
      AssistantOutsideApprovalRow,
      { userId: a.userID, state: "pending", expiresAt: { $gt: new Date(now) } },
      { orderBy: { createdAt: "desc" }, limit: 50 },
    ),
  );
  return rows.map((r) => view(r, now));
}

/** One of the person's own approvals, in any state; null when it isn't theirs. */
export async function getOutsideApproval(
  a: Caller,
  id: string,
  now = Date.now(),
): Promise<OutsideApprovalView | null> {
  const r = await ownRow(a, id);
  return r ? view(r, now) : null;
}

// --- decide ----------------------------------------------------------------------------------------

export type OutsideDecision =
  | { outcome: "approved" | "declined"; approval: OutsideApprovalView }
  | { outcome: "refused"; reason: OutsideVerdict | "token_gone" };

/** A press as the callers hand it in (the mode and the person are read here, never taken from them). */
export type OutsidePressInput = Omit<OutsidePress, "userId" | "mode">;

const facts = (r: Row) => ({
  userId: r.userId,
  state: r.state,
  expiresAt: r.expiresAt.getTime(),
  previewHash: r.previewHash,
  requester: r.requester,
  askerSession: r.askerSession ?? null,
  stepUpRequired: r.stepUpRequired === true,
  channelButtonHash: r.channelButtonHash ?? null,
});

const cleared = {
  previewTitle: null,
  previewLines: null,
  previewAmountMinor: null,
  previewCurrency: null,
  channelButtonHash: null,
};

/**
 * Approve the person's own pending approval from an accepted control, once. The write itself still
 * runs only when the outside assistant calls again with the same arguments and the token: this
 * records the press (`pressConfirmation`) on exactly that confirmation.
 */
export async function approveOutside(
  a: Caller,
  id: string,
  p: OutsidePressInput,
  now = Date.now(),
): Promise<OutsideDecision> {
  const row = await ownRow(a, id);
  const mode = await outsideApprovalMode(a);
  const verdict = outsidePressVerdict(
    row ? facts(row) : null,
    { ...p, userId: a.userID, mode },
    now,
  );
  const source = acceptedSource(p.source);
  if (!row) return { outcome: "refused", reason: verdict };
  if (verdict !== "ok" || !source) {
    await audit(a, "refused", row.id, row.tool, {
      source: String(source ?? "refused"),
      reason: verdict,
    });
    return { outcome: "refused", reason: verdict };
  }
  // An OAuth grant asked: where the academy's sign-in policy marks writes, the pressing session must
  // have proved a fresh factor (ACA-2715). Throws step_up_required for the app to ask "Confirm it's you".
  if (row.oauthGrantId && (source === "in_app_press" || source === "out_of_band_push"))
    await identity.oauthWriteStepUp({ grantId: row.oauthGrantId }, { authData: a });
  const key = { ...person(a), approval: row.id };
  const held = await outsideApprovalTokens.get(key).catch(() => undefined);
  if (!held || held.expiresAt <= now || tokenHash(held.token) !== row.tokenHash) {
    await audit(a, "refused", row.id, row.tool, { source, reason: "token_gone" });
    return { outcome: "refused", reason: "token_gone" };
  }
  // One statement: of two presses racing (the form and the card), only one takes the row.
  const taken = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.nativeUpdate(
      AssistantOutsideApprovalRow,
      {
        id: row.id,
        userId: a.userID,
        state: "pending",
        expiresAt: { $gt: new Date(now) },
        previewHash: row.previewHash,
        // A channel button's id is single use: the take needs the same issued button.
        ...(source === "channel_button" ? { channelButtonHash: row.channelButtonHash } : {}),
      },
      { state: "approved", decidedSource: source, decidedAt: new Date(now), ...cleared },
    ),
  );
  if (taken !== 1) {
    await audit(a, "refused", row.id, row.tool, { source, reason: "closed" });
    return { outcome: "refused", reason: "closed" };
  }
  if (!(await pressConfirmation(a, held.token, source))) {
    // The confirmation is gone (expired or used): nothing can run, and the row says so.
    await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
      em.nativeUpdate(
        AssistantOutsideApprovalRow,
        { id: row.id, state: "approved" },
        { state: "expired", decidedSource: null },
      ),
    );
    await outsideApprovalTokens.delete(key).catch(() => undefined);
    await audit(a, "refused", row.id, row.tool, { source, reason: "token_gone" });
    return { outcome: "refused", reason: "token_gone" };
  }
  await outsideApprovalTokens.delete(key).catch(() => undefined);
  await audit(a, "approved", row.id, row.tool, { source });
  const after = await ownRow(a, row.id);
  return { outcome: "approved", approval: after ? view(after, now) : view(row, now) };
}

/**
 * The person declined their own pending approval (from the card or the host's form): the
 * confirmation is dropped, so the outside assistant's token can never run. Same checks as a press,
 * except the card's hash (a no is never harmful).
 */
export async function declineOutside(
  a: Caller,
  id: string,
  p: Omit<OutsidePressInput, "previewHash">,
  now = Date.now(),
): Promise<OutsideDecision> {
  const row = await ownRow(a, id);
  if (!row) return { outcome: "refused", reason: "not_found" };
  const mode = await outsideApprovalMode(a);
  // A no is honoured even where the academy switched outside writes off since.
  const verdict = outsidePressVerdict(
    facts(row),
    {
      ...p,
      previewHash: row.previewHash,
      userId: a.userID,
      mode: mode === "off" ? "app_only" : mode,
    },
    now,
  );
  const source = acceptedSource(p.source);
  if ((verdict !== "ok" && verdict !== "mode_refused") || !source) {
    await audit(a, "refused", row.id, row.tool, {
      source: String(source ?? "refused"),
      reason: verdict,
    });
    return { outcome: "refused", reason: verdict };
  }
  const taken = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.nativeUpdate(
      AssistantOutsideApprovalRow,
      { id: row.id, userId: a.userID, state: "pending", expiresAt: { $gt: new Date(now) } },
      { state: "declined", decidedSource: source, decidedAt: new Date(now), ...cleared },
    ),
  );
  if (taken !== 1) return { outcome: "refused", reason: "closed" };
  const key = { ...person(a), approval: row.id };
  const held = await outsideApprovalTokens.get(key).catch(() => undefined);
  if (held) await dropConfirmation(a, held.token);
  await outsideApprovalTokens.delete(key).catch(() => undefined);
  await audit(a, "declined", row.id, row.tool, { source });
  const after = await ownRow(a, row.id);
  return { outcome: "declined", approval: after ? view(after, now) : view(row, now) };
}

// --- channel buttons -------------------------------------------------------------------------------

/**
 * A single-use button id for one of the person's own pending approvals (ACA-2724's channel sets
 * put it in the reply button's payload, w6 join). Stored only as its hash; a new button replaces
 * the last one; the decision clears it. A channel press counts only with this id
 * (`outsidePressVerdict`), so `approveOutside` from a channel never trusts its caller alone. Null
 * when the approval is not the caller's own, is decided or has expired.
 */
export async function issueOutsideChannelButton(
  a: Caller,
  id: string,
  now = Date.now(),
): Promise<{ buttonId: string; previewHash: string; expiresAt: number } | null> {
  const row = await ownRow(a, id);
  if (!row || row.state !== "pending" || row.expiresAt.getTime() <= now) return null;
  const buttonId = newChannelButtonId();
  const set = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.nativeUpdate(
      AssistantOutsideApprovalRow,
      { id: row.id, userId: a.userID, state: "pending", expiresAt: { $gt: new Date(now) } },
      { channelButtonHash: channelButtonHash(buttonId) },
    ),
  );
  if (set !== 1) return null;
  return { buttonId, previewHash: row.previewHash, expiresAt: row.expiresAt.getTime() };
}

// --- elicitation -----------------------------------------------------------------------------------

/** The `elicitation/create` request for one opened approval (its id is single use and short-lived). */
export async function startElicitation(
  a: Caller,
  opened: OpenedOutsideApproval,
  now = Date.now(),
): Promise<{ id: string; params: ReturnType<typeof elicitationParams> }> {
  const id = newElicitationId();
  await elicitations.set(
    { ...person(a), elicitation: id },
    {
      approvalId: opened.id,
      previewHash: opened.previewHash,
      requester: opened.requester,
      expiresAt: Math.min(now + ELICITATION_MS, opened.expiresAt),
    },
  );
  return { id, params: elicitationParams(opened.preview) };
}

/**
 * The host's answer to an elicitation, on the connection that was asked (`requester`): approve on
 * accept with the tick, decline on decline; a dismissal leaves the approval waiting in Academorix.
 * The elicitation id is taken (deleted) by the first answer, so a replay finds nothing.
 */
export async function answerElicitation(
  a: Caller,
  msg: RpcResponseMessage,
  requester: string,
  now = Date.now(),
): Promise<"approved" | "declined" | "ignored"> {
  if (!elicitationIdShape(msg.id)) return "ignored";
  const rec = await elicitations
    .getAndDelete({ ...person(a), elicitation: msg.id })
    .catch(() => undefined);
  if (!rec || rec.expiresAt <= now) return "ignored";
  if (rec.requester !== requester) {
    // Another connection answered someone's form: never counts (the record is gone now too).
    return "ignored";
  }
  const answer = elicitationAnswerOf(msg);
  if (answer === "approve") {
    const d = await approveOutside(
      a,
      rec.approvalId,
      { source: "elicitation", requester, previewHash: rec.previewHash },
      now,
    );
    return d.outcome === "approved" ? "approved" : "ignored";
  }
  if (answer === "decline") {
    const d = await declineOutside(a, rec.approvalId, { source: "elicitation", requester }, now);
    return d.outcome === "declined" ? "declined" : "ignored";
  }
  return "ignored";
}

/**
 * Wait on the person's decision for one approval (the form or the card), at most until `until`.
 * Reads only; `sleep` and `tick` are injected (tests; the stream's keep-alive).
 */
export async function awaitOutsideDecision(
  a: Caller,
  approvalId: string,
  o: { until: number; sleep: (ms: number) => Promise<void>; tick?: () => void; now?: () => number },
): Promise<"approved" | "declined" | "timeout"> {
  const now = o.now ?? Date.now;
  for (;;) {
    const r = await ownRow(a, approvalId);
    if (!r) return "timeout";
    if (r.state === "approved") return "approved";
    if (r.state === "declined") return "declined";
    if (r.state !== "pending" || r.expiresAt.getTime() <= now() || now() >= o.until)
      return "timeout";
    o.tick?.();
    await o.sleep(1_500);
  }
}

// --- MCP sessions ----------------------------------------------------------------------------------

/** An MCP session id for a client that declared its capabilities at `initialize`. */
export async function openMcpSession(
  a: Caller,
  requester: string,
  elicitation: boolean,
): Promise<string> {
  const id = newMcpSessionId();
  await mcpSessions.set({ ...person(a), session: id }, { elicitation, requester });
  return id;
}

/** Whether this MCP session is the caller's, on this connection, and declared elicitation. */
export async function mcpSessionElicits(
  a: Caller,
  sessionId: unknown,
  requester: string,
): Promise<boolean> {
  if (!mcpSessionIdShape(sessionId)) return false;
  const s = await mcpSessions.get({ ...person(a), session: sessionId }).catch(() => undefined);
  return !!s && s.requester === requester && s.elicitation === true;
}

// --- housekeeping ----------------------------------------------------------------------------------

/** Hourly: waiting approvals past their expiry lose their card; every row goes 30 days after expiry. */
export async function sweepOutsideApprovals(
  now = Date.now(),
): Promise<{ expired: number; deleted: number }> {
  const orm = await getOrm();
  const tenants = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  let expired = 0;
  let deleted = 0;
  for (const t of tenants) {
    const tenantID = toPublicId("tenant", t.tenant_id);
    await withTenant(orm, { tenantID }, async (em) => {
      expired += await em.nativeUpdate(
        AssistantOutsideApprovalRow,
        { state: "pending", expiresAt: { $lte: new Date(now) } },
        { state: "expired", decidedAt: new Date(now), ...cleared },
      );
      deleted += await em.nativeDelete(AssistantOutsideApprovalRow, {
        expiresAt: { $lt: new Date(now - OUTSIDE_APPROVAL_KEEP_MS) },
      });
    });
  }
  return { expired, deleted };
}
