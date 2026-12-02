import type { Money } from "@academorix/domain";
import { api } from "encore.dev/api";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { tenantCaller } from "../../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../../platform/service-kit/errors";
import {
  OUTSIDE_APPROVAL_CLOSED,
  firstPartyPresser,
  inAppSource,
  previewHashShape,
} from "./outside-rule";
import {
  approveOutside,
  declineOutside,
  getOutsideApproval,
  listOutsideApprovals,
  outsideApprovalsOn,
  sweepOutsideApprovals,
  type OutsideApprovalView,
  type OutsideDecision,
} from "./outside-store";

/*
 * The approval card in Academorix for writes an outside assistant asked for (ACA-2723): the
 * console's `/ai/approvals` page and the app's Approvals screen, opened from the list or from the
 * "waiting for your approval" push. Behind `ai.approvals.outside` (off in every environment, out
 * of every all-on list): off = not_found.
 *
 *   GET  /assistant/approvals/requests              the person's own approvals still waiting
 *   GET  /assistant/approvals/requests/:id          one of their own (any state; not_found otherwise)
 *   POST /assistant/approvals/requests/:id/approve  the press, with the hash of the card they saw
 *   POST /assistant/approvals/requests/:id/decline  the person said no (the token is dropped)
 *
 * Only the person's own first-party session (the console's cookie or the app's bearer session)
 * reads or presses: never an API key, a system job, a support session acting for them, or an
 * outside assistant's OAuth / connector credential (they carry no session), and never the session
 * that asked for the write. A support session is refused by the Impersonation Middleware first
 * (`first-party-only` tag, `permission_denied`, ACA-3114), so that refusal never depends on the
 * support recording; `presser()` refuses it again here. The academy is the session's and the row must be the caller's own
 * (AGENTS.md rule 10). Every refused press answers the same fixed words (no oracle); a press where
 * the academy's sign-in policy marks writes may answer `step_up_required` (confirm it's you, then
 * press again). No idempotency key on the presses on purpose: a second press must answer the fixed
 * words, never repeat the first outcome.
 */

export interface OutsideApprovalPreviewWire {
  title: string;
  lines: string[];
  /** In integer minor units (clients show it with formatMoney). */
  amount: Money | null;
}

export interface OutsideApprovalWire {
  id: string;
  /** The write the assistant asked for (book_session, cancel_booking, …). */
  tool: string;
  /** Where it was asked: mcp (an outside assistant). */
  channel: string;
  /** The outside app's name, as the person connected it. */
  clientName: string | null;
  /** The server-built card; null once decided or expired. */
  preview: OutsideApprovalPreviewWire | null;
  /** What the press sends back; null once decided or expired. */
  previewHash: string | null;
  state: "pending" | "approved" | "declined" | "expired";
  /** The academy's sign-in policy may ask the person to confirm it's them at the press. */
  needsStepUp: boolean;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

export interface OutsideApprovalPressRequest {
  id: string;
  /** The hash of the card the person saw (`previewHash` of the read). */
  previewHash: string;
  /** card (the list or the page) or push (opened from the notice). */
  via?: string;
}

export interface OutsideApprovalDeclineRequest {
  id: string;
  via?: string;
}

const wire = (v: OutsideApprovalView): OutsideApprovalWire => ({
  ...v,
  preview: v.preview
    ? {
        title: v.preview.title,
        lines: [...v.preview.lines],
        amount: v.preview.amount
          ? { amountMinor: v.preview.amount.amountMinor, currency: v.preview.amount.currency }
          : null,
      }
    : null,
});

const NOT_FOUND = () => coded.notFound("assistant_outside_approval_not_found", "not found");

/** The signed-in person, from their own first-party session, with the flag on for their academy. */
async function presser(): Promise<AuthData & { tenantID: string; userID: string }> {
  const a = tenantCaller();
  const userID = a.userID;
  if (typeof userID !== "string" || !userID) throw NOT_FOUND();
  if (!firstPartyPresser(a))
    throw coded.permissionDenied(
      "assistant_outside_approval_press_only",
      "approve from your own Academorix session",
    );
  if (!(await outsideApprovalsOn(a))) throw NOT_FOUND();
  return { ...a, userID };
}

function answer(d: OutsideDecision): { approval: OutsideApprovalWire } {
  if (d.outcome === "refused")
    throw coded.failedPrecondition("assistant_outside_approval_closed", OUTSIDE_APPROVAL_CLOSED);
  return { approval: wire(d.approval) };
}

export const outsideApprovals = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    // ACA-3114: a support session is refused first (permission_denied), before any recording.
    tags: ["first-party-only"],
    method: "GET",
    path: "/assistant/approvals/requests",
  },
  async (): Promise<{ approvals: OutsideApprovalWire[] }> =>
    guard(async () => {
      const a = await presser();
      return { approvals: (await listOutsideApprovals(a)).map(wire) };
    }),
);

export const outsideApproval = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    // ACA-3114: a support session is refused first (permission_denied), before any recording.
    tags: ["first-party-only"],
    method: "GET",
    path: "/assistant/approvals/requests/:id",
  },
  async ({ id }: { id: string }): Promise<{ approval: OutsideApprovalWire }> =>
    guard(async () => {
      const a = await presser();
      const v = await getOutsideApproval(a, id);
      if (!v) throw NOT_FOUND();
      return { approval: wire(v) };
    }),
);

export const approveOutsideApproval = api(
  {
    expose: true,
    auth: true,
    // ACA-3114: a support session is refused first (permission_denied), before any recording.
    tags: ["first-party-only"],
    method: "POST",
    path: "/assistant/approvals/requests/:id/approve",
    sensitive: true,
  },
  async (req: OutsideApprovalPressRequest): Promise<{ approval: OutsideApprovalWire }> =>
    guard(async () => {
      const a = await presser();
      if (!previewHashShape(req.previewHash))
        throw coded.failedPrecondition(
          "assistant_outside_approval_closed",
          OUTSIDE_APPROVAL_CLOSED,
        );
      return answer(
        await approveOutside(a, req.id, {
          source: inAppSource(req.via),
          presser: a,
          previewHash: req.previewHash,
        }),
      );
    }),
);

export const declineOutsideApproval = api(
  {
    expose: true,
    auth: true,
    // ACA-3114: a support session is refused first (permission_denied), before any recording.
    tags: ["first-party-only"],
    method: "POST",
    path: "/assistant/approvals/requests/:id/decline",
    sensitive: true,
  },
  async (req: OutsideApprovalDeclineRequest): Promise<{ approval: OutsideApprovalWire }> =>
    guard(async () => {
      const a = await presser();
      return answer(await declineOutside(a, req.id, { source: inAppSource(req.via), presser: a }));
    }),
);

/** Internal: the hourly sweep (expired cards cleared, rows deleted 30 days after expiry). */
export const sweepOutsideApprovalsHourly = api(
  { expose: false, method: "POST", path: "/internal/assistant/approvals/requests/sweep" },
  async (): Promise<{ expired: number; deleted: number }> => sweepOutsideApprovals(),
);
