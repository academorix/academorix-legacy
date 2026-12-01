import { withTenant } from "@academorix/db";
import { localDateOf, parseIsoDate } from "@academorix/domain";
import { api, type Query } from "encore.dev/api";

import type { WorkforceTaskState } from "../../../../../../platform/service-kit/contracts/workforce";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { assertModuleOn, checkId, inReach, loadVenueReach, readerCaller } from "./authz.function";
import {
  AssignmentRow,
  ShiftRow,
  TaskRow,
  TaskTemplateRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import { groupChecklists, type ChecklistKind } from "./rules-task-templates";
import { academyTimeZone } from "./venues.function";
import { taskWire, type ChecklistWire } from "../services/wire.service";

/*
 * Opening and closing checklists of one day (ACA-937, R1-113): the checklist tasks a template wrote on
 * a shift (`api-task-templates.ts` apply), grouped by shift and template with their progress. Pure
 * grouping in `rules-task-templates.ts` `groupChecklists`. Nothing is stored beyond the tasks.
 *
 *   GET /workforce/checklists    view / manage: every venue in reach; self: the shifts they are on
 *
 * Ticking a line is the duty-task endpoint (`POST /workforce/tasks/:id/done`).
 */

const Q_KIND: ReadonlySet<string> = new Set(["opening", "closing"]);

interface ListChecklistsRequest {
  /** The local date (YYYY-MM-DD) in the academy's zone; default today. */
  on?: Query<string>;
  /** One venue (`res_…`). */
  venueId?: Query<string>;
  /** opening | closing */
  kind?: Query<string>;
}

interface ListChecklistsResponse {
  /** The local date read. */
  on: string;
  /** The academy's IANA time zone. */
  timeZone: string;
  items: ChecklistWire[];
}

export const listChecklists = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/checklists" },
  async (req: ListChecklistsRequest): Promise<ListChecklistsResponse> =>
    guard(async () => {
      const { a, staffId: self, all } = readerCaller();
      await assertModuleOn(a);
      if (req.venueId) checkId("resource", req.venueId);
      if (req.kind && !Q_KIND.has(req.kind))
        throw coded.invalidArgument("workforce_invalid_argument", "kind is opening or closing");
      const timeZone = await academyTimeZone();
      const on = req.on ? parseIsoDate(req.on, "on") : localDateOf(new Date(), timeZone);
      const reach = all ? await loadVenueReach(a, ["workforce.view", "workforce.manage"]) : null;
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          TaskRow,
          {
            dueOn: on,
            shiftId: { $ne: null },
            templateId: { $ne: null },
            state: { $ne: "cancelled" },
            ...(req.kind ? { checklist: req.kind } : { checklist: { $ne: null } }),
          } as never,
          { orderBy: [{ shiftId: "asc" }, { position: "asc" }, { id: "asc" }], limit: 2000 },
        );
        const shiftIds = [...new Set(rows.map((r) => r.shiftId as string))];
        const shifts = shiftIds.length
          ? new Map(
              (await em.find(ShiftRow, { id: { $in: shiftIds as never[] } })).map((s) => [
                s.id as string,
                s,
              ]),
            )
          : new Map<string, never>();
        let mine: Set<string> | null = null;
        if (!all) {
          const live = shiftIds.length
            ? await em.find(AssignmentRow, {
                staffId: self as never,
                status: { $ne: "released" },
                shiftId: { $in: shiftIds as never[] },
              })
            : [];
          mine = new Set(live.map((r) => r.shiftId as string));
        }
        const seen = rows.filter((r) => {
          const shift = shifts.get(r.shiftId as string);
          if (!shift || shift.status === "cancelled") return false;
          if (req.venueId && shift.venueId !== req.venueId) return false;
          if (mine) return mine.has(r.shiftId as string);
          return inReach(reach, shift.venueId as string);
        });
        const groups = groupChecklists(
          seen.map((r) => ({
            id: r.id as string,
            shiftId: r.shiftId as string,
            templateId: r.templateId as string,
            checklist: r.checklist as ChecklistKind,
            position: r.position ?? null,
            state: r.state as WorkforceTaskState,
            row: r,
          })),
        );
        const templateIds = [...new Set(groups.map((g) => g.templateId))];
        const names = templateIds.length
          ? new Map(
              (await em.find(TaskTemplateRow, { id: { $in: templateIds as never[] } })).map((t) => [
                t.id as string,
                t.name,
              ]),
            )
          : new Map<string, string>();
        const items: ChecklistWire[] = groups.map((g) => {
          const shift = shifts.get(g.shiftId)!;
          return {
            shiftId: g.shiftId,
            venueId: shift.venueId as string,
            role: shift.role,
            startsAt: shift.startsAt.toISOString(),
            endsAt: shift.endsAt.toISOString(),
            templateId: g.templateId,
            templateName: names.get(g.templateId) ?? null,
            checklist: g.checklist,
            total: g.total,
            done: g.done,
            complete: g.complete,
            tasks: g.tasks.map((t) => taskWire(t.row)),
          };
        });
        items.sort(
          (x, y) =>
            x.startsAt.localeCompare(y.startsAt) ||
            (x.checklist === y.checklist ? 0 : x.checklist === "opening" ? -1 : 1) ||
            x.shiftId.localeCompare(y.shiftId),
        );
        return { on, timeZone, items };
      });
    }),
);
