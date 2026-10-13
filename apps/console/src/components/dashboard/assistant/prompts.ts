import type { AssistantCapability, AssistantContext } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { Translate } from "@academorix/i18n";

/*
 * What the Assistant offers from what the page is showing (route + record kind): suggested
 * questions for the chat, and quick drafts (one capability on the record on screen).
 * Every string comes from the catalog (`console.assistant.*`), EN + AR + RU.
 */

type T = Translate<AcademorixMessageKey>;

/** A one-tap draft for the record on screen (`assistantRun`). */
export interface QuickAction {
  capability: AssistantCapability;
  subjectId: string | null;
}

/** What the Assistant can draft from this page: the coach brief always, plus the record's own. */
export function quickActions(
  ctx: AssistantContext,
  t: T,
): (QuickAction & { title: string; detail: string })[] {
  const out: (QuickAction & { title: string; detail: string })[] = [
    {
      capability: "coach.brief",
      subjectId: null,
      title: t("console.assistant.action.brief"),
      detail: t("console.assistant.action.briefDetail"),
    },
  ];
  if (ctx.kind === "athlete" && ctx.recordId)
    out.push({
      capability: "coach.player-summary",
      subjectId: ctx.recordId,
      title: t("console.assistant.action.player"),
      detail: t("console.assistant.action.playerDetail", {
        name: first(ctx.label) ?? t("console.assistant.thisAthlete"),
      }),
    });
  if (ctx.kind === "register" && ctx.recordId)
    out.push({
      capability: "coach.session-notes",
      subjectId: ctx.recordId,
      title: t("console.assistant.action.notes"),
      detail: t("console.assistant.action.notesDetail"),
    });
  if (ctx.kind === "thread" && ctx.recordId)
    out.push({
      capability: "family.thread-summary",
      subjectId: ctx.recordId,
      title: t("console.assistant.action.thread"),
      detail: t("console.assistant.action.threadDetail"),
    });
  return out;
}

const first = (label: string | null) => (label ? label.split(" ")[0]! : null);

type P = AcademorixMessageKey;
const ROUTE_PROMPTS: readonly [prefix: readonly string[], keys: readonly P[]][] = [
  [
    ["/schedule"],
    [
      "console.assistant.prompt.missingWeek",
      "console.assistant.prompt.makeUpSlot",
      "console.assistant.prompt.nextWeekSchedule",
    ],
  ],
  [
    ["/attendance"],
    [
      "console.assistant.prompt.missingWeek",
      "console.assistant.prompt.athletesDropping",
      "console.assistant.prompt.attendanceMonth",
    ],
  ],
  [
    ["/people/athletes"],
    [
      "console.assistant.prompt.absentThreeWeeks",
      "console.assistant.prompt.newRegistrations",
      "console.assistant.prompt.welcome",
    ],
  ],
  [
    ["/teams"],
    [
      "console.assistant.prompt.nearCapacity",
      "console.assistant.prompt.compareTeams",
      "console.assistant.prompt.planWeek",
    ],
  ],
  [
    ["/development"],
    [
      "console.assistant.prompt.mostImproved",
      "console.assistant.prompt.testsDue",
      "console.assistant.prompt.personalBests",
    ],
  ],
  [
    ["/communication/messages"],
    ["console.assistant.prompt.unread", "console.assistant.prompt.saturdayReminder"],
  ],
  [["/studio"], ["console.assistant.prompt.warmUp", "console.assistant.prompt.passingSession"]],
  [
    ["/finance", "/commerce/orders"],
    ["console.assistant.prompt.collections", "console.assistant.prompt.overdue30"],
  ],
];

/** Up to four suggestions for the current context, in the UI language. */
export function suggestedPrompts(ctx: AssistantContext, t: T): string[] {
  const who = first(ctx.label) ?? t("console.assistant.thisAthlete");
  const team = ctx.label ?? t("console.assistant.thisTeam");
  switch (ctx.kind) {
    case "athlete":
      return [
        t("console.assistant.prompt.athleteWeeks", { name: who }),
        t("console.assistant.prompt.athleteFamily", { name: who }),
        t("console.assistant.prompt.athleteNext", { name: who }),
        t("console.assistant.prompt.athleteAttendance", { name: who }),
      ];
    case "team":
      return [
        t("console.assistant.prompt.teamMonth", { name: team }),
        t("console.assistant.prompt.teamAttention", { name: team }),
        t("console.assistant.prompt.planWeek"),
        t("console.assistant.prompt.teamFamilies"),
      ];
    case "register":
      return [
        t("console.assistant.prompt.sessionAttendance"),
        t("console.assistant.prompt.missedTwo"),
        t("console.assistant.prompt.absentFamilies"),
      ];
    case "thread":
      return [
        t("console.assistant.prompt.threadSummary"),
        t("console.assistant.prompt.threadReply"),
        t("console.assistant.prompt.threadAgreed"),
      ];
    case "dashboard":
      return [
        t("console.assistant.prompt.attentionToday"),
        t("console.assistant.prompt.summariseWeek"),
        t("console.assistant.prompt.teamsDropping"),
      ];
    default:
      break;
  }
  const hit = ROUTE_PROMPTS.find(([prefixes]) => prefixes.some((p) => ctx.route.startsWith(p)));
  const keys: readonly P[] = hit?.[1] ?? [
    "console.assistant.prompt.attentionToday",
    "console.assistant.prompt.summariseWeek",
    "console.assistant.prompt.familyUpdate",
  ];
  return keys.map((k) => t(k));
}

const KIND_LABEL: Readonly<Record<string, P>> = {
  athlete: "console.assistant.kind.athlete",
  team: "console.assistant.kind.team",
  register: "console.assistant.kind.register",
  thread: "console.assistant.kind.thread",
  dashboard: "console.assistant.kind.dashboard",
};

/**
 * "Athlete · Omar Haddad" — the context the request is about (a ChatSource chip). The context
 * is already sanitized by the registry: safeguarding and medical records never get this far.
 */
export function contextLabel(ctx: Pick<AssistantContext, "kind" | "label">, t: T): string | null {
  if (!ctx.kind) return null;
  const k = KIND_LABEL[ctx.kind];
  const kind = k ? t(k) : ctx.kind.replace(/[-_]/g, " ");
  return ctx.label ? t("console.assistant.contextLabel", { kind, label: ctx.label }) : kind;
}
