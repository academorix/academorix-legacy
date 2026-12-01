import { uuidv7, withGlobal, withTenant } from "@academorix/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { idem } from "#lib/testing";
import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { renderCopy } from "../services/copy.service";
import { getOrm } from "../../../database/orm";
import { clearPlatformCopyCache, publishedPlatformCopy } from "../functions/platform-copy.function";

/*
 * The platform's default wording (HARDCODED-SCAN-PLAN move 7), read side: `publishedPlatformCopy`
 * (newest non-draft version per language decides; published serves, withdrawn = the code's text;
 * a minute's cache per key and channel) and its place in `renderCopy` (the academy's own published
 * copy > the platform's > the producer's text). Rows are written straight into the global table
 * (migration 28); the Ops endpoints that write it are covered by platform-copy-api.test.ts.
 *
 * Each key below is used by this file only (the table is global, other files read it too) and is
 * emptied before every test and at the end.
 */

const KEY = "rsvp.rsvp_summary"; // read + render tests
const CACHE_KEY = "schedule.fixture_result"; // the cache test
const RENDER_KEY = KEY;
const UNKNOWN_KEY = "zz.never_written";
const BUILT_IN_KEY = "payments.session_units_low"; // a notice with built-in en / ar / ru wording
const KEYS = [KEY, CACHE_KEY, BUILT_IN_KEY];

type Status = "draft" | "published" | "withdrawn";

async function put(
  key: string,
  locale: string,
  channel: string,
  version: number,
  status: Status,
  body: string,
  subject: string | null = null,
) {
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO platform_copy_versions
         (id, key, locale, channel, version, status, subject, body, change_note, edited_by,
          published_by, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uuidv7(),
        key,
        locale,
        channel,
        version,
        status,
        subject,
        body,
        "Test wording for the read side",
        "usr_test_operator",
        status === "draft" ? null : "usr_test_operator",
        status === "draft" ? null : new Date(),
      ],
    ),
  );
}

async function wipe() {
  await withGlobal(await getOrm(), async (em) => {
    for (const k of KEYS) await em.execute(`DELETE FROM platform_copy_versions WHERE key = ?`, [k]);
  });
  clearPlatformCopyCache();
}

const read = async (key: string, channel: string, now?: number) =>
  withGlobal(await getOrm(), (em) => publishedPlatformCopy(em, key, channel, now));

describe("publishedPlatformCopy", () => {
  beforeEach(wipe);
  afterAll(wipe);

  it("returns the newest published version per language", async () => {
    await put(KEY, "en", "push", 1, "published", "en one", "Title one");
    await put(KEY, "en", "push", 2, "published", "en two", "Title two");
    await put(KEY, "ar", "push", 1, "published", "ar one", null);
    expect(await read(KEY, "push")).toEqual([
      { locale: "ar", subject: null, body: "ar one" },
      { locale: "en", subject: "Title two", body: "en two" },
    ]);
  });

  it("ignores a draft: a language with only a draft has no platform wording", async () => {
    await put(KEY, "en", "push", 1, "published", "served", "Served");
    await put(KEY, "en", "push", 2, "draft", "waiting", "Waiting");
    await put(KEY, "ru", "push", 1, "draft", "only a draft", "Draft");
    expect(await read(KEY, "push")).toEqual([{ locale: "en", subject: "Served", body: "served" }]);
  });

  it("a newest withdrawn version hides the older published one; a later publish serves again", async () => {
    await put(KEY, "ru", "push", 1, "published", "ru served", "RU");
    await put(KEY, "ru", "push", 2, "withdrawn", "ru served", "RU");
    await put(KEY, "ar", "push", 1, "published", "ar one", null);
    await put(KEY, "ar", "push", 2, "withdrawn", "ar one", null);
    await put(KEY, "ar", "push", 3, "published", "ar back", null);
    await put(KEY, "en", "push", 1, "published", "en kept", null);
    expect(await read(KEY, "push")).toEqual([
      { locale: "ar", subject: null, body: "ar back" },
      { locale: "en", subject: null, body: "en kept" },
    ]);
  });

  it("is per channel", async () => {
    await put(KEY, "en", "push", 1, "published", "push words", "Push");
    await put(KEY, "en", "sms", 1, "published", "sms words");
    expect((await read(KEY, "push")).map((r) => r.body)).toEqual(["push words"]);
    expect((await read(KEY, "sms")).map((r) => r.body)).toEqual(["sms words"]);
    expect(await read(KEY, "whatsapp")).toEqual([]);
  });

  it("an unknown key returns an empty list", async () => {
    expect(await read(UNKNOWN_KEY, "push")).toEqual([]);
  });

  it("caches a key and channel for a minute: same answer until the cache is cleared or the TTL passes", async () => {
    const t0 = 1_800_000_000_000;
    await put(CACHE_KEY, "en", "push", 1, "published", "first", null);
    expect((await read(CACHE_KEY, "push", t0)).map((r) => r.body)).toEqual(["first"]);

    // The table changes: a newer version is published.
    await put(CACHE_KEY, "en", "push", 2, "published", "second", null);
    // Inside the minute: still the cached answer.
    expect((await read(CACHE_KEY, "push", t0 + 30_000)).map((r) => r.body)).toEqual(["first"]);
    expect((await read(CACHE_KEY, "push", t0 + 59_999)).map((r) => r.body)).toEqual(["first"]);
    // Another channel of the same key has its own entry.
    expect(await read(CACHE_KEY, "sms", t0 + 30_000)).toEqual([]);
    // Past the TTL: read again.
    expect((await read(CACHE_KEY, "push", t0 + 60_001)).map((r) => r.body)).toEqual(["second"]);

    // Clearing drops the entry at once, whatever `now` says.
    await put(CACHE_KEY, "en", "push", 3, "published", "third", null);
    expect((await read(CACHE_KEY, "push", t0 + 61_000)).map((r) => r.body)).toEqual(["second"]);
    clearPlatformCopyCache();
    expect((await read(CACHE_KEY, "push", t0 + 61_000)).map((r) => r.body)).toEqual(["third"]);
  });

  it("caches the empty answer too", async () => {
    const t0 = 1_800_000_000_000;
    expect(await read(CACHE_KEY, "push", t0)).toEqual([]);
    await put(CACHE_KEY, "en", "push", 1, "published", "late", null);
    expect(await read(CACHE_KEY, "push", t0 + 1_000)).toEqual([]);
    expect((await read(CACHE_KEY, "push", t0 + 60_001)).map((r) => r.body)).toEqual(["late"]);
  });
});

describe("renderCopy: academy copy > platform copy > the producer's text", () => {
  let A: World; // publishes its own English push copy
  let B: World; // no copy of its own

  const n = {
    category: "rsvp",
    kind: "rsvp_summary",
    title: "Producer title",
    body: "Producer body",
    data: {},
  };
  const as = (locale: "en" | "ar" | "ru", academyName: string) => async () => ({
    locale,
    academyName,
  });
  const render = async (w: World, locale: "en" | "ar" | "ru", channel = "push", src = n) =>
    withTenant(await getOrm(), w.owner, (em) =>
      renderCopy(em, src, channel, as(locale, w === A ? "Academy A" : "Academy B")),
    );

  beforeAll(async () => {
    A = await makeWorld("pca");
    B = await makeWorld("pcb");
    await notifications.saveTemplateCopy(
      {
        idempotencyKey: idem(),
        key: RENDER_KEY,
        locale: "en",
        channel: "push",
        status: "published",
        subject: "Academy: {{defaultTitle}}",
        body: "Academy words for {{academyName}}",
      },
      { authData: A.owner },
    );
  });

  beforeEach(async () => {
    await wipe();
    await put(
      KEY,
      "en",
      "push",
      1,
      "published",
      "Platform en for {{academyName}}",
      "P: {{defaultTitle}}",
    );
    await put(KEY, "ar", "push", 1, "published", "منصة {{academyName}}", "منصة: {{defaultTitle}}");
  });
  afterAll(wipe);

  it("the academy's published copy wins over the platform's", async () => {
    expect(await render(A, "en")).toEqual({
      title: "Academy: Producer title",
      body: "Academy words for Academy A",
      overridden: true,
    });
  });

  it("resolves per language: an academy's English copy does not hide the platform's Arabic wording", async () => {
    // Academy A wrote English only; the platform has English and Arabic.
    expect(await render(A, "ar")).toEqual({
      title: "منصة: Producer title",
      body: "منصة Academy A",
      overridden: true,
    });
    // No Russian anywhere: the producer's text.
    expect(await render(A, "ru")).toEqual({ title: n.title, body: n.body, overridden: false });
  });

  it("the platform's copy is used when the academy has none, filled like an academy's", async () => {
    expect(await render(B, "en")).toEqual({
      title: "P: Producer title",
      body: "Platform en for Academy B",
      overridden: true,
    });
  });

  it("serves the recipient's language only, never another language's", async () => {
    expect(await render(B, "ar")).toEqual({
      title: "منصة: Producer title",
      body: "منصة Academy B",
      overridden: true,
    });
    // The platform has English and Arabic, no Russian: a Russian recipient gets the producer's text.
    expect(await render(B, "ru")).toEqual({
      title: n.title,
      body: n.body,
      overridden: false,
    });
  });

  it("a platform row only for a language the recipient does not speak falls to the producer's text", async () => {
    await wipe();
    await put(KEY, "ar", "push", 1, "published", "فقط بالعربية");
    expect(await render(B, "en")).toEqual({ title: n.title, body: n.body, overridden: false });
    expect(await render(B, "ru")).toEqual({ title: n.title, body: n.body, overridden: false });
  });

  it("rows only in another language never hide a notice's built-in wording in the recipient's", async () => {
    const units = {
      category: "payments",
      kind: "session_units_low",
      title: "Producer title",
      body: "Producer body",
      data: { available: 2 },
    };
    await put(BUILT_IN_KEY, "en", "push", 1, "published", "Platform: {{available}} left", "Low");
    // English: the platform's wording. Arabic and Russian: the built-in wording of that language,
    // not the producer's English and not the platform's English.
    expect(await render(B, "en", "push", units)).toMatchObject({
      body: "Platform: 2 left",
      overridden: true,
    });
    for (const locale of ["ar", "ru"] as const) {
      const out = await render(B, locale, "push", units);
      expect(out.overridden).toBe(false);
      expect(out.body).not.toBe(units.body);
      expect(out.body).not.toContain("Platform");
      expect(out.body).toContain("2");
    }
  });

  it("the producer's text when neither has copy (another key, another channel)", async () => {
    // No row at all for this key.
    const other = {
      category: "schedule",
      kind: "fixture_result",
      title: "Result",
      body: "Won 3-1",
      data: {},
    };
    expect(await render(B, "en", "push", other)).toEqual({
      title: "Result",
      body: "Won 3-1",
      overridden: false,
    });
    // The platform's copy is for push only: SMS of the same key is untouched.
    expect(await render(B, "en", "sms")).toEqual({
      title: n.title,
      body: n.body,
      overridden: false,
    });
  });

  it("a withdrawn platform version means the producer's text again", async () => {
    await put(
      KEY,
      "en",
      "push",
      2,
      "withdrawn",
      "Platform en for {{academyName}}",
      "P: {{defaultTitle}}",
    );
    clearPlatformCopyCache();
    expect(await render(B, "en")).toEqual({ title: n.title, body: n.body, overridden: false });
    // Arabic is still served.
    expect((await render(B, "ar")).overridden).toBe(true);
  });
});
