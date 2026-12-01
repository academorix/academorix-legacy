/*
 * What the console and the mobile app both need to show the assistant's answers: the tool-name to
 * message-key map, where a block's record opens, how blocks group, a figure's change, and the one
 * list of sensitive words. Pure: data in, data out. Nothing here logs, stores or sends text, and
 * the sensitive words are a refusal list (a yes / no answer), never a classifier that keeps text.
 *
 * Every number shown comes from a block the server resolved from a tool result, never from the
 * model's text (apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"). The domain cannot import the i18n or api
 * packages, so message keys are plain string literals (each is a member of the apps'
 * `AcademorixMessageKey`) and the block types are structural.
 */

const TOOL_KEY = {
  ask_user: "assistant.tool.ask_user",
  athlete_summary: "assistant.tool.athlete_summary",
  billing_overview: "assistant.tool.billing_overview",
  book_session: "assistant.tool.book_session",
  booking_quote: "assistant.tool.booking_quote",
  cancel_booking: "assistant.tool.cancel_booking",
  children: "assistant.tool.children",
  family_week: "assistant.tool.family_week",
  my_boards: "assistant.tool.my_boards",
  my_schedule: "assistant.tool.my_schedule",
  my_teams: "assistant.tool.my_teams",
  session_details: "assistant.tool.session_details",
  show_blocks: "assistant.tool.show_blocks",
  // Phase 4 persona additions.
  academy_trends: "assistant.tool.academy_trends",
  child_progress: "assistant.tool.child_progress",
  draft_report_writeup: "assistant.tool.draft_report_writeup",
  draft_session_plan: "assistant.tool.draft_session_plan",
  goal_checkin: "assistant.tool.goal_checkin",
  missed_sessions: "assistant.tool.missed_sessions",
  my_goals: "assistant.tool.my_goals",
  my_tasks: "assistant.tool.my_tasks",
  next_session_prep: "assistant.tool.next_session_prep",
  overdue_invoices: "assistant.tool.overdue_invoices",
  send_guardian_note: "assistant.tool.send_guardian_note",
  send_payment_reminder: "assistant.tool.send_payment_reminder",
  team_goals: "assistant.tool.team_goals",
  unusual_invoices: "assistant.tool.unusual_invoices",
  // ADR 0037 client UI tools (one name for all) and AI guides (plan §15).
  compose_guide: "assistant.tool.compose_guide",
  close_drawer: "assistant.tool.ui_action",
  navigate: "assistant.tool.ui_action",
  open_create: "assistant.tool.ui_action",
  open_drawer: "assistant.tool.ui_action",
  open_record: "assistant.tool.ui_action",
  set_colour_mode: "assistant.tool.ui_action",
  set_density: "assistant.tool.ui_action",
  set_filter: "assistant.tool.ui_action",
  set_language: "assistant.tool.ui_action",
  set_search: "assistant.tool.ui_action",
  set_sidebar: "assistant.tool.ui_action",
  spotlight: "assistant.tool.ui_action",
  start_device_sign_in: "assistant.tool.ui_action",
  switch_academy: "assistant.tool.ui_action",
  switch_scope: "assistant.tool.ui_action",
} as const;

/** The shared `assistant.tool.*` message keys (a plain string literal union, no i18n import). */
export type AssistantToolKey = (typeof TOOL_KEY)[keyof typeof TOOL_KEY] | "assistant.tool.other";

/** A tool's localised-name key; an unknown name reads as a generic lookup. Names only, never arguments. */
export function assistantToolKey(name: string): AssistantToolKey {
  return Object.hasOwn(TOOL_KEY, name)
    ? TOOL_KEY[name as keyof typeof TOOL_KEY]
    : "assistant.tool.other";
}

/* ---- Where a block's record opens ---- */

/** The record kinds an answer block can open; each app maps a type to its own screen. */
export type AssistantRecordTarget = {
  type: "athlete" | "team" | "session" | "invoice" | "board";
  id: string;
};

const RECORD_TYPE: Readonly<Record<string, AssistantRecordTarget["type"]>> = {
  athlete: "athlete",
  team: "team",
  session: "session",
  event: "session",
  invoice: "invoice",
  board: "board",
};

/** Ids the server hands out (`evt_…`, uuids); anything else never becomes a route. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** True for an id the app may put in a route. */
export function isSafeAssistantRecordId(id: string): boolean {
  return SAFE_ID.test(id);
}

/** Which screen a block's record opens (a booking, a tool, an unknown kind or an unsafe id: none). */
export function assistantRecordTarget(item: {
  kind: string;
  id: string;
}): AssistantRecordTarget | null {
  const type = Object.hasOwn(RECORD_TYPE, item.kind) ? RECORD_TYPE[item.kind] : undefined;
  if (!type || !SAFE_ID.test(item.id)) return null;
  return { type, id: item.id };
}

/** The longest instruction Studio AI takes (the server already cut it to this). */
export const STUDIO_INSTRUCTION_MAX = 500;

/**
 * Where a studio proposal opens: the board in Coach Studio. The instruction travels in memory,
 * never in a route or URL, so a crafted link can't pass as the assistant's. Null for anything but
 * a board, an unsafe id or an empty instruction.
 */
export function assistantStudioTarget(
  record: { kind: string; id: string },
  instruction: string,
): AssistantRecordTarget | null {
  const ai = instruction.trim().slice(0, STUDIO_INSTRUCTION_MAX);
  if (record.kind !== "board" || !SAFE_ID.test(record.id) || !ai) return null;
  return { type: "board", id: record.id };
}

/* ---- Grouping ---- */

/** The parts of an answer block that grouping reads (the api package's `AssistantBlock` fits). */
export interface AssistantViewBlock {
  kind: string;
  items?: readonly { kind: string; id: string; label: string }[];
}

/** A web answer's cited page. */
export interface AssistantWebPage {
  url: string;
  label: string;
}

/**
 * Consecutive figures share one group; everything else keeps its order. Sources go apart: the tools
 * the answer used (each once, by name) and a web answer's pages (http(s) links only, each once).
 */
export function groupAssistantBlocks<B extends AssistantViewBlock>(
  blocks: readonly B[],
): { groups: B[][]; sources: string[]; pages: AssistantWebPage[] } {
  const groups: B[][] = [];
  for (const b of blocks) {
    if (b.kind === "source") continue;
    const last = groups.at(-1);
    if (b.kind === "kpi" && last?.[0]?.kind === "kpi") last.push(b);
    else groups.push([b]);
  }
  const items = blocks.filter((b) => b.kind === "source").flatMap((b) => b.items ?? []);
  const sources = [
    ...new Set(
      items
        .filter((it) => it.kind !== "web")
        .map((it) => it.id || it.label)
        .filter(Boolean),
    ),
  ];
  const pages: AssistantWebPage[] = [];
  for (const it of items)
    if (it.kind === "web" && /^https?:\/\//i.test(it.id) && !pages.some((p) => p.url === it.id))
      pages.push({ url: it.id, label: it.label || it.id });
  return { groups, sources, pages };
}

/* ---- A figure's change ---- */

/**
 * A figure's change as printed: a direction and the server's signed number (never colour alone, the
 * sign prints). `metricDelta` does not cover this: it needs the previous value and answers a
 * relative change in whole percent, while a block carries only the absolute change (points for a
 * percent figure). Null when there is no finite change.
 */
export function assistantKpiChange(
  delta: number | undefined,
): { direction: "up" | "down" | "neutral"; delta: number } | null {
  if (delta === undefined || !Number.isFinite(delta)) return null;
  return { direction: delta > 0 ? "up" : delta < 0 ? "down" : "neutral", delta };
}

/* ---- Sensitive words (a refusal list, never a classifier) ---- */

/**
 * Words that mark medical, safeguarding or welfare talk. One list for both apps: a trailing `*`
 * is a stem (`medic*` also catches "medical", "medication"); the others are whole words (a plural
 * `s` allowed), so a name such as "Casey" survives while "Omar – injury update" does not.
 */
export const ASSISTANT_SENSITIVE_WORDS = [
  "medic*",
  "allerg*",
  "injur*",
  "safeguard*",
  "disclos*",
  "diagnos*",
  "health*",
  "concern",
  "case",
  "incident",
  "condition",
  "clearance",
  "welfare",
  "safety",
  "wellbeing",
] as const;

const STEMS = ASSISTANT_SENSITIVE_WORDS.filter((w) => w.endsWith("*")).map((w) => w.slice(0, -1));
const WHOLE = ASSISTANT_SENSITIVE_WORDS.filter((w) => !w.endsWith("*"));

/** Key names: deliberately broad (substring), a false positive costs a missing field, a false negative leaks. */
const KEY_PATTERN = new RegExp([...STEMS, ...WHOLE].join("|"), "i");
/** Free text (labels, topics): on word boundaries. */
const TEXT_PATTERN = new RegExp(
  `\\b(?:${STEMS.map((s) => `${s}\\w*`).join("|")}|(?:${WHOLE.join("|")})s?)\\b`,
  "i",
);

/**
 * The same refusal for Arabic (and Persian) script, which the Latin list above cannot read.
 * Arabic words take prefixes and suffixes ("الطبية", "وبالإصابة"), so these are stems matched as
 * substrings of the NORMALISED text (`normaliseArabic`), the broad way keys are matched: a false
 * positive costs a missing field, a false negative leaks. Each stem is written already normalised.
 */
export const ASSISTANT_SENSITIVE_STEMS_AR = [
  // medical
  "طبي", // medical, doctor (طبيب)
  "علاج", // treatment
  "دوا", // medicine (دواء)
  "ادويه", // medicines
  "عقار", // drug
  "لقاح", // vaccine
  "حساسي", // allergy
  "اصاب", // injury
  "جرح", // wound
  "جراحه", // surgery
  "ارتجاج", // concussion
  "اسعاف", // first aid, ambulance
  "مستشفي", // hospital
  "عياده", // clinic
  "صيدلي", // pharmacy
  "تشخيص", // diagnosis
  "مرض", // illness
  "صحه", // health
  "صحي", // healthy, health-related
  // case, condition, incident, concern, disclosure
  "حاله", // case, condition
  "قضيه", // case (a matter)
  "قضايا", // cases
  "واقعه", // incident
  "حادث", // incident
  "قلق", // concern, worry
  "مخاوف", // concerns
  "شكوي", // complaint
  "بلاغ", // report, disclosure
  "افصاح", // disclosure
  // safety, welfare, safeguarding
  "سلامه", // safety
  "حمايه", // protection, safeguarding
  "رعايه", // welfare, care
  "رفاه", // welfare, wellbeing
  "عافيه", // wellbeing
  "اعتداء", // abuse
  "اساءه", // abuse
  "تحرش", // harassment
  // broken plurals, which do not contain their singular's letters in order
  "حوادث", // incidents
  "امراض", // illnesses
  "اطباء", // doctors
  "جروح", // wounds
  "شكاوي", // complaints
  "وقايع", // incidents (وقائع, hamza on yeh normalised)
  "عقاقير", // drugs
  "اعراض", // symptoms
  "مصاب", // injured (an injured person)
  "كسور", // fractures
  // more nouns whose affixed forms the suffix list below does not reach
  "طبيب", // doctor
  "ممرض", // nurse
  "دواء", // medicine
  "جراح", // surgeon, surgery (the heh form is covered by the suffix list)
  "رفاهي", // welfare (رفاهية)
  "ابلاغ", // reporting
  "كسر", // fracture
  "نفسي", // psychological (also "my self": the cost of a refusal list)
  "تنمر", // bullying
  "طواري", // emergency (طوارئ)
  "مريض", // patient, ill
  "اضطراب", // disorder, disturbance
  "مصدوم", // injured (also Persian)
  // Persian (letters already folded: ی->ي, ک->ك, آ->ا)
  "پزشك", // doctor, medicine
  "درمان", // treatment
  "بيماري", // illness
  "بيمارستان", // hospital
  "اسيب", // injury (آسیب)
  "دارو", // medicine
  "اورژانس", // emergency
  "سلامت", // health, safety
  "بيمار", // patient, ill (بیمار, بیماران: the Persian plural takes -ان)
  "ايمني", // safety (ایمنی)
] as const;

/**
 * A stem written with the feminine ending (heh after normalisation) also matches the form that
 * takes a suffix, where the ending turns into a plain teh ("سلامتك", "حالتي", "صحتها"), and its
 * sound plural in -at ("حالات", "عيادات", "جراحات").
 */
const STEM_FORMS: readonly string[] = ASSISTANT_SENSITIVE_STEMS_AR.flatMap((stem) =>
  stem.endsWith("\u0647")
    ? [stem, `${stem.slice(0, -1)}\u062A`, `${stem.slice(0, -1)}\u0627\u062A`]
    : [stem],
);

/**
 * Arabic and Persian letters to one spelling, so a stem matches however the word was typed: marks
 * (tashkeel, dagger alef) and tatweel removed; alef with hamza or madda to a bare alef; alef maqsura
 * and Persian yeh to yeh; teh marbuta to heh; Persian kaf to kaf; hamza on waw or yeh to the letter.
 */
export function normaliseArabic(text: string): string {
  return (
    text
      .normalize("NFKC")
      // Zero-width and bidi marks inside a word (ZWSP, ZWNJ, ZWJ, LRM, RLM, embeddings, isolates, the
      // Arabic letter mark, BOM, soft hyphen) are typing accidents: Persian text uses ZWNJ all the time.
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u061C\uFEFF\u00AD]/g, "")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[\u0622\u0623\u0625\u0671]/g, "\u0627")
      .replace(/[\u0649\u06CC]/g, "\u064A")
      .replace(/\u0629/g, "\u0647")
      .replace(/\u06A9/g, "\u0643")
      .replace(/\u0624/g, "\u0648")
      .replace(/\u0626/g, "\u064A")
  );
}

const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F]/;

/**
 * Ordinary Arabic prefixes (and, so, with, for, like, the) and suffixes (the prefixes are BOUNDED at four: the
 * alternatives overlap, so an unbounded run of them backtracks exponentially on text that then fails to match;
 * a real word stacks at most two or three, "وبالإصابات" is و + بال): a plural or dual ending (ات ون
 * ين ان) and then a pronoun or ending, each optional, so "إصاباتهم" (their injuries) and "بلاغاتها" (her
 * reports) read like "إصابات" and "إصابتهم".
 */
const AR_PREFIX =
  "(?:\u0648\u0627\u0644|\u0628\u0627\u0644|\u0641\u0627\u0644|\u0643\u0627\u0644|\u0644\u0644|\u0627\u0644|\u0648|\u0641|\u0628|\u0644|\u0643){0,4}";
const AR_SUFFIX =
  "(?:\u0627\u062A|\u0648\u0646|\u064A\u0646|\u0627\u0646)?(?:\u062A\u0647\u0627|\u062A\u0647\u0645|\u062A\u0643\u0645|\u062A\u0646\u0627|\u062A\u0643|\u062A\u064A|\u0647\u0627|\u0647\u0645|\u0647\u0646|\u0643\u0645|\u0646\u0627|\u0647|\u0643|\u064A|\u0627|\u062A)?";

/**
 * Free text matches on WORDS, like the Latin side: a stem form, with the ordinary prefixes before it
 * and the ordinary suffixes after it, alone between non-letters. So "تطبيق" (app), "دوام" (hours),
 * "محادثة" (conversation), "صحيح" (correct), "طبيعة" (nature) and "أصابع" (fingers) pass, while
 * "الطبية", "وبالإصابات" and "حالاتهم" are refused. A surname that is itself a listed word (سلامة) is
 * refused: a name cannot be told from the word, and the cost of a refusal is a missing field.
 */
const AR_WORD = new RegExp(
  `(?<![\\p{L}\\p{M}])${AR_PREFIX}(?:${[...STEM_FORMS].sort((a, b) => b.length - a.length).join("|")})${AR_SUFFIX}(?![\\p{L}\\p{M}])`,
  "u",
);

function arabicNormalised(text: string): string | null {
  // Normalise first: presentation forms (U+FB50 to U+FEFF) only become Arabic letters then.
  const t = normaliseArabic(text);
  return ARABIC_SCRIPT.test(t) ? t : null;
}

/** Keys: broad, a stem anywhere (a false positive only hides a field). */
function arabicKeyHit(text: string): boolean {
  const t = arabicNormalised(text);
  return t !== null && STEM_FORMS.some((stem) => t.includes(stem));
}

/** Free text: a listed word, with ordinary prefixes and suffixes, between non-letters. */
function arabicTextHit(text: string): boolean {
  const t = arabicNormalised(text);
  return t !== null && AR_WORD.test(t);
}

/** True when a field or key name looks medical or safeguarding-related (substring match). */
export function isSensitiveAssistantKey(key: string): boolean {
  return KEY_PATTERN.test(key) || arabicKeyHit(key);
}

/** True when free text (a label, a topic) reads as medical or safeguarding talk (word match, Arabic too). */
export function isSensitiveAssistantText(text: string): boolean {
  return TEXT_PATTERN.test(text) || arabicTextHit(text);
}
