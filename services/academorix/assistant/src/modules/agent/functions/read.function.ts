import { RecordHandle } from "@academorix/domain";
import { people, tenancy } from "~encore/clients";
import { z } from "zod";

import type { AuthData } from "#lib/auth-data";
import { aiAllowedAthletes, splitByConsent } from "../../ai_consent/functions/ai-consent.function";
import { logAiAccess } from "../../assistant/services/ai-access-log.service";
import {
  athleteContext,
  coachDayContext,
  eventContext,
  familyBillingContext,
  familyWeekContext,
} from "../../assistant/functions/context.function";
import { UNKNOWN_HANDLE } from "../../chat/functions/turn.function";
import type { HandleKind } from "../../chat/functions/handles.function";
import { withHandles } from "../../chat/functions/rows.function";
import type { ReadTool, ToolContext } from "../../chat/functions/types.function";

/*
 * The chat agent's read tools (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 1). Each wraps
 * an existing allow-listed builder (context.ts) or the owning service's own endpoint, called AS
 * THE CALLER (their AuthData passed explicitly), so the agent reads exactly what the person can
 * see in the app — and nothing the builders leave out (no medical, safeguarding, message text,
 * contact details, dates of birth or notes). Athletes appear only with their AI consent (C9).
 * Records come back by handle; inputs name handles, resolved here to the record the caller's
 * own tools returned (a made-up handle is refused).
 *
 * The tool list is closed: no tool reads safety beyond the AI consent check, medical or
 * messaging (tools.test.ts checks the imports).
 */

type Caller = AuthData & { tenantID: string; userID: string };

const none = z.object({}).strict();

/** The record behind a handle of the expected kind, or a tool error. */
export function record(ctx: ToolContext, handle: string, kind: HandleKind) {
  const r = ctx.handles.get(handle, kind);
  if (!r) throw new Error(UNKNOWN_HANDLE);
  return r;
}

export function readTools(a: Caller): ReadTool[] {
  return [
    {
      kind: "read",
      name: "my_schedule",
      description:
        "The person's sessions today and over the next seven days (as a coach or staff member): title, kind, status, team, start time, venue, opponent and RSVP counts. Each session has a handle.",
      audiences: ["staff"],
      input: none,
      run: async (_i, ctx) => {
        const c = await coachDayContext(new Date(), a);
        const model = withHandles(c.facts, c.rows, ctx.handles);
        return { model, raw: model, records: c.records };
      },
    },
    {
      kind: "read",
      name: "session_details",
      description:
        "One session by handle: what, when, where, RSVPs and (for the staff who manage it) the register by first name with status and minutes late. Athletes without AI consent are only counted.",
      audiences: ["staff", "family"],
      input: z.object({ session: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const { session } = i as { session: string };
        const c = await eventContext(record(ctx, session, "session").id, a);
        // The family access-log line for each consented athlete on the register (§11).
        await logAiAccess(
          a,
          (c.rows?.register ?? []).map((r) => r.id),
          "attendance",
        );
        const model = withHandles(c.facts, c.rows, ctx.handles);
        return { model, raw: model, records: c.records };
      },
    },
    {
      kind: "read",
      name: "athlete_summary",
      description:
        "One athlete by handle (needs their AI consent): first name, age, teams with squad role, the sport's recorded attributes, attendance rate and counts.",
      audiences: ["staff", "family"],
      input: z.object({ athlete: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const { athlete } = i as { athlete: string };
        const id = record(ctx, athlete, "athlete").id;
        const c = await athleteContext(id, a);
        await logAiAccess(a, [id], "profile"); // the family access-log line (§11)
        return { model: c.facts, raw: c.facts, records: c.records };
      },
    },
    {
      kind: "read",
      name: "my_teams",
      description:
        "The teams the person coaches: name, age group, level, branch, their role and how many athletes. Each team has a handle.",
      audiences: ["staff"],
      input: none,
      run: async (_i, ctx) => {
        const { teams } = await tenancy.myTeams({ authData: a });
        const model = {
          teams: teams.map((t) => ({
            handle: ctx.handles.add({
              kind: "team",
              id: t.team.id,
              label: t.team.name,
              sub: t.team.ageGroup,
            }),
            name: t.team.name,
            ageGroup: t.team.ageGroup,
            level: t.team.level,
            branch: t.branchName,
            role: t.role,
            athleteCount: t.athleteCount,
          })),
        };
        return { model, raw: model, records: teams.length };
      },
    },
    {
      kind: "read",
      name: "children",
      description:
        "The person's children (as a guardian) who have AI consent: first name, age and teams, each with a handle. Children without AI consent are only counted.",
      audiences: ["family"],
      input: none,
      run: async (_i, ctx) => {
        const fam = await people.family({ authData: a });
        const consent = splitByConsent(
          fam.children,
          (c) => c.athlete.id,
          await aiAllowedAthletes(
            fam.children.map((c) => c.athlete.id),
            a,
          ),
        );
        const model = {
          children: consent.kept.map((c) => ({
            handle: ctx.handles.add({
              kind: "athlete",
              id: c.athlete.id,
              label: c.athlete.firstName,
            }),
            firstName: c.athlete.firstName,
            age: c.age,
            teams: c.enrollments.map((e) => e.team.name),
          })),
          ...(consent.withheld ? { childrenWithoutAiConsent: consent.withheld } : {}),
        };
        return { model, raw: model, records: consent.kept.length };
      },
    },
    {
      kind: "read",
      name: "family_week",
      description:
        "The guardian's week: each consented child's attendance and their sessions over the next seven days (title, kind, status, start, venue), with handles.",
      audiences: ["family"],
      input: none,
      run: async (_i, ctx) => {
        const c = await familyWeekContext(new Date(), a);
        const model = withHandles(c.facts, c.rows, ctx.handles);
        return { model, raw: model, records: c.records };
      },
    },
    {
      kind: "read",
      name: "billing_overview",
      description:
        "The payer's wallet as they see it: each consented child's sessions left (allowance and pack sessions with expiry), reservations with free-cancellation deadlines (each a booking handle), and recent invoices with lines, tax and amount due (each an invoice handle). Amounts are pre-formatted: quote them, never calculate.",
      audiences: ["family"],
      input: none,
      run: async (_i, ctx) => {
        const c = await familyBillingContext(a);
        const model = withHandles(c.facts, c.rows, ctx.handles);
        const raw = withHandles(
          c.raw,
          {
            ...(c.rows?.children ? { children: c.rows.children } : {}),
            ...(c.rows?.invoices ? { invoices: c.rows.invoices } : {}),
          },
          ctx.handles,
        );
        return { model, raw, records: c.records };
      },
    },
  ];
}
