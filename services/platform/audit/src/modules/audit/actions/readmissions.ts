/**
 * @file readmissions.ts
 * @description `GET /audit/readmissions`: the safeguarding lead's view of guardian returns staff
 * confirmed or declined (ACA-2769 k2 ADDITIONS (2), CTO 1 Dec 2026). Exactly two actions
 * (readmissions-rule.ts `READMISSION_ACTIONS`), and of each only ids, the category and the day.
 *
 * Who: a holder of one of the DSL rota's keys (`READMISSION_VIEW_PERMISSIONS`:
 * `safeguarding.cases.manage` or `messages.oversee`), never `audit.view`; an event shows only where
 * the caller holds one of those keys on its node. Everyone else is refused (`permission_denied`).
 * The tenant comes from AuthData (RLS + the caller's granted scopes); another academy's invite is
 * `not_found`.
 *
 * Purpose: every confirmed or declined return is visible to the DSL (k1 ADDITION 2 (b)).
 * Boundary: ids, category and day only; no name, label, reason or scope leaves.
 * Runtime: Encore (audit service).
 * Governing contract: Linear ACA-2769; services/platform/audit/AGENTS.md.
 */
import { decodeCursor, encodeCursor, type AuditEvent } from "@academorix/audit";
import { withScope } from "@academorix/db";
import { api, type Query } from "encore.dev/api";

import { can, tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import type { AuthData } from "../../../../../service-kit/auth-data";
import { AuditEventRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  READMISSION_ACTIONS,
  READMISSION_VIEW_PERMISSIONS,
  readmissionItem,
  type ReadmissionAuditItemWire,
  type ReadmissionAuditPageWire,
} from "./readmissions-rule";

interface ReadmissionAuditRequest {
  /** Only this invite's events; not_found when the caller sees none. */
  inviteId?: Query<"inviteId">;
  cursor?: Query<"cursor">;
  limit?: Query<number, "limit">;
}

/** Whether the caller holds one of the DSL rota's keys at `scopePath` (null = anywhere). */
const holdsDslKey = (a: AuthData, scopePath: string | null): boolean =>
  READMISSION_VIEW_PERMISSIONS.some((k) => can(a, k, scopePath));

/** The guardian returns staff confirmed or declined, newest first, for the safeguarding lead. */
export const readmissionAudit = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/audit/readmissions" },
  async (req: ReadmissionAuditRequest): Promise<ReadmissionAuditPageWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!holdsDslKey(a, null))
        throw coded.permissionDenied(
          "audit_readmissions_safeguarding_lead_only",
          "Only the safeguarding lead sees confirmed and declined returns",
        );
      if (req.inviteId !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(req.inviteId))
        throw coded.invalidArgument("audit_target_id_invalid", "inviteId must be an invite id");
      const limit = Math.max(1, Math.min(100, Math.trunc(req.limit ?? 50)));
      const before = req.cursor ? decodeCursor(req.cursor) : null;
      if (req.cursor && before === null)
        throw coded.invalidArgument("invalid_cursor", "invalid cursor");
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const where: Record<string, unknown> = {
          action: { $in: [...READMISSION_ACTIONS] },
          targetType: "family_invite",
        };
        if (req.inviteId) where.targetId = req.inviteId;
        if (before !== null) where.seq = { $lt: before };
        const rows = await em.find(AuditEventRow, where, {
          orderBy: { seq: "desc" },
          limit: limit + 1,
        });
        const scanned = rows.slice(0, limit);
        // Only where the caller holds a DSL key on the event's own node (a lead on one branch
        // never sees another branch's returns). The cursor follows the rows read, so a page may
        // be short but nothing is skipped.
        const items = scanned
          .filter((r) => holdsDslKey(a, r.scopePath as string))
          .map((r) => readmissionItem(r.event as AuditEvent))
          .filter((x): x is ReadmissionAuditItemWire => x !== null);
        if (req.inviteId && before === null && !items.length)
          throw coded.notFound("audit_readmission_not_found", "invite not found");
        return {
          items,
          nextCursor: rows.length > limit ? encodeCursor(scanned.at(-1)!.seq) : null,
        };
      });
    }),
);
