/*
 * Threat PI (prompt injection) and EX (exfiltration), apps/academorix/docs/src/internal/security/threat-model-ai-surface.md: the
 * last gate between a tool's allow-listed facts and the model. Pure, so it is unit-tested and run
 * by the red-team set in CI (`pnpm academorix test ai-red-team`).
 *
 * Every tool already copies an explicit field allow-list (context.ts, agent/tools/*-rule.ts). This
 * guard does not replace those lists; it makes three mistakes in them harmless:
 *
 * - a field that carries free text written by someone else (a note, a comment, a message, a
 *   reason, an answer, a summary, a caption, a bio, feedback, a transcript) is dropped, whatever
 *   tool returned it: text another person wrote is never read by the model, so it can't carry
 *   instructions into a turn. Codes travel under other names (`reasons`, `reasonCode`, `status`);
 *   a label staff set (a session title, an invoice line `description`) is not free text
 *   (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md §3);
 * - characters that hide text from the person but not from the model are removed from every
 *   string: control characters, zero-width space, bidi embeddings / overrides / isolates and
 *   marks, Unicode tag characters (invisible ASCII) and the supplementary variation selectors.
 *   ZWNJ / ZWJ stay (Persian and Arabic words and emoji need them);
 * - a list longer than a page (50 rows) is cut to the page: a tool can't hand a whole roster to an
 *   outside assistant that may have web or email tools of its own.
 *
 * The guard reports what it changed (field paths, counts), never the values.
 */

import { neverLineOf } from "./safety-lines";

/** At most this many rows per list in one tool result (plan §5, ACA-2746 policy default). */
export const PAGE_ROWS = 50;

/** Keys (any letter case) whose value is free text written by someone else. */
const FREE_TEXT_KEYS: ReadonlySet<string> = new Set([
  "note",
  "notes",
  "comment",
  "comments",
  "body",
  "remarks",
  "bio",
  "feedback",
  "transcript",
  "freetext",
  "messagebody",
  "messagetext",
  "message",
  "messages",
  "text",
  "reason",
  "content",
  "answer",
  "answers",
  "summary",
  "details",
  "caption",
]);

/**
 * camelCase keys ending in one of those words: `coachNote`, `leadNotes`, `messageBody`,
 * `leadMessage`, `replyText`, `absenceReason`, `surveyAnswer` …
 */
const FREE_TEXT_SUFFIX =
  /[a-z0-9](?:Note|Notes|Comment|Comments|Body|Remarks|Bio|Feedback|Transcript|FreeText|Message|Messages|Text|Reason|Answer|Answers)$/;

/**
 * Fields whose text Academorix itself writes, never a person, though their name looks like free
 * text: `sampleNote` (the demo-data disclosure, agent/sample-facts.ts). Adding one is a security
 * decision: it must hold server-written text only. A server code (scheduling's quote `reason`)
 * is not added: the tool says it in its own sentence (booking-rule.ts `quoteText`).
 */
const SERVER_WRITTEN_KEYS: ReadonlySet<string> = new Set(["sampleNote"]);

/** Whether a field of this name carries free text written by someone else. */
export function isFreeTextKey(key: string): boolean {
  if (SERVER_WRITTEN_KEYS.has(key)) return false;
  return FREE_TEXT_KEYS.has(key.toLowerCase()) || FREE_TEXT_SUFFIX.test(key);
}

/*
 * Invisible to a reader, visible to a model. C0 controls but tab / newline / carriage return, DEL,
 * C1 controls, zero-width space, LRM / RLM, the bidi embeddings / overrides (U+202A-202E), word
 * joiner and the invisible operators (U+2060-2064), bidi isolates (U+2066-2069), the BOM, the
 * Unicode tag block (U+E0000-E007F) and the supplementary variation selectors (U+E0100-E01EF).
 */
export function isHiddenCodePoint(cp: number): boolean {
  return (
    (cp <= 0x1f && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0x200b ||
    cp === 0x200e ||
    cp === 0x200f ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2064) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    cp === 0xfeff ||
    (cp >= 0xe0000 && cp <= 0xe007f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  );
}

/** The string with every hidden character removed (the same string when it has none). */
export function withoutHiddenCharacters(s: string): string {
  let out = "";
  let changed = false;
  for (const ch of s) {
    if (isHiddenCodePoint(ch.codePointAt(0) ?? 0)) changed = true;
    else out += ch;
  }
  return changed ? out : s;
}

/** What `guardModelFacts` changed: paths and counts only, never a value. */
export interface FactsGuardReport {
  /** Dotted paths of the free-text fields that were dropped (list rows as `[]`). */
  droppedFields: string[];
  /** Lists that were cut to PAGE_ROWS. */
  truncatedLists: number;
  /** Strings that lost at least one hidden character. */
  cleanedStrings: number;
}

export interface GuardedFacts {
  value: unknown;
  report: FactsGuardReport;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The facts as the model may read them: free-text fields dropped, hidden characters removed,
 * lists cut to a page. JSON-shaped input (what a tool's `model` output is); anything else (a
 * function, a symbol) becomes null. Keys are cleaned like values.
 */
export function guardModelFacts(value: unknown): GuardedFacts {
  const report: FactsGuardReport = { droppedFields: [], truncatedLists: 0, cleanedStrings: 0 };
  const seen = new Set<string>();
  const walk = (v: unknown, path: string): unknown => {
    if (typeof v === "string") {
      const clean = withoutHiddenCharacters(v);
      if (clean !== v) report.cleanedStrings++;
      return clean;
    }
    if (typeof v === "number" || typeof v === "boolean" || v === null) return v;
    if (Array.isArray(v)) {
      if (v.length > PAGE_ROWS) report.truncatedLists++;
      return v.slice(0, PAGE_ROWS).map((x) => walk(x, `${path}[]`));
    }
    if (isPlainObject(v)) {
      const out: Record<string, unknown> = {};
      for (const [rawKey, x] of Object.entries(v)) {
        const key = withoutHiddenCharacters(rawKey);
        const at = path ? `${path}.${key}` : key;
        if (isFreeTextKey(key)) {
          if (!seen.has(at)) {
            seen.add(at);
            report.droppedFields.push(at);
          }
          continue;
        }
        if (x === undefined) continue;
        out[key] = walk(x, at);
      }
      return out;
    }
    return null;
  };
  return { value: walk(value, ""), report };
}

// --- output allow-lists (ACA-2721) ---------------------------------------------------------------

/*
 * Threats EX and SL: what a generated tool (agent/tools/generated.ts) may hand the model. Each
 * generated tool carries an output allow-list, derived from its endpoint's answer schema by
 * `outputAllowList` (packages/academorix/cli/src/core/scripts/deploy/mcp-manifest.mjs writes it into the manifest) and applied to
 * every answer by `pickAllowed` before `guardModelFacts`. A field is left out when it is, or might
 * be:
 *
 * - special or secret (apps/academorix/docs/src/internal/privacy/field-classes.json), or personal there;
 * - a person's name (first, last, full, display, `athleteName` …): a generated tool can't run the
 *   AI consent split, so it names nobody and a child is only counted (the minors rule). A bare
 *   `name`, `title`, `subtitle`, `label`, `shortName` or `age` stays only on a thing the academy's
 *   staff label (an object under `team`, `venue`, `sessions`, `homeTeam` …, or at the top of the
 *   answer of an endpoint named for one: `getTeam`): anywhere else it may be a person's (a
 *   visitor's `name`, a search hit's `title`) and is left out (fail closed). An object is a
 *   person's under a person word, camelCase compounds too (`taggedAthletes`, `familyMembers`), or
 *   beside a person's id (`userId`, `athleteId`, `payerUserId`, `hostUserId` …);
 * - anything on a never line (security/safety-lines.ts `neverLineOf`): a `pickupList`, a
 *   `consentStatus`, a `documentCount`, a message preview, wherever it sits;
 * - contact or identity details (email, phone, address, date of birth, nationality, gender,
 *   passport, IBAN, IP address, user agent);
 * - free text written by someone else (`isFreeTextKey`);
 * - a secret (token, password, hash, one-time code, signature, credential);
 * - a link or a picture (any URL, photo, avatar, image, storage key): signed URLs and photos stay
 *   in the app;
 * - a health or safeguarding word (medical, allergy, condition, medication, injury, clearance …);
 * - anything the schema can't show (a truncated type or an open map): left out, never guessed;
 * - a cell no key names (`table.rows[][]`, a top-level list of strings): a report table's cell is
 *   whatever its column says (an athlete's, a payer's or a coach's name), so it is left out
 *   (`unkeyed_cell`), and a report's `groups[].label` is left out too: `groups` is not a labelled
 *   thing, since a report grouped by athlete labels each group with the athlete's name.
 *
 * What stays: ids, enums and status words, numbers, money in minor units, dates and times, flags,
 * and the short labels the academy's staff set (a session title, a team or venue name).
 */

/** Why an answer field never reaches the model through a generated tool. */
export type OutputFieldRefusal =
  | "special"
  | "personal"
  | "person_name"
  | "contact"
  | "bank"
  | "free_text"
  | "secret"
  | "media"
  | "health"
  | "safety_line"
  | "unkeyed_cell";

/** The field classes of the endpoint's service: names classed special / secret, and personal. */
export interface OutputFieldClasses {
  special: ReadonlySet<string>;
  personal: ReadonlySet<string>;
}

/** Names of a person that don't end in `Name`. */
const NAME_KEYS: ReadonlySet<string> = new Set([
  "surname",
  "nickname",
  "initials",
  "username",
  "names",
]);

/**
 * What a `…Name` / `…Names` field may name: a thing the academy's staff label, never a person.
 * `teamName`, `venueName`, `fromBranchName` stay; `athleteName`, `approvedByName`, `cashierName`,
 * `swimmerName`, `assistName` and every prefix not listed here are a person's (fail closed).
 */
const LABEL_NAME_PREFIXES: ReadonlySet<string> = new Set([
  "academy",
  "app",
  "area",
  "attribute",
  "award",
  "badge",
  "board",
  "branch",
  "brand",
  "business",
  "campaign",
  "category",
  "channel",
  "city",
  "class",
  "club",
  "competition",
  "country",
  "course",
  "court",
  "currency",
  "discount",
  "division",
  "drill",
  "equipment",
  "event",
  "facility",
  "field",
  "fixture",
  "form",
  "formation",
  "grade",
  "group",
  "item",
  "kit",
  "ladder",
  "lane",
  "league",
  "level",
  "location",
  "match",
  "membership",
  "metric",
  "module",
  "node",
  "offer",
  "opponent",
  "organisation",
  "organization",
  "pack",
  "package",
  "phase",
  "pitch",
  "plan",
  "policy",
  "pool",
  "position",
  "price",
  "product",
  "program",
  "programme",
  "project",
  "promo",
  "provider",
  "region",
  "report",
  "resource",
  "role",
  "room",
  "round",
  "school",
  "scope",
  "season",
  "service",
  "session",
  "shift",
  "site",
  "skill",
  "slot",
  "space",
  "sport",
  "squad",
  "stage",
  "status",
  "step",
  "structure",
  "tag",
  "tax",
  "team",
  "template",
  "test",
  "tier",
  "tournament",
  "track",
  "type",
  "unit",
  "venue",
  "workflow",
  "zone",
]);

/** Prefixes that say which of two things a label is: `fromBranchName`, `homeTeamName`. */
const NAME_QUALIFIER =
  /^(from|to|preferred|result|home|away|default|parent|current|previous|next|primary|source|target|new|old)(?=[A-Z])/;

/** Whether a `…Name` / `…Names` key names a person (anything but a listed label). */
function isPersonNameKey(name: string): boolean {
  const m = /^([a-zA-Z0-9]*?)Names?$/.exec(name);
  if (!m) return NAME_KEYS.has(name.toLowerCase());
  const prefix = (m[1] ?? "").replace(NAME_QUALIFIER, "");
  if (!prefix) return false;
  return !LABEL_NAME_PREFIXES.has(prefix.charAt(0).toLowerCase() + prefix.slice(1));
}

/**
 * Bare keys that are a name, a label or an age: kept only on a thing staff label (`onLabel`), never
 * on a person, and left out wherever the place can't say which it is.
 */
const BARE_LABEL_KEYS: ReadonlySet<string> = new Set([
  "name",
  "label",
  "shortname",
  "title",
  "subtitle",
  "age",
]);

/**
 * Text keys that may hold a person's name when their value is a string (`athletes: ["Maya"]`,
 * `winner: "Omar"`, `by: "Sara"`, `soldBy`, `headCoach`); a number under the same key (a count)
 * stays, and so does an id (`soldByUserId`).
 */
const PERSON_WORD =
  /^(by|[a-z]+By|[a-z]+Coach|athletes?|players?|coach(es)?|leaders?|winners?|runners?(Up)?|mvp|organi[sz]ers?|issuer|actor|decider|captain|attendees?|starters|bench|tagged[A-Za-z]*|scorers?|assists?|referee|host|owners?|holders?|teacher|trainer|examiner|escort|cashier|swimmer|challenger|defender|members?|staff|guardians?|parents?|children|kids?|people|persons?|users?|payers?|recipients?|participants?|personHint)$/i;

/** Keys that are a file's own name when they sit on a file (a name a person typed or uploaded). */
const FILE_LABEL_KEYS: ReadonlySet<string> = new Set([
  "name",
  "title",
  "label",
  "filename",
  "originalname",
  "originalfilename",
]);

/**
 * Object keys (singular or plural) whose objects are people; a camelCase compound by its last word
 * (`taggedAthletes`, `familyMembers`, `assignedCoach`).
 */
const PERSON_CONTAINER =
  /^(person|people|persons|athletes?|guardians?|members?|coach(es)?|staff|players?|students?|child(ren)?|kids?|parents?|leads?|contacts?|recipients?|authors?|mentions?|participants?|attendees?|owners?|payers?|users?|assignees?|creator|sender|famil(y|ies)|households?|trainees?|employees?|workers?|instructors?|holders?|signers?|visitors?|guests?|invitees?|invites?|invitations?|prospects?|candidates?|applicants?|registrants?|escorts?|hosts?|swimmers?|runners?|winners?|scorers?|referees?|teachers?|trainers?|examiners?|siblings?|dependa?e?nts?|approvers?|reviewers?|requesters?|requestors?|moderators?|reporters?|subscribers?|followers?|friends?|partners?|spouses?|caregivers?|carers?|cashiers?|captains?|challengers?|defenders?|opponents?)$/i;

/**
 * Object keys whose objects are things the academy's staff label (a camelCase compound by its last
 * word: `homeTeam`, `todaySession`, `scheduleSpaces`): a bare `name` or `title` on one is a label.
 */
const LABEL_CONTAINER =
  /^(teams?|venues?|sessions?|squads?|class(es)?|programs?|programmes?|courses?|branch(es)?|facilit(y|ies)|pitch(es)?|courts?|rooms?|locations?|sites?|spaces?|events?|fixtures?|competitions?|tournaments?|leagues?|seasons?|levels?|plans?|products?|packages?|drills?|badges?|awards?|categor(y|ies)|tags?|sports?|positions?|skills?|metrics?|divisions?|zones?|areas?|lanes?|pools?|slots?|shifts?|kits?|templates?|units?|modules?|roles?|services?|memberships?|tiers?|grades?|formations?|stages?|phases?|rounds?|ladders?|structures?|nodes?|scopes?|regions?|cit(y|ies)|countr(y|ies)|currenc(y|ies)|academ(y|ies)|clubs?|schools?|organi[sz]ations?|brands?|channels?|campaigns?|boards?|curricul(um|a)|blocks?|tracks?|resources?|equipment|apps?|forms?|discounts?|promos?|policies|policy|projects?|workflows?|reports?)$/i;

/** The last word of a camelCase, snake_case or kebab-case key (`taggedAthletes` → `Athletes`). */
function lastWord(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[\s_-]+/);
  return words[words.length - 1] ?? key;
}

/** Whether objects under this key are people (`athletes`, `taggedAthletes`, `visitor` …). */
export function isPersonContainerKey(key: string): boolean {
  return PERSON_CONTAINER.test(key) || PERSON_CONTAINER.test(lastWord(key));
}

/** Whether objects under this key are things staff label (`team`, `homeTeam`, `sessions` …). */
export function isLabelContainerKey(key: string): boolean {
  return !isPersonContainerKey(key) && LABEL_CONTAINER.test(lastWord(key));
}

/**
 * Where the top of an endpoint's answer sits, from the endpoint's name: on a person when any word
 * names one (`checkInVisitor`, `searchStaff`), on a label when its last word names a labelled thing
 * (`getTeam`, `publishVenue`), else on neither (a bare `name` there is left out).
 */
export function endpointPlace(endpoint: string | null | undefined): OutputFieldPlace {
  if (!endpoint) return { onPerson: false, onLabel: false };
  const words = endpoint.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[\s_.-]+/);
  if (words.some((w) => PERSON_CONTAINER.test(w))) return { onPerson: true, onLabel: false };
  return { onPerson: false, onLabel: LABEL_CONTAINER.test(words[words.length - 1] ?? "") };
}

/** Sibling keys that make an object a person's (any `…UserId`, `…AthleteId` … too). */
const PERSON_ID_KEYS: ReadonlySet<string> = new Set([
  "userid",
  "athleteid",
  "personid",
  "guardianid",
  "memberid",
  "coachid",
  "staffid",
  "playerid",
  "studentid",
  "childid",
  "leadid",
  "contactid",
  "recipientid",
  "authorid",
  "payerid",
  "employeeid",
  "visitorid",
  "inviteeid",
]);

/** A person's id under a qualifier: `payerUserId`, `hostUserId`, `taggedAthleteId`, `soldByStaffId`. */
const PERSON_ID_SUFFIX =
  /[a-z0-9](User|Athlete|Person|Guardian|Member|Coach|Staff|Player|Student|Child|Lead|Contact|Recipient|Author|Payer|Employee|Visitor|Invitee)Id$/;

/** Object keys whose objects are files. */
const FILE_CONTAINER =
  /^(attachments?|files?|uploads?|media|documents?|images?|photos?|receipts?|evidence)$/i;

/** Sibling keys that make an object a file's. */
const FILE_KEYS: ReadonlySet<string> = new Set(["mime", "mimetype", "contenttype", "sizebytes"]);

/**
 * Text a person writes beyond what `isFreeTextKey` drops from every tool: descriptions, subjects,
 * questions, prompts, previews, drafts, plans and copy. A generated tool can't tell a staff label
 * from a paragraph someone typed, so it leaves them all out.
 */
const OUTPUT_FREE_TEXT: ReadonlySet<string> = new Set([
  "about",
  "description",
  "detail",
  "context",
  "payload",
  "subject",
  "question",
  "questions",
  "prompt",
  "instructions",
  "excerpt",
  "snippet",
  "preview",
  "quote",
  "story",
  "narrative",
  "statement",
  "explanation",
  "rationale",
  "recommendation",
  "resolution",
  "issue",
  "objective",
  "objectives",
  "commitment",
  "commitments",
  "coachingpoints",
  "conceptline",
  "response",
  "reply",
  "html",
  "markdown",
  "copy",
  "template",
  "wording",
  "draft",
  "headline",
  "filename",
  "originalname",
]);
const OUTPUT_FREE_TEXT_SUFFIX =
  /[a-z0-9](Description|Detail|Subject|Question|Questions|Prompt|Instructions|Excerpt|Snippet|Preview|Html|Markdown|Draft|Copy|Wording|Statement|Explanation|Rationale|Recommendation|Summary|Reply|Response|FileName|Filename|Points|Line)$/;

const CONTACT =
  /e-?mail|phone|mobile|whats-?app|address|post(al)?code|zip(code)?$|birth|^dob$|dob[A-Z]|nationalit|gender|passport|emirates-?id|national-?id|^ip$|ipAddress|userAgent|geo(location)?$|latitude|longitude|^contact$|[a-z]Contact$|sentTo|maskedNumber/i;
const BANK = /bank|iban|swift|\bbic\b|routing|accountNumber|wps|payroll|payslip|salar/i;
const SECRET =
  /token|secret|password|passcode|hash|salt|otp|^pin$|pinCode|api-?key|private-?key|signature|credential/i;
const MEDIA =
  /url$|^uri$|[a-z]Uri$|href$|photo|avatar|image|picture|thumbnail|storageKey|objectKey|fileKey/i;
const HEALTH =
  /medic|allerg|condition|injur|diagnos|clearance|safeguard|health|disabilit|illness|symptom|treatment|therap|blood|pregnan|religio|ethnic|sexual/i;

/** Whether an object with these keys, under this key, is a person's. */
export function isPersonObject(parentKey: string | null, keys: readonly string[]): boolean {
  if (parentKey !== null && isPersonContainerKey(parentKey)) return true;
  return keys.some((k) => PERSON_ID_KEYS.has(k.toLowerCase()) || PERSON_ID_SUFFIX.test(k));
}

/** Whether an object with these keys, under this key, is a file's (an attachment, an upload). */
export function isFileObject(parentKey: string | null, keys: readonly string[]): boolean {
  if (parentKey !== null && FILE_CONTAINER.test(parentKey)) return true;
  return keys.some((k) => FILE_KEYS.has(k.toLowerCase()));
}

/** Where an answer field sits, and what it holds. */
export interface OutputFieldPlace {
  /** On a person's object (`isPersonObject`). */
  onPerson?: boolean;
  /** On a file's object (`isFileObject`). */
  onFile?: boolean;
  /**
   * On a thing the academy's staff label (`isLabelContainerKey`, or the top of an endpoint named
   * for one: `endpointPlace`). Only there may a bare `name` or `title` stay.
   */
  onLabel?: boolean;
  /** Its value is (or its list holds) text. */
  text?: boolean;
}

/**
 * Why this answer field may not reach the model, or null when it may. `place` says where it sits
 * and whether it holds text.
 */
export function outputFieldRefusal(
  name: string,
  classes: OutputFieldClasses,
  place: OutputFieldPlace = {},
): OutputFieldRefusal | null {
  if (classes.special.has(name)) return "special";
  if (classes.personal.has(name)) return "personal";
  const lower = name.toLowerCase();
  if (isPersonNameKey(name)) return "person_name";
  if (BARE_LABEL_KEYS.has(lower)) {
    if (place.onPerson === true) return "person_name";
    if (place.onFile === true) return "free_text";
    // Fail closed: a bare name or title stays only where the place says it labels a thing.
    if (place.onLabel !== true) return "person_name";
  }
  if (place.text === true && PERSON_WORD.test(name)) return "person_name";
  if (HEALTH.test(name)) return "health";
  if (SECRET.test(name)) return "secret";
  if (BANK.test(name)) return "bank";
  if (CONTACT.test(name)) return "contact";
  if (MEDIA.test(name)) return "media";
  if (place.onFile === true && FILE_LABEL_KEYS.has(lower)) return "free_text";
  if (isFreeTextKey(name) || OUTPUT_FREE_TEXT.has(lower) || OUTPUT_FREE_TEXT_SUFFIX.test(name))
    return "free_text";
  if (neverLineOf(name)) return "safety_line";
  return null;
}

/** Where a key sits, from the key of the object it is on (null: the top of the answer). */
function placeUnder(
  parentKey: string | null,
  endpoint: string | null | undefined,
): OutputFieldPlace {
  if (parentKey === null) return endpointPlace(endpoint);
  return {
    onPerson: isPersonContainerKey(parentKey),
    onFile: FILE_CONTAINER.test(parentKey),
    onLabel: isLabelContainerKey(parentKey),
  };
}

/**
 * A leaf no key names: a list's rows of rows (`rows[][]`) or a list at the top of the answer (`[]`).
 * Its value is whatever the position means (a report table's first column is a person's name).
 */
const UNKEYED_LEAF = /(^|\[\])\[\]$/;

/** `[].a`, `a`, `a.b[]`, `a[].b.c`: a dotted path of keys, rows as `[]`. */
const FIELD_PATH = /^(?:\[\])*(?:[^.[\]]+(?:\[\])*)?(?:\.[^.[\]]+(?:\[\])*)*$/;

/**
 * Why an allow-listed path may not reach the model, judged key by key with the place each key's
 * parent gives it (a bare `name` under `taggedAthletes` is a person's, under `teams` a label, at
 * the top of `checkInVisitor`'s answer a person's), or null. `endpoint` is the endpoint's name
 * (the catalogue key after its service). What an answer schema adds (a sibling `userId`) only
 * makes `outputAllowList` stricter, so every path it derives passes here. Pure.
 */
export function fieldPathRefusal(
  path: string,
  classes: OutputFieldClasses = { special: new Set(), personal: new Set() },
  endpoint: string | null = null,
): OutputFieldRefusal | "not_a_path" | null {
  if (!path || !FIELD_PATH.test(path)) return "not_a_path";
  const keys = pathTokens(path).filter((t) => t !== "[]");
  if (!keys.length) return "not_a_path";
  if (UNKEYED_LEAF.test(path)) return "unkeyed_cell";
  let parent: string | null = null;
  for (const key of keys) {
    const why = outputFieldRefusal(key, classes, placeUnder(parent, endpoint));
    if (why) return why;
    parent = key;
  }
  return null;
}

/** An answer schema node as the API inventory writes it (an OpenAPI-like JSON Schema). */
export interface AnswerSchema {
  type?: unknown;
  enum?: unknown;
  properties?: unknown;
  items?: unknown;
  anyOf?: unknown;
  oneOf?: unknown;
  allOf?: unknown;
  additionalProperties?: unknown;
  truncated?: unknown;
}

const SCALAR_TYPES: ReadonlySet<string> = new Set(["string", "number", "integer", "boolean"]);

/** What `outputAllowList` kept and left out (counts per reason; `unknown`: a part it can't see). */
export interface OutputAllowList {
  /** Dotted leaf paths, `[]` for a list's rows (`sessions[].id`, `tags[]`), sorted. */
  fields: string[];
  dropped: Partial<Record<OutputFieldRefusal | "unknown", number>>;
}

const asSchema = (v: unknown): AnswerSchema | null => (isPlainObject(v) ? v : null);

function typesOf(s: AnswerSchema): string[] {
  if (typeof s.type === "string") return [s.type];
  if (Array.isArray(s.type)) return s.type.filter((t): t is string => typeof t === "string");
  return [];
}

/**
 * The output allow-list of an endpoint's answer: every scalar leaf (or list of scalars) whose
 * every key on the way passes `outputFieldRefusal`. Pure. A truncated or open part of the schema
 * is left out and counted as `unknown`.
 */
export function outputAllowList(
  response: unknown,
  classes: OutputFieldClasses = { special: new Set(), personal: new Set() },
  endpoint: string | null = null,
): OutputAllowList {
  const fields = new Set<string>();
  const dropped: Partial<Record<OutputFieldRefusal | "unknown", number>> = {};
  const drop = (why: OutputFieldRefusal | "unknown") => {
    dropped[why] = (dropped[why] ?? 0) + 1;
  };
  const walk = (raw: unknown, path: string, parentKey: string | null, depth: number): void => {
    const s = asSchema(raw);
    if (!s) return;
    if (depth > 12 || s.truncated === true) return drop("unknown");
    const props = s.properties;
    if (isPlainObject(props)) {
      const keys = Object.keys(props);
      const under = placeUnder(parentKey, endpoint);
      const place = {
        onPerson: isPersonObject(parentKey, keys) || under.onPerson === true,
        onFile: isFileObject(parentKey, keys),
        onLabel: under.onLabel === true,
      };
      for (const k of keys) {
        const why = outputFieldRefusal(k, classes, place);
        if (why) {
          drop(why);
          continue;
        }
        walk(props[k], path ? `${path}.${k}` : k, k, depth + 1);
      }
      if (s.additionalProperties !== undefined && s.additionalProperties !== false) drop("unknown");
      return;
    }
    if (s.items !== undefined) return walk(s.items, `${path}[]`, parentKey, depth + 1);
    const alternatives = [s.anyOf, s.oneOf, s.allOf].find(Array.isArray);
    if (alternatives) {
      for (const alt of alternatives) walk(alt, path, parentKey, depth + 1);
      return;
    }
    if (s.additionalProperties !== undefined && s.additionalProperties !== false)
      return drop("unknown");
    const types = typesOf(s);
    const scalar = types.some((t) => SCALAR_TYPES.has(t)) || Array.isArray(s.enum);
    if (!scalar || !path) return;
    if (UNKEYED_LEAF.test(path)) return drop("unkeyed_cell");
    // A text leaf under a person word (`athletes: ["Maya"]`, `winner: "Omar"`) is a name. The key
    // itself already passed with its object's place.
    const text = types.includes("string") || (Array.isArray(s.enum) && !types.length);
    if (text && parentKey !== null && PERSON_WORD.test(parentKey)) return drop("person_name");
    fields.add(path);
  };
  walk(response, "", null, 0);
  return { fields: [...fields].sort(), dropped };
}

interface PickNode {
  leaf: boolean;
  children: Map<string, PickNode>;
}

/** `sessions[].id` → ["sessions", "[]", "id"]. */
function pathTokens(path: string): string[] {
  const out: string[] = [];
  for (const part of path.split(".")) {
    let rest = part;
    let rows = 0;
    while (rest.endsWith("[]")) {
      rest = rest.slice(0, -2);
      rows++;
    }
    if (rest) out.push(rest);
    for (let i = 0; i < rows; i++) out.push("[]");
  }
  return out;
}

function pickTree(fields: readonly string[]): PickNode {
  const root: PickNode = { leaf: false, children: new Map() };
  for (const f of fields) {
    let node = root;
    for (const t of pathTokens(f)) {
      const next = node.children.get(t) ?? { leaf: false, children: new Map() };
      node.children.set(t, next);
      node = next;
    }
    node.leaf = true;
  }
  return root;
}

const isScalar = (v: unknown): boolean =>
  v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/**
 * Only the allow-listed fields of an answer: every other key is dropped, at any depth, and a value
 * whose shape is not the one listed (an object where a scalar was listed) is dropped too. Pure; the
 * answer is never changed in place.
 */
export function pickAllowed(value: unknown, fields: readonly string[]): unknown {
  const walk = (v: unknown, node: PickNode): unknown => {
    if (Array.isArray(v)) {
      const rows = node.children.get("[]");
      if (!rows) return undefined;
      return v.map((x) => walk(x, rows)).filter((x) => x !== undefined);
    }
    if (isScalar(v)) return node.leaf ? v : undefined;
    // An object where a scalar was listed (or nothing below it was) is not the listed shape.
    if (!isPlainObject(v) || node.children.size === 0) return undefined;
    const out: Record<string, unknown> = {};
    for (const [k, child] of node.children) {
      if (k === "[]" || !Object.hasOwn(v, k)) continue;
      const picked = walk(v[k], child);
      if (picked !== undefined) out[k] = picked;
    }
    return out;
  };
  return walk(value, pickTree(fields)) ?? {};
}
