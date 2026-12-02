import { toPublicId, withTenant } from "@academorix/db";
import type { Money } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { tenantCaller } from "../../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../../platform/service-kit/errors";
import { AssistantApprovalSetRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { viewApprovalLink } from "./store";
import { approvalWords } from "./words";

/*
 * The signed-in page an email approval link opens (ACA-2724; `/ai/approve?c=<id>&s=<signature>` on
 * the academy's host, apps/academorix/console/src/routes/ai-approve.tsx). Both endpoints need a session; the
 * academy and the member are the session's, never a request field, and the control must be that
 * member's. Reading the link changes nothing (a mail scanner opening it is harmless); only the
 * press on the page runs the control, once. A link that is expired, used, edited, another member's
 * or for a switched-off channel answers the same fixed words.
 *
 * ACA-2738 (CTO ruling 4, 30 Nov): email is strict. An email link only opens the app: the view
 * answers "approve this change in the app" and reads no set, and the press is refused here, on the
 * server, before anything is read (approvals/redeem.ts refuses an email press too). The endpoints
 * stay so a link already in someone's inbox lands on that message, not an error.
 */

export interface ApprovalPreviewWire {
  title: string;
  lines: string[];
  /** In integer minor units (clients show it with formatMoney). */
  amount: Money | null;
}

export interface ApprovalLinkViewResponse {
  /** open: show the preview and the link's control; closed: show `message` only. */
  state: "open" | "closed";
  action: "approve" | "change" | "cancel" | null;
  preview: ApprovalPreviewWire | null;
  expiresAt: string | null;
  message: string | null;
}

export interface ApprovalLinkRequest {
  /** The control's id from the link (`c`). */
  c: string;
  /** The link's signature (`s`). */
  s: string;
  /** The reader's language for the fixed words. */
  locale?: string;
}

export interface ApprovalLinkPressResponse {
  outcome: "approved" | "change" | "cancelled" | "refused";
  /** The fixed words for the outcome, in the reader's language. */
  message: string;
}

const bounded = (v: unknown, max: number): string =>
  typeof v === "string" && v.length <= max ? v : "";

/** The signed-in member in their session's academy. */
function member(): AuthData & { tenantID: string; userID: string } {
  const a = tenantCaller();
  const userID = a.userID;
  if (typeof userID !== "string" || !userID)
    throw coded.unauthenticated("sign_in_required", "sign in required");
  return { ...a, userID };
}

/** `POST /assistant/approvals/link/view` — what the page shows for one email link. Reads only. */
export const approvalLinkView = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/approvals/link/view",
  },
  async (req: ApprovalLinkRequest): Promise<ApprovalLinkViewResponse> =>
    guard(async () => {
      const a = member();
      const v = await viewApprovalLink(a, {
        id: bounded(req.c, 64),
        signature: bounded(req.s, 64),
        locale: req.locale ?? null,
      });
      if (v.state === "closed")
        return {
          state: "closed",
          action: null,
          preview: null,
          expiresAt: null,
          message: v.message,
        };
      return {
        state: "open",
        action: v.action,
        preview: {
          title: v.preview.title,
          lines: [...v.preview.lines],
          amount: v.preview.amount ?? null,
        },
        expiresAt: new Date(v.expiresAt).toISOString(),
        message: null,
      };
    }),
);

/**
 * `POST /assistant/approvals/link/press` — ACA-2738: always refused. An email link never approves,
 * changes or cancels anything; nothing is read, taken, pressed, dropped, audited or published. The
 * answer says to approve in the app.
 */
export const approvalLinkPress = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/approvals/link/press",
  },
  async (req: ApprovalLinkRequest): Promise<ApprovalLinkPressResponse> =>
    guard(async () => {
      member(); // still a signed-in member only: the answer is the same for everyone
      return { outcome: "refused", message: approvalWords(req.locale).inApp };
    }),
);

// --- retention ------------------------------------------------------------------------------------

const DAY = 24 * 60 * 60_000;
/** Rows are deleted this long after their set expired. */
export const APPROVAL_SET_KEEP_DAYS = 30;

/**
 * Internal: in every academy, clear the preview of sets that expired unused (it was kept only
 * while the set was open), and delete sets that expired more than 30 days ago.
 */
export const sweepApprovalSets = api(
  { expose: false, method: "POST", path: "/internal/assistant/approvals/sweep" },
  async (req: { at?: string }): Promise<{ tenants: number; cleared: number; deleted: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const deleteBefore = new Date(now.getTime() - APPROVAL_SET_KEEP_DAYS * DAY);
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every tenant for the cron
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, cleared: 0, deleted: 0 };
    for (const t of rows) {
      const tenantID = toPublicId("tenant", t.tenant_id);
      try {
        await withTenant(orm, { tenantID }, async (em) => {
          out.cleared += await em.nativeUpdate(
            AssistantApprovalSetRow,
            { expiresAt: { $lte: now }, previewTitle: { $ne: null } },
            {
              previewTitle: null,
              previewLines: null,
              previewAmountMinor: null,
              previewCurrency: null,
            },
          );
          out.deleted += await em.nativeDelete(AssistantApprovalSetRow, {
            expiresAt: { $lt: deleteBefore },
          });
        });
        out.tenants++;
      } catch (e) {
        logError("assistant approval sweep failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

/** Cron target (no parameters). */
export const sweepApprovalSetsHourly = api(
  { expose: false, method: "POST", path: "/internal/assistant/approvals/sweep-hourly" },
  async (): Promise<{ tenants: number; cleared: number; deleted: number }> => sweepApprovalSets({}),
);
