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

const PRIVATE_SCREEN: AssistantScreen = { key: "private", label: "This screen is private" };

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

const TAB_LABEL: Record<string, string> = {
  roster: "Roster",
  plans: "Plans",
  notes: "Notes",
  me: "Me",
  schedule: "Schedule",
  progress: "Progress",
  goals: "Goals",
  family: "Family",
  payments: "Payments",
};

const HOME_LABEL: Record<AssistantPersona, string> = {
  coach: "Today",
  family: "Home",
  athlete: "Home",
};

const KIND_NOUN: Record<AssistantRecordKind, string> = {
  athlete: "Player profile",
  event: "Session",
  team: "Team",
  thread: "Conversation",
  plan: "Session plan",
  board: "Tactics board",
  lineup: "Line-up",
  invoice: "Invoice",
  order: "Order",
};

const possessive = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

/** A friendly chip label for a record: "Omar's profile", "U12 Training", "Conversation". */
export function recordLabel(record: AssistantRecord): string {
  if (!record.label) return KIND_NOUN[record.kind];
  if (record.kind === "athlete") return `${possessive(record.label)} profile`;
  return record.label;
}

function screenFor(
  persona: AssistantPersona,
  segments: string[],
  record: AssistantRecord | null,
): AssistantScreen {
  const [first, second] = segments;
  if (record) {
    const key = record.kind === "athlete" ? "player" : record.kind;
    return { key, label: recordLabel(record) };
  }
  if (!first || first === persona) {
    if (!second) return { key: `${persona}.home`, label: HOME_LABEL[persona] };
    return { key: `${persona}.${second}`, label: TAB_LABEL[second] ?? "This screen" };
  }
  if (first === "messages") return { key: "messages", label: "Messages" };
  return { key: first, label: TAB_LABEL[first] ?? "This screen" };
}

/**
 * The only way the assistant learns about the current screen. Private routes return a
 * context with no record and no topic; everything else is stripped and allow-listed.
 */
export function buildAssistantContext(input: BuildAssistantContextInput): AssistantContext {
  const { persona, pathname } = input;
  if (isPrivateRoute(pathname)) {
    return { persona, private: true, screen: PRIVATE_SCREEN, record: null, topic: null };
  }
  const segments = segmentsOf(pathname);
  const params = stripSensitive(input.params ?? {}) as Record<string, unknown>;
  const record =
    toAssistantRecord(input.record) ?? toAssistantRecord(recordFromRoute(segments, params));
  const topic = cleanText(input.topic, 40) ?? null;
  return {
    persona,
    private: false,
    screen: screenFor(persona, segments, record),
    record,
    topic,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Suggested prompts and capabilities — copy only; nothing here produces an answer.           */
/* ------------------------------------------------------------------------------------------ */

const firstName = (record: AssistantRecord | null) => record?.label?.split(/\s+/)[0];

/** Topic ids the inline cards open the sheet with, and the prompt each one leads with. */
export const TOPIC_PROMPT: Record<string, string> = {
  "coach.brief": "Brief me on today",
  "coach.session-notes": "Draft notes for this session",
  "coach.player-summary": "Summarise this player's recent sessions",
  "coach.assessment-wording": "Suggest wording for this assessment",
  "family.week": "What's on this week?",
  "family.thread-summary": "Summarise this thread",
  "family.translate": "Translate this thread (English ↔ Arabic)",
  "athlete.progress": "How am I progressing?",
  "athlete.drill": "Suggest a drill for this week",
};

/** Up to four prompts that fit the persona and the screen. Private screens get none. */
export function suggestedPrompts(ctx: AssistantContext): string[] {
  if (ctx.private) return [];
  const name = firstName(ctx.record);
  const base: string[] = [];
  const key = ctx.screen.key;
  if (ctx.persona === "coach") {
    if (key === "player") {
      base.push(
        name ? `Summarise ${possessive(name)} last month` : "Summarise this player's last month",
        "What should we work on next?",
        "Draft a note for the family",
      );
    } else if (key === "event") {
      base.push("Draft session notes", "Who hasn't replied yet?", "Plan a follow-up session");
    } else if (key === "coach.roster") {
      base.push("Who has missed the most sessions?", "Group players by focus area");
    } else if (key === "coach.plans") {
      base.push("Draft a 60-minute session plan", "Suggest a warm-up for U12s");
    } else {
      base.push("Brief me on today", "Who hasn't replied yet?", "Draft a message to the squad");
    }
  } else if (ctx.persona === "family") {
    if (key === "thread") {
      base.push("Summarise this thread", "Translate to Arabic", "Translate to English");
    } else if (key === "family.payments") {
      base.push("What do I owe this month?", "Explain this invoice");
    } else {
      base.push("What's on this week?", "What should we bring on Saturday?", "Summarise messages");
    }
  } else {
    if (key === "athlete.progress" || key === "player") {
      base.push("How am I progressing?", "Suggest a drill for this week", "What did my coach say?");
    } else {
      base.push("What's next on my schedule?", "Suggest a drill for this week");
    }
  }
  const lead = ctx.topic ? TOPIC_PROMPT[ctx.topic] : undefined;
  const all = lead ? [lead, ...base.filter((p) => p !== lead)] : base;
  return all.slice(0, 4);
}

/** "What I can do" — the planned capabilities, per persona. */
export function capabilities(persona: AssistantPersona): string[] {
  const shared = "Answer questions about the screen you're on";
  switch (persona) {
    case "coach":
      return [
        shared,
        "Brief you on the day: sessions, replies, registers",
        "Draft session notes and assessment wording for you to edit",
        "Summarise a player's recent sessions",
      ];
    case "family":
      return [
        shared,
        "Summarise the week for each child",
        "Summarise long message threads",
        "Translate messages between English and Arabic",
      ];
    case "athlete":
      return [shared, "Explain your progress in plain words", "Suggest a drill of the week"];
  }
}
