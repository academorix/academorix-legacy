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
//          can ride in. `section` is the id the page's author gave a reference section (a slug).
//   kept   one Workers Analytics Engine data point per answer: the page path, its product, the
//          language, yes or no, the note with e-mail addresses, links and numbers taken out, and
//          the section id (empty for the whole page).
//          Never the IP, the user agent, the country, a time finer than the platform's own, or an
//          id. Analytics Engine keeps a data point for three months, then drops it.
//   limit  per network: a salted hash of the address and the day counts hits at the edge (the
//          Workers Rate Limiting binding) and in this isolate's memory. The salt is 16 random bytes
//          made in this isolate's memory and never written anywhere, so the hash cannot be worked
//          back to an address even by someone who reads it, and it dies with the isolate (or the
//          day). Neither counter keeps the address, and the hash never reaches the store.
//   out    204 with no body (nothing typed is echoed back), never a Set-Cookie (the entry strips
//          it anyway), Cache-Control: no-store.
//   logs   nothing: no console line names a page, an answer or a note.
//
// Support reads the answers with the Analytics Engine SQL API (docs/runbooks/help-centre.md).

/** Where the widget sends its answer (the Worker answers it; no Next route exists there). */
export const FEEDBACK_PATH = "/api/feedback";

/** The longest note kept, in characters, after the scrub. */
export const NOTE_MAX = 500;

/** The largest body read, in bytes. */
export const BODY_MAX = 2048;

/** Per network: answers per window in this isolate (the binding counts its own 10 a minute). */
export const NETWORK_RULE = { limit: 10, windowMs: 10 * 60_000 };

const LANGS = new Set(["en", "ar", "ru"]);
const KEYS = new Set(["page", "lang", "helpful", "note", "section"]);
/** A reference section's id, as the page's author wrote it: a lower-case slug, at most 64. */
const SECTION = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SECTION_MAX = 64;
/** `/<lang>/<product>/<section>/<page>`: lower-case slugs only, at most five folders deep. */
const PAGE = /^\/(en|ar|ru)(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){1,5}$/;
const MAX_KEYS = 10_000;

/**
 * A note with what could name or reach a person taken out: e-mail addresses, links, phone numbers
 * and any other run of digits (an id, a date of birth), control and invisible format characters
 * (bidi overrides, zero-width marks), extra spaces. A name typed in plain words cannot be told from
 * other words, so the widget asks for none ("Don't include a child's name or health details.").
 */
export function scrubNote(raw) {
  if (typeof raw !== "string") return "";
  const clean = raw
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/[^\s@]+@[^\s@]+/g, "[email]")
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "[link]")
    .replace(/\+?\d[\d\s().-]{5,}\d/g, "[number]")
    .replace(/\d{3,}/g, "[number]")
    .replace(/\s+/g, " ")
    .trim();
  return clean.slice(0, NOTE_MAX);
}

/**
 * The answer in a body, or null when the body is anything else: an object with exactly the keys
 * the widgets send, a known page path in a known language, a yes or no, a note only with a no, and
 * a section id only as a short lower-case slug.
 */
export function parseFeedback(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  for (const key of Object.keys(body)) if (!KEYS.has(key)) return null;
  const { page, lang, helpful, note, section } = body;
  if (typeof page !== "string" || !PAGE.test(page)) return null;
  if (typeof lang !== "string" || !LANGS.has(lang) || !page.startsWith(`/${lang}/`)) return null;
  if (typeof helpful !== "boolean") return null;
  if (note !== undefined && (typeof note !== "string" || helpful)) return null;
  if (
    section !== undefined &&
    (typeof section !== "string" || section.length > SECTION_MAX || !SECTION.test(section))
  )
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

/** This isolate's salt for the rate-limit key: random, in memory only, never written or logged. */
const newSalt = () => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
};
let salt = newSalt();

/** Count one hit on `key` in this isolate's memory (a fixed window per key). */
export function countHit(key, rule = NETWORK_RULE, now = Date.now()) {
  const cur = hits.get(key);
  if (!cur || cur.resetAt <= now) {
    if (hits.size >= MAX_KEYS) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      if (hits.size >= MAX_KEYS) hits.clear();
    }
    hits.set(key, { count: 1, resetAt: now + rule.windowMs });
    return true;
  }
  cur.count += 1;
  return cur.count <= rule.limit;
}

/** Test hook: forget every count, and take a new salt as a new isolate would. */
export function resetHits() {
  hits.clear();
  salt = newSalt();
}

/**
 * The rate-limit key of a request: a SHA-256 of this isolate's random salt, the network address
 * and the day, shortened. It lives only in the two counters (this isolate's memory and the edge
 * binding's window), never in the store or a log; without the salt, which never leaves memory, it
 * cannot be matched to an address.
 */
export async function networkKey(request, now = Date.now()) {
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  const day = new Date(now).toISOString().slice(0, 10);
  const bytes = new TextEncoder().encode(`help-feedback|${salt}|${day}|${address}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

const answer = (status, extra = {}) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store", ...extra } });

/** Whether a request is for the feedback store. */
export const isFeedbackRequest = (request) => new URL(request.url).pathname === FEEDBACK_PATH;

/**
 * Answer one feedback request. `env.HELP_FEEDBACK` is the Analytics Engine dataset and
 * `env.HELP_FEEDBACK_LIMITER` the Workers Rate Limiting binding (wrangler.jsonc). Never throws.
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

    const key = await networkKey(request, now);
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
