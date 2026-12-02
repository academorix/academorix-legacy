import { RecordHandle } from "@academorix/domain";
import { z } from "zod";

import { MARK_STATUSES, MARKS_MAX } from "./attendance-mark-rule";
import { DESK_LEAD_SOURCES } from "./frontdesk-rule";
import { REPORT_GROUPS, REPORT_PERIODS } from "./owner-desk-rule";

/*
 * What the model may write into each tool of the role tool set (ACA-2722): strict schemas, checked
 * before anything runs (agent/turn.ts) and again inside each tool. Handles only, never a record id,
 * a tenant, an academy or a scope (AGENTS.md rule 10); no free text except what the person typed
 * for a lookup, a help question or a new lead's names and contact. Pure, so the safety-line test
 * (agent/tools/role-set.test.ts) reads every argument name here: none crosses a line (no consent,
 * date of birth, pickup, medical, message or document argument).
 */

export const NoInput = z.object({}).strict();

export const ReportInput = z
  .object({
    period: z.enum(REPORT_PERIODS).default("4w"),
    groupBy: z.enum(REPORT_GROUPS).default("team"),
    team: RecordHandle.optional(),
  })
  .strict();

export const LookupInput = z.object({ name: z.string().trim().min(2).max(60) }).strict();

export const HelpInput = z.object({ question: z.string().trim().min(3).max(200) }).strict();

export const TrialInput = z.object({ lead: RecordHandle, session: RecordHandle }).strict();

export const LeadInput = z
  .object({
    firstName: z.string().trim().min(1).max(60),
    lastName: z.string().trim().min(1).max(60),
    email: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(24).optional(),
    childFirstName: z.string().trim().max(40).optional(),
    source: z.enum(DESK_LEAD_SOURCES),
  })
  .strict();

export const StatusInput = z
  .object({
    invoice: RecordHandle.optional(),
    number: z.string().trim().min(1).max(40).optional(),
  })
  .strict();

export const MarkInput = z
  .object({
    session: RecordHandle,
    marks: z
      .array(
        z
          .object({
            athlete: RecordHandle,
            status: z.enum(MARK_STATUSES),
            minutesLate: z.number().int().min(1).max(180).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(MARKS_MAX),
  })
  .strict();

/** Every tool the role tool set adds, with its input schema (names.ts ROLE_SET_TOOL_NAMES). */
export const ROLE_TOOL_INPUTS: Readonly<Record<string, z.ZodType>> = {
  today_overview: NoInput,
  attendance_report: ReportInput,
  trials_pipeline: NoInput,
  athlete_lookup: LookupInput,
  credentials_expiring: NoInput,
  help_search: HelpInput,
  todays_sessions: NoInput,
  trials_today: NoInput,
  checkin_list: NoInput,
  book_trial: TrialInput,
  register_lead: LeadInput,
  payment_status: StatusInput,
  revenue_summary: NoInput,
  mark_attendance: MarkInput,
};
