/**
 * Figentra file contract:
 * Purpose: prove the outputs: the copy obeys its rules (≤ 120 words, one CTA with UTMs, unsubscribe link,
 *          no forbidden claims), Resend gets drafts only (send: false, never a send call), the WhatsApp
 *          page is wa.me links, the call sheet puts owners first, and the CLI prints counts, never rows.
 *          Fake records only.
 * Scope: tools/outreach
 * Owner: test-engineer
 * Secrets: forbidden. The Resend key here is a fake literal.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { main, paths } from "../cli.ts";
import { clean } from "../contacts.ts";
import {
  ctaUrl,
  fillMessage,
  loadEmails,
  loadWhatsApp,
  placeholders,
  renderEmailHtml,
  wordCount,
} from "../copy.ts";
import { callSheet, whatsappPage } from "../pages.ts";
import { pushSegment } from "../resend.ts";

const CSV = [
  "name,role,academy,city,country,email,phone,language,source,group name,consent,notes",
  "Alpha Coach,coach,Example Academy,Abu Dhabi,AE,alpha@example.com,+971 50 000 0011,en,whatsapp group,Example Coaches,opt_in,",
  "Beta Owner,owner,Example Academy,Sharjah,AE,beta@example.com,+971 50 000 0012,ar,whatsapp group,Example Owners,,",
  "Gamma Owner,owner,,Dubai,AE,gamma@gmail.example,+971 50 000 0013,en,directory,Example Directory,,",
  "Delta Owner,owner,Example Two,Ajman,AE,delta@example.com,+971 50 000 0014,en,directory,Example Directory,,",
  "Eps Owner,owner,Example Three,Dubai,AE,eps@hotmail.example,,en,directory,Example Directory,,",
].join("\n");

test("every email: ≤ 120 words, CTA with UTMs, unsubscribe link, and only true claims", () => {
  const file = loadEmails();
  for (const e of file.emails) {
    assert.ok(
      wordCount(e.body) <= 120,
      `${e.id}-${e.lang}-${e.audience}: ${wordCount(e.body)} words`,
    );
    const html = renderEmailHtml(file, e);
    assert.match(html, /\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/);
    assert.match(html, /\{\{\{contact\.first_name\|/);
    assert.doesNotMatch(html, /\{(first|academy|listed_in)\}/, "every variable resolved");
    assert.equal(e.body.filter((p) => p === "{cta}").length, 1, "one CTA per email");
    assert.equal(
      ctaUrl(file, e),
      `https://console.academorix.com/sign-up?plan=pro&utm_source=email&utm_medium=outreach&utm_campaign=launch-2026-11&utm_content=${e.id}-${e.lang}`,
    );
    if (e.id === "d1") {
      assert.match(html, /\{\{\{contact\.listed_in\|/, "says why we're writing");
    }
    const text = JSON.stringify(e);
    // Corrected facts: no Gulf hosting claim, no live card payments, founding offer held, no hype.
    assert.doesNotMatch(
      text,
      /in the region|في المنطقة|founding|المؤسِّسة|Apple Pay|App Store|seamless|revolutionary/i,
    );
  }
  const ids = new Set(file.emails.map((e) => `${e.id}-${e.audience}-${e.lang}`));
  for (const l of ["en", "ar"]) {
    for (const d of ["d1", "d2"]) assert.ok(ids.has(`${d}-all-${l}`));
    for (const a of ["owners", "coaches"]) {
      for (const s of ["s1", "s2", "s3"]) assert.ok(ids.has(`${s}-${a}-${l}`));
    }
  }
});

test("placeholders are found so nothing ships with [Founder name]", () => {
  assert.deepEqual(placeholders('Hi [Founder name], [Postal address], [Founder name] ["json"]'), [
    "[Founder name]",
    "[Postal address]",
  ]);
});

test("fillMessage names the shared group and drops a missing first name cleanly", () => {
  const { openers, fallback } = loadWhatsApp();
  const en = fillMessage(openers.group.owners.en, {
    first: "",
    academy: fallback.academy.en,
    group: "Example Owners",
  });
  assert.ok(en.startsWith("Hi, "));
  assert.ok(en.includes("We're both in Example Owners"));
  assert.ok(en.includes("your academy"));
  const ar = fillMessage(openers.group.coaches.ar, {
    first: "سارة",
    academy: "Example Academy",
    group: fallback.group.ar,
  });
  assert.ok(ar.startsWith("هلا سارة،"));
  assert.ok(!/\{|\}/.test(ar));
});

test("pushSegment creates drafts only and never sends", async () => {
  const calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url).replace("https://api.resend.com", "");
    const method = init?.method ?? "GET";
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null });
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (method === "GET") return json(200, { object: "list", has_more: false, data: [] });
    if (path === "/segments") return json(201, { id: "seg_1" });
    if (path === "/contacts") return json(calls.length % 2 ? 201 : 409, { id: "c" });
    if (path === "/broadcasts") return json(201, { id: `b_${calls.length}` });
    return json(200, {});
  }) as typeof fetch;
  const result = await pushSegment({
    apiKey: "re_fake_test_key",
    segmentName: "outreach-test",
    from: "Academorix <hello@news.example.com>",
    contacts: [
      {
        email: "one@example.com",
        firstName: "One",
        properties: { academy: "Example Academy", listed_in: "Example Directory" },
      },
      { email: "two@example.com", firstName: "", properties: {} },
    ],
    drafts: [{ name: "outreach test d1", subject: "Hello", html: "<p>x</p>" }],
    fetchImpl: fake,
    pauseMs: 0,
  });
  assert.equal(result.segmentId, "seg_1");
  assert.equal(result.drafts.length, 1);
  const props = calls.filter((c) => c.path === "/contact-properties" && c.method === "POST");
  assert.deepEqual(
    props.map((c) => c.body?.key),
    ["academy", "listed_in"],
    "custom properties exist before contacts carry them",
  );
  const broadcasts = calls.filter((c) => c.path.startsWith("/broadcasts") && c.method === "POST");
  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0]?.body?.send, false);
  assert.ok(!calls.some((c) => /\/send/.test(c.path)), "the send endpoint is never called");
  assert.ok(
    !calls.some((c) => c.body && "unsubscribed" in c.body),
    "never touches a contact's subscription",
  );
});

test("WhatsApp page: group contacts once, yes-contacts warm, directory-only numbers never", () => {
  const { contacts } = clean(CSV);
  const html = whatsappPage(contacts, loadWhatsApp(), "2026-10-26");
  const links = [...html.matchAll(/href="https:\/\/wa\.me\/(\d+)\?text=([^"]+)"/g)];
  assert.deepEqual(
    links.map((l) => l[1]),
    ["971500000011", "971500000012"],
    "Alpha (opted in, first) and Beta (group); Gamma and Delta are directory-only",
  );
  const beta = decodeURIComponent(links[1]?.[2] ?? "");
  assert.ok(beta.startsWith("هلا Beta،"), "Arabic for an ar contact");
  assert.ok(beta.includes("Example Owners"), "names the shared group");
  assert.ok(decodeURIComponent(links[0]?.[2] ?? "").includes("as promised"), "warm opener");
  assert.match(html, /localStorage/);
  assert.doesNotMatch(html, /api\.whatsapp|graph\.facebook/, "no API sending");
});

test("call sheet: only contacts with consent, owners first, then by city", () => {
  const { contacts } = clean(CSV);
  const html = callSheet(contacts, 10, "2026-11-02");
  const order = [...html.matchAll(/<td>\d+<\/td><td><strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
  assert.deepEqual(order, ["Alpha Coach"]);
});

test("CLI prints counts only, emails directory business addresses only, writes outside the repo", async () => {
  const dir = mkdtempSync(join(tmpdir(), "outreach-"));
  writeFileSync(join(dir, "contacts.csv"), CSV, { mode: 0o600 });
  process.env.OUTREACH_DIR = dir;
  delete process.env.RESEND_MARKETING_API_KEY;
  let printed = "";
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((s: string) => {
    printed += s;
    return true;
  }) as typeof process.stdout.write;
  try {
    assert.equal(await main(["validate"]), 0);
    assert.equal(await main(["segment"]), 0);
    assert.equal(await main(["email", "--segment", "owners-directory-AE-en-none"]), 0);
    assert.equal(await main(["email", "--segment", "owners-whatsapp_group-AE-ar-none"]), 0);
    assert.equal(await main(["calls"]), 0);
  } finally {
    process.stdout.write = write;
    delete process.env.OUTREACH_DIR;
  }
  assert.match(printed, /Rows 5 · kept 5/);
  assert.match(printed, /Source: directory 3 · whatsapp_group 2/);
  assert.match(printed, /personal \(free-mail\) address, never emailed: 2/);
  assert.match(
    printed,
    /owners-directory-AE-en-none: 1 contacts with a business email; drafts: d1, d2/,
  );
  assert.match(printed, /No email for whatsapp_group contacts without consent/);
  assert.match(printed, /RESEND_MARKETING_API_KEY/, "says what is missing");
  assert.doesNotMatch(printed, /example\.com|\+971|Alpha|Beta|Gamma|Delta/, "no row ever printed");
  const seg = join(dir, "out", "segments", "owners-directory-AE-en-none.csv");
  assert.equal(statSync(seg).mode & 0o777, 0o600);
  assert.match(readFileSync(seg, "utf8"), /delta@example\.com/);
  assert.throws(() => paths({ OUTREACH_DIR: process.cwd() }), /inside the repository/);
});
