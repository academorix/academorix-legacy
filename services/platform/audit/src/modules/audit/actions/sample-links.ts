import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { AuditEventRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The one link from a sample match to the Coach Studio boards opened from it (CTO ruling
 * 27 Nov 2026, the G-15 follow-up). Internal only, called by video-analysis' operator purge
 * (`purgeSampleResults`, behind the operator roster and a fresh second factor in support): a board
 * opened from a match moment keeps no reference to its match, but the open was audited as
 * `video_match.moment_opened` on that match with the new board's id (field `boardId`, class
 * internal). This reads exactly that back for the matches video-analysis names, and nothing else:
 * no other action, no other field, no actor, no reason; board ids only. Nothing is written (the
 * chain is append-only).
 */

const ACTION = "video_match.moment_opened";
const FIELD = "boardId";
const MAX_MATCHES = 1000;

/** The board id an open recorded, or null (a malformed or missing field is never guessed). */
export function openedBoardId(
  changes: readonly { field: string; after?: unknown }[],
): string | null {
  const c = changes.find((x) => x.field === FIELD);
  return typeof c?.after === "string" && c.after.startsWith("brd_") ? c.after : null;
}

export const videoMomentBoards = api(
  { expose: false, method: "POST", path: "/internal/audit/video-moment-boards" },
  async (req: {
    tenantId: string;
    matchIds: string[];
  }): Promise<{ links: { matchId: string; boardId: string }[] }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      if (req.matchIds.length > MAX_MATCHES)
        throw coded.invalidArgument(
          "audit_at_most_matches_per_call",
          `at most ${MAX_MATCHES} matches per call`,
        );
      for (const id of req.matchIds) fromPublicId("videoMatch", id);
      const ids = [...new Set(req.matchIds)];
      if (!ids.length) return { links: [] };
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.find(AuditEventRow, {
          action: ACTION,
          targetType: "video_match",
          targetId: { $in: ids },
        });
        const links: { matchId: string; boardId: string }[] = [];
        for (const r of rows) {
          const boardId = openedBoardId(r.event.changes);
          if (boardId) links.push({ matchId: r.targetId, boardId });
        }
        return { links };
      });
    }),
);
