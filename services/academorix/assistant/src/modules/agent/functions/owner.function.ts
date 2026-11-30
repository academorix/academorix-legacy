import { reports } from "~encore/clients";
import { z } from "zod";

import type { AuthData } from "#lib/auth-data";
import type { ReadTool } from "../../chat/functions/types.function";
import { trendFacts, WRITEUP_GUIDE, WRITEUP_PERIODS } from "./owner-rule.function";

/*
 * The owner / admin phase 4 tools (plan ai-full-scope §2, flag `ai.personas.owner`, off
 * everywhere). The academy's own reports snapshot, read AS THE CALLER (`GET /reports/snapshot`
 * applies reports.view, and money only with reports.finance): academy-level facts only, never a
 * child's name and never a score of a child. Pure rules in owner-rule.ts.
 *
 *   academy_trends        attendance, collections, arrears and capacity as plain facts
 *   draft_report_writeup  the same facts plus the write-up guide for a month / term / season
 *                         summary the person edits and sends themselves
 */

type Caller = AuthData & { tenantID: string; userID: string };

export function ownerTools(a: Caller): ReadTool[] {
  return [
    {
      kind: "read",
      name: "academy_trends",
      description:
        "The academy's trends as plain facts: attendance rate over the last 30 days and its change, how many athletes' attendance is falling (a count), money collected and invoiced this month, arrears, occupancy and full squads. Academy-level only: never name, score or rank a child.",
      audiences: ["owner"],
      input: z.object({}).strict(),
      run: async () => {
        const f = trendFacts(await reports.ownerSnapshot({ authData: a }));
        return { model: f.model, raw: f.raw, records: 1 };
      },
    },
    {
      kind: "read",
      name: "draft_report_writeup",
      description:
        "Facts and a guide for a short written report to the academy's staff or board for a month, term or season. Write the draft from these facts only; the person edits and sends it themselves.",
      audiences: ["owner"],
      input: z.object({ period: z.enum(WRITEUP_PERIODS).optional() }).strict(),
      run: async (i) => {
        const period = (i as { period?: string }).period ?? "month";
        const f = trendFacts(await reports.ownerSnapshot({ authData: a }));
        const model = { period, facts: f.model, guide: WRITEUP_GUIDE };
        return { model, raw: f.raw, records: 1 };
      },
    },
  ];
}
