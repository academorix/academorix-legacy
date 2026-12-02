// Academorix file contract:
// Purpose: operator requests action, part of the support_access module.
// Boundary: what operator-requests.action declares and nothing the rest of the support_access module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { tryFromPublicId, withGlobal } from "@academorix/db";
import { api, type Query } from "encore.dev/api";
import { info } from "encore.dev/log";

import { coded, guard } from "#lib/errors";
import { ImpersonationRequestRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { isSpecialRoute } from "../../support/functions/policy.function";
import { requireSupportOperator } from "../../support/actions/tickets.action";
import type { OperatorRequestLogWire } from "../../support/functions/wire.function";

/*
 * The Ops workbench's request log (ACA-2445, R1-108a follow-up): the requests support served
 * inside one academy during Impersonation Sessions (`impersonation_requests`, written by
 * `beginImpersonatedRequest` / `endImpersonatedRequest`), newest first, page by page.
 *
 * Roster `support` only (anyone else `not_found`, like the ticket queue). Codes only: method,
 * service, route, outcome, times and the session / grant ids, never a person's name; a
 * special-category route shows only its service (`isSpecialRoute`), since an operator never holds
 * `audit.reveal_special`. A malformed or unknown academy id answers an empty log.
 */

const LOG_MAX = 100;

export const operatorTenantRequests = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/tenants/:id/requests",
  },
  async (req: {
    id: string;
    /** The `nextCursor` of the previous page (an ISO time). */
    cursor?: Query<string>;
    limit?: Query<number>;
  }): Promise<OperatorRequestLogWire> =>
    guard(async () => {
      const a = await requireSupportOperator();
      if (!tryFromPublicId("tenant", req.id))
        throw coded.notFound("support_academy_not_found", "academy not found");
      const limit = Math.max(1, Math.min(LOG_MAX, req.limit ?? 50));
      let before: Date | null = null;
      if (req.cursor) {
        before = new Date(req.cursor);
        if (Number.isNaN(before.getTime()))
          throw coded.invalidArgument("support_invalid_cursor", "invalid cursor");
      }
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(
          ImpersonationRequestRow,
          {
            tenantId: req.id as never,
            ...(before ? { startedAt: { $lt: before } } : {}),
          },
          { orderBy: { startedAt: "desc" }, limit: limit + 1 },
        ),
      );
      const items = rows.slice(0, limit);
      const nextCursor =
        rows.length > limit ? items[items.length - 1]!.startedAt.toISOString() : null;
      info("support: operator read an academy's request log", {
        operator: a.userID,
        count: items.length,
      });
      return {
        entries: items.map((r) => {
          const hide = isSpecialRoute(r.service, r.path);
          return {
            id: r.id as string,
            at: r.startedAt.toISOString(),
            endedAt: r.endedAt?.toISOString() ?? null,
            method: r.method,
            service: r.service,
            route: hide ? `/${r.service}/…` : r.path,
            outcome: r.outcome ?? null,
            redacted: hide,
            sessionId: r.sessionId as string,
            grantId: r.grantId as string,
          };
        }),
        nextCursor,
      };
    }),
);
