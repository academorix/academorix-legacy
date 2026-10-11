import type { AssistantContext, AssistantKind } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { Translate } from "@academorix/i18n";

/*
 * Suggested prompts for the assistant, from what the page is showing (route + record kind).
 * Pure data: no engine reads them yet — picking one records interest like a typed prompt.
 * Every string comes from the catalog (`console.assistant.*`), EN + AR.
 */

type T = Translate<AcademorixMessageKey>;

export interface AssistantAbility {
  id: AssistantKind;
  title: AcademorixMessageKey;
  detail: AcademorixMessageKey;
}

/** The "What I can do" tool cards: the four assistants the engine will power. */
export const ASSISTANT_ABILITIES: readonly AssistantAbility[] = [
  {
    id: "coach",
    title: "console.assistant.ability.coach",
    detail: "console.assistant.ability.coachDetail",
  },
  {
    id: "academy",
    title: "console.assistant.ability.academy",
    detail: "console.assistant.ability.academyDetail",
  },
  {
    id: "athlete",
    title: "console.assistant.ability.athlete",
    detail: "console.assistant.ability.athleteDetail",
  },
  {
    // The wire id stays `parent`; the owner chose Guardian/Family for everything people read.
    id: "parent",
    title: "console.assistant.ability.parent",
    detail: "console.assistant.ability.parentDetail",
  },
];

/** The steps every request will go through once the Engine exists (the landing's /ai page). */
export const ENGINE_STEPS: readonly { label: AcademorixMessageKey; body: AcademorixMessageKey }[] =
  [
    { label: "console.assistant.step.collect", body: "console.assistant.step.collectBody" },
    { label: "console.assistant.step.understand", body: "console.assistant.step.understandBody" },
    { label: "console.assistant.step.weigh", body: "console.assistant.step.weighBody" },
    { label: "console.assistant.step.draft", body: "console.assistant.step.draftBody" },
    { label: "console.assistant.step.check", body: "console.assistant.step.checkBody" },
  ];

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
  [["/messages"], ["console.assistant.prompt.unread", "console.assistant.prompt.saturdayReminder"]],
  [["/studio"], ["console.assistant.prompt.warmUp", "console.assistant.prompt.passingSession"]],
  [
    ["/finance", "/orders"],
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
