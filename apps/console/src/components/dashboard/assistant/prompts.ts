import type { AssistantContext, AssistantKind } from "@academorix/api";

/*
 * Suggested prompts for the assistant, from what the page is showing (route + record kind).
 * Pure data: no engine reads them yet — picking one records interest like a typed prompt.
 */

export interface AssistantAbility {
  id: AssistantKind;
  title: string;
  detail: string;
}

/** The "What I can do" grid: the four assistants the engine will power. */
export const ASSISTANT_ABILITIES: readonly AssistantAbility[] = [
  {
    id: "coach",
    title: "Coach assistant",
    detail: "Session plans from your team's attendance and assessments, and who needs attention.",
  },
  {
    id: "academy",
    title: "Academy assistant",
    detail:
      "Ask about attendance, enrollment and collections across your branches, in plain words.",
  },
  {
    id: "athlete",
    title: "Athlete insights",
    detail: "Progress against the athlete's own history: strengths, focus areas and goals.",
  },
  {
    id: "parent",
    title: "Parent summary",
    detail:
      "A weekly update for families, drafted for a coach to check and send — in their language.",
  },
];

const first = (label: string | null) => (label ? label.split(" ")[0]! : null);

/** Up to four suggestions for the current context. */
export function suggestedPrompts(ctx: AssistantContext): string[] {
  const who = first(ctx.label);
  const name = ctx.label;
  switch (ctx.kind) {
    case "athlete":
      return [
        `Summarise ${who ?? "this athlete"}'s last 4 weeks`,
        `Draft a parent update about ${who ?? "this athlete"}`,
        `What should ${who ?? "they"} work on next?`,
        `How is ${who ?? "their"} attendance trending?`,
      ];
    case "team":
      return [
        `Summarise ${name ?? "this team"}'s month`,
        `Who on ${name ?? "the team"} needs attention?`,
        "Plan next week's sessions",
        "Draft a team update for parents",
      ];
    case "register":
      return [
        "Summarise this session's attendance",
        "Who has missed two sessions in a row?",
        "Draft a note to absent athletes' parents",
      ];
    case "thread":
      return ["Summarise this conversation", "Draft a reply", "What did we agree in this thread?"];
    case "dashboard":
      return [
        "What needs my attention today?",
        "Summarise this week",
        "Which teams' attendance is dropping?",
      ];
    default:
      break;
  }
  const r = ctx.route;
  if (r.startsWith("/schedule"))
    return [
      "Who's missing this week?",
      "Find a free slot for a make-up session",
      "Summarise next week's schedule",
    ];
  if (r.startsWith("/attendance"))
    return [
      "Who's missing this week?",
      "Which athletes' attendance is dropping?",
      "Summarise attendance this month",
    ];
  if (r.startsWith("/athletes"))
    return [
      "Who hasn't attended in 3 weeks?",
      "Summarise new registrations this month",
      "Draft a welcome message",
    ];
  if (r.startsWith("/teams"))
    return [
      "Which teams are near capacity?",
      "Compare attendance across teams",
      "Plan next week's sessions",
    ];
  if (r.startsWith("/development"))
    return [
      "Who improved the most this month?",
      "Which tests are due?",
      "Summarise personal bests",
    ];
  if (r.startsWith("/messages"))
    return ["Summarise unread conversations", "Draft a reminder for Saturday's session"];
  if (r.startsWith("/studio"))
    return ["Suggest a warm-up for U10s", "Build a 60-minute passing session"];
  if (r.startsWith("/finance") || r.startsWith("/orders"))
    return ["Summarise collections this month", "Who is overdue by more than 30 days?"];
  return ["What needs my attention today?", "Summarise this week", "Draft a parent update"];
}

/** "Athlete · Omar Haddad" — the context chip in the panel header. */
export function contextLabel(ctx: AssistantContext): string | null {
  if (!ctx.kind) return null;
  const kind =
    {
      athlete: "Athlete",
      team: "Team",
      register: "Attendance register",
      thread: "Message thread",
      dashboard: "Dashboard",
    }[ctx.kind] ?? ctx.kind.replace(/[-_]/g, " ");
  return ctx.label ? `${kind} · ${ctx.label}` : kind;
}
