// ACA-2938: the status file. The feed parser (incident, maintenance to come and under way, closed by
// the title's template prefix (r2) or the text's template opening (r3) in English and Arabic, never by
// free text, checked against the approved templates file, the 24-hour backstop, empty, malformed, links
// off the status page), the cron (writes only a change or a heartbeat, keeps the last answer on a bad
// feed), the route (served on the switched hosts only, from KV, with the API down and while maintenance
// is on), and the staging-only override that production never reads (r2). The product lead is read in
// either script, "Academorix:" or "أكاديموريكس:" (N1 r2), with a test per language.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";

import * as client from "../../../../../packages/academorix/domain/src/core/site/status-file.ts";
import { EDGE_HEADER, type Env, type Fetcher, handle } from "../main.ts";
import { MAINTENANCE_KEYS, resetMaintenanceCache } from "../functions/maintenance.ts";
import {
  cleanTitle,
  INCIDENT_QUIET_MS,
  LEAD_SEPARATORS,
  parseStatusFeed,
  PRODUCT_LEADS,
  readFeed,
  RUNNING_QUIET_MS,
  type StatusFile,
} from "../functions/status-feed.ts";
import {
  DEFAULT_FEED_URL,
  feedUrl,
  HEARTBEAT_MS,
  parseOverride,
  readOverride,
  resetStatusCache,
  runStatusCron,
  STALE_MS,
  STATUS_FILE_PATH,
  STATUS_KEY,
  STATUS_OVERRIDE_KEY,
  STATUS_URL,
} from "../functions/status.ts";

const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const rfc = (ms: number) => new Date(ms).toUTCString().replace("GMT", "-0000");
const MIN = 60_000;

/** One RSS item as Better Stack writes it. */
function item(o: {
  title: string;
  path: string;
  at: number;
  text?: string;
  category?: string;
  hash?: string;
}): string {
  return `<item>
      <title>${o.title}</title>
      <link>${STATUS_URL}/${o.path}</link>
      <pubDate>${rfc(o.at)}</pubDate>
      <guid isPermaLink="false">${STATUS_URL}/${o.path}#${o.hash ?? "a1"}</guid>
      ${o.category ? `<category>${o.category}</category>` : ""}
      <description>${o.text ?? ""}</description>
    </item>`;
}
const rss = (...items: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Status updates | Academorix</title>
    <link>${STATUS_URL}/</link>
    ${items.join("\n")}
  </channel>
</rss>`;

const investigating = item({
  title: "Academorix: We are investigating a problem with sign-in",
  path: "incident/77",
  at: NOW - 10 * MIN,
  text: "Academorix: We are investigating a problem with sign-in. Some people may be affected right now. We will post an update by 20:30 UAE time.",
});
const resolved = item({
  title: "Academorix: Resolved: the problem with sign-in",
  path: "incident/77",
  at: NOW - 2 * MIN,
  hash: "b2",
  text: "Academorix: The problem with sign-in is resolved. Everything has worked normally since 19:55 UAE time. / Academorix: تم حل المشكلة في تسجيل الدخول",
});

// The live feed on 30 Nov 2026 (one maintenance item), word for word.
const LIVE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Status updates | Academorix</title>
    <description>Incidents and maintenance reported on status page for Academorix</description>
    <link>https://status.academorix.com/</link>
    <language>en</language>
    <atom:link rel="self" type="application/rss+xml" href="https://status.academorix.com/feed"/>
    <item>
      <title>Maintenance: Maintenance: sign-in, app and academy websites</title>
      <link>https://status.academorix.com/maintenance/1140656</link>
      <pubDate>Mon, 30 Nov 2026 18:27:35 -0000</pubDate>
      <guid isPermaLink="false">https://status.academorix.com/incident/1140656#1816dc6ea4dd</guid>
      <category>Maintenance</category>
      <description>We're completing an update to our hosting infrastructure. Sign-in, the app and academy websites are unavailable until it's done. No data is affected. We'll post here when everything is back.</description>
    </item>
  </channel>
</rss>
`;

const parse = (xml: string, now = NOW) => parseStatusFeed(xml, now, STATUS_URL);

test("an open incident is the incident state, with its title, first update and link", () => {
  const f = parse(rss(investigating))!;
  assert.equal(f.state, "incident");
  assert.equal(f.phase, null);
  assert.equal(f.title, "Academorix: We are investigating a problem with sign-in");
  assert.equal(f.start, new Date(NOW - 10 * MIN).toISOString());
  assert.equal(f.url, `${STATUS_URL}/incident/77`);
  assert.equal(f.id, "incident/77");
  assert.equal(f.end, null);
});

test("the live feed's maintenance reads as maintenance under way, the prefix taken off", () => {
  const f = parse(LIVE)!;
  assert.equal(f.state, "maintenance");
  assert.equal(f.phase, "running");
  assert.equal(f.title, "sign-in, app and academy websites");
  assert.equal(f.url, "https://status.academorix.com/maintenance/1140656");
  assert.equal(f.id, "maintenance/1140656");
});

test("scheduled maintenance is planned, and the scheduled text's 'when the work is complete' does not close it", () => {
  const f = parse(
    rss(
      item({
        title: "Scheduled maintenance: Academorix: Scheduled maintenance on Monday 7 December 2026",
        path: "maintenance/5",
        at: NOW - 60 * MIN,
        category: "Maintenance",
        text: "Academorix: We will carry out planned maintenance on Monday 7 December 2026, from 01:00 to 03:00 UAE time. During this time, sign-in will not be available. We will post here when the work is complete.",
      }),
    ),
  )!;
  assert.equal(f.state, "maintenance");
  assert.equal(f.phase, "planned");
  assert.equal(f.title, "Academorix: Scheduled maintenance on Monday 7 December 2026");
});

test("(a) alone closes: the newest post's title starts with Resolved: or تم حل (r2)", () => {
  assert.equal(parse(rss(resolved, investigating))!.state, "operational");
  const closedBy = (title: string) =>
    parse(rss(investigating, item({ title, path: "incident/77", at: NOW - MIN, hash: "r" })))!
      .state;
  for (const title of [
    "Academorix: Resolved: the problem with sign-in",
    "Academorix: تم حل المشكلة في تسجيل الدخول",
    "Resolved: the problem with sign-in",
    "تم حل المشكلة في تسجيل الدخول",
    "  academorix :  resolved: sign-in",
  ])
    assert.equal(closedBy(title), "operational", title);
});

test("maintenance closes when its newest post's title is the completed template's (English and Arabic)", () => {
  const done = (title: string) =>
    parse(
      rss(
        item({
          title: "Maintenance: Academorix: Scheduled maintenance on Monday 7 December 2026",
          path: "maintenance/5",
          at: NOW - 30 * MIN,
          category: "Maintenance",
        }),
        item({ title, path: "maintenance/5", at: NOW - MIN, hash: "z", category: "Maintenance" }),
      ),
    )!.state;
  assert.equal(done("Maintenance: Academorix: Maintenance complete"), "operational");
  assert.equal(done("Maintenance: Maintenance: Academorix: اكتملت الصيانة"), "operational");
  assert.equal(done("Academorix: Maintenance completed"), "operational");
  assert.equal(
    done("Maintenance: Academorix: Scheduled maintenance on Monday 7 December 2026"),
    "maintenance",
  );
});

test("(b) alone closes: the newest update's text opens with the closing template's words (r3)", () => {
  // The report's title is left as it was; only the update's text is the approved closing text.
  const incident = (text: string) =>
    parse(
      rss(
        investigating,
        item({
          title: "Academorix: We are investigating a problem with sign-in",
          path: "incident/77",
          at: NOW - MIN,
          hash: "t",
          text,
        }),
      ),
    )!.state;
  for (const text of [
    "Academorix: The problem with sign-in is resolved. Everything has worked normally since 19:55 UAE time.",
    "Academorix: The problem with sign-in is resolved. Everything has worked normally since 19:55 UAE time. Academorix: تم حل المشكلة في تسجيل الدخول، وكل شيء يعمل بشكل طبيعي منذ 19:55 بتوقيت الإمارات.",
    "Academorix: تم حل المشكلة في تسجيل الدخول، وكل شيء يعمل بشكل طبيعي منذ 19:55 بتوقيت الإمارات.",
    "\u200fAcademorix: تم حل المشكلة في تسجيل الدخول",
    "The problem with all Academorix services is resolved.",
    "<p>Academorix: The problem with payments and invoices is resolved.</p>",
    "  academorix :  the problem with sign-in is resolved",
  ])
    assert.equal(incident(text), "operational", text);
  const maintenance = (text: string) =>
    parse(
      rss(
        item({
          title: "Maintenance: Academorix: Scheduled maintenance on Monday 7 December 2026",
          path: "maintenance/6",
          at: NOW - 30 * MIN,
          category: "Maintenance",
        }),
        item({
          title: "Maintenance: Academorix: Scheduled maintenance on Monday 7 December 2026",
          path: "maintenance/6",
          at: NOW - MIN,
          hash: "m",
          category: "Maintenance",
          text,
        }),
      ),
    )!.state;
  for (const text of [
    "Academorix: The planned maintenance is complete, and you can use sign-in again. Thank you for your patience.",
    "Academorix: اكتملت الصيانة المجدولة، وأصبح بالإمكان استخدام تسجيل الدخول مجددًا. شكرًا لتفهّمكم.",
    "Academorix: The planned maintenance is complete, and you can use sign-in again. Academorix: اكتملت الصيانة المجدولة",
  ])
    assert.equal(maintenance(text), "operational", text);
});

test("free text that says resolved or complete does not close: only the fixed opening words do (r3)", () => {
  const after = (title: string, text = "") =>
    parse(rss(investigating, item({ title, path: "incident/77", at: NOW - MIN, hash: "s", text })))!
      .state;
  const open = "Academorix: We are investigating a problem with sign-in";
  for (const text of [
    "Academorix: We have resolved part of the problem with sign-in. We will post an update by 20:30 UAE time.",
    "Academorix: Sign-in is resolved for most people. We will post an update by 20:30 UAE time.",
    "Academorix: The problem with sign-in is not resolved yet. We will post an update by 20:30 UAE time.",
    "Academorix: The problem with sign-in is still open; payments is resolved.",
    "Academorix: We are investigating. The problem with sign-in is resolved for some people.",
    "Academorix: A fix is in place. The problem with sign-in is resolved once it holds.",
    "Academorix: Resolved: the problem with sign-in",
    "Academorix: The problem with sign-in has been resolved.",
    "Academorix: نتحقق حاليًا من مشكلة في تسجيل الدخول؛ تم حل جزء منها.",
    "Academorix: تم حل جزء من المشكلة في تسجيل الدخول",
    "Academorix: تم حل المشكلات في تسجيل الدخول",
    "Other product: The problem with sign-in is resolved.",
    "Academorix: The planned maintenance is completed next week.",
  ])
    assert.equal(after(open, text), "incident", text);
  // Nor the closing word inside a title (signal a reads the prefix only).
  for (const title of [
    "Academorix: Not yet resolved: sign-in",
    "Academorix: Sign-in is resolved",
    "Academorix: We are investigating; تم حل جزء منها",
    "Academorix: Resolved sign-in",
    "Other product: Resolved: sign-in",
  ])
    assert.equal(after(title), "incident", title);
  // Maintenance to come promises to post "when the work is complete": that never closes it.
  const planned = parse(
    rss(
      item({
        title: "Scheduled maintenance: Academorix: Scheduled maintenance on Monday 7 December 2026",
        path: "maintenance/8",
        at: NOW - MIN,
        category: "Maintenance",
        text: "Academorix: We will carry out planned maintenance on Monday 7 December 2026. The planned maintenance is complete when we post here.",
      }),
    ),
  )!;
  assert.equal(planned.state, "maintenance");
});

// The product lead in either script (ACA-2938 N1 r2): the templates write {product} in Latin in English
// text and as أكاديموريكس inside Arabic text (owner, 1 Dec 2026), so an Arabic-first post opens with
// the Arabic name. One list of leads (PRODUCT_LEADS) and one of separators (LEAD_SEPARATORS).
const AR = "أكاديموريكس";
const AR_OPEN_TITLE = `${AR}: نتحقق من مشكلة في تسجيل الدخول`;
const AR_OPEN_TEXT = `${AR}: نتحقق حاليًا من مشكلة في تسجيل الدخول. قد يواجه بعض المستخدمين صعوبة في الاستخدام في الوقت الحالي.`;
const AR_RESOLVED_TEXT = `${AR}: تم حل المشكلة في تسجيل الدخول، وكل شيء يعمل بشكل طبيعي منذ 19:55 بتوقيت الإمارات.`;
const EN_RESOLVED_TEXT =
  "Academorix: The problem with sign-in is resolved. Everything has worked normally since 19:55 UAE time.";
const AR_DONE_TEXT = `${AR}: اكتملت الصيانة المجدولة، وأصبح بالإمكان استخدام تسجيل الدخول مجددًا. شكرًا لتفهّمكم.`;
const EN_DONE_TEXT =
  "Academorix: The planned maintenance is complete, and you can use sign-in again. Thank you for your patience.";

/** An Arabic-first incident report (opened in Arabic), then one newer post with `title` and `text`. */
const arIncidentAfter = (title: string, text = "") =>
  parse(
    rss(
      item({ title: AR_OPEN_TITLE, path: "incident/90", at: NOW - 30 * MIN, text: AR_OPEN_TEXT }),
      item({ title, path: "incident/90", at: NOW - MIN, hash: "n", text }),
    ),
  )!.state;
/** Maintenance under way, then one newer post with `title` and `text`. */
const maintenanceAfter = (title: string, text = "") =>
  parse(
    rss(
      item({
        title: `Maintenance: ${AR}: صيانة مجدولة يوم الاثنين 7 ديسمبر 2026`,
        path: "maintenance/91",
        at: NOW - 30 * MIN,
        category: "Maintenance",
      }),
      item({
        title,
        path: "maintenance/91",
        at: NOW - MIN,
        hash: "n",
        category: "Maintenance",
        text,
      }),
    ),
  )!.state;

test("the product leads are one list: the Latin and the Arabic name, with the templates' colon", () => {
  assert.deepEqual([...PRODUCT_LEADS], ["Academorix", "أكاديموريكس"]);
  assert.deepEqual([...LEAD_SEPARATORS], [":"]);
});

test("Arabic: an Arabic-first resolved update closes the banner, by title or by text (N1 r2)", () => {
  // The open report reads as an incident, its title as posted (the lead stays on the shown title).
  const f = parse(
    rss(
      item({ title: AR_OPEN_TITLE, path: "incident/90", at: NOW - 30 * MIN, text: AR_OPEN_TEXT }),
    ),
  )!;
  assert.equal(f.state, "incident");
  assert.equal(f.title, AR_OPEN_TITLE);
  // (a) the closing template's Arabic title, after the Arabic lead.
  for (const title of [
    `${AR}: تم حل المشكلة في تسجيل الدخول`,
    `‏${AR}: تم حل المشكلة في تسجيل الدخول`,
    `${AR}‏: تم حل المشكلة في تسجيل الدخول`,
    `  ${AR} :  تم حل المشكلة في تسجيل الدخول`,
  ])
    assert.equal(arIncidentAfter(title, "تحديث."), "operational", title);
  // (b) the closing template's Arabic text, after the Arabic lead, under the report's first title.
  for (const text of [
    AR_RESOLVED_TEXT,
    `‏${AR_RESOLVED_TEXT}`,
    `<p>${AR_RESOLVED_TEXT}</p>`,
    `${AR_RESOLVED_TEXT} ${EN_RESOLVED_TEXT}`,
  ])
    assert.equal(arIncidentAfter(AR_OPEN_TITLE, text), "operational", text);
  // Maintenance completed (section 6), Arabic first, by title and by text.
  for (const title of [`Maintenance: ${AR}: اكتملت الصيانة`, `${AR}: اكتملت الصيانة`])
    assert.equal(maintenanceAfter(title), "operational", title);
  const runningTitle = `Maintenance: ${AR}: صيانة مجدولة يوم الاثنين 7 ديسمبر 2026`;
  for (const text of [AR_DONE_TEXT, `${AR_DONE_TEXT} ${EN_DONE_TEXT}`])
    assert.equal(maintenanceAfter(runningTitle, text), "operational", text);
});

test("English: an English-first resolved update still closes the banner (N1 r2)", () => {
  for (const title of [
    "Academorix: Resolved: the problem with sign-in",
    "  academorix :  resolved: sign-in",
    // The Latin lead on Arabic text, as posted before the 1 Dec wording, still closes.
    "Academorix: تم حل المشكلة في تسجيل الدخول",
  ])
    assert.equal(arIncidentAfter(title, "Update."), "operational", title);
  for (const text of [
    EN_RESOLVED_TEXT,
    `${EN_RESOLVED_TEXT} ${AR_RESOLVED_TEXT}`,
    "Academorix: تم حل المشكلة في تسجيل الدخول",
  ])
    assert.equal(
      arIncidentAfter("Academorix: We are investigating a problem with sign-in", text),
      "operational",
      text,
    );
  for (const title of [
    "Maintenance: Academorix: Maintenance complete",
    "Academorix: Maintenance completed",
  ])
    assert.equal(maintenanceAfter(title), "operational", title);
  for (const text of [EN_DONE_TEXT, `${EN_DONE_TEXT} ${AR_DONE_TEXT}`])
    assert.equal(
      maintenanceAfter(
        "Maintenance: Academorix: Scheduled maintenance on Monday 7 December 2026",
        text,
      ),
      "operational",
      text,
    );
});

test("mixed and unknown leads behave as before: only a listed name and the colon at the very start (N1 r2)", () => {
  // Mixed posts: only the opening is read, so a non-closing opening keeps it open in either order.
  for (const text of [
    `${AR_OPEN_TEXT} ${EN_RESOLVED_TEXT}`,
    `Academorix: We are investigating a problem with sign-in. ${AR_RESOLVED_TEXT}`,
    // Free text after the Arabic lead, as after the Latin one.
    `${AR}: نتحقق حاليًا من مشكلة في تسجيل الدخول؛ تم حل جزء منها.`,
    `${AR}: تم حل جزء من المشكلة في تسجيل الدخول`,
    `${AR}: تم حل المشكلات في تسجيل الدخول`,
    `${AR}: We have resolved part of the problem with sign-in.`,
  ])
    assert.equal(arIncidentAfter(AR_OPEN_TITLE, text), "incident", text);
  // Unknown leads: another name, another spelling, no separator, a separator the templates do not
  // use, or the name not at the start. None is stripped, so none closes (the 24 h backstop applies).
  const closingAr = "تم حل المشكلة في تسجيل الدخول";
  for (const lead of [
    "أكاديمية: ",
    "Other product: ",
    "اكاديموريكس: ",
    `${AR} `,
    `${AR}، `,
    `${AR}؛ `,
    `${AR}ات: `,
    `تحديث ${AR}: `,
    "Academorix ",
  ]) {
    assert.equal(arIncidentAfter(`${lead}${closingAr}`, "تحديث."), "incident", `title ${lead}`);
    assert.equal(arIncidentAfter(AR_OPEN_TITLE, `${lead}${closingAr}`), "incident", `text ${lead}`);
  }
  // A closing word that is not the template's prefix stays open after the Arabic lead too.
  for (const title of [
    `${AR}: لم يتم حل المشكلة بعد`,
    `${AR}: We are investigating; تم حل جزء منها`,
  ])
    assert.equal(arIncidentAfter(title, "تحديث."), "incident", title);
});

test("the 24-hour backstop is unchanged for a report under the Arabic lead (N1 r2)", () => {
  assert.equal(INCIDENT_QUIET_MS, 24 * 3600 * 1000);
  assert.equal(RUNNING_QUIET_MS, 24 * 3600 * 1000);
  const aged = (age: number) =>
    parse(
      rss(
        item({
          title: `${AR}: نتحقق من مشكلة في المدفوعات`,
          path: "incident/92",
          at: NOW - age,
          text: `${AR}: تم حل جزء من المشكلة في المدفوعات.`,
        }),
      ),
    )!.state;
  assert.equal(aged(23 * 60 * MIN), "incident");
  assert.equal(aged(INCIDENT_QUIET_MS - MIN), "incident");
  assert.equal(aged(INCIDENT_QUIET_MS + MIN), "operational");
});

// The approved templates themselves (apps/academorix/docs/src/internal/runbooks/status-page-templates.md), placeholders filled.
const TEMPLATES_MD = readFileSync(
  join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "..",
    "apps",
    "academorix",
    "docs",
    "src",
    "internal",
    "runbooks",
    "status-page-templates.md",
  ),
  "utf8",
);
type Lang = "en" | "ar";
const FILL: Record<Lang, Record<string, string>> = {
  en: {
    product: "Academorix",
    affected: "sign-in",
    time: "14:30 UAE time (UTC+4)",
    next_update: "15:00 UAE time",
    date: "Monday 7 December 2026",
    start: "01:00",
    end: "03:00 UAE time",
  },
  ar: {
    product: "أكاديموريكس",
    affected: "تسجيل الدخول",
    time: "14:30 بتوقيت الإمارات",
    next_update: "15:00 بتوقيت الإمارات",
    date: "الاثنين 7 ديسمبر 2026",
    start: "01:00",
    end: "03:00 بتوقيت الإمارات",
  },
};
interface Template {
  readonly section: number;
  readonly lang: Lang;
  readonly title: string;
  readonly text: string;
}
function approvedTemplates(): Template[] {
  const out: Template[] = [];
  for (const s of TEMPLATES_MD.split(/^## /m)) {
    const n = /^(\d+)\.\s/.exec(s);
    if (!n) continue;
    for (const [lang, label] of [
      ["en", "**English**"],
      ["ar", "**Arabic**"],
    ] as const) {
      const at = s.indexOf(label);
      if (at < 0) continue;
      const lines = s.slice(at + label.length).split("\n");
      let i = 0;
      while (i < lines.length && !lines[i]!.startsWith(">")) i++;
      const block: string[] = [];
      for (; i < lines.length && lines[i]!.startsWith(">"); i++)
        block.push(lines[i]!.replace(/^>\s?/, ""));
      const titleLine = block.find((l) => /^\*\*[^*]+\*\*/.test(l)) ?? "";
      const fill = (x: string) =>
        x.replace(/\{(\w+)\}/g, (m, k: string) => FILL[lang][k] ?? m).replace(/[[\]]/g, "");
      out.push({
        section: Number(n[1]),
        lang,
        title: fill(titleLine.replace(/^\*\*[^*]+\*\*\s*/, "")),
        text: fill(
          block
            .filter((l) => l !== titleLine && l.trim() !== "")
            .join(" ")
            .trim(),
        ),
      });
    }
  }
  return out;
}

test("the approved templates: sections 4 and 6 close by title alone and by text alone, 1, 2, 3 and 5 never (r3)", () => {
  const all = approvedTemplates();
  assert.equal(all.length, 12, "six templates, English and Arabic");
  for (const t of all) {
    // The lead is the name in the post's own script: Latin in English, Arabic inside Arabic (1 Dec).
    const lead = `${FILL[t.lang].product}: `;
    assert.ok(t.title.startsWith(lead), `${t.section} ${t.lang} title`);
    assert.ok(t.text.startsWith(lead), `${t.section} ${t.lang} text`);
    assert.doesNotMatch(`${t.title} ${t.text}`, /[{}[\]]/, `${t.section} ${t.lang} filled`);
  }
  const maint = (section: number) => section >= 5;
  const opener = (section: number, lang: Lang) =>
    all.find((t) => t.section === (maint(section) ? 5 : 1) && t.lang === lang)!;
  const stateAfter = (section: number, title: string, text: string) =>
    parse(
      rss(
        item({
          title: maint(section)
            ? `Maintenance: ${opener(section, "en").title}`
            : opener(section, "en").title,
          path: maint(section) ? "maintenance/40" : "incident/40",
          at: NOW - 30 * MIN,
          category: maint(section) ? "Maintenance" : undefined,
          text: opener(section, "en").text,
        }),
        item({
          title,
          path: maint(section) ? "maintenance/40" : "incident/40",
          at: NOW - MIN,
          hash: "t",
          category: maint(section) ? "Maintenance" : undefined,
          text,
        }),
      ),
    )!.state;
  const closing = (section: number) => section === 4 || section === 6;
  for (const t of all) {
    const want = closing(t.section) ? "operational" : maint(t.section) ? "maintenance" : "incident";
    const label = `section ${t.section} ${t.lang}`;
    // (a) the template's title over free text.
    assert.equal(stateAfter(t.section, t.title, "Update."), want, `${label}: title alone`);
    // (b) the template's text under the report's first title, unchanged.
    const keep = opener(t.section, t.lang).title;
    assert.equal(stateAfter(t.section, keep, t.text), want, `${label}: text alone`);
    // Both, the way the runbook posts them.
    assert.equal(stateAfter(t.section, t.title, t.text), want, `${label}: both`);
  }
  // One post, both languages, either language first (the rules say English first).
  for (const section of [4, 6]) {
    const en = all.find((t) => t.section === section && t.lang === "en")!;
    const ar = all.find((t) => t.section === section && t.lang === "ar")!;
    const keep = opener(section, "en").title;
    assert.equal(stateAfter(section, keep, `${en.text} ${ar.text}`), "operational");
    assert.equal(stateAfter(section, keep, `${ar.text} ${en.text}`), "operational");
  }
});

test("the 24-hour backstop: a report neither its title nor its text closed goes after a quiet day", () => {
  assert.equal(INCIDENT_QUIET_MS, 24 * 3600 * 1000);
  assert.equal(RUNNING_QUIET_MS, 24 * 3600 * 1000);
  const incidentAged = (age: number) =>
    parse(
      rss(
        item({
          title: "Academorix: We are investigating a problem with payments",
          path: "incident/12",
          at: NOW - age,
          text: "Academorix: We have resolved part of the problem with payments.",
        }),
      ),
    )!.state;
  assert.equal(incidentAged(23 * 60 * MIN), "incident");
  assert.equal(incidentAged(INCIDENT_QUIET_MS - MIN), "incident");
  assert.equal(incidentAged(INCIDENT_QUIET_MS + MIN), "operational");
  const runningAged = (age: number) =>
    parse(
      rss(
        item({
          title: "Maintenance: Upgrade",
          path: "maintenance/7",
          at: NOW - age,
          category: "Maintenance",
        }),
      ),
    )!.state;
  assert.equal(runningAged(RUNNING_QUIET_MS - MIN), "maintenance");
  assert.equal(runningAged(RUNNING_QUIET_MS + MIN), "operational");
});

test("the newest update decides, whatever order the feed lists them in", () => {
  assert.equal(parse(rss(investigating, resolved))!.state, "operational");
  const reopened = item({
    title: "Academorix: We are investigating a problem with sign-in",
    path: "incident/77",
    at: NOW - MIN,
    hash: "c3",
    text: "Academorix: We are investigating a problem with sign-in.",
  });
  assert.equal(parse(rss(resolved, reopened, investigating))!.state, "incident");
});

test("an incident wins over maintenance; maintenance under way over maintenance to come", () => {
  const maint = item({
    title: "Maintenance: Database upgrade",
    path: "maintenance/1",
    at: NOW - MIN,
    category: "Maintenance",
  });
  const soon = item({
    title: "Scheduled maintenance: Network work",
    path: "maintenance/2",
    at: NOW - MIN,
    category: "Maintenance",
  });
  assert.equal(parse(rss(maint, investigating))!.state, "incident");
  assert.equal(parse(rss(soon, maint))!.phase, "running");
  assert.equal(parse(rss(soon))!.phase, "planned");
});

test("an empty feed is operational; something that is not a feed is null (no banner, no throw)", () => {
  assert.equal(parse(rss())!.state, "operational");
  for (const bad of [
    "",
    "<html><body>Bad gateway</body></html>",
    '{"state":"incident"}',
    "<rss><channel><item><title>x",
    "x".repeat(600 * 1024),
  ]) {
    assert.equal(parse(bad), null, `not a feed: ${bad.slice(0, 30)}`);
    assert.equal(readFeed(bad), null);
  }
  // A feed whose items carry no date or link opens nothing.
  assert.equal(parse(rss("<item><title>Down</title></item>"))!.state, "operational");
});

test("a report that went quiet for a day is not shown", () => {
  const old = item({ title: "Problem", path: "incident/3", at: NOW - INCIDENT_QUIET_MS - MIN });
  assert.equal(parse(rss(old))!.state, "operational");
});

test("a link off the status page is never handed on", () => {
  const f = parse(
    rss(
      item({ title: "Problem", path: "x", at: NOW - MIN }).replace(
        /https:\/\/status\.academorix\.com\/x/g,
        "https://evil.example/x",
      ),
    ),
  )!;
  assert.equal(f.state, "incident");
  assert.equal(f.url, STATUS_URL);
  assert.equal(f.id, null);
});

test("Atom reads the same", () => {
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Status</title>
    <entry><title>Scheduled maintenance: Upgrade</title><link href="${STATUS_URL}/maintenance/8"/>
    <id>${STATUS_URL}/maintenance/8#a</id><updated>${new Date(NOW - MIN).toISOString()}</updated>
    <category term="Maintenance"/><content type="html">&lt;p&gt;Soon&lt;/p&gt;</content></entry></feed>`;
  const f = parse(atom)!;
  assert.equal(f.state, "maintenance");
  assert.equal(f.phase, "planned");
  assert.equal(f.id, "maintenance/8");
});

test("titles: entities and CDATA decoded, markup stripped, length capped", () => {
  const f = parse(
    rss(item({ title: "<![CDATA[Sign-in & <b>app</b>]]>", path: "incident/4", at: NOW - MIN })),
  )!;
  assert.equal(f.title, "Sign-in & app");
  assert.equal(cleanTitle("x".repeat(300)).length, 140);
});

// ---- the cron ---------------------------------------------------------------------------------

function memoryKv(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  const kv = {
    reads: 0,
    writes: 0,
    gets: [] as string[],
    data,
    async get(key: string) {
      kv.reads++;
      kv.gets.push(key);
      return data.get(key) ?? null;
    },
    async put(key: string, value: string) {
      kv.writes++;
      data.set(key, value);
    },
    async delete(key: string) {
      data.delete(key);
    },
  };
  return kv;
}
const feedOf =
  (body: string | null, status = 200) =>
  async (_url: string, _init: RequestInit) => {
    if (body === null) throw new Error("network");
    return new Response(body, { status });
  };

test("the cron writes a change, then nothing until the heartbeat, then the heartbeat", async () => {
  const kv = memoryKv();
  const env = { MAINTENANCE: kv };
  const first = await runStatusCron(env, NOW, feedOf(rss(investigating)));
  assert.equal(first?.state, "incident");
  assert.equal(kv.writes, 1);
  assert.equal(await runStatusCron(env, NOW + MIN, feedOf(rss(investigating))), null);
  assert.equal(kv.writes, 1);
  assert.ok(await runStatusCron(env, NOW + HEARTBEAT_MS + MIN, feedOf(rss(investigating))));
  assert.equal(kv.writes, 2);
  // Resolved: written at once.
  const r = await runStatusCron(
    env,
    NOW + HEARTBEAT_MS + 2 * MIN,
    feedOf(rss(resolved, investigating)),
  );
  assert.equal(r?.state, "operational");
  assert.equal(kv.writes, 3);
});

test("the cron keeps the last answer when the feed fails or is not a feed", async () => {
  const kv = memoryKv();
  const env = { MAINTENANCE: kv };
  await runStatusCron(env, NOW, feedOf(rss(investigating)));
  for (const f of [feedOf(null), feedOf("oops", 502), feedOf("<html>maintenance</html>")])
    assert.equal(await runStatusCron(env, NOW + HEARTBEAT_MS * 2, f), null);
  assert.equal(JSON.parse(kv.data.get(STATUS_KEY)!).state, "incident");
  // No binding: nothing to do, nothing thrown.
  assert.equal(await runStatusCron({}, NOW, feedOf(rss(investigating))), null);
});

test("the feed URL is https only, with the public feed as the default", () => {
  assert.equal(feedUrl({}), DEFAULT_FEED_URL);
  assert.equal(
    feedUrl({ STATUS_FEED_URL: "http://status.academorix.com/feed.rss" }),
    DEFAULT_FEED_URL,
  );
  assert.equal(feedUrl({ STATUS_FEED_URL: "nope" }), DEFAULT_FEED_URL);
  assert.equal(
    feedUrl({ STATUS_FEED_URL: "https://status.example.com/feed.rss" }),
    "https://status.example.com/feed.rss",
  );
});

// ---- the route --------------------------------------------------------------------------------

const app = (name: string): Fetcher & { calls: number } => {
  const f = {
    calls: 0,
    async fetch(_req: Request) {
      f.calls++;
      return new Response(name, { status: 200 });
    },
  };
  return f;
};
const down = (): Fetcher & { calls: number } => {
  const f = {
    calls: 0,
    async fetch(_req: Request): Promise<Response> {
      f.calls++;
      throw new Error("API and app down");
    },
  };
  return f;
};

beforeEach(() => {
  resetStatusCache();
  resetMaintenanceCache();
});

async function seeded(file: StatusFile | null = null) {
  const kv = memoryKv();
  if (!file) await runStatusCron({ MAINTENANCE: kv }, NOW, feedOf(rss(investigating)));
  else kv.data.set(STATUS_KEY, JSON.stringify(file));
  return kv;
}
const get = (host: string, path = STATUS_FILE_PATH, method = "GET") =>
  new Request(`https://${host}${path}`, { method });

test("the switched hosts answer the status file from KV, with the app's Worker down", async (t) => {
  const realNow = Date.now;
  Date.now = () => NOW + MIN;
  t.after(() => {
    Date.now = realNow;
  });
  const kv = await seeded();
  const consoleApp = down();
  const ops = down();
  const env: Env = {
    EDGE_ENV: "staging",
    MAINTENANCE: kv,
    CONSOLE: consoleApp,
    OPS: ops,
    WEB: app("web"),
  };
  for (const host of ["staging.console.academorix.com", "staging.ops.academorix.com"]) {
    const res = await handle(get(host), env);
    assert.equal(res.status, 200, host);
    assert.equal(res.headers.get(EDGE_HEADER), "status");
    assert.equal(res.headers.get("Content-Type"), "application/json; charset=utf-8");
    assert.equal(res.headers.get("Cache-Control"), "public, max-age=30");
    assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    const body = client.parseStatusFile(await res.json());
    assert.equal(body?.state, "incident");
    assert.equal(client.statusBanner(body, null)?.kind, "incident");
  }
  assert.equal(consoleApp.calls + ops.calls, 0);
  // HEAD: headers only.
  const head = await handle(get("staging.console.academorix.com", STATUS_FILE_PATH, "HEAD"), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("the status file answers while maintenance is on", async (t) => {
  const realNow = Date.now;
  Date.now = () => NOW + MIN;
  t.after(() => {
    Date.now = realNow;
  });
  const kv = await seeded();
  kv.data.set(
    MAINTENANCE_KEYS.manual,
    JSON.stringify({
      on: true,
      until: new Date(NOW + 3600_000).toISOString(),
      reason: "Upgrade",
      by: "Ops",
      at: new Date(NOW).toISOString(),
      audited: true,
    }),
  );
  const env: Env = { EDGE_ENV: "staging", MAINTENANCE: kv, CONSOLE: app("console") };
  assert.equal((await handle(get("staging.console.academorix.com", "/"), env)).status, 503);
  const res = await handle(get("staging.console.academorix.com"), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get(EDGE_HEADER), "status");
});

test("other hosts and methods never get the edge's status file", async () => {
  const kv = await seeded();
  const web = app("web");
  const docs = app("docs");
  const consoleApp = app("console");
  const env: Env = {
    EDGE_ENV: "staging",
    MAINTENANCE: kv,
    WEB: web,
    DOCS: docs,
    CONSOLE: consoleApp,
  };
  assert.equal((await handle(get("staging.academorix.com"), env)).headers.get(EDGE_HEADER), "web");
  assert.equal(
    (await handle(get("staging.help.academorix.com"), env)).headers.get(EDGE_HEADER),
    "docs",
  );
  // POST is not a read: the console's Worker answers it.
  const post = await handle(get("staging.console.academorix.com", STATUS_FILE_PATH, "POST"), env);
  assert.equal(post.headers.get(EDGE_HEADER), "console");
});

test("a stale answer, no answer and no binding are served as operational (no banner on a guess)", async (t) => {
  const realNow = Date.now;
  t.after(() => {
    Date.now = realNow;
  });
  const kv = await seeded();
  Date.now = () => NOW + STALE_MS + MIN;
  const stale = await (
    await handle(get("staging.console.academorix.com"), { EDGE_ENV: "staging", MAINTENANCE: kv })
  ).json();
  assert.equal(stale.state, "operational");
  resetStatusCache();
  const none = await (
    await handle(get("staging.console.academorix.com"), {
      EDGE_ENV: "staging",
      MAINTENANCE: memoryKv(),
    })
  ).json();
  assert.equal(none.state, "operational");
  assert.equal(none.url, STATUS_URL);
  resetStatusCache();
  const unbound = await (
    await handle(get("staging.console.academorix.com"), { EDGE_ENV: "staging" })
  ).json();
  assert.equal(unbound.state, "operational");
});

// ---- the staging-only override (r2) ------------------------------------------------------------

const atNow = (t: { after: (fn: () => void) => void }, now = NOW + MIN) => {
  const realNow = Date.now;
  Date.now = () => now;
  t.after(() => {
    Date.now = realNow;
  });
};
const served = async (host: string, env: Env) => {
  const res = await handle(get(host), env);
  assert.equal(res.status, 200, host);
  assert.equal(res.headers.get(EDGE_HEADER), "status");
  return client.parseStatusFile(await res.json());
};

test("staging: the override forces the state over the feed's answer, until it is deleted", async (t) => {
  atNow(t);
  const kv = await seeded(); // the feed says: incident/77
  const env: Env = { EDGE_ENV: "staging", MAINTENANCE: kv, CONSOLE: down() };
  const host = "staging.console.academorix.com";
  const set = (v: unknown) => {
    kv.data.set(STATUS_OVERRIDE_KEY, JSON.stringify(v));
    resetStatusCache();
  };

  set({ state: "maintenance", phase: "planned", title: "Staging test", ref: "t1" });
  const planned = await served(host, env);
  assert.equal(planned?.state, "maintenance");
  assert.equal(planned?.phase, "planned");
  assert.equal(planned?.title, "Staging test");
  assert.equal(planned?.id, "override/t1");
  assert.equal(planned?.url, STATUS_URL);
  assert.equal(client.statusBanner(planned, null)?.kind, "maintenancePlanned");

  set({ state: "maintenance" });
  const running = await served(host, env);
  assert.equal(running?.phase, "running");
  assert.equal(running?.id, "override/staging");
  assert.equal(client.statusBanner(running, null)?.kind, "maintenanceRunning");

  set({ state: "operational" });
  assert.equal((await served(host, env))?.state, "operational");

  set({ state: "incident", until: new Date(NOW + 3600_000).toISOString() });
  assert.equal(client.statusBanner(await served(host, env), null)?.kind, "incident");

  kv.data.delete(STATUS_OVERRIDE_KEY);
  resetStatusCache();
  const back = await served(host, env);
  assert.equal(back?.state, "incident");
  assert.equal(back?.id, "incident/77");
});

test("staging: an override that ran out or cannot be read is ignored", () => {
  const now = NOW;
  const later = new Date(now + 3600_000).toISOString();
  assert.equal(parseOverride(null, now), null);
  assert.equal(parseOverride("", now), null);
  for (const bad of [
    "not json",
    "[]",
    "null",
    '"incident"',
    JSON.stringify({ state: "down" }),
    JSON.stringify({ state: "incident", until: new Date(now - 1).toISOString() }),
    JSON.stringify({ state: "incident", until: new Date(now).toISOString() }),
    JSON.stringify({ state: "incident", until: "tomorrow-ish" }),
    JSON.stringify({ state: "incident", until: 123 }),
  ])
    assert.equal(parseOverride(bad, now), null, bad);
  const ok = parseOverride(
    JSON.stringify({
      state: "incident",
      until: later,
      ref: "../bad ref",
      title: `Maintenance: ${"x".repeat(300)}`,
      phase: "planned",
    }),
    now,
  )!;
  assert.equal(ok.state, "incident");
  assert.equal(ok.phase, null);
  assert.equal(ok.id, "override/staging");
  assert.equal(ok.title?.length, 140);
  assert.equal(ok.checkedAt, new Date(now).toISOString());
  // What the edge serves, the client reads unchanged.
  assert.deepEqual(client.parseStatusFile(JSON.parse(JSON.stringify(ok))), ok);
});

test("production ignores the override: the key is never read, the feed's answer is served", async (t) => {
  atNow(t);
  const kv = await seeded(); // the feed says: incident/77
  kv.data.set(
    STATUS_OVERRIDE_KEY,
    JSON.stringify({ state: "maintenance", phase: "running", title: "Must not show", ref: "prod" }),
  );
  kv.gets.length = 0;
  resetStatusCache();
  const env: Env = { EDGE_ENV: "production", MAINTENANCE: kv, CONSOLE: down(), OPS: down() };
  for (const host of ["console.academorix.com", "ops.academorix.com"]) {
    const body = await served(host, env);
    assert.equal(body?.state, "incident", host);
    assert.equal(body?.id, "incident/77", host);
    assert.notEqual(body?.title, "Must not show");
  }
  // Nor anywhere that is not exactly staging.
  for (const EDGE_ENV of ["production", undefined, "", "Staging", "staging "])
    assert.equal(await readOverride({ EDGE_ENV, MAINTENANCE: kv }, NOW), null, String(EDGE_ENV));
  assert.ok(!kv.gets.includes(STATUS_OVERRIDE_KEY), "production read the override key");
});

test("the client copy of the status file's path and status page match the edge's", () => {
  assert.equal(client.STATUS_FILE_PATH, STATUS_FILE_PATH);
  assert.equal(client.STATUS_URL, STATUS_URL);
  // Every state the edge writes is one the client reads.
  for (const xml of [rss(investigating), LIVE, rss()]) {
    const f = parse(xml)!;
    assert.deepEqual(client.parseStatusFile(JSON.parse(JSON.stringify(f))), f);
  }
});

test("both environments name the public status feed (no token anywhere)", () => {
  const text = readFileSync(join(import.meta.dirname, "..", "..", "wrangler.jsonc"), "utf8");
  const urls = [...text.matchAll(/"STATUS_FEED_URL":\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(urls.length, 2);
  for (const u of urls) assert.equal(u, DEFAULT_FEED_URL);
  assert.doesNotMatch(text, /BETTER_?STACK|BETTERSTACK_TOKEN|STATUS_TOKEN/i);
});
