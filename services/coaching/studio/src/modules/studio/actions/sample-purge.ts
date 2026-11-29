import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { BoardRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Coach Studio boards opened from a sample moment (CTO ruling 27 Nov 2026, the G-15 follow-up).
 * Internal only, called by video-analysis' operator purge (`purgeSampleResults`, behind the
 * operator roster and a fresh second factor in support). Before `mayLeaveVideoAnalysis`, a coach
 * could open the demo engine's positions as a board, which Studio shows with no "Sample result"
 * label. video-analysis sends only the board ids the open itself audited for a sample match
 * (`video_match.moment_opened`, read back through platform/audit/src/modules/audit/actions/sample-links.ts), never a guess.
 *
 * Studio never deletes a board (AGENTS.md): these are archived, like any board a coach archives,
 * and drop out of every list and read. `apply` false only counts. A board archived already is not
 * counted again (idempotent). The tenant comes from video-analysis' own rows, never a client.
 */

const MAX_BOARDS = 1000;

export const archiveSampleBoards = api(
  { expose: false, method: "POST", path: "/internal/studio/sample-boards/archive" },
  async (req: {
    tenantId: string;
    boardIds: string[];
    apply: boolean;
  }): Promise<{ boards: number }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      if (req.boardIds.length > MAX_BOARDS)
        throw coded.invalidArgument(
          "studio_at_most_boards_per_call",
          `at most ${MAX_BOARDS} boards per call`,
        );
      for (const id of req.boardIds) fromPublicId("board", id);
      const ids = [...new Set(req.boardIds)];
      if (!ids.length) return { boards: 0 };
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const live = await em.find(BoardRow, { id: { $in: ids }, archivedAt: null });
        if (req.apply !== true) return { boards: live.length };
        const now = new Date();
        for (const b of live)
          em.assign(b, { archivedAt: now, updatedAt: now, version: b.version + 1 });
        await em.flush();
        return { boards: live.length };
      });
    }),
);
