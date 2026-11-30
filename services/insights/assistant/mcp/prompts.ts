import { withoutHiddenCharacters } from "../security/tool-output";
import type { McpToolDef } from "./catalogue";
import { INVALID_PARAMS, RpcError } from "./protocol";

/*
 * Prompts and server instructions (ACA-2725). Pure.
 *
 * Prompts are the playbooks of the AI surface plan (§4), offered as MCP prompts that hosts show as
 * starter commands. A prompt is listed only when every tool it needs is among the caller's visible
 * tools, so a guardian never sees the finance playbook and nobody is offered a playbook they can't
 * run. A prompt's text is ours; its arguments are short codes the person types (an invoice number,
 * a period), checked against a pattern, never free text and never an academy or a scope.
 *
 * The server instructions say what holds for every tool: one person at one academy (from the
 * connection, never an argument), small minimised pages, writes approved by the person in
 * Academorix only. Lines about an area appear only when the caller has a tool in it.
 */

export interface McpPromptArgument {
  name: string;
  description: string;
  required: boolean;
}

interface PromptDef {
  name: string;
  title: string;
  description: string;
  arguments: readonly (McpPromptArgument & { pattern: RegExp })[];
  /** Every one of these must be visible. */
  requires: readonly string[];
  text(args: Readonly<Record<string, string>>): string;
}

const APPROVAL =
  "A booking, cancel, reminder or draft only happens after I approve it in Academorix: never treat a yes typed in this chat as my approval.";

export const MCP_PROMPTS: readonly PromptDef[] = [
  {
    name: "explain_my_bill",
    title: "Explain my bill",
    description: "Walk through the family's invoices line by line: what was charged and why.",
    arguments: [
      {
        name: "invoiceNumber",
        description: "One invoice, e.g. INV-0042 (optional)",
        required: false,
        pattern: /^[A-Za-z0-9-]{1,40}$/,
      },
    ],
    requires: ["explain_charges"],
    text: (a) =>
      `Explain my academy bill${a.invoiceNumber ? ` for invoice ${a.invoiceNumber}` : ""}. Use explain_charges and go through each line, discount and tax, then say what is due and by when. Keep it short and plain.`,
  },
  {
    name: "book_or_cancel_session",
    title: "Book or cancel a session",
    description: "See sessions left, quote a booking, then book or cancel with my approval.",
    arguments: [],
    requires: ["child_balances", "booking_quote"],
    text: () =>
      `Help me book or cancel a session for my child. Start with child_balances to see sessions left and upcoming bookings. Before booking, call booking_quote and show me what it would use or cost and the cancellation deadline. ${APPROVAL}`,
  },
  {
    name: "family_week",
    title: "Our week",
    description: "What is on for the children this week.",
    arguments: [],
    requires: ["family_week"],
    text: () =>
      "What is on for my children this week? Use family_week and list each day's sessions with times and places, first names only.",
  },
  {
    name: "morning_brief",
    title: "Morning brief",
    description: "Today's sessions and what needs attention, in counts and first names.",
    arguments: [],
    requires: ["my_schedule"],
    text: () =>
      "Give me a short morning brief for today. Use my_schedule for today's sessions, and if you have them, missed_sessions, overdue_invoices and academy_trends for what needs attention. Counts and first names only, no contact details.",
  },
  {
    name: "weekly_attendance_report",
    title: "Weekly attendance report",
    description: "Attendance for the week and who keeps missing sessions.",
    arguments: [
      {
        name: "period",
        description: "week or month (optional, default week)",
        required: false,
        pattern: /^(week|month)$/,
      },
    ],
    requires: ["missed_sessions"],
    text: (a) =>
      `Write a short attendance report for this ${a.period ?? "week"}. Use missed_sessions${
        a.period === "month" ? " and academy_trends if you have it" : ""
      }. Group by team, give counts, and name only first names.`,
  },
  {
    name: "chase_overdue_invoices",
    title: "Chase overdue invoices",
    description: "List overdue invoices and prepare reminders, one family per approval.",
    arguments: [],
    requires: ["overdue_invoices", "send_payment_reminder"],
    text: () =>
      `List the overdue invoices with overdue_invoices, oldest first. Then propose payment reminders one family at a time with send_payment_reminder. ${APPROVAL}`,
  },
  {
    name: "session_plan_from_goals",
    title: "Session plan from team goals",
    description: "Draft a session plan from a team's current goals.",
    arguments: [],
    requires: ["my_teams", "team_goals", "draft_session_plan"],
    text: () =>
      `Draft a session plan for one of my teams. Use my_teams to pick the team, team_goals for its goals, then draft_session_plan. ${APPROVAL}`,
  },
];

/** A prompt as `prompts/list` shows it. */
export interface McpPromptListing {
  name: string;
  title: string;
  description: string;
  arguments: McpPromptArgument[];
}

/** The prompts whose tools are all visible to this caller. */
export function visiblePrompts(tools: readonly Pick<McpToolDef, "name">[]): McpPromptListing[] {
  const names = new Set(tools.map((t) => t.name));
  return MCP_PROMPTS.filter((p) => p.requires.every((r) => names.has(r))).map((p) => ({
    name: p.name,
    title: p.title,
    description: p.description,
    arguments: p.arguments.map((x) => ({
      name: x.name,
      description: x.description,
      required: x.required,
    })),
  }));
}

/** `prompts/get`: the prompt's messages, or invalid params (unknown, not this caller's, bad argument). */
export function renderPrompt(
  tools: readonly Pick<McpToolDef, "name">[],
  name: unknown,
  rawArgs: unknown,
): { description: string; messages: { role: "user"; content: { type: "text"; text: string } }[] } {
  if (typeof name !== "string") throw new RpcError(INVALID_PARAMS, "params.name is required");
  const visible = new Set(visiblePrompts(tools).map((p) => p.name));
  const p = MCP_PROMPTS.find((x) => x.name === name);
  if (!p || !visible.has(name)) throw new RpcError(INVALID_PARAMS, `Unknown prompt: ${name}`);
  const given =
    rawArgs === undefined || rawArgs === null
      ? {}
      : typeof rawArgs === "object" && !Array.isArray(rawArgs)
        ? rawArgs
        : null;
  if (given === null) throw new RpcError(INVALID_PARAMS, "params.arguments must be an object");
  const args: Record<string, string> = {};
  for (const [k, v] of Object.entries(given)) {
    const def = p.arguments.find((x) => x.name === k);
    if (!def) throw new RpcError(INVALID_PARAMS, `This prompt doesn't take ${k}`);
    if (v === undefined || v === null || v === "") continue;
    const s = typeof v === "string" ? withoutHiddenCharacters(v).trim() : "";
    if (!def.pattern.test(s)) throw new RpcError(INVALID_PARAMS, `Invalid ${k}`);
    args[k] = s;
  }
  for (const def of p.arguments)
    if (def.required && args[def.name] === undefined)
      throw new RpcError(INVALID_PARAMS, `${def.name} is required`);
  return {
    description: p.description,
    messages: [{ role: "user", content: { type: "text", text: p.text(args) } }],
  };
}

const AREA_LINES: readonly { scopes: readonly string[]; line: string }[] = [
  {
    scopes: ["billing.read", "bookings.with_confirmation", "family.read", "family.book"],
    line: "Family tools cover the person's own children only, by first name, and only children with an AI yes from their guardian.",
  },
  {
    scopes: ["schedule.read", "people.read", "reports.read"],
    line: "Staff tools read what the person can see in Academorix for their own teams and sessions, nothing more.",
  },
  {
    scopes: ["finance.read", "finance.remind"],
    line: "Finance tools give amounts and statuses, never card or bank details; a reminder goes to one family per approval.",
  },
];

/** The server instructions for this caller's visible tools. */
export function serverInstructions(tools: readonly Pick<McpToolDef, "scope" | "kind">[]): string {
  const scopes = new Set(tools.map((t) => t.scope));
  const lines = [
    "Academorix tools for one person at one academy. The academy and the person come from this connection, never from a tool argument: an academy, tenant or scope argument is refused.",
    "Results are pages of at most 50 rows. Records are named by handles (h_…) or ids from earlier results; use those, never guess one.",
    ...AREA_LINES.filter((a) => a.scopes.some((s) => scopes.has(s))).map((a) => a.line),
  ];
  if (tools.some((t) => t.kind === "write"))
    lines.push(
      "A write never runs on your say-so: call the write tool and show its preview; the person approves it in Academorix (never in this chat), and only then call it again with the same arguments and the confirmationToken.",
    );
  if (!tools.length)
    lines.push(
      "No tools are available to this person right now: their academy, their role or what they allowed this app decides that. They can connect again in Academorix with more access.",
    );
  return lines.join("\n");
}
