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
  // No thread draft: message text is never sent to the assistant (AI phase 0).
  return out;
}

const first = (label: string | null) => (label ? label.split(" ")[0]! : null);

type P = AcademorixMessageKey;
/*
 * Every suggestion must be answerable (AI phase 0): the chat gets facts only for the athlete or
 * the session / register on screen (capabilities.ts `chatContext`); on any other page it has the
 * question alone. So suggestions are either about that record or a writing task that needs no
 * academy data. Questions about lists, trends, teams, finance or a thread are not offered.
 */
const ROUTE_PROMPTS: readonly [prefix: readonly string[], keys: readonly P[]][] = [
  [["/people/athletes"], ["console.assistant.prompt.welcome"]],
  [["/communication/messages"], ["console.assistant.prompt.saturdayReminder"]],
  [["/studio"], ["console.assistant.prompt.warmUp", "console.assistant.prompt.passingSession"]],
];

/** Up to four suggestions for the current context, in the UI language. */
export function suggestedPrompts(ctx: AssistantContext, t: T): string[] {
  const who = first(ctx.label) ?? t("console.assistant.thisAthlete");
  switch (ctx.kind) {
    case "athlete":
      return [
        t("console.assistant.prompt.athleteNext", { name: who }),
        t("console.assistant.prompt.athleteFamily", { name: who }),
      ];
    case "team":
      return [t("console.assistant.prompt.teamFamilies")];
    case "register":
      return [
        t("console.assistant.prompt.sessionAttendance"),
        t("console.assistant.prompt.absentFamilies"),
      ];
    default:
      break;
  }
  const hit = ROUTE_PROMPTS.find(([prefixes]) => prefixes.some((p) => ctx.route.startsWith(p)));
  const keys: readonly P[] = hit?.[1] ?? [
    "console.assistant.prompt.familyUpdate",
    "console.assistant.prompt.welcome",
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
