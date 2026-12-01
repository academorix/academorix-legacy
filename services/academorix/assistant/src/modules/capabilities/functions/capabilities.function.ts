import { coded } from "#lib/errors";
import type { ModuleKey } from "@academorix/api";

import {
  isDeniedAssistantKind,
  isGuideStep,
  ONBOARDING_GUIDE_FIELDS,
  SIGNUP_SPORTS,
  sport,
  STRUCTURE_TEMPLATES,
  type AttributeDef,
} from "@academorix/domain";
import { getAuthData } from "~encore/auth";

import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import { videoSummaryContext } from "../../agent/functions/video.function";
import { halftimeContext } from "../../match_reports/functions/match-context.function";

import {
  athleteContext,
  coachDayContext,
  eventContext,
  familyBillingContext,
  familyWeekContext,
  wearablesContext,
  type BuiltContext,
} from "../../assistant/functions/context.function";

/*
 * The assistant's capabilities — one per AI entry point in the apps. Each names the record it
 * needs (if any), the allow-listed context builder (context.ts), and the instruction the model
 * gets. The engine (services/platform/ai) does the rest: enablement, limits, redaction, metering, audit.
 * A capability tied to a module (CAPABILITY_MODULE) is answered by the shared module gate (./gate.ts).
 */

export const ASSISTANT_LOCALES = ["en", "ar", "ru"] as const;
export type AssistantLocale = (typeof ASSISTANT_LOCALES)[number];
const LANGUAGE: Record<AssistantLocale, string> = {
  en: "English",
  ar: "Modern Standard Arabic",
  ru: "Russian",
};

export const CAPABILITIES = [
  "coach.brief",
  "coach.player-summary",
  "coach.session-notes",
  "coach.assessment-wording",
  "athlete.progress",
  "athlete.drill",
  "family.week",
  "family.thread-summary",
  "family.translate",
  "family.billing",
  "onboarding.structure",
  "onboarding.guide",
  // Video analysis (phase 5a, ADR 0041): only with `ai.video.summaries` on.
  "video.match-summary",
  "assistant.ask",
  // Match Day M2 (plan §16): the coach's half-time talk points (flag `ai.match.halfTime`).
  "match.halftime-points",
  // ACA-1514: one athlete's stored wearable session numbers; only while the wearables module is
  // on (CAPABILITY_MODULE), with the Footbar and AI consents (wearables assistant-facts.ts).
  "athlete.wearables",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const isCapability = (c: string): c is Capability => CAPABILITIES.some((x) => x === c);

interface CapabilityDef {
  /** The record kind its subject id must be ("athlete" | "event" | "thread"), or none. */
  subject: "athlete" | "event" | "thread" | "step" | "fixture" | null;
  build(subjectId: string | null): Promise<BuiltContext>;
  task: string;
  maxOutputTokens: number;
}

/**
 * Message text never reaches a model (apps/academorix/docs/src/internal/standards/ai.md §2.3 hard denylist, owner decision 8 "keep
 * out of v1"; root AGENTS.md: messages are thread members only, safeguarding evidence). The two
 * thread capabilities stay in the contract so older apps get a clear refusal, but they read
 * nothing: no body, attachment, subject or participant reaches the prompt.
 */
export const MESSAGES_OFF =
  "Summaries and translations of messages are not available: message text is never sent to Academorix AI";
const messagesOff = (): Promise<BuiltContext> =>
  Promise.reject(coded.failedPrecondition("assistant_messages_off", MESSAGES_OFF));

const need = (id: string | null) => {
  if (!id)
    throw coded.invalidArgument(
      "assistant_subjectid_is_required_for_this_capability",
      "subjectId is required for this capability",
    );
  return id;
};

/** match.halftime-points: the first half so far (match-reports.ts builds the facts). */
export const HALFTIME_TASK =
  "Give the coach three to five half-time talk points from the first half so far: what went well, one thing to fix, and who needs minutes in the second half for fair play. Use the coach's plan below when given. Short bullet points.";

/**
 * athlete.wearables (ACA-1514): the athlete's measured sessions. Numbers are quoted exactly with
 * their units and never ranked or compared (systemPrompt holds the no-ranking rule too).
 */
export const WEARABLES_TASK =
  "Summarise this athlete's recent wearable sessions from the facts: for each session its date and activity, then distance, sprints, top speed and shots, and what the 5-minute splits show. Quote every number exactly as given with its unit (metres, seconds, metres per second); never estimate, round differently, rank, compare with anyone else or judge the athlete's body. If there are no sessions, say so. Under 150 words.";

/** assistant.ask: a free question, answered from the record on screen (if any). */
export const ASK_TASK =
  "Answer the user's question about their academy. If the facts don't cover it, say what you can't see and where in the app to look.";

/**
 * onboarding.guide (row 20.20): the academy journey step's field allow-list — no tenant record
 * is read. The model proposes values; the console shows each one for the founder to accept.
 */
function guideContext(step: string): Promise<BuiltContext> {
  if (!isGuideStep(step))
    throw coded.invalidArgument(
      "assistant_this_onboarding_step_has_no_guide",
      "this onboarding step has no guide",
    );
  return Promise.resolve({ facts: { step, fields: ONBOARDING_GUIDE_FIELDS[step] }, records: 0 });
}

const DEFS: Record<Exclude<Capability, "assistant.ask">, CapabilityDef> = {
  "coach.brief": {
    subject: null,
    build: () => coachDayContext(),
    task: "Write a short pre-session brief for the coach: today's sessions (time, team, venue), RSVPs still pending, and one thing to plan for this week. At most 6 bullet points.",
    maxOutputTokens: 600,
  },
  "coach.player-summary": {
    subject: "athlete",
    build: (id) => athleteContext(need(id)),
    task: "Give the coach an at-a-glance summary of this player: team and role, attendance, and the strongest and weakest recorded attributes. At most 5 bullet points.",
    maxOutputTokens: 500,
  },
  "coach.session-notes": {
    subject: "event",
    build: (id) => eventContext(need(id)),
    task: "Draft the coach's session notes: what the session was, who attended (counts; name only those absent or late), and space for the coach's own observations. Use the coach's notes below when given. Plain paragraphs, under 150 words.",
    maxOutputTokens: 600,
  },
  "coach.assessment-wording": {
    subject: "athlete",
    build: (id) => athleteContext(need(id)),
    task: 'Suggest updated attribute values for this player from the coach\'s observation below and the current values. Answer ONLY with JSON: {"rationale": string, "suggestions": [{"attribute": <attribute name exactly as given>, "value": <number or option>}]}. Suggest at most 5 changes, each within the attribute\'s scale. Never invent attributes.',
    maxOutputTokens: 600,
  },
  "athlete.progress": {
    subject: "athlete",
    build: (id) => athleteContext(need(id)),
    task: "Write a short, encouraging progress note addressed to the athlete (second person): attendance and what their recorded attributes show. Specific, positive-first, no comparison with anyone else. Under 120 words.",
    maxOutputTokens: 500,
  },
  "athlete.drill": {
    subject: "athlete",
    build: (id) => athleteContext(need(id)),
    task: "Suggest three simple drills the athlete can practise at home or before training, aimed at their lowest recorded attributes in their sport. For each: name, how to do it (one or two sentences), and how long. Safe for their age, no equipment beyond a ball or cones.",
    maxOutputTokens: 600,
  },
  "family.week": {
    subject: null,
    build: () => familyWeekContext(),
    task: "Write the guardian a short weekly summary for each child: attendance so far and the coming week's sessions (day, time, venue). Warm and specific; under 120 words in total.",
    maxOutputTokens: 600,
  },
  "family.thread-summary": {
    subject: "thread",
    build: messagesOff,
    task: "Summarise this conversation for the reader ('me'): what was said, anything they are asked to do, and any dates or times mentioned. At most 5 bullet points.",
    maxOutputTokens: 500,
  },
  "family.translate": {
    subject: "thread",
    build: messagesOff,
    task: "Translate the last messages of this conversation, keeping who said each one ('from'). Translate faithfully; do not add or remove anything.",
    maxOutputTokens: 1500,
  },
  // Spec 058 E.42: the billing assistant — read-only. It explains; any change (book, cancel,
  // pay, buy a pack) is a button in the app that runs the same endpoint and checks as by hand.
  "family.billing": {
    subject: null,
    build: () => familyBillingContext(),
    task: "Answer the payer's question about their billing from the facts: each child's sessions left (this cycle's allowance and pack sessions, with expiry dates), reservations and when they can still be cancelled for free, and what each invoice line charges and why (quantity × unit price, discount, tax, amount due). Quote amounts exactly as given; never calculate a new amount. If they ask to book, cancel, pay or buy, explain what will happen and tell them where in the app to do it — you can't change anything. Without a question, summarise balances and anything due. Under 150 words.",
    maxOutputTokens: 600,
  },
  // Onboarding "Describe it" (row 20.10): the founder's description → a structure draft the
  // step shows editable; parseStructureDraft keeps only template sports/age groups.
  "onboarding.structure": {
    subject: null,
    build: async () => ({
      facts: {
        sports: SIGNUP_SPORTS.map((s) => ({
          sport: s,
          ageGroups: STRUCTURE_TEMPLATES[s].ageGroups,
        })),
      },
      records: 0,
    }),
    task: 'Turn the academy\'s description below into a starting structure. Answer ONLY with JSON: {"branches": [branch names as written], "seasonName": string or null, "sports": [{"sport": <sport key from the facts>, "ageGroups": [<age groups from that sport\'s list>]}]}. Map ranges like "U8–U12" to every listed group in between. Never invent sports or age groups; leave a list empty when the description doesn\'t say.',
    maxOutputTokens: 600,
  },
  // Phase 5a (ADR 0041): the approved video numbers of a fixture, per persona, from
  // video-analysis as the caller; numbers come from the facts, never from the model.
  "video.match-summary": {
    subject: "fixture",
    build: (id) => videoSummaryContext(getAuthData()!, need(id)),
    task: "Write a short match summary for the reader from the measured video numbers in the facts: for each player, two or three things the numbers show (distance, high-speed running, top speed, sprints, passes, shots — use the metric names given). Quote every number exactly as given with its unit; never estimate, compare players or rank them. If a number's confidence is below 0.8, say it is approximate. If players are only counted (no AI consent), don't mention them. If the facts say `sample` is true, the numbers were made by the demo engine, not measured from the video: start by saying so. Under 120 words.",
    maxOutputTokens: 500,
  },
  "onboarding.guide": {
    subject: "step",
    build: (id) => guideContext(need(id)),
    task: 'You help an academy owner fill in one step of their academy setup. From what they say below, propose values for the step\'s fields. Answer ONLY with JSON: {"reply": string (one or two sentences; ask a question if something is unclear), "proposals": [{"field": <field name exactly as given>, "value": <string, or an array of strings for a list field>}]}. Use only the given fields and, where a field lists values, only those values. Propose nothing you were not told.',
    maxOutputTokens: 500,
  },
  "match.halftime-points": {
    subject: "fixture",
    build: (id) => halftimeContext(need(id)),
    task: HALFTIME_TASK,
    maxOutputTokens: 500,
  },
  "athlete.wearables": {
    subject: "athlete",
    build: (id) => wearablesContext(need(id)),
    task: WEARABLES_TASK,
    maxOutputTokens: 500,
  },
};

/**
 * Capabilities that exist only while an academy module is on: refused as unknown before any record
 * is read while it is off (run.ts, through the shared module gate in ./gate.ts, ACA-2890). The
 * wearables facts source is registered only while `wearables` is on (ACA-1514).
 */
export const CAPABILITY_MODULE: Partial<Record<Capability, ModuleKey>> = {
  "athlete.wearables": "wearables",
};

/**
 * Capabilities behind their own feature flag (default off): refused before any record is read
 * while the flag is off for the academy (run.ts).
 */
export const CAPABILITY_FLAG: Partial<Record<Capability, string>> = {
  "match.halftime-points": "ai.match.halfTime",
};

export function capabilityDef(c: Exclude<Capability, "assistant.ask">): CapabilityDef {
  return DEFS[c];
}

/** The same rules for every capability and the chat (stable, so the provider can cache it). */
export function systemPrompt(locale: AssistantLocale): string {
  return [
    "You are Academorix AI, an assistant inside a youth sports academy's app.",
    "Use only the facts in the user message; if something isn't there, say you don't have it. Never guess numbers.",
    "Never discuss health, medical conditions, injuries, safeguarding concerns or incidents — if asked, say this assistant can't help with that and to contact the academy.",
    "Never rate, rank or compare children against each other, and never comment on bodies or weight.",
    "Refer to children by first name only. Be kind, specific and brief.",
    "Your text is a draft a person will review and edit before using it.",
    `Write in ${LANGUAGE[locale]}.`,
  ].join("\n");
}

export function userPrompt(task: string, ctx: BuiltContext, extra: string | null): string {
  return [
    `Task: ${task}`,
    `Facts (JSON): ${JSON.stringify(ctx.facts)}`,
    ...(extra ? [`From the user: ${extra}`] : []),
  ].join("\n\n");
}

/** Chat context: the page's record, through the same allow-listed builders. */
export async function chatContext(
  kind: string | null,
  recordId: string | null,
): Promise<BuiltContext | null> {
  if (isDeniedAssistantKind(kind))
    throw coded.invalidArgument(
      "assistant_assistant_never_receives_safeguarding_or_medical",
      "The assistant never receives safeguarding or medical records",
    );
  if (!kind || !recordId) return null;
  if (kind === "athlete") {
    // C9: without the athlete's AI consent the chat still answers, without their data.
    if (!(await aiAllowedAthletes([recordId])).has(recordId))
      return { facts: { athleteWithoutAiConsent: true }, records: 0 };
    return athleteContext(recordId);
  }
  if (kind === "event" || kind === "register") return eventContext(recordId);
  // A thread is never read for the assistant (MESSAGES_OFF): the question alone, like any
  // other page without allow-listed record facts.
  return null; // other pages: the question alone (no record data)
}

export interface AttributeSuggestion {
  key: string;
  label: string;
  value: number | string | boolean;
}

/**
 * Parse the model's assessment JSON and keep only suggestions that name a real attribute of
 * the sport and fit its type and range — a suggestion is never trusted as written.
 */
export function parseAttributeSuggestions(
  text: string,
  sportKey: string,
): { rationale: string; suggestions: AttributeSuggestion[] } {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  let raw: { rationale?: unknown; suggestions?: unknown } = {};
  try {
    raw = json ? (JSON.parse(json) as typeof raw) : {};
  } catch {
    raw = {};
  }
  const defs = sport(sportKey).attributeSet.attributes;
  const byLabel = new Map(defs.map((d) => [d.label.toLowerCase(), d]));
  const out: AttributeSuggestion[] = [];
  for (const s of Array.isArray(raw.suggestions) ? raw.suggestions : []) {
    const r = s as { attribute?: unknown; value?: unknown };
    const d = typeof r.attribute === "string" ? byLabel.get(r.attribute.toLowerCase()) : undefined;
    const v = d ? coerce(d, r.value) : undefined;
    if (d && v !== undefined && !out.some((o) => o.key === d.key))
      out.push({ key: d.key, label: d.label, value: v });
  }
  return {
    rationale: typeof raw.rationale === "string" ? raw.rationale.slice(0, 600) : "",
    suggestions: out.slice(0, 5),
  };
}

function coerce(d: AttributeDef, v: unknown): number | string | boolean | undefined {
  if (d.type === "boolean") return typeof v === "boolean" ? v : undefined;
  if (d.type === "select")
    return typeof v === "string" && (d.options ?? []).includes(v) ? v : undefined;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  if (d.min !== undefined && n < d.min) return undefined;
  if (d.max !== undefined && n > d.max) return undefined;
  return d.type === "rating" ? Math.round(n) : n;
}
