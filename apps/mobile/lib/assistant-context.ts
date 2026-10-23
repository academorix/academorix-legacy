/*
 * Academorix AI — the context the assistant is allowed to hold about "the screen you're on".
 *
 * The engine isn't built yet; this module is the guardrail it will be built against. It is
 * pure (no React Native imports) so it runs under vitest in node.
 *
 * Three rules, applied in order:
 *  1. Private routes — anything under /safety, /medical or /cases (safeguarding) — collapse
 *     to a generic "This screen is private" context: no record, no params, no topic.
 *  2. Any key that looks medical or safeguarding-related is stripped, recursively, from the
 *     record and the route params before anything else looks at them.
 *  3. What survives is reduced to an allow-list: `{ kind, id, label }`, strings only, with a
 *     known `kind`. A label or topic that itself reads as medical/safeguarding is dropped.
 */

import type { AcademorixMessageKey, T } from "./message";

export type AssistantPersona = "coach" | "family" | "athlete";

/** Route segments whose screens never reach the assistant, whatever the record says. */
export const PRIVATE_SEGMENTS: readonly string[] = ["safety", "medical", "cases"];

/**
 * Keys that are medical or safeguarding. Deliberately broad (substring match): a false
 * positive costs a missing field, a false negative leaks a child's health or welfare data.
 */
export const SENSITIVE_PATTERN =
  /medic|allerg|injur|concern|safeguard|case|incident|disclos|diagnos|health|condition|welfare|safety|wellbeing/i;

/**
 * The same vocabulary for free text (labels, topics), on word boundaries so a name such as
 * "Casey" survives while "Omar – injury update" does not.
 */
export const SENSITIVE_TEXT_PATTERN =
  /\b(medic\w*|allerg\w*|injur\w*|concerns?|safeguard\w*|cases?|incidents?|disclos\w*|diagnos\w*|health\w*|conditions?|welfare|safety|wellbeing)\b/i;

/** The record kinds the assistant may know about. */
export const RECORD_KINDS = [
  "athlete",
  "event",
  "team",
  "thread",
  "plan",
  "board",
  "lineup",
  "invoice",
  "order",
] as const;
export type AssistantRecordKind = (typeof RECORD_KINDS)[number];

/** The only shape a record can take inside the assistant. */
export interface AssistantRecord {
  kind: AssistantRecordKind;
  id: string;
  label?: string;
}

export interface AssistantScreen {
  /** Stable key for prompt selection, e.g. "coach.today", "player", "private". */
  key: string;
  /** What the context chip says after "Looking at: ". */
  label: string;
}

export interface AssistantContext {
  persona: AssistantPersona;
  /** True when the route is private; the assistant then knows nothing but that. */
  private: boolean;
  screen: AssistantScreen;
  record: AssistantRecord | null;
  /** The inline card that opened the sheet (an id like "coach.brief"), if any. */
  topic: string | null;
}

export interface BuildAssistantContextInput {
  persona: AssistantPersona;
  pathname: string;
  /** Route params (from `useLocalSearchParams` / `useGlobalSearchParams`). Untrusted. */
  params?: Record<string, unknown>;
  /** A record the screen or card supplies. Untrusted: may carry anything. */
  record?: unknown;
  topic?: string | null;
}

function segmentsOf(pathname: string): string[] {
  return pathname
    .split(/[?#]/)[0]!
    .split("/")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0 && !/^\(.*\)$/.test(s));
}

/** True for any route under /safety, /medical or /cases — at any depth. */
export function isPrivateRoute(pathname: string): boolean {
  return segmentsOf(pathname).some((s) => PRIVATE_SEGMENTS.includes(s));
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Removes every key matching {@link SENSITIVE_PATTERN}, at any depth (objects and arrays).
 * Returns a new value; the input is not mutated.
 */
export function stripSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSensitive);
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (SENSITIVE_PATTERN.test(key)) continue;
    out[key] = stripSensitive(v);
  }
  return out;
}

const isKind = (v: unknown): v is AssistantRecordKind =>
  typeof v === "string" && (RECORD_KINDS as readonly string[]).includes(v);

const cleanText = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  if (!t || SENSITIVE_TEXT_PATTERN.test(t)) return undefined;
  return t.slice(0, max);
};

/** Allow-list: `{ kind, id, label }`, strings only, known kind — or nothing. */
export function toAssistantRecord(input: unknown): AssistantRecord | null {
  const stripped = stripSensitive(input);
  if (!isPlainObject(stripped)) return null;
  const { kind, id } = stripped;
  if (!isKind(kind)) return null;
  const cleanId = typeof id === "string" ? id.trim().slice(0, 64) : "";
  if (!cleanId) return null;
  const label = cleanText(stripped.label, 60);
  return label ? { kind, id: cleanId, label } : { kind, id: cleanId };
}

/** Route → record kind for the detail screens that carry an `[id]`. */
const ROUTE_KIND: Record<string, AssistantRecordKind> = {
  players: "athlete",
  events: "event",
  teams: "team",
  messages: "thread",
};

const STUDIO_KIND: Record<string, AssistantRecordKind> = {
  board: "board",
  lineup: "lineup",
  plan: "plan",
};

function recordFromRoute(segments: string[], params: Record<string, unknown>) {
  const id = typeof params.id === "string" ? params.id : undefined;
  if (!id) return null;
  const [first, second] = segments;
  if (first && ROUTE_KIND[first] && second === id) return { kind: ROUTE_KIND[first], id };
  if (first === "studio" && second && STUDIO_KIND[second]) return { kind: STUDIO_KIND[second], id };
  return null;
}

const PRIVATE_SCREEN_KEY: AcademorixMessageKey = "mobile.labels.assistant.privateScreen";

const TAB_LABEL_KEY: Record<string, AcademorixMessageKey> = {
  roster: "mobile.labels.assistant.tab.roster",
  plans: "mobile.labels.assistant.tab.plans",
  notes: "mobile.labels.assistant.tab.notes",
  me: "mobile.labels.assistant.tab.me",
  schedule: "mobile.labels.assistant.tab.schedule",
  progress: "mobile.labels.assistant.tab.progress",
  goals: "mobile.labels.assistant.tab.goals",
  family: "mobile.labels.assistant.tab.family",
  payments: "mobile.labels.assistant.tab.payments",
};

const HOME_LABEL_KEY: Record<AssistantPersona, AcademorixMessageKey> = {
  coach: "mobile.labels.assistant.home.coach",
  family: "mobile.labels.assistant.home.family",
  athlete: "mobile.labels.assistant.home.athlete",
};

const KIND_NOUN_KEY: Record<AssistantRecordKind, AcademorixMessageKey> = {
  athlete: "mobile.labels.assistant.kind.athlete",
  event: "mobile.labels.assistant.kind.event",
  team: "mobile.labels.assistant.kind.team",
  thread: "mobile.labels.assistant.kind.thread",
  plan: "mobile.labels.assistant.kind.plan",
  board: "mobile.labels.assistant.kind.board",
  lineup: "mobile.labels.assistant.kind.lineup",
  invoice: "mobile.labels.assistant.kind.invoice",
  order: "mobile.labels.assistant.kind.order",
};

/** `"yes"` when the English possessive is just an apostrophe ("James'"), else `"no"`. */
const endsInS = (name: string) => (/s$/i.test(name) ? "yes" : "no");

/** A friendly chip label for a record: "Omar's profile", "U12 Training", "Conversation". */
export function recordLabel(t: T, record: AssistantRecord): string {
  if (!record.label) return t(KIND_NOUN_KEY[record.kind]);
  if (record.kind === "athlete")
    return t("mobile.labels.assistant.profileOf", {
      name: record.label,
      endsS: endsInS(record.label),
    });
  return record.label;
}

function screenFor(
  t: T,
  persona: AssistantPersona,
  segments: string[],
  record: AssistantRecord | null,
): AssistantScreen {
  const [first, second] = segments;
  if (record) {
    const key = record.kind === "athlete" ? "player" : record.kind;
    return { key, label: recordLabel(t, record) };
  }
  if (!first || first === persona) {
    if (!second) return { key: `${persona}.home`, label: t(HOME_LABEL_KEY[persona]) };
    return {
      key: `${persona}.${second}`,
      label: t(TAB_LABEL_KEY[second] ?? "mobile.labels.assistant.thisScreen"),
    };
  }
  if (first === "messages")
    return { key: "messages", label: t("mobile.labels.assistant.tab.messages") };
  return { key: first, label: t(TAB_LABEL_KEY[first] ?? "mobile.labels.assistant.thisScreen") };
}

/**
 * The only way the assistant learns about the current screen. Private routes return a
 * context with no record and no topic; everything else is stripped and allow-listed.
 */
export function buildAssistantContext(t: T, input: BuildAssistantContextInput): AssistantContext {
  const { persona, pathname } = input;
  if (isPrivateRoute(pathname)) {
    return {
      persona,
      private: true,
      screen: { key: "private", label: t(PRIVATE_SCREEN_KEY) },
      record: null,
      topic: null,
    };
  }
  const segments = segmentsOf(pathname);
  const params = stripSensitive(input.params ?? {}) as Record<string, unknown>;
  const record =
    toAssistantRecord(input.record) ?? toAssistantRecord(recordFromRoute(segments, params));
  const topic = cleanText(input.topic, 40) ?? null;
  return {
    persona,
    private: false,
    screen: screenFor(t, persona, segments, record),
    record,
    topic,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Suggested prompts and capabilities — copy only; nothing here produces an answer.           */
/* ------------------------------------------------------------------------------------------ */

const firstName = (record: AssistantRecord | null) => record?.label?.split(/\s+/)[0];

/** Topic ids the inline cards open the sheet with, and the prompt (catalog key) each leads with. */
export const TOPIC_PROMPT_KEY: Record<string, AcademorixMessageKey> = {
  "coach.brief": "mobile.labels.assistant.prompt.briefToday",
  "coach.session-notes": "mobile.labels.assistant.prompt.draftNotesThisSession",
  "coach.player-summary": "mobile.labels.assistant.prompt.summarisePlayerRecent",
  "coach.assessment-wording": "mobile.labels.assistant.prompt.assessmentWording",
  "family.week": "mobile.labels.assistant.prompt.whatsOnWeek",
  "family.thread-summary": "mobile.labels.assistant.prompt.summariseThread",
  "family.translate": "mobile.labels.assistant.prompt.translateThread",
  "family.billing": "mobile.labels.assistant.prompt.explainBilling",
  "athlete.progress": "mobile.labels.assistant.prompt.howProgressing",
  "athlete.drill": "mobile.labels.assistant.prompt.suggestDrill",
};

/** Up to four prompts that fit the persona and the screen. Private screens get none. */
export function suggestedPrompts(t: T, ctx: AssistantContext): string[] {
  if (ctx.private) return [];
  const name = firstName(ctx.record);
  const base: AcademorixMessageKey[] = [];
  const key = ctx.screen.key;
  const lastMonth = name
    ? t("mobile.labels.assistant.prompt.summariseNameLastMonth", { name, endsS: endsInS(name) })
    : t("mobile.labels.assistant.prompt.summarisePlayerLastMonth");
  const prompts: string[] = [];
  if (ctx.persona === "coach") {
    if (key === "player") {
      prompts.push(
        lastMonth,
        t("mobile.labels.assistant.prompt.workOnNext"),
        t("mobile.labels.assistant.prompt.draftFamilyNote"),
      );
    } else if (key === "event") {
      base.push(
        "mobile.labels.assistant.prompt.draftSessionNotes",
        "mobile.labels.assistant.prompt.whoNotReplied",
        "mobile.labels.assistant.prompt.planFollowUp",
      );
    } else if (key === "coach.roster") {
      base.push(
        "mobile.labels.assistant.prompt.missedMost",
        "mobile.labels.assistant.prompt.groupByFocus",
      );
    } else if (key === "coach.plans") {
      base.push(
        "mobile.labels.assistant.prompt.draft60Plan",
        "mobile.labels.assistant.prompt.warmUpU12",
      );
    } else {
      base.push(
        "mobile.labels.assistant.prompt.briefToday",
        "mobile.labels.assistant.prompt.whoNotReplied",
        "mobile.labels.assistant.prompt.draftSquadMessage",
      );
    }
  } else if (ctx.persona === "family") {
    if (key === "thread") {
      base.push(
        "mobile.labels.assistant.prompt.summariseThread",
        "mobile.labels.assistant.prompt.translateToArabic",
        "mobile.labels.assistant.prompt.translateToEnglish",
      );
    } else if (key === "family.payments") {
      base.push(
        "mobile.labels.assistant.prompt.whatDoIOwe",
        "mobile.labels.assistant.prompt.explainInvoice",
      );
    } else {
      base.push(
        "mobile.labels.assistant.prompt.whatsOnWeek",
        "mobile.labels.assistant.prompt.bringSaturday",
        "mobile.labels.assistant.prompt.summariseMessages",
      );
    }
  } else {
    if (key === "athlete.progress" || key === "player") {
      base.push(
        "mobile.labels.assistant.prompt.howProgressing",
        "mobile.labels.assistant.prompt.suggestDrill",
        "mobile.labels.assistant.prompt.coachSaid",
      );
    } else {
      base.push(
        "mobile.labels.assistant.prompt.whatsNextSchedule",
        "mobile.labels.assistant.prompt.suggestDrill",
      );
    }
  }
  const all = [...prompts, ...base.map((k) => t(k))];
  const leadKey = ctx.topic ? TOPIC_PROMPT_KEY[ctx.topic] : undefined;
  const lead = leadKey ? t(leadKey) : undefined;
  const ordered = lead ? [lead, ...all.filter((p) => p !== lead)] : all;
  return ordered.slice(0, 4);
}

/** "What I can do" — the planned capabilities, per persona. */
export function capabilities(t: T, persona: AssistantPersona): string[] {
  const shared = t("mobile.labels.assistant.can.screen");
  switch (persona) {
    case "coach":
      return [
        shared,
        t("mobile.labels.assistant.can.brief"),
        t("mobile.labels.assistant.can.draftNotes"),
        t("mobile.labels.assistant.can.summarisePlayer"),
      ];
    case "family":
      return [
        shared,
        t("mobile.labels.assistant.can.weekSummary"),
        t("mobile.labels.assistant.can.summariseThreads"),
        t("mobile.labels.assistant.can.translate"),
      ];
    case "athlete":
      return [
        shared,
        t("mobile.labels.assistant.can.explainProgress"),
        t("mobile.labels.assistant.can.drillOfWeek"),
      ];
  }
}
