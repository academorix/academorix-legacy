// `pnpm --filter @academorix/docs test`: "Was this page helpful?" (ACA-2690), HIGH (privacy).
// Threat model (CTO 29 Nov): no cookie, no analytics id, no personal data stored or logged,
// rate-limited, and abuse of the store cannot identify a person.
//   - the store keeps the page, product, language, yes / no and a scrubbed note: never the address,
//     the user agent, the country, a cookie or an id; it answers 204 with no body and no Set-Cookie
//   - the scrub takes out numbers in any script's digits, split by any run of non-letters judged
//     as typed (every separator, however long, and symbols that fold to letters), dates, ids,
//     IBANs, e-mail addresses with spaces, punctuation, invisible marks or a bracketed "at" around
//     the @, and links; digits with letters between them are the one disguise it accepts (CTO
//     29 Nov)
//   - it refuses another origin, another type, a big body, an unknown key, a note with a yes, a
//     page the site does not have, a section the page does not declare; over the limit it answers
//     429 (one IPv6 /64 is one network; a full counter refuses, never resets); it never logs
//   - the limiter key is an HMAC under the Worker secret, the same in every isolate; nothing
//     random is made when the module loads (Workers refuse that in the global scope)
//   - the Worker entry hands it the request without credentials and strips Set-Cookie; the
//     Worker's invocation logs and traces are off in every environment
//   - the widget sends no credentials, keeps nothing in the browser and says what it does
import "./tsx-hooks.mjs";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import * as edge from "../lib/edge.mjs";
import * as store from "../lib/feedback.mjs";
import { ENTRY, workerEntryProblems } from "./check-worker-entry.mjs";
import { feedbackPages, feedbackPagesFile } from "./feedback-pages-gen.mjs";

const client = await import("../lib/feedback-client.ts");
const { FeedbackWidget } = await import("../components/feedback-widget.tsx");
const { SectionFeedback } = await import("../components/section-feedback.tsx");
const { PageRail } = await import("../components/page-rail.tsx");
const { AgentHandoff } = await import("../components/agent-handoff.tsx");
const { groupByProduct } = await import("../lib/search-groups.ts");
const { readingMinutes } = await import("../lib/reading.ts");
const { markdownOf } = await import("../lib/markdown.ts");
const { readTime } = await import("../lib/chrome-copy.ts");

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://help.academorix.com";
const ADDRESS = "203.0.113.7";
const AGENT = "Mozilla/5.0 (test agent)";
/** The limiter's HMAC key in the tests: an obviously fake value of the right length. */
const FAKE_KEY = "fake-help-feedback-key-for-tests-only-0000";

/** A fake Analytics Engine dataset and rate limiter that remember what they were given. */
function fakeEnv({ allow = true, limiterThrows = false, key = FAKE_KEY } = {}) {
  const points = [];
  const keys = [];
  return {
    points,
    keys,
    ...(key ? { HELP_FEEDBACK_KEY: key } : {}),
    HELP_FEEDBACK: { writeDataPoint: (p) => points.push(p) },
    HELP_FEEDBACK_LIMITER: {
      limit: async ({ key: counted }) => {
        keys.push(counted);
        if (limiterThrows) throw new Error("down");
        return { success: allow };
      },
    },
  };
}

function post(body, headers = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request(`${SITE}/api/feedback`, {
    method: "POST",
    body: text,
    headers: {
      origin: SITE,
      "content-type": "application/json",
      "cf-connecting-ip": ADDRESS,
      "user-agent": AGENT,
      cookie: "__Secure-better-auth.session_token=secret",
      ...headers,
    },
  });
}

const PAGE = "/en/academorix/attendance/registers";

test("a yes is kept as page, product, language and yes: nothing about the reader", async () => {
  store.resetHits();
  const env = fakeEnv();
  const res = await store.handleFeedback(post({ page: PAGE, lang: "en", helpful: true }), env);
  assert.equal(res.status, 204);
  assert.equal(await res.text(), "", "nothing typed is echoed back");
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(env.points, [
    { indexes: ["academorix"], blobs: [PAGE, "en", "yes", "", ""], doubles: [1] },
  ]);
  const kept = JSON.stringify(env.points);
  for (const secret of [ADDRESS, AGENT, "session_token", "secret"])
    assert.ok(!kept.includes(secret), `the store never keeps ${secret}`);
  // The rate-limit key is a hash: the address is never handed to the edge counter either.
  assert.equal(env.keys.length, 1);
  assert.match(env.keys[0], /^[0-9a-f]{32}$/);
  assert.ok(!env.keys[0].includes(ADDRESS));
});

test("a no keeps its note with e-mail addresses, links and numbers taken out", async () => {
  store.resetHits();
  const env = fakeEnv();
  const note =
    "Call me on +971 50 123 4567 or mail sara.k@example.com, see https://x.example/a?b=1 — id 784199012345671";
  const res = await store.handleFeedback(
    post({ page: "/ar/care/overview/who-can-see-what", lang: "ar", helpful: false, note }),
    env,
  );
  assert.equal(res.status, 204);
  const [point] = env.points;
  assert.equal(point.blobs[2], "no");
  assert.equal(point.indexes[0], "care");
  const kept = point.blobs[3];
  assert.doesNotMatch(kept, /@|example\.com|https?:|\d{3,}/);
  assert.match(kept, /\[number\]/);
  assert.match(kept, /\[email\]/);
  assert.match(kept, /\[link\]/);
  assert.ok(kept.length <= store.NOTE_MAX);
  assert.equal(store.scrubNote("a".repeat(900)).length, store.NOTE_MAX);
  // Control characters become a space; invisible format marks (a bidi override) are deleted.
  assert.equal(store.scrubNote("line\u0000one\u202etwo"), "line onetwo");
});

test("the scrub takes out numbers in every script, dates, and e-mail addresses however spaced", () => {
  for (const [typed, kept] of [
    // Arabic-Indic, Persian and Devanagari digits: NFKC leaves them, \p{Nd} catches them.
    ["call me ٠٥٠١٢٣٤٥٦٧", "call me [number]"],
    ["اتصل ٠٥٠ ١٢٣ ٤٥٦٧ شكرا", "اتصل [number] شكرا"],
    ["۰۵۰۱۲۳۴۵۶۷", "[number]"],
    ["०५०१२३४५६७", "[number]"],
    // Split by slashes, underscores, commas, dots, dashes or zero-width marks.
    ["05/01/23/45/67", "[number]"],
    ["050_123_4567", "[number]"],
    ["050,123,4567", "[number]"],
    ["05\u200b01234567", "[number]"],
    ["dob 12/05/19", "dob [number]"],
    ["dob 1/5/19", "dob [number]"],
    ["dob ١٢/٠٥/١٩", "dob [number]"],
    // Spaces around the @, or an invisible mark that used to become a space.
    ["john @gmail.com", "[email]"],
    ["john@ gmail.com", "[email]"],
    ["john @ gmail.com", "[email]"],
    ["john\u200b@gmail.com", "[email]"],
    ["john＠gmail.com", "[email]"],
    // Short numbers that name nobody stay, so a note can still point at a step.
    ["step 12 is wrong, steps 1, 2 and 3 too", "step 12 is wrong, steps 1, 2 and 3 too"],
  ])
    assert.equal(store.scrubNote(typed), kept, JSON.stringify(typed));
});

/** The parts of a phone number (05 01 23 45 67) joined by one separator. */
const PHONE = ["05", "01", "23", "45", "67"];
const phoneWith = (sep) => PHONE.join(sep);

/** What the note path stores for a no with this note (the probes go through parseFeedback). */
const storedNote = (note) =>
  store.parseFeedback(
    { page: "/en/academorix/people/athletes", lang: "en", helpful: false, note },
    new Map([["academorix/people/athletes", []]]),
  )?.note;

/** A letter as the scrub counts one, judged on the character as typed (never after NFKC). */
const LETTER = /[\p{Lu}\p{Ll}\p{Lt}\p{Lo}]/u;

/** Whether text holds a number that could name or reach a person: four digits, or three together. */
const holdsNumber = (text) => (text.match(/\p{N}/gu) ?? []).length >= 4 || /\p{N}{3}/u.test(text);

/**
 * What the scrub keeps of a number in `typed` between two letters of the note AS TYPED, or null:
 * the typed note is cut only at its own letters (no NFKC), and each letter-free stretch must come
 * out of the scrub with no number left. A letter that NFKC makes out of a symbol (™ → TM) cuts
 * nothing here, so it cannot hide a leak.
 */
function leakedNumber(typed) {
  for (const stretch of typed.split(/[\p{Lu}\p{Ll}\p{Lt}\p{Lo}]+/u)) {
    const kept = store.scrubNote(stretch);
    if (holdsNumber(kept)) return kept;
  }
  return null;
}

test("any run of non-letters between digits is a separator: 05 01 23 45 67 with each one", () => {
  const separators = [
    // The CTO's list (29 Nov).
    ["en dash", "–"],
    ["em dash", "—"],
    ["U+2010 hyphen", "‐"],
    ["U+2212 minus", "−"],
    ["bar", "|"],
    ["star", "*"],
    ["hash", "#"],
    ["tilde", "~"],
    ["apostrophe", "'"],
    ["middle dot", "·"],
    ["plus", "+"],
    ["semicolon", ";"],
    ["equals", "="],
    ["spaced hyphen", " - "],
    ["spaced en dash", " – "],
    ["spaced em dash", " — "],
    // The set the scrub already had.
    ["slash", "/"],
    ["underscore", "_"],
    ["comma", ","],
    ["dot", "."],
    ["space", " "],
    ["hyphen", "-"],
    ["colon", ":"],
    ["brackets", ")("],
    ["Arabic comma", "،"],
    ["Arabic decimal separator", "٫"],
    ["Arabic thousands separator", "٬"],
    // Others: no list to fall outside of.
    ["backslash", "\\"],
    ["quote", '"'],
    ["backtick", "`"],
    ["caret", "^"],
    ["percent", "%"],
    ["ampersand", "&"],
    ["exclamation", "!"],
    ["question", "?"],
    ["no-break space", " "],
    ["figure dash", "‒"],
    ["bullet", "•"],
    ["ideographic full stop", "。"],
    ["arrow", "→"],
    ["emoji", "\u{1f4de}"],
    ["modifier letter colon", "ː"],
    ["Arabic tatweel", "ـ"],
    ["combining mark", "́"],
    // Longer gaps: padding cannot split a number into harmless pairs.
    ["four characters", " -- "],
    ["many spaces", "     "],
    ["mixed run", " ~|~ "],
    ["tab and newline", "\t\n"],
  ];
  for (const [name, sep] of separators) {
    const typed = phoneWith(sep);
    assert.equal(store.scrubNote(typed), "[number]", `${name}: ${JSON.stringify(typed)}`);
    assert.equal(storedNote(typed), "[number]", `${name} through parseFeedback`);
    assert.equal(
      store.scrubNote(`call ${typed} please`),
      "call [number] please",
      `${name} inside words`,
    );
  }
  // The CTO's own spaced example.
  assert.equal(store.scrubNote("05 - 01 - 23 - 45 - 67"), "[number]");
});

test("the earlier bypasses stay caught, through the note path", () => {
  for (const [typed, kept] of [
    ["call ٠٥٠١٢٣٤٥٦٧", "call [number]"],
    ["۰۵۰۱۲۳۴۵۶۷", "[number]"],
    ["०५०१२३४५६७", "[number]"],
    ["０５０１２３４５", "[number]"],
    ["05/01/23/45/67", "[number]"],
    ["05_01_23_45_67", "[number]"],
    ["05,01,23,45,67", "[number]"],
    ["dob 12/05/19", "dob [number]"],
    ["john @gmail.com", "[email]"],
    ["john@ gmail.com", "[email]"],
    ["john​@gmail.com", "[email]"],
    ["mail john﹫gmail.com", "mail [email]"],
    ["john＠gmail.com", "[email]"],
    ["john ＠ gmail . com", "[email] . com"],
    ["a‮@b.co", "[email]"],
  ])
    assert.equal(storedNote(typed), kept, JSON.stringify(typed));
});

test("the verifier's forms: folded digits, ids and IBANs go; e-mail in disguise goes", () => {
  for (const [typed, kept] of [
    // NFKC folds superscript, circled and mathematical digits; Thai digits are \p{Nd} already.
    ["⁰⁵⁰¹²³⁴⁵⁶⁷", "[number]"],
    ["⓪⑤⓪①②③④⑤⑥⑦", "[number]"],
    [
      "\u{1d7ce}\u{1d7d3}\u{1d7ce}\u{1d7cf}\u{1d7d0}\u{1d7d1}\u{1d7d2}\u{1d7d3}\u{1d7d4}\u{1d7d5}",
      "[number]",
    ],
    ["๐๕๐๑๒๓๔๕๖๗", "[number]"],
    // Number signs NFKC leaves alone are still digits (\p{N}).
    ["❶❷❸❹", "[number]"],
    // The Emirates ID shape and an IBAN (its country letters stay, the digits go).
    ["784-1990-1234567-1", "[number]"],
    ["id 784-1990-1234567-1 thanks", "id [number] thanks"],
    ["AE07 0331 2345 6789 0123 456", "AE[number]"],
    ["+971 (50) 123-4567", "[number]"],
    // Invisible letters (Hangul fillers) cannot split a number: they are deleted.
    [phoneWith("ㅤ"), "[number]"],
    [phoneWith("ﾠ"), "[number]"],
    [phoneWith("ᅟ"), "[number]"],
    // E-mail with punctuation or a bracketed "at" around the @.
    ["john - @ - gmail.com", "[email]"],
    ["mail me: john @ gmail.com thanks", "mail me: [email] thanks"],
    ["john[at]gmail.com", "[email]"],
    ["john (AT) gmail.com", "[email]"],
    ["john { at } gmail.com", "[email]"],
    ["john <at> gmail.com", "[email]"],
    ["john [ @ ] gmail.com", "[email]"],
    ["write to sara.k@example.com, thanks", "write to [email] thanks"],
  ])
    assert.equal(storedNote(typed), kept, JSON.stringify(typed));
});

test("digits with letters between them stay: the one disguise the scrub accepts", () => {
  // Deliberate (CTO 29 Nov): a letter cannot be told from a word, so a number broken up by
  // letters is not one run. The widget asks for no personal details instead.
  for (const [typed, kept] of [
    ["05a01b23c45d67", "05a01b23c45d67"],
    ["o5 o1 23 45 67", "o5 o[number]"],
    ["born 5 Jan 15", "born 5 Jan 15"],
    ["step 12 is wrong, steps 1, 2 and 3 too", "step 12 is wrong, steps 1, 2 and 3 too"],
  ])
    assert.equal(storedNote(typed), kept, JSON.stringify(typed));
  // A run with no letter in it is one number however it is split, so two short numbers
  // side by side read as one (the price of no gap limit).
  assert.equal(store.scrubNote("pages 12, 13"), "pages [number]");
});

test("a symbol that folds to letters is a separator, judged as typed: ™ ℡ № ㎏ Ⓐ ʰ", () => {
  // NFKC would turn these into letters (TM, TEL, No, kg, A, (a), (一), c/o, X, h, a) that split
  // the number; the scrub decides on the character as typed, so each is a gap like a space.
  for (const sep of ["™", "℡", "№", "㎏", "Ⓐ", "Ⓑ", "⒜", "㈠", "℅", "Ⅹ", "ⅰ", "ʰ", "ᵃ", "ⁿ"]) {
    const typed = phoneWith(sep);
    assert.equal(store.scrubNote(typed), "[number]", `${sep}: ${JSON.stringify(typed)}`);
    assert.equal(storedNote(typed), "[number]", `${sep} through parseFeedback`);
    assert.equal(store.scrubNote(`call ${phoneWith(` ${sep} `)} please`), "call [number] please");
  }
  assert.equal(store.scrubNote("05Ⓐ01Ⓑ23Ⓒ45Ⓓ67"), "[number]");
  // A modifier letter NFKC leaves alone stays as typed in words, and is still a separator.
  assert.equal(store.scrubNote("コーヒー 05ー01ー23ー45ー67"), "コーヒー [number]");
  assert.equal(store.scrubNote("كـلمة"), "كـلمة");
  // Outside a number the symbol is a gap, so the words around it read as before.
  assert.equal(store.scrubNote("Academorix™ works"), "Academorix works");
});

test("no character that is not a letter as typed lets a phone number through", () => {
  // Every assigned code point in every plane (not surrogates) that is not a letter as typed
  // (\p{Lu} \p{Ll} \p{Lt} \p{Lo}, before NFKC): as the separator, once, spaced, and five in a row,
  // the note it makes has no letter as typed, so the scrub must leave no number in it at all.
  // Letters as typed are the one deliberate pass (see "digits with letters between them stay"
  // above); leakedNumber cuts only at those.
  let walked = 0;
  for (let cp = 0; cp <= 0x10ffff; cp += 1) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const sep = String.fromCodePoint(cp);
    if (LETTER.test(sep) || /\p{Cn}/u.test(sep)) continue;
    walked += 1;
    for (const typed of [phoneWith(sep), phoneWith(` ${sep} `), phoneWith(sep.repeat(5))]) {
      assert.equal(leakedNumber(typed), null, `U+${cp.toString(16)}: ${JSON.stringify(typed)}`);
    }
  }
  assert.ok(walked > 100_000, `walked ${walked} code points`);
});

test("the store refuses what the widget never sends", async () => {
  const cases = [
    [post({ page: PAGE, lang: "en", helpful: true }, { origin: "https://evil.example" }), 403],
    [post({ page: PAGE, lang: "en", helpful: true }, { origin: "null" }), 403],
    [post({ page: PAGE, lang: "en", helpful: true }, { "content-type": "text/plain" }), 415],
    [post({ page: PAGE, lang: "en", helpful: true, email: "a@b.c" }), 400],
    [post({ page: PAGE, lang: "en", helpful: true, uid: "x" }), 400],
    [post({ page: PAGE, lang: "en", helpful: true, note: "nice" }), 400],
    [post({ page: PAGE, lang: "ar", helpful: true }), 400],
    [post({ page: "https://evil.example/x", lang: "en", helpful: true }), 400],
    [post({ page: "/en/<script>", lang: "en", helpful: true }), 400],
    // Only pages the site has: a made-up path cannot carry a name, a number or an address.
    [post({ page: "/en/john-smith/0501234567/jsmith-gmail-com", lang: "en", helpful: true }), 400],
    [post({ page: "/en/maryam-0501234567/x", lang: "en", helpful: true }), 400],
    [post({ page: "/en/academorix/attendance/registers-x", lang: "en", helpful: true }), 400],
    // Only sections the page declares (this page declares none).
    [post({ page: PAGE, lang: "en", helpful: true, section: "john-smith-971501234567" }), 400],
    [post({ page: PAGE, lang: "en", helpful: true, section: "jsmith-gmail-com" }), 400],
    [post({ page: PAGE, lang: "en", helpful: "yes" }), 400],
    [post("not json"), 400],
    [post(JSON.stringify({ page: PAGE, lang: "en", helpful: false, note: "x".repeat(4000) })), 413],
    [new Request(`${SITE}/api/feedback`, { headers: { origin: SITE } }), 405],
  ];
  for (const [req, status] of cases) {
    store.resetHits();
    const env = fakeEnv();
    const res = await store.handleFeedback(req, env);
    assert.equal(res.status, status, `${req.method} ${status}`);
    assert.equal(env.points.length, 0, "a refused answer is never kept");
  }
});

test("too many answers from one network are refused, at the edge and in the isolate", async () => {
  store.resetHits();
  const env = fakeEnv();
  const answers = [];
  for (let i = 0; i <= store.NETWORK_RULE.limit; i++) {
    answers.push(
      (await store.handleFeedback(post({ page: PAGE, lang: "en", helpful: true }), env)).status,
    );
  }
  assert.deepEqual(answers.slice(0, -1), Array(store.NETWORK_RULE.limit).fill(204));
  assert.equal(answers.at(-1), 429);
  assert.equal(env.points.length, store.NETWORK_RULE.limit);
  // Another network still gets through.
  const other = await store.handleFeedback(
    post({ page: PAGE, lang: "en", helpful: true }, { "cf-connecting-ip": "198.51.100.2" }),
    env,
  );
  assert.equal(other.status, 204);
  // The edge counter saying no is a 429; the edge counter being down leaves the isolate's window.
  store.resetHits();
  const edgeNo = fakeEnv({ allow: false });
  assert.equal(
    (await store.handleFeedback(post({ page: PAGE, lang: "en", helpful: true }), edgeNo)).status,
    429,
  );
  assert.equal(edgeNo.points.length, 0);
  store.resetHits();
  const edgeDown = fakeEnv({ limiterThrows: true });
  assert.equal(
    (await store.handleFeedback(post({ page: PAGE, lang: "en", helpful: true }), edgeDown)).status,
    204,
  );
});

test("one IPv6 /64 is one network: rotating addresses inside it gets no more answers", async () => {
  store.resetHits();
  const env = fakeEnv();
  const statuses = [];
  for (let i = 1; i <= 60; i++) {
    const res = await store.handleFeedback(
      post(
        { page: PAGE, lang: "en", helpful: true },
        { "cf-connecting-ip": `2001:db8:1:2:${i.toString(16)}::${i.toString(16)}` },
      ),
      env,
    );
    statuses.push(res.status);
  }
  assert.equal(statuses.filter((s) => s === 204).length, store.NETWORK_RULE.limit);
  assert.equal(statuses.filter((s) => s === 429).length, 60 - store.NETWORK_RULE.limit);
  assert.equal(new Set(env.keys).size, 1, "one edge key for the whole /64");
  for (const [address, network] of [
    ["203.0.113.7", "203.0.113.7"],
    ["2001:db8:1:2::5", "2001:db8:1:2::/64"],
    ["2001:DB8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:2::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["::ffff:198.51.100.2", "198.51.100.2"],
  ])
    assert.equal(store.networkOf(address), network, address);
  // Another /64 is another network.
  const other = await store.handleFeedback(
    post({ page: PAGE, lang: "en", helpful: true }, { "cf-connecting-ip": "2001:db8:1:3::1" }),
    env,
  );
  assert.equal(other.status, 204);
});

test("a full counter refuses new networks and never wipes a limited one", () => {
  store.resetHits();
  const now = Date.UTC(2026, 10, 29, 9);
  const limited = "limited-network";
  for (let i = 0; i < store.NETWORK_RULE.limit; i++)
    assert.equal(store.countHit(limited, store.NETWORK_RULE, now), true);
  assert.equal(store.countHit(limited, store.NETWORK_RULE, now), false, "over its limit");
  for (let i = 0; store.countHit(`other-${i}`, store.NETWORK_RULE, now); i++)
    assert.ok(i < store.MAX_KEYS, "the counter fills at MAX_KEYS");
  assert.equal(store.countHit("one-more", store.NETWORK_RULE, now), false, "full: refused");
  assert.equal(store.countHit(limited, store.NETWORK_RULE, now), false, "still limited");
  // Once the windows run out, expired entries make room again.
  const later = now + store.NETWORK_RULE.windowMs + 1;
  assert.equal(store.countHit("one-more", store.NETWORK_RULE, later), true);
  store.resetHits();
});

test("without its dataset the store says it is unavailable, and it never logs a word", async () => {
  store.resetHits();
  const lines = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(saved)) console[k] = (...a) => lines.push(a.join(" "));
  try {
    const res = await store.handleFeedback(
      post({ page: PAGE, lang: "en", helpful: false, note: "secret words" }),
      {},
    );
    assert.equal(res.status, 503);
    const broken = await store.handleFeedback(post({ page: PAGE, lang: "en", helpful: true }), {
      HELP_FEEDBACK: {
        writeDataPoint: () => {
          throw new Error("down");
        },
      },
    });
    assert.equal(broken.status, 503);
  } finally {
    Object.assign(console, saved);
  }
  assert.deepEqual(lines, []);
  const source = readFileSync(join(app, "lib", "feedback.mjs"), "utf8");
  assert.doesNotMatch(source, /console\./, "the store has no log line");
});

test("the Worker entry answers feedback without credentials and without Set-Cookie", () => {
  const wrangler = readFileSync(join(app, "wrangler.jsonc"), "utf8");
  const entry = readFileSync(join(app, ENTRY), "utf8");
  assert.deepEqual(workerEntryProblems(wrangler, entry), []);
  const leaky = entry.replace(
    "handleFeedback(withoutCredentials(request)",
    "handleFeedback(request",
  );
  assert.ok(workerEntryProblems(wrangler, leaky).some((p) => p.includes("credentials")));
  const noBinding = wrangler.replace(
    '"binding": "HELP_FEEDBACK", "dataset": "academorix_help_feedback_dev"',
    '"binding": "OTHER", "dataset": "academorix_help_feedback_dev"',
  );
  assert.ok(workerEntryProblems(noBinding, entry).some((p) => p.includes("HELP_FEEDBACK")));
  // What the entry does to the request and the answer.
  const stripped = edge.withoutCredentials(post({ page: PAGE, lang: "en", helpful: true }));
  assert.equal(stripped.headers.get("cookie"), null);
  assert.equal(store.isFeedbackRequest(stripped), true);
  assert.equal(store.isFeedbackRequest(new Request(`${SITE}/en/api/feedback`)), false);
  assert.equal(store.FEEDBACK_PATH, client.FEEDBACK_PATH, "widget and store agree on the path");
  assert.equal(store.NOTE_MAX, client.NOTE_MAX, "widget and store agree on the note's length");
});

test("the widget sends exactly the answer, without credentials, and keeps nothing", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 204 });
  };
  assert.equal(
    await client.sendFeedback(
      { page: PAGE, lang: "en", helpful: true, note: "ignored" },
      fakeFetch,
    ),
    true,
  );
  assert.equal(
    await client.sendFeedback(
      { page: PAGE, lang: "en", helpful: false, note: "  missing  " },
      fakeFetch,
    ),
    true,
  );
  const [yes, no] = calls;
  assert.equal(yes.url, "/api/feedback");
  assert.equal(yes.init.credentials, "omit");
  assert.equal(yes.init.cache, "no-store");
  assert.deepEqual(JSON.parse(yes.init.body), { page: PAGE, lang: "en", helpful: true });
  assert.deepEqual(JSON.parse(no.init.body), {
    page: PAGE,
    lang: "en",
    helpful: false,
    note: "missing",
  });
  // Every body the widget makes passes the store's own check.
  for (const c of calls) assert.ok(store.parseFeedback(JSON.parse(c.init.body)));
  // A failure is a false, never a throw.
  assert.equal(
    await client.sendFeedback({ page: PAGE, lang: "en", helpful: true }, async () => {
      throw new Error("offline");
    }),
    false,
  );
  // No cookie, no storage, no id: the widget's code never touches them.
  for (const file of ["components/feedback-widget.tsx", "lib/feedback-client.ts"]) {
    // The code, not its comments (which say what it never does).
    const source = readFileSync(join(app, file), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(
      source,
      /document\.cookie|localStorage|sessionStorage|indexedDB|crypto\.randomUUID|navigator\.sendBeacon/,
      file,
    );
  }
});

test("the widget asks, says it is anonymous, and draws no cookie banner or id", () => {
  for (const [lang, question, privacy] of [
    [
      "en",
      "Was this page helpful?",
      "Anonymous. No cookies. Your answer goes to our support team.",
    ],
    [
      "ar",
      "هل كانت هذه الصفحة مفيدة؟",
      "دون اسم ودون ملفات تعريف ارتباط. يصل جوابك إلى فريق الدعم.",
    ],
  ]) {
    const markup = renderToStaticMarkup(h(FeedbackWidget, { lang, page: PAGE }));
    assert.match(markup, new RegExp(question.replace("?", "\\?")));
    assert.ok(markup.includes(privacy), `${lang} privacy line`);
    assert.equal((markup.match(/aria-pressed="false"/g) ?? []).length, 2, "Yes and No, unpressed");
    assert.match(markup, /aria-labelledby="[^"]+"/);
    assert.doesNotMatch(markup, /<input[^>]*type="hidden"|data-(?:uid|visitor|session)=/i);
    // Every icon is decorative: the words carry the meaning.
    for (const svg of markup.match(/<svg[^>]*>/g) ?? []) assert.match(svg, /aria-hidden="true"/);
  }
});

test("the rail: Updated, Checked, reading time, the shortcuts and the feedback widget", () => {
  const markup = renderToStaticMarkup(
    h(PageRail, {
      lang: "en",
      facts: {
        page: PAGE,
        address: `${SITE}${PAGE}`,
        updated: "2026-11-27",
        checked: "2026-11-29",
        minutes: 5,
        explain: "https://console.academorix.com/?assistant=open",
      },
    }),
  );
  const words = markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(words, /Updated 27 Nov 2026/);
  assert.match(words, /Checked against the product on 29 Nov/);
  assert.match(words, /5 min read/);
  assert.match(markup, new RegExp(`href="${PAGE}\\.md"`));
  assert.match(words, /View as Markdown/);
  assert.match(markup, /href="https:\/\/console\.academorix\.com\/\?assistant=open"/);
  assert.match(words, /Explain this page/);
  assert.match(words, /Copy page link/);
  assert.match(words, /Was this page helpful\?/);
  // Icon sizes live in the stylesheet: our icons carry no size or stroke (the Gravity icons keep
  // their library default, which the stylesheet's .help-ic size overrides), and all are decorative.
  assert.doesNotMatch(markup, /stroke-width=/);
  assert.doesNotMatch(markup, /<svg(?=[^>]*viewBox="0 0 24 24")[^>]*\swidth=/);
  for (const svg of markup.match(/<svg[^>]*>/g) ?? []) assert.match(svg, /aria-hidden="true"/);
  assert.equal(readTime(1, "ar"), "قراءة في دقيقة واحدة");
  assert.equal(readTime(2, "ar"), "قراءة في دقيقتين");
  assert.equal(readTime(5, "ar"), "قراءة في 5 دقائق");
  assert.equal(readTime(12, "ar"), "قراءة في 12 دقيقة");
  assert.equal(readingMinutes({ headings: [], contents: [{ content: "word ".repeat(401) }] }), 3);
  assert.equal(readingMinutes({ headings: [], contents: [] }), 1);
});

test("the Agent hand-off draws the page's prompt with a Copy button and its note", () => {
  const markup = renderToStaticMarkup(
    h(
      AgentHandoff,
      {
        lang: "en",
        prompt: "Which athletes on my teams missed two or more sessions in a row?",
        note: "The Assistant can't take a register for you.",
      },
      "Copy this and ask it in the app.",
    ),
  );
  assert.match(markup, /aria-label="Hand off to your Assistant"/);
  assert.match(markup, /missed two or more sessions/);
  assert.match(markup, /aria-label="Copy"/);
  assert.match(markup, /can&#x27;t take a register/);
  const page = readFileSync(
    join(app, "content", "docs", "academorix", "attendance", "registers.mdx"),
    "utf8",
  );
  assert.match(page, /<AgentHandoff/);
  assert.match(page, /missed two or more sessions/, "the CTO's missed-sessions example");
});

test("search results are grouped by product, with the product's page count", () => {
  const items = [
    { id: "a", type: "page", url: "/en/academorix/attendance/registers" },
    { id: "a1", type: "heading", url: "/en/academorix/attendance/registers#correct" },
    { id: "b", type: "page", url: "/en/app/coach/register" },
    { id: "c", type: "page", url: "/en/academorix/attendance/corrections" },
  ];
  const { items: out, heads } = groupByProduct(items, { academorix: "Academorix", app: "App" });
  assert.deepEqual(
    out.map((i) => i.id),
    ["a", "a1", "c", "b"],
  );
  assert.deepEqual(heads.get("a"), { product: "academorix", name: "Academorix", count: 2 });
  assert.deepEqual(heads.get("b"), { product: "app", name: "App", count: 1 });
  assert.equal(heads.size, 2);
});

test("View as Markdown is the page's title, description and Markdown, nothing internal", () => {
  const md = markdownOf({
    title: "Taking attendance",
    description: "Mark who came.",
    text: "## Take\n\nBody.\n",
  });
  assert.equal(md, "# Taking attendance\n\nMark who came.\n\n## Take\n\nBody.\n");
  const config = readFileSync(join(app, "source.config.ts"), "utf8");
  assert.match(config, /includeProcessedMarkdown: true/);
  const next = readFileSync(join(app, "next.config.mjs"), "utf8");
  assert.match(
    next,
    /source: "\/:lang\(en\|ar\|ru\)\/:path\*\.md", destination: "\/md\/:lang\/:path\*"/,
  );
});

test("a section answer keeps a section id the page declares, and nothing else", () => {
  const pages = new Map([["academorix/attendance/registers", ["responses"]]]);
  const parsed = store.parseFeedback(
    {
      page: PAGE,
      lang: "en",
      helpful: false,
      note: "the forbidden row is wrong",
      section: "responses",
    },
    pages,
  );
  assert.ok(parsed);
  assert.deepEqual(store.feedbackPoint(parsed), {
    indexes: ["academorix"],
    blobs: [PAGE, "en", "no", "the forbidden row is wrong", "responses"],
    doubles: [0],
  });
  for (const section of [
    "Responses",
    "response",
    "a b",
    "x".repeat(65),
    "<script>",
    "sara.k@example.com",
    "john-smith-971501234567",
    "",
    "-lead",
    7,
    null,
  ])
    assert.equal(
      store.parseFeedback({ page: PAGE, lang: "en", helpful: true, section }, pages),
      null,
      `section ${JSON.stringify(section)}`,
    );
});

test("the store's page list is every article and its declared sections, and nothing else", () => {
  const content = join(app, "content", "docs");
  const file = readFileSync(join(app, "lib", "feedback-pages.generated.json"), "utf8");
  assert.equal(file, feedbackPagesFile(content), "run node scripts/feedback-pages-gen.mjs");
  const { pages, problems } = feedbackPages(content);
  assert.deepEqual(problems, []);
  assert.ok(Object.hasOwn(pages, "academorix/attendance/registers"));
  assert.ok(!Object.hasOwn(pages, ""), "the home takes no answer");
  for (const [page, sections] of Object.entries(pages)) {
    assert.doesNotMatch(page, /\.(ar|ru)$|index$/, page);
    for (const s of sections) assert.match(s, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${page}#${s}`);
  }
  // build:cf refuses a stale list.
  const pkg = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));
  assert.match(pkg.scripts["build:cf"], /node scripts\/feedback-pages-gen\.mjs --check/);
});

test("the limiter key is an HMAC under the Worker secret: one key per network in every isolate", async () => {
  store.resetHits();
  const now = Date.UTC(2026, 10, 29, 9);
  const env = fakeEnv();
  const req = () => post({ page: PAGE, lang: "en", helpful: true });
  const first = await store.networkKey(req(), env, now);
  assert.match(first, /^[0-9a-f]{32}$/);
  // A new isolate with the same secret makes the same key, so the edge counts per network.
  store.resetHits();
  assert.equal(await store.networkKey(req(), env, now), first, "same key in another isolate");
  // A new day, another network or another secret gives another key.
  assert.notEqual(await store.networkKey(req(), env, now + 86_400_000), first);
  assert.notEqual(
    await store.networkKey(post({}, { "cf-connecting-ip": "198.51.100.2" }), env, now),
    first,
  );
  assert.notEqual(await store.networkKey(req(), fakeEnv({ key: `${FAKE_KEY}-other` }), now), first);
  // Without the secret, the plain hash of the address and the day is not the key.
  const day = new Date(now).toISOString().slice(0, 10);
  for (const guess of [`help-feedback|${day}|${ADDRESS}`, `${day}|${ADDRESS}`, ADDRESS]) {
    const digest = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(guess)),
    );
    const hex = Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
    assert.notEqual(first, hex, guess);
  }
  // A missing or short secret: a random key made in this isolate on first use stands in.
  store.resetHits();
  const bare = await store.networkKey(req(), fakeEnv({ key: "" }), now);
  assert.equal(await store.networkKey(req(), fakeEnv({ key: "short" }), now), bare);
  assert.notEqual(bare, first);
  store.resetHits();
  assert.notEqual(await store.networkKey(req(), fakeEnv({ key: "" }), now), bare);
  store.resetHits();
});

test("loading the store makes nothing random: Workers refuse that in the global scope", async () => {
  const real = crypto.getRandomValues;
  let calls = 0;
  crypto.getRandomValues = (bytes) => {
    calls++;
    return real.call(crypto, bytes);
  };
  try {
    const fresh = await import(`../lib/feedback.mjs?load=${Date.now()}`);
    assert.equal(calls, 0, "no random values at module load");
    // The stand-in key is made on the first request that needs it, and only then.
    await fresh.networkKey(post({}), {}, Date.UTC(2026, 10, 29));
    assert.equal(calls, 1);
    await fresh.networkKey(post({}), { HELP_FEEDBACK_KEY: FAKE_KEY }, Date.UTC(2026, 10, 29));
    assert.equal(calls, 1, "the secret needs no random key");
  } finally {
    crypto.getRandomValues = real;
  }
  // The secret is read from the Worker's env; the code holds no key or salt of its own.
  const source = readFileSync(join(app, "lib", "feedback.mjs"), "utf8");
  assert.match(source, /env\?\.HELP_FEEDBACK_KEY/);
  assert.doesNotMatch(source, /^(?:let|const|var) \w+ = \w*[Ss]alt\(|^let salt = /m);
});

test("the Worker keeps no invocation log or trace in any environment", () => {
  const wrangler = readFileSync(join(app, "wrangler.jsonc"), "utf8");
  const entry = readFileSync(join(app, ENTRY), "utf8");
  assert.deepEqual(workerEntryProblems(wrangler, entry), []);
  const logging = wrangler.replace(/"invocation_logs": false/, '"invocation_logs": true');
  assert.ok(workerEntryProblems(logging, entry).some((p) => p.includes("invocation_logs")));
  const tracing = wrangler.replace(
    /"traces": \{ "enabled": false \}/,
    '"traces": { "enabled": true }',
  );
  assert.ok(workerEntryProblems(tracing, entry).some((p) => p.includes("traces")));
});

test("the section widget asks under a reference section and sends the section id", async () => {
  for (const [lang, question, report] of [
    ["en", "Was this section helpful?", "Report an issue"],
    ["ar", "هل كان هذا القسم مفيدًا؟", "الإبلاغ عن مشكلة"],
    ["ru", "Этот раздел помог?", "Сообщить о проблеме"],
  ]) {
    const markup = renderToStaticMarkup(
      h(SectionFeedback, {
        lang,
        page: `/${lang}/academorix/attendance/registers`,
        section: "responses",
      }),
    );
    assert.ok(markup.includes(question), `${lang} question`);
    assert.ok(markup.includes(report), `${lang} report`);
    assert.equal((markup.match(/aria-pressed="false"/g) ?? []).length, 2, "Yes and No, unpressed");
    assert.match(markup, /aria-expanded="false"/, "Report an issue says it opens the note");
    assert.match(markup, /aria-labelledby="[^"]+"/);
    assert.doesNotMatch(markup, /<input[^>]*type="hidden"|data-(?:uid|visitor|session)=/i);
    for (const svg of markup.match(/<svg[^>]*>/g) ?? []) assert.match(svg, /aria-hidden="true"/);
  }
  // Its body passes the store's check, with the section and the note.
  const calls = [];
  await client.sendFeedback(
    { page: PAGE, lang: "en", helpful: false, note: "typo", section: "responses" },
    async (url, init) => {
      calls.push(init);
      return new Response(null, { status: 204 });
    },
  );
  assert.equal(calls[0].credentials, "omit");
  assert.deepEqual(JSON.parse(calls[0].body), {
    page: PAGE,
    lang: "en",
    helpful: false,
    note: "typo",
    section: "responses",
  });
  // On a page that declares that section, the store takes the body as it is.
  const declared = new Map([["academorix/attendance/registers", ["responses"]]]);
  assert.ok(store.parseFeedback(JSON.parse(calls[0].body), declared));
  // Like the page widget, it touches no cookie, storage or id.
  const code = readFileSync(join(app, "components", "section-feedback.tsx"), "utf8").replace(
    /\/\*[\s\S]*?\*\/|\/\/.*$/gm,
    "",
  );
  assert.doesNotMatch(
    code,
    /document\.cookie|localStorage|sessionStorage|indexedDB|crypto\.randomUUID|navigator\.sendBeacon/,
  );
  // Articles reach it through the MDX map, with the page's own path.
  const mdx = readFileSync(join(app, "components", "mdx.tsx"), "utf8");
  assert.match(mdx, /SectionFeedback: \(props: \{ section: string \}\) =>/);
  assert.match(mdx, /page\?\.url \?\s*\(?\s*<SectionFeedback lang=\{lang\} page=\{page\.url\}/);
  const route = readFileSync(join(app, "app", "[lang]", "[[...slug]]", "page.tsx"), "utf8");
  assert.match(route, /url: page\.url,/);
});
