// "Was this page helpful?" and "Was this section helpful? / Report an issue" (ACA-2690): the store
// behind the rail's feedback widget and the section widget of reference pages, answered by the
// Worker entry (custom-worker.mjs) before the app runs. Plain JS so the entry, the build gate and the
// tests share one copy.
//
// Threat model (HIGH, privacy; CTO 29 Nov): no cookie, no analytics id, no personal data stored or
// logged, rate-limited, and abuse of the store cannot identify a person.
//
//   in     POST /api/feedback, JSON {page, lang, helpful, note?, section?}, from this site's own
//          pages only (Origin = the site), at most 2 KB. Any other key is refused, so nothing else
//          can ride in. `page` must be a page this site has (lib/feedback-pages.generated.json, made
//          from content/docs by scripts/feedback-pages-gen.mjs) and `section` an id that page's
//          author declared with <SectionFeedback section="…" />: no free text rides in either.
//   kept   one Workers Analytics Engine data point per answer: the page path, its product, the
//          language, yes or no, the note with e-mail addresses, links and numbers (in any script's
//          digits) taken out, and the section id (empty for the whole page).
//          Never the IP, the user agent, the country, a time finer than the platform's own, or an
//          id. Analytics Engine keeps a data point for three months, then drops it.
//   limit  per network (an IPv4 address, or an IPv6 /64): an HMAC of the network and the day counts
//          hits at the edge (the Workers Rate Limiting binding, shared by every isolate) and in this
//          isolate's memory. The HMAC key is the Worker secret HELP_FEEDBACK_KEY (set by the owner,
//          never in this repo), so every isolate makes the same key for one network and the edge
//          count is per network; without the secret the key cannot be worked back to an address.
//          Should the secret be missing, a random key made in this isolate's memory on the first
//          request stands in (the edge then counts per isolate; the isolate window still holds).
//          Nothing is made at module load: Workers refuse random values in the global scope.
//          Neither counter keeps the address, and the key never reaches the store or a log.
//   out    204 with no body (nothing typed is echoed back), never a Set-Cookie (the entry strips
//          it anyway), Cache-Control: no-store.
//   logs   nothing: no console line names a page, an answer or a note, and the Worker's
//          invocation logs and traces are off in every environment (wrangler.jsonc), so the
//          platform keeps no per-request record of the address or headers either.
//
// Support reads the answers with the Analytics Engine SQL API (apps/academorix/docs/src/internal/runbooks/help-centre.md).
import known from "./feedback-pages.generated.json" with { type: "json" };

/** Where the widget sends its answer (the Worker answers it; no Next route exists there). */
export const FEEDBACK_PATH = "/api/feedback";

/** The longest note kept, in characters, after the scrub. */
export const NOTE_MAX = 500;

/** The largest body read, in bytes. */
export const BODY_MAX = 2048;

/** Per network: answers per window in this isolate (the binding counts its own 10 a minute). */
export const NETWORK_RULE = { limit: 10, windowMs: 10 * 60_000 };

/** The most networks this isolate counts at once; past it a new network is refused, never reset. */
export const MAX_KEYS = 10_000;

/** The shortest HELP_FEEDBACK_KEY taken as the limiter's HMAC key (32 characters). */
export const KEY_MIN = 32;

const LANGS = new Set(["en", "ar", "ru"]);
const KEYS = new Set(["page", "lang", "helpful", "note", "section"]);
/** `/<lang>/<product>/<section>/<page>`: lower-case slugs only, at most five folders deep. */
const PAGE = /^\/(en|ar|ru)(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){1,5}$/;

/** The site's pages (without the language) and the section ids each one declares. */
const PAGES = new Map(Object.entries(known.pages));

/**
 * A letter, as the scrub counts one: \p{Lu} \p{Ll} \p{Lt} \p{Lo}. A modifier letter (\p{Lm}: ː ʰ ᵃ,
 * the Arabic tatweel ـ, the Japanese ー) is not one: it reads as a mark, so it is a separator.
 */
const LETTER = /[\p{Lu}\p{Ll}\p{Lt}\p{Lo}]/u;

/**
 * Whether a character counts as a separator or a letter is decided on the character AS TYPED,
 * before NFKC: a character that is no letter as typed but folds to one (™ → TM, ℡ → TEL, № → No,
 * ㎏ → kg, Ⓐ → A, ⒜ → (a), ㈠ → (一), ℅ → c/o, Ⅹ → X, and the modifier letters ʰ → h, ᵃ → a)
 * becomes a space here, so NFKC cannot turn a separator into a letter that splits a number.
 * Characters NFKC leaves alone, and letters, are kept as typed.
 */
function blankFoldedLetters(text) {
  let out = "";
  for (const ch of text) {
    const folded = ch.normalize("NFKC");
    out += folded !== ch && !LETTER.test(ch) && LETTER.test(folded) ? " " : ch;
  }
  return out;
}

/**
 * A run of digits (CTO ruling, 29 Nov): any digit in any script (\p{N}: 0-9, Arabic-Indic, Persian,
 * Devanagari, Thai … and the number signs NFKC does not fold, such as ❶), joined by ANY run of
 * characters that are not letters (LETTER above, judged as typed: see blankFoldedLetters). So
 * every separator is covered without a list: space, / _ , . : ( ) - – — ‐ − | * # ~ ' · + ; =, the
 * spaced forms ("05 - 01 - 23"), modifier letters, and symbols that fold to letters (™ ℡ № ㎏ Ⓐ).
 * The ruling's example allows up to three separators between two digits; the gap here has no
 * length limit, because "05 -- 01 -- 23 -- 45 -- 67" (four) would otherwise split a phone number
 * into harmless-looking pairs. The two classes share no character, so the match is linear however
 * long the note is.
 *
 * Deliberate pass: digits with LETTERS between them (a letter as typed) are not one run.
 * "05a01b23c45d67" stays as typed, "o5 o1 23 45 67" keeps "o5 o" (the seven digits after the last
 * letter go), and "born 5 Jan 15" stays. A letter cannot be told from a word, so a number spelled
 * or disguised with letters is the one form the scrub accepts; the widget asks for no personal
 * details instead.
 */
const DIGIT_RUN = /\+?\p{N}(?:[^\p{Lu}\p{Ll}\p{Lt}\p{Lo}\p{N}]*\p{N})*/gu;

/** Whether a digit run could name or reach a person: four digits or more, or three together. */
const isIdentifying = (run) => (run.match(/\p{N}/gu) ?? []).length >= 4 || /\p{N}{3}/u.test(run);

/** Characters that draw nothing: format marks and every default-ignorable code point (U+3164). */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/** "[at]", "(at)", "{ AT }", "<at>": an @ spelled out in brackets. */
const BRACKETED_AT = /[[({<]\s*at\s*[\])}>]/giu;

const hasLetterOrDigit = (text) => /[\p{L}\p{N}]/u.test(text);

/**
 * Take out every e-mail address: each word holding an @, and, when the @ has nothing but
 * punctuation on a side ("john @ gmail.com", "john - @ - gmail.com"), the punctuation there and
 * the first word with a letter or a digit beyond it. The words taken out together become one
 * "[email]".
 */
function scrubEmails(text) {
  const parts = text.split(/(\s+)/u);
  const gone = new Set();
  const reach = (from, step) => {
    for (let at = from + step; at >= 0 && at < parts.length; at += step) {
      gone.add(at);
      if (hasLetterOrDigit(parts[at])) return;
    }
  };
  for (let at = 0; at < parts.length; at += 2) {
    const word = parts[at];
    if (!word.includes("@")) continue;
    gone.add(at);
    if (!hasLetterOrDigit(word.slice(0, word.indexOf("@")))) reach(at, -2);
    if (!hasLetterOrDigit(word.slice(word.lastIndexOf("@") + 1))) reach(at, 2);
  }
  let out = "";
  for (let at = 0; at < parts.length; at += 1) {
    const between = at % 2 === 1;
    if (between) {
      if (!(gone.has(at - 1) && gone.has(at + 1))) out += parts[at];
    } else if (!gone.has(at)) out += parts[at];
    else if (!gone.has(at - 2)) out += "[email]";
  }
  return out;
}

/**
 * A note with what could name or reach a person taken out: e-mail addresses (spaces, punctuation
 * or a bracketed "at" around the @ too), links, phone numbers, dates, ids, IBANs and any other run
 * of four or more digits in any script (see DIGIT_RUN), control characters, invisible characters
 * (bidi overrides, zero-width marks, Hangul fillers: deleted, so they cannot split an address or a
 * number), extra spaces. Symbols that fold to letters first become spaces (blankFoldedLetters),
 * then NFKC folds fullwidth, superscript, circled and mathematical digits and the small and
 * fullwidth @ to their plain forms. A name typed in plain words cannot be told from other words,
 * so the widget asks for none ("Don't include a child's name or health details.").
 */
export function scrubNote(raw) {
  if (typeof raw !== "string") return "";
  const folded = blankFoldedLetters(raw)
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .replace(/\p{Cc}/gu, " ")
    .replace(BRACKETED_AT, "@");
  const clean = scrubEmails(folded)
    .replace(/\b(?:https?:\/\/|www\.)\S+/giu, "[link]")
    .replace(DIGIT_RUN, (run) => (isIdentifying(run) ? "[number]" : run))
    .replace(/\s+/gu, " ")
    .trim();
  return clean.slice(0, NOTE_MAX);
}

/** The page path without its language (`/en/academorix/x` → `academorix/x`). */
const pageKey = (page, lang) => page.slice(lang.length + 2);

/**
 * The answer in a body, or null when the body is anything else: an object with exactly the keys
 * the widgets send, a page this site has in a known language, a yes or no, a note only with a no,
 * and a section only when it is one the page declares. `pages` is the site's list (the tests hand
 * in their own).
 */
export function parseFeedback(body, pages = PAGES) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  for (const key of Object.keys(body)) if (!KEYS.has(key)) return null;
  const { page, lang, helpful, note, section } = body;
  if (typeof page !== "string" || !PAGE.test(page)) return null;
  if (typeof lang !== "string" || !LANGS.has(lang) || !page.startsWith(`/${lang}/`)) return null;
  const sections = pages.get(pageKey(page, lang));
  if (!sections) return null;
  if (typeof helpful !== "boolean") return null;
  if (note !== undefined && (typeof note !== "string" || helpful)) return null;
  if (section !== undefined && (typeof section !== "string" || !sections.includes(section)))
    return null;
  return {
    page,
    lang,
    helpful,
    note: helpful ? "" : scrubNote(note ?? ""),
    section: section ?? "",
  };
}

/** The product folder of a page path (`/en/academorix/…` → `academorix`). */
export const productOfPage = (page) => page.split("/")[2] ?? "";

/**
 * The one data point an answer becomes: nothing about the person who gave it. The section id is
 * the fifth blob, so the page answers read as before.
 */
export function feedbackPoint(answer) {
  return {
    indexes: [productOfPage(answer.page)],
    blobs: [answer.page, answer.lang, answer.helpful ? "yes" : "no", answer.note, answer.section],
    doubles: [answer.helpful ? 1 : 0],
  };
}

const hits = new Map();

/**
 * Count one hit on `key` in this isolate's memory (a fixed window per key). When MAX_KEYS networks
 * are being counted, expired windows are dropped; if none has expired, a new network is refused
 * (fail closed): a count is never wiped, so a flood of other networks cannot free a limited one.
 */
export function countHit(key, rule = NETWORK_RULE, now = Date.now()) {
  const cur = hits.get(key);
  if (!cur || cur.resetAt <= now) {
    if (!cur && hits.size >= MAX_KEYS) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      if (hits.size >= MAX_KEYS) return false;
    }
    hits.set(key, { count: 1, resetAt: now + rule.windowMs });
    return true;
  }
  cur.count += 1;
  return cur.count <= rule.limit;
}

/** This isolate's stand-in key, made on the first request that needs it (never at load). */
let isolateKey;

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** Test hook: forget every count, and drop the stand-in key as a new isolate would. */
export function resetHits() {
  hits.clear();
  isolateKey = undefined;
}

/** The limiter's HMAC key: the Worker secret, or this isolate's random stand-in. */
function limiterSecret(env) {
  const secret = env?.HELP_FEEDBACK_KEY;
  if (typeof secret === "string" && secret.length >= KEY_MIN) return secret;
  if (isolateKey === undefined) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    isolateKey = hex(bytes);
  }
  return isolateKey;
}

/**
 * The network an address belongs to: an IPv4 address as it is; an IPv6 address cut to its /64
 * (one home or phone gets a whole /64, so counting single IPv6 addresses would count nothing); an
 * IPv4-mapped IPv6 address as its IPv4 address.
 */
export function networkOf(address) {
  const a = address.trim().toLowerCase().split("%")[0];
  if (!a.includes(":")) return a;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a);
  if (mapped) return mapped[1];
  const [head, tail] = a.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const gap = a.includes("::") ? Math.max(0, 8 - front.length - back.length) : 0;
  const groups = [...front, ...Array(gap).fill("0"), ...back].slice(0, 4);
  while (groups.length < 4) groups.push("0");
  return `${groups.map((g) => (Number.parseInt(g, 16) || 0).toString(16)).join(":")}::/64`;
}

/**
 * The rate-limit key of a request: an HMAC-SHA-256, under the limiter's key, of the network and
 * the day, shortened. It lives only in the two counters (this isolate's memory and the edge
 * binding's window), never in the store or a log; without the key, which is a Worker secret, it
 * cannot be matched to an address.
 */
export async function networkKey(request, env, now = Date.now()) {
  const network = networkOf(request.headers.get("cf-connecting-ip") ?? "unknown");
  const day = new Date(now).toISOString().slice(0, 10);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(limiterSecret(env)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`help-feedback|${day}|${network}`));
  return hex(new Uint8Array(mac).slice(0, 16));
}

const answer = (status, extra = {}) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store", ...extra } });

/** Whether a request is for the feedback store. */
export const isFeedbackRequest = (request) => new URL(request.url).pathname === FEEDBACK_PATH;

/**
 * Answer one feedback request. `env.HELP_FEEDBACK` is the Analytics Engine dataset,
 * `env.HELP_FEEDBACK_LIMITER` the Workers Rate Limiting binding (wrangler.jsonc) and
 * `env.HELP_FEEDBACK_KEY` the limiter's HMAC key (a Worker secret). Never throws.
 */
export async function handleFeedback(request, env, now = Date.now()) {
  try {
    if (request.method !== "POST") return answer(405, { Allow: "POST" });
    const origin = request.headers.get("origin");
    if (origin !== new URL(request.url).origin) return answer(403);
    const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") return answer(415);
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > BODY_MAX) return answer(413);

    const key = await networkKey(request, env, now);
    if (!countHit(key, NETWORK_RULE, now)) return answer(429, { "Retry-After": "600" });
    const limiter = env?.HELP_FEEDBACK_LIMITER;
    if (limiter) {
      try {
        const { success } = await limiter.limit({ key });
        if (!success) return answer(429, { "Retry-After": "60" });
      } catch {
        // The edge counter being down leaves the isolate's own window in force.
      }
    }

    const text = await request.text();
    if (new TextEncoder().encode(text).length > BODY_MAX) return answer(413);
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return answer(400);
    }
    const parsed = parseFeedback(body);
    if (!parsed) return answer(400);

    const store = env?.HELP_FEEDBACK;
    if (!store) return answer(503);
    store.writeDataPoint(feedbackPoint(parsed));
    return answer(204);
  } catch {
    return answer(503);
  }
}
