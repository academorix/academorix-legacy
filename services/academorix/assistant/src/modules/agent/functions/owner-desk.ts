import { people, reports, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { logAiAccess } from "../../assistant/services/ai-access-log.service";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import { helpCorpus } from "../../help/functions/help.function";
import type { ReadTool } from "../../chat/functions/types.function";
import {
  athleteIdsOf,
  attendanceReportFacts,
  credentialFacts,
  helpFacts,
  lookupFacts,
  pipelineFacts,
  sessionsOn,
  todayFacts,
  type AthleteProfileLike,
  type TrialSessionLike,
} from "./owner-desk-rule";
import { record } from "./read.function";
import { HelpInput, LookupInput, NoInput, ReportInput } from "./role-inputs";
import { localDay } from "./role-facts";

/*
 * The owner / admin role tools (ACA-2722, plan ai-surface §5), only with `ai.tools.roleSet` and
 * `ai.personas.owner` on. Each composes the owning service's own endpoint AS THE CALLER, so the
 * service decides what this person may read (a part they can't read is "not available", never
 * guessed); the pure rules (owner-desk-rule.ts) decide what of it reaches the model. Nothing here
 * writes.
 *
 *   today_overview        scheduling board + trial sessions + reports snapshot + staff credentials,
 *                         counted for the academy's own day
 *   attendance_report     reports' attendance analytics by team, branch or sport
 *   trials_pipeline       people's lead board, by stage and source
 *   athlete_lookup        people search, then each consented athlete's own profile (first name,
 *                         teams, status); every read of a child writes the family access-log line
 *   credentials_expiring  tenancy's staff list with safety's status words (never a date or reference)
 *   help_search           the public help corpus in the person's language
 */

type Caller = AuthData & { tenantID: string; userID: string };

const DAY = 86_400_000;

/** The academy's day and the schedule board around it (null when the caller can't read it). */
async function boardAround(a: Caller, now: Date) {
  return scheduling
    .scheduleBoard(
      {
        from: new Date(now.getTime() - DAY).toISOString(),
        to: new Date(now.getTime() + DAY).toISOString(),
      },
      { authData: a },
    )
    .catch(() => null);
}

export function ownerDeskTools(a: Caller, clock: () => Date = () => new Date()): ReadTool[] {
  return [
    {
      kind: "read",
      name: "today_overview",
      description:
        "Today at the academy as counts: sessions (and cancelled ones), athletes expected and RSVPs confirmed, trial sessions with seats booked and left, the 30-day attendance rate and how many athletes' attendance is falling, arrears (when the person may see money) and staff with credentials expiring, expired or missing. Never a name. A part listed in notAvailable is one the person can't see: say so.",
      audiences: ["owner"],
      input: NoInput,
      run: async () => {
        const now = clock();
        const [board, trials, snapshot, staff] = await Promise.all([
          boardAround(a, now),
          people.trialSessions({ authData: a }).catch(() => null),
          reports.ownerSnapshot({ authData: a }).catch(() => null),
          tenancy.adminStaff({ authData: a }).catch(() => null),
        ]);
        const zone = board?.timeZone ?? "UTC";
        const day = localDay(now.toISOString(), zone);
        const f = todayFacts({
          day,
          sessions: board ? sessionsOn(board.sessions, day, zone) : null,
          trials: trials
            ? trials.sessions.filter((t: TrialSessionLike) => localDay(t.startsAt, zone) === day)
            : null,
          snapshot,
          staff: staff ? staff.staff : null,
        });
        return { model: f.model, raw: f.raw, records: 1 };
      },
    },
    {
      kind: "read",
      name: "attendance_report",
      description:
        "The academy's attendance report for a period (4w, 12w, month, last_month, quarter, 6m, ytd; default 4w), optionally for one team (handle from my_teams): rate, sessions, marks by status, no-shows, the change from the period before, the weekly rate, a breakdown by team, branch or sport (default team) and how many athletes are at risk by level. Never a child's name.",
      audiences: ["owner"],
      input: ReportInput,
      run: async (i, ctx) => {
        const input = ReportInput.parse(i);
        const team = input.team ? record(ctx, input.team, "team") : null;
        const r = await reports.attendanceAnalytics(
          {
            period: input.period,
            groupBy: input.groupBy,
            ...(team ? { teamId: team.id } : {}),
          },
          { authData: a },
        );
        const f = attendanceReportFacts(r);
        return { model: f.model, raw: f.raw, records: 1 + f.model.weekly.length };
      },
    },
    {
      kind: "read",
      name: "trials_pipeline",
      description:
        "The enrolment pipeline: how many leads are at each stage and from each source, follow-ups due, trials booked in the next 7 days, the share of closed leads won, and the open leads (up to 25) by the contact's first name with stage, source, follow-up state, age in days and any booked trial, each with a handle. Never a child's name or contact details.",
      audiences: ["owner"],
      input: NoInput,
      run: async (_i, ctx) => {
        const board = await people.leadBoard({}, { authData: a });
        const f = pipelineFacts(board, clock().toISOString().slice(0, 10), (r) =>
          ctx.handles.add(r),
        );
        return { model: f.model, raw: f.raw, records: f.model.leads.length };
      },
    },
    {
      kind: "read",
      name: "athlete_lookup",
      description:
        "Find athletes by name (what the person typed, at least 2 letters): for each with AI consent their first name, status and teams, with a handle for athlete_summary. Athletes without AI consent are only counted: say how many, never guess who.",
      audiences: ["owner"],
      input: LookupInput,
      run: async (i, ctx) => {
        const { name } = LookupInput.parse(i);
        const { items } = await people.search({ q: name, limit: 10 }, { authData: a });
        const ids = athleteIdsOf(items);
        const allowed = ids.length ? await aiAllowedAthletes(ids, a) : new Set<string>();
        const profiles = new Map<string, AthleteProfileLike>();
        for (const id of ids.filter((x) => allowed.has(x))) {
          const p = await people.athleteProfile({ id }, { authData: a }).catch(() => null);
          if (p) profiles.set(id, p);
        }
        const f = lookupFacts(ids, allowed, profiles, (r) => ctx.handles.add(r));
        await logAiAccess(a, f.athleteIds, "profile");
        return { model: f.model, raw: f.model, records: f.athleteIds.length };
      },
    },
    {
      kind: "read",
      name: "credentials_expiring",
      description:
        "Staff credentials (background check, licence, first aid …) as status words: how many staff have one expiring, expired or missing, and those staff by first name with each such credential's kind and status. Never a date, reference, issuer or document.",
      audiences: ["owner"],
      input: NoInput,
      run: async () => {
        const { staff } = await tenancy.adminStaff({ authData: a });
        const f = credentialFacts(staff);
        return { model: f.model, raw: f.raw, records: f.model.staff.length };
      },
    },
    {
      kind: "read",
      name: "help_search",
      description:
        "Search the public Academorix help (help.academorix.com) for how to do something in the app: the best matching sections, in the person's language where available. Answer from these sections and name the page; never invent a step.",
      audiences: ["owner"],
      input: HelpInput,
      run: async (i, ctx) => {
        const { question } = HelpInput.parse(i);
        const f = helpFacts(helpCorpus(ctx.locale), question);
        return { model: f.model, raw: f.model, records: f.model.sections.length };
      },
    },
  ];
}
