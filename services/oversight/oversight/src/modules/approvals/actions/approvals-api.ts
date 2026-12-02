import { api, type Header, type Query } from "encore.dev/api";
import { info } from "encore.dev/log";

import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { requireFresh } from "../../../../../../platform/service-kit/step-up";
import { getOrm } from "../../../database/orm";
import { withAuthority } from "../../oversight/functions/authority-context";
import type { FiguresReach } from "../../oversight/functions/figures";
import { officialFor } from "../../oversight/functions/route-guards";
import {
  APPROVAL_STATES,
  EXPIRES_AFTER_DAYS,
  SUBJECT_KINDS,
  approvalPageSize,
  decodeApprovalCursor,
  encodeApprovalCursor,
  rulesOf,
  type ApprovalState,
  type SubjectKind,
} from "../functions/approvals";
import {
  ruleWire,
  type ApprovalCaller,
  type ApprovalCounts,
  type ApprovalRuleWire,
  type ApprovalWire,
} from "../functions/approvals-view";
import {
  decideApprovalIn,
  getApprovalIn,
  listApprovalsIn,
  withdrawApprovalIn,
} from "../services/approvals-engine";

/*
 * The approvals engine on the wire (ACA-1539, OV-P6; contract `ApprovalsEngineApi`, spec 9; HIGH). The
 * authority, the official and the reach come from the session, never from a request. Behind the flag
 * `oversightApprovals` (services/platform/service-kit/env-config.ts): OFF in production, where every route answers
 * `not_found` as if it did not exist. Official references carry the user id and the role only: the reader
 * joins the names it may see (the same as the audit entries).
 *
 * A governed write does not come through here: the domain that owns it calls `holdForApproval`
 * (approvals-engine.ts) inside its own transaction and answers `pending_approval`.
 */

/** The flag: off, the five routes do not exist for anyone. */
function enabled(): void {
  if (!envConfig().oversightApprovals) throw coded.notFound("oversight_not_found", "not found");
}

const callerOf = (a: { userID: string; authority: { role: string } }): ApprovalCaller => ({
  userId: a.userID,
  role: a.authority.role,
});

const reachOf = (a: {
  authority: {
    allReach: boolean;
    officeIDs: string[];
    areaIDs: string[];
    sports: string[] | null;
  };
}): FiguresReach => ({
  allReach: a.authority.allReach,
  officeIDs: a.authority.officeIDs,
  areaIDs: a.authority.areaIDs,
  sports: a.authority.sports,
});

export interface ApprovalRulesResponse {
  /** Whether governing is on for this authority. */
  enforced: boolean;
  rules: ApprovalRuleWire[];
  /** Days an undecided approval waits before it expires. */
  expiresAfterDays: number;
}

/**
 * `GET /oversight/access/approval-rules` — which action which chain governs: one rule per governed action,
 * who proposes, who decides and in which order. The chairman and the head of licensing (`viewAccess`).
 */
export const listApprovalRules = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/access/approval-rules",
    tags: ["authority"],
  },
  async (): Promise<ApprovalRulesResponse> =>
    guard(async () => {
      enabled();
      officialFor("listApprovalRules");
      return {
        enforced: true,
        rules: rulesOf(true).map(ruleWire),
        expiresAfterDays: EXPIRES_AFTER_DAYS,
      };
    }),
);

export interface ListApprovalsRequest {
  /** `mine` (default: waiting for the caller's decision now), `requested` or `all` (needs `viewAccess`). */
  scope?: Query<string>;
  /** Absent: every state. */
  state?: Query<string>;
  /** Sent together with `subjectId`: only the approvals about one record. */
  subjectKind?: Query<string>;
  subjectId?: Query<string>;
  cursor?: Query<string>;
  /** 1 to 100; 25 by default. */
  limit?: Query<number>;
}

export interface ListApprovalsResponse {
  items: ApprovalWire[];
  /** Opaque. Absent on the last page. */
  nextCursor?: string;
  /** Approvals matching the query across all pages. */
  total: number;
  counts: ApprovalCounts;
}

const SCOPES = ["mine", "requested", "all"] as const;

/** `GET /oversight/approvals` — approvals in the caller's view, newest first, with the tabs' counts. */
export const listApprovals = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/approvals",
    tags: ["authority"],
  },
  async (req: ListApprovalsRequest): Promise<ListApprovalsResponse> =>
    guard(async () => {
      enabled();
      const a = officialFor("listApprovals");
      const scope = req.scope?.trim() || "mine";
      if (!(SCOPES as readonly string[]).includes(scope))
        throw coded.invalidArgument("invalid_input", "scope");
      const state = req.state?.trim() || undefined;
      if (state !== undefined && !(APPROVAL_STATES as readonly string[]).includes(state))
        throw coded.invalidArgument("invalid_input", "state");
      const subjectKind = req.subjectKind?.trim() || undefined;
      const subjectId = req.subjectId?.trim() || undefined;
      // A record is named by both its kind and its id, or not at all.
      if ((subjectKind === undefined) !== (subjectId === undefined))
        throw coded.invalidArgument(
          "invalid_input",
          subjectKind === undefined ? "subjectKind" : "subjectId",
        );
      if (subjectKind !== undefined && !(SUBJECT_KINDS as readonly string[]).includes(subjectKind))
        throw coded.invalidArgument("invalid_input", "subjectKind");
      const limit = approvalPageSize(req.limit);
      if (limit === null) throw coded.invalidArgument("invalid_input", "limit");
      let beforeSeq: number | undefined;
      if (req.cursor) {
        const seq = decodeApprovalCursor(req.cursor);
        if (seq === null) throw coded.invalidArgument("invalid_cursor", "invalid cursor");
        beforeSeq = seq;
      }
      const page = await withAuthority(await getOrm(), a.authority.authorityID, (em) =>
        listApprovalsIn(
          em,
          callerOf(a),
          reachOf(a),
          {
            scope: scope as (typeof SCOPES)[number],
            state: state as ApprovalState | undefined,
            subjectKind: subjectKind as SubjectKind | undefined,
            subjectId,
            beforeSeq,
            limit,
          },
          new Date(),
        ),
      );
      return {
        items: page.items,
        total: page.total,
        counts: page.counts,
        ...(page.nextCursorSeq !== null
          ? { nextCursor: encodeApprovalCursor(page.nextCursorSeq) }
          : {}),
      };
    }),
);

export interface GetApprovalRequest {
  approvalId: string;
}

/** `GET /oversight/approvals/:approvalId` — one approval; `not_found` for one the caller may not see. */
export const getApproval = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/approvals/:approvalId",
    tags: ["authority"],
  },
  async (req: GetApprovalRequest): Promise<ApprovalWire> =>
    guard(async () => {
      enabled();
      const a = officialFor("getApproval");
      return withAuthority(await getOrm(), a.authority.authorityID, (em) =>
        getApprovalIn(em, callerOf(a), reachOf(a), req.approvalId, new Date()),
      );
    }),
);

export interface DecideApprovalRequest {
  approvalId: string;
  /** `approve` or `decline`. */
  decision: string;
  /** 20 to 500 characters to decline, up to 500 to approve. Never a person's name. */
  reason?: string;
  /** The approval's revision, as it was read. */
  revision: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

/**
 * `POST /oversight/approvals/:approvalId/decision` — approve or decline the current step. Needs a step-up (a
 * second factor in the last ten minutes). The caller must fill the step (`not_your_step`); never the
 * official who asked, never two steps by one official (`same_approver`); `approval_closed`,
 * `approval_expired`, `stale_revision`. The last approval applies the original action once. Audited.
 */
export const decideApproval = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/oversight/approvals/:approvalId/decision",
    tags: ["authority"],
  },
  async (req: DecideApprovalRequest): Promise<ApprovalWire> =>
    guard(async () => {
      enabled();
      const a = officialFor("decideApproval");
      // An approval is a step-up act (`OVERSIGHT_STEP_UP.approval`): the second factor, proved just now.
      await requireFresh(a, "standard");
      const wire = await withAuthority(await getOrm(), a.authority.authorityID, (em) =>
        decideApprovalIn(
          em,
          a.authority.authorityID,
          callerOf(a),
          reachOf(a),
          {
            approvalId: req.approvalId,
            decision: req.decision,
            reason: req.reason,
            revision: req.revision,
            idempotencyKey: req.idempotencyKey,
          },
          new Date(),
        ),
      );
      info("oversight approval decided", { authorityId: a.authority.authorityID });
      return wire;
    }),
);

export interface WithdrawApprovalRequest {
  approvalId: string;
  /** Up to 500 characters. Never a person's name. Screened, not stored. */
  reason?: string;
  revision: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

/**
 * `POST /oversight/approvals/:approvalId/withdrawal` — the official who asked takes the request back while
 * it is pending. Nothing is applied. `not_requester`, `approval_closed`, `approval_expired`,
 * `stale_revision`. Audited.
 */
export const withdrawApproval = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/oversight/approvals/:approvalId/withdrawal",
    tags: ["authority"],
  },
  async (req: WithdrawApprovalRequest): Promise<ApprovalWire> =>
    guard(async () => {
      enabled();
      const a = officialFor("withdrawApproval");
      const wire = await withAuthority(await getOrm(), a.authority.authorityID, (em) =>
        withdrawApprovalIn(
          em,
          a.authority.authorityID,
          callerOf(a),
          reachOf(a),
          {
            approvalId: req.approvalId,
            reason: req.reason,
            revision: req.revision,
            idempotencyKey: req.idempotencyKey,
          },
          new Date(),
        ),
      );
      info("oversight approval withdrawn", { authorityId: a.authority.authorityID });
      return wire;
    }),
);
