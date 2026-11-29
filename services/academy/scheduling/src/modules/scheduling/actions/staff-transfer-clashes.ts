import { staffTransferClashes, type TransferClashSession } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";

/*
 * The D3 clash check a staff transfer runs before approval (ACA-448, gap audit G4 / G.39): the
 * moving coach's scheduled sessions from the effective date on, split into the new branch's and
 * every other branch's, and each new-branch session that overlaps one they still coach elsewhere.
 * Tenancy calls it with the approver's AuthData and refuses the approval with the list; tenant
 * from AuthData (RLS), never from the body. Titles and times only: what any console role reads of
 * another branch's session (G.39), never a roster or a note.
 */

/** At most this many of the coach's sessions are read; a longer list is refused, never cut short. */
const CEILING = 2_000;
/** At most this many clashes are listed (the approver needs the first ones to fix, not all). */
const LISTED = 50;

export interface StaffTransferClashWire {
  sessionId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  otherSessionId: string;
  otherTitle: string;
  otherStartsAt: string;
  otherEndsAt: string;
}

interface Row {
  id: string;
  title: string;
  starts_at: Date | string;
  ends_at: Date | string;
  in_target: boolean;
}

const iso = (d: Date | string) => new Date(d).toISOString();

export const staffTransferClashesFor = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/scheduling/staff-transfer-clashes",
  },
  async (req: {
    staffId: string;
    toBranchScopeId: string;
    /** The transfer's effective date (YYYY-MM-DD); sessions ending after its start are read. */
    effectiveOn: string;
  }): Promise<{ clashes: StaffTransferClashWire[]; total: number }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("staff", req.staffId);
      const toBranch = fromPublicId("scope", req.toBranchScopeId);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.effectiveOn))
        throw coded.invalidArgument(
          "scheduling_effective_date_must_be_date",
          "the effective date must be a date (YYYY-MM-DD)",
        );
      const from = `${req.effectiveOn}T00:00:00.000Z`;
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<Row[]>(
          `SELECT id::text, title, starts_at, ends_at,
                  (branch_scope_id IS NOT DISTINCT FROM ?::uuid) AS in_target
             FROM events
            WHERE status = 'scheduled'
              AND ends_at > ?::timestamptz
              AND ? = ANY(coach_staff_ids)
            ORDER BY starts_at, id
            LIMIT ?`,
          [toBranch, from, req.staffId, CEILING + 1],
        ),
      );
      if (rows.length > CEILING)
        throw coded.resourceExhausted(
          "scheduling_too_many_sessions",
          `More than ${CEILING.toLocaleString("en")} sessions to check. Move some of this coach's sessions first.`,
        );
      const sessions: TransferClashSession[] = rows.map((r) => ({
        id: toPublicId("event", r.id),
        title: r.title,
        start: iso(r.starts_at),
        end: iso(r.ends_at),
        inTarget: r.in_target,
      }));
      const all = staffTransferClashes(sessions);
      return {
        total: all.length,
        clashes: all.slice(0, LISTED).map((c) => ({
          sessionId: c.session.id,
          title: c.session.title,
          startsAt: c.session.start,
          endsAt: c.session.end,
          otherSessionId: c.other.id,
          otherTitle: c.other.title,
          otherStartsAt: c.other.start,
          otherEndsAt: c.other.end,
        })),
      };
    }),
);
