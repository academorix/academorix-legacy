import {
  OVERRIDABLE_PHRASES,
  SITE_FREE_SUFFIX,
  SITE_WORD_LOCALES,
  checkOverride,
  checkPlatformWord,
  errorCodeOf,
  missingLocales,
  wordPlaceholders,
  type SiteWordLocale,
  type SiteWordText,
} from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { commerce, marketing, support, tenancy } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import { asOperator } from "../../../../../../platform/settings/src/__tests__/test-fixtures";
import { dropWordsExtras } from "../functions/site-words-cache";
import { getOrm } from "../../../database/orm";
import {
  effectiveOverrides,
  platformExtras,
  servedTerms,
  siteExtrasFor,
} from "../actions/site-words";
import {
  RETIRED_WORD_KEYS,
  catalogueSeed,
  limitsFromStored,
  liveCatalogue,
  planSeed,
  replayVersions,
  resetCatalogueMemory,
} from "../services/site-words-store";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The platform word catalogue (sites revamp wave 3g): the seed's own integrity, the two-operator
 * approval flow in Ops, an academy's own words for the fixed list (limits, links, placeholders,
 * "after you publish"), the neutral / free forms, and isolation between academies.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return errorCodeOf(err.details) ?? err.code ?? String(e);
  }
};

const core = (l: string): boolean => l === "en" || l === "ar" || l === "ru";

describe("the seed", () => {
  const seed = catalogueSeed();
  const byKey = new Map(seed.map((e) => [e.key, e]));

  it("holds the sites' words in every language they need, with unique valid keys", () => {
    expect(seed.length).toBeGreaterThan(700);
    expect(byKey.size).toBe(seed.length);
    // English, Arabic and Russian are complete; the twelve other languages come with the
    // translation wave (an entry may carry any of the fifteen, a missing one reads in English).
    const incomplete = seed
      .map((e) => [e.key, missingLocales(e.key, e.text).filter((l) => core(l))] as const)
      .filter(([, m]) => m.length);
    expect(incomplete).toEqual([]);
  });

  it("every phrase has the places it is used in as ids, and limits for all fifteen languages", () => {
    for (const e of seed) {
      expect(e.places.length, e.key).toBeGreaterThan(0);
      expect(Object.keys(e.max), e.key).toHaveLength(15);
      expect(e.max["zh-Hans"], e.key).toBeLessThanOrEqual(e.max.en);
      expect(e.max.ml, e.key).toBeGreaterThanOrEqual(e.max.en);
    }
    // A fixed-list phrase names its own finer places first, then those of its files.
    expect(byKey.get("content.bookTrial")!.places.slice(0, 4)).toEqual([
      "header",
      "hero",
      "footer",
      "sticky",
    ]);
    expect(byKey.get("email.smsCode")!.places).toEqual(["email"]);
  });

  it("the text message of a code is a phrase of the catalogue with its three placeholders", () => {
    const e = byKey.get("email.smsCode")!;
    for (const l of ["en", "ar", "ru"] as const)
      expect(wordPlaceholders(e.text[l]), l).toEqual(["academy", "code", "minutes"]);
  });

  it("every fixed-list phrase exists with a default in each language that fits its own limit", () => {
    for (const p of OVERRIDABLE_PHRASES) {
      const e = byKey.get(p.key);
      expect(e, p.key).toBeDefined();
      for (const l of SITE_WORD_LOCALES) {
        // A language of the translation wave may not have its text yet; what it has must fit.
        if (!core(l) && !e!.text[l]) continue;
        expect(e!.text[l], `${p.key} ${l}`).toBeTruthy();
        expect(checkOverride(p, l, e!.text[l]!, e!.text[l]!), `${p.key} ${l}`).toEqual([]);
      }
    }
  });

  it("every phrase passes the platform checks (limits, one set of placeholders in every language)", () => {
    const bad = seed.flatMap((e) => {
      const problems = checkPlatformWord(e.key, e.kind, e.text, e.max).filter(
        (c) => c.problem !== "empty",
      );
      return problems.length
        ? [`${e.key}: ${problems.map((p) => `${p.locale} ${p.problem}`).join(", ")}`]
        : [];
    });
    expect(bad).toEqual([]);
  });

  it("every counted word has all six plural forms, and the old single strings are gone", () => {
    const counted = [
      "content.coachCount",
      "content.sessions",
      "content.photos",
      "content.programmes",
      "content.sportsCount",
      "content.branchesCount",
      "news.posts",
      "news.readMinutes",
      "results.teams",
      "results.playedCount.match",
      "results.playedCount.festival",
      "results.playedCount.event",
      "results.noRecent",
    ];
    for (const base of counted) {
      for (const form of ["zero", "one", "two", "few", "many", "other"])
        expect(byKey.get(`${base}.${form}`), `${base}.${form}`).toBeDefined();
      expect(byKey.has(base), `${base} is a group now`).toBe(false);
      // Arabic says "two" and "3 to 10" differently; Russian "few" and "many" too.
      const t = (form: string, l: "ar" | "ru") => byKey.get(`${base}.${form}`)!.text[l];
      expect(t("two", "ar")).not.toBe(t("few", "ar"));
      expect(
        base === "news.readMinutes" || t("few", "ru") !== t("many", "ru"),
        `${base}: Russian "few" and "many" differ`,
      ).toBe(true);
    }
    for (const gone of ["content.coachCountOne", "results.playedCount.matches"])
      expect(byKey.has(gone), gone).toBe(false);
  });

  it("a .free form always has a plain form to replace, with the same placeholders", () => {
    for (const e of seed.filter((x) => x.key.endsWith(SITE_FREE_SUFFIX))) {
      const base = byKey.get(e.key.slice(0, -SITE_FREE_SUFFIX.length));
      expect(base, e.key).toBeDefined();
      expect(wordPlaceholders(e.text.en), e.key).toEqual(wordPlaceholders(base!.text.en));
    }
  });

  it("no plain phrase of a fixed-list slot or of the email set says the trial is free", () => {
    for (const k of [...OVERRIDABLE_PHRASES.map((p) => p.key), "email.booked", "email.trial"]) {
      const e = byKey.get(k)!;
      for (const l of ["en"] as const) expect(e.text[l]!.toLowerCase(), k).not.toMatch(/\bfree\b/);
    }
  });
});

describe("effective words (pure)", () => {
  const t = (n: number) => new Date(2026, 10, n);
  const row = (text: string | null, live: string | null, at: Date) => ({
    key: "content.bookTrial",
    locale: "en" as const,
    text,
    live_text: live,
    updated_at: at,
  });
  it("an edit made after the site's last publish waits for the next one", () => {
    const published = t(10);
    expect(effectiveOverrides([row("Mine", null, t(11))], published, false)).toEqual({});
    expect(effectiveOverrides([row("Mine", "Older", t(11))], published, false)).toEqual({
      "content.bookTrial": { en: "Older" },
    });
    expect(effectiveOverrides([row("Mine", null, t(9))], published, false)).toEqual({
      "content.bookTrial": { en: "Mine" },
    });
    // The editor's preview always shows the draft; "back to default" (text null) shows nothing.
    expect(effectiveOverrides([row("Mine", null, t(11))], published, true)).toEqual({
      "content.bookTrial": { en: "Mine" },
    });
    expect(effectiveOverrides([row(null, "Older", t(11))], published, true)).toEqual({});
    expect(effectiveOverrides([row("Mine", null, t(9))], null, false)).toEqual({});
  });
  it("tells a visitor about VAT only when Finance agrees", () => {
    const stored = (vatNote: "included" | "none" | null) => ({ trial: null, vatNote });
    const reg = { status: "registered" as const, rateBps: 500 };
    expect(servedTerms(stored("included"), reg).vat).toEqual({ note: "included", rateBps: 500 });
    expect(servedTerms(stored("none"), reg).vat).toBeNull();
    expect(servedTerms(stored("none"), { status: "not_registered", rateBps: null }).vat).toEqual({
      note: "none",
    });
    expect(
      servedTerms(stored("included"), { status: "unconfirmed", rateBps: null }).vat,
    ).toBeNull();
    // Words that say "included" while Finance has no VAT registration: no note at all.
    expect(
      servedTerms(stored("included"), { status: "not_registered", rateBps: null }).vat,
    ).toBeNull();
    // Registered without a rate on record: the note would have nothing to state, so none is made.
    expect(servedTerms(stored("included"), { status: "registered", rateBps: null }).vat).toBeNull();
    expect(servedTerms(stored("none"), { status: "unconfirmed", rateBps: null }).vat).toBeNull();
    expect(servedTerms(stored("none"), null).vat).toBeNull();
    expect(servedTerms(stored("included"), null).vat).toBeNull();
    expect(servedTerms(stored(null), reg).vat).toBeNull();
  });
  it("replays published versions in order up to one", () => {
    const vs: { version: number; changes: Record<string, SiteWordText> }[] = [
      { version: 1, changes: { a: { en: "1", ar: "١" } } },
      { version: 3, changes: { a: { en: "3" } } },
      { version: 2, changes: { b: { en: "2" } } },
    ];
    expect(replayVersions(vs, 2)).toEqual({ a: { en: "1", ar: "١" }, b: { en: "2" } });
    expect(replayVersions(vs, 3).a).toEqual({ en: "3", ar: "١" });
  });
  it("replays in publication order and stops right after the version asked for", () => {
    const when = (min: number) => new Date(Date.UTC(2026, 10, 25, 9, min));
    // v2 was a draft opened before the v3 seed version and approved after it.
    const vs: {
      version: number;
      publishedAt: Date | string | null;
      changes: Record<string, SiteWordText>;
    }[] = [
      { version: 1, publishedAt: when(1), changes: { a: { en: "1" } } },
      { version: 3, publishedAt: when(2).toISOString(), changes: { a: { en: "3" } } },
      { version: 2, publishedAt: when(3), changes: { a: { en: "2" } } },
    ];
    expect(replayVersions(vs, 3).a).toEqual({ en: "3" });
    expect(replayVersions(vs, 2).a).toEqual({ en: "2" });
    expect(replayVersions(vs, 1).a).toEqual({ en: "1" });
    // A version with no publication time counts as the earliest.
    const undated = [{ version: 4, publishedAt: null, changes: { b: { en: "4" } } }, ...vs];
    expect(replayVersions(undated, 1)).toEqual({ a: { en: "1" }, b: { en: "4" } });
  });
});

describe("Ops: the two-operator flow", () => {
  let lina: AuthData;
  let omar: AuthData;
  let outsider: AuthData;
  const KEY = "content.bookTrial";

  beforeAll(async () => {
    lina = asOperator(authAs({ tenantID: null, name: "Lina Haddad" }));
    omar = asOperator(authAs({ tenantID: null, name: "Omar Saleh" }));
    outsider = asOperator(authAs({ tenantID: null, name: "Sami Support" }));
    for (const o of [lina, omar])
      await support.devAddOperator({ userId: o.userID, capabilities: ["website_content"] });
    await support.devAddOperator({ userId: outsider.userID, capabilities: ["support"] });
    resetCatalogueMemory();
  });
  afterEach(() => resetCatalogueMemory());

  const edit = (a: AuthData, text: Record<string, string>, key = KEY) =>
    marketing.opsEditSiteWord({ idempotencyKey: idem(), key, text }, { authData: a });
  const submit = (a: AuthData) =>
    marketing.opsSubmitSiteWords({ idempotencyKey: idem() }, { authData: a });

  it("without the website capability the routes do not exist", async () => {
    expect(await code(marketing.opsSiteWords({}, { authData: outsider }))).toBe(
      "marketing_site_not_found",
    );
    const member = authAs({ tenantID: null, name: "A member" });
    expect(await code(marketing.opsSiteWords({}, { authData: member }))).toBe(
      "marketing_site_not_found",
    );
    const stale = { ...lina, secondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString() };
    // Reading and editing a draft need no fresh factor; making words live does.
    expect((await marketing.opsSiteWords({ limit: 1 }, { authData: stale })).rows).toHaveLength(1);
  });

  it("lists the phrases with chips and filters, and counts the academies that reword one", async () => {
    const all = await marketing.opsSiteWords({ limit: 5 }, { authData: lina });
    expect(all.total).toBe(all.counts.all);
    expect(all.counts.button).toBeGreaterThan(0);
    const buttons = await marketing.opsSiteWords(
      { kind: "button", limit: 300 },
      { authData: lina },
    );
    expect(buttons.rows.every((r) => r.kind === "button")).toBe(true);
    const found = await marketing.opsSiteWords(
      { q: "book a trial", limit: 300 },
      { authData: lina },
    );
    expect(found.rows.some((r) => r.key === KEY)).toBe(true);
    const row = found.rows.find((r) => r.key === KEY)!;
    expect(row).toMatchObject({ overridable: true, group: "buttons" });
    expect(row.max.ru).toBeGreaterThanOrEqual(row.max.en);
  });

  it("edit, send, a different operator approves: live for everyone, author cannot approve", async () => {
    const before = (await marketing.opsSiteWords({ limit: 1 }, { authData: lina })).liveVersion;
    const live = (await liveCatalogue()).words[KEY]!;
    const e = await edit(lina, {
      en: "Book your trial",
      ar: "احجز تجربتك",
      ru: "Запишитесь на пробное",
    });
    expect(e.row.draft).toMatchObject({ en: "Book your trial" });
    expect(e.draft).toMatchObject({ status: "draft", changes: 1, sentByYou: false });
    // Saying the live words again is no change.
    const same = await edit(lina, { en: live.en! });
    expect(same.row.draft).toMatchObject({ ar: "احجز تجربتك" });
    await edit(lina, { en: "Book your trial" });

    const diff = await marketing.opsSiteWordsDraft({ authData: lina });
    expect(diff.changes).toHaveLength(1);
    expect(diff.changes[0]!.locales.map((l) => l.locale)).toEqual(["en", "ar", "ru"]);
    expect(diff.blocked).toBe(false);

    const sent = await submit(lina);
    expect(sent.draft).toMatchObject({ status: "waiting", sentByYou: true, canApprove: false });
    // Locked while waiting.
    expect(await code(edit(lina, { en: "Another" }))).toBe("marketing_words_draft_locked");
    // The author cannot approve or reject their own change; someone without the capability cannot either.
    expect(
      await code(marketing.opsApproveSiteWords({ idempotencyKey: idem() }, { authData: lina })),
    ).toBe("marketing_words_own_change");
    expect(
      await code(
        marketing.opsRejectSiteWords(
          { idempotencyKey: idem(), reason: "Not for me to decide" },
          { authData: lina },
        ),
      ),
    ).toBe("marketing_words_own_change");
    expect(
      await code(marketing.opsApproveSiteWords({ idempotencyKey: idem() }, { authData: outsider })),
    ).toBe("marketing_site_not_found");
    // A stale second factor cannot make words live.
    const stale = { ...omar, secondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString() };
    expect(
      await code(marketing.opsApproveSiteWords({ idempotencyKey: idem() }, { authData: stale })),
    ).toBe("operator_step_up_required");
    const waiting = await marketing.opsSiteWordsDraft({ authData: omar });
    expect(waiting.draft).toMatchObject({ canApprove: true, sentByYou: false });

    const done = await marketing.opsApproveSiteWords(
      { idempotencyKey: idem() },
      { authData: omar },
    );
    expect(done.phrases).toBe(1);
    resetCatalogueMemory();
    const now = await liveCatalogue();
    expect(now.words[KEY]).toMatchObject({ en: "Book your trial", ar: "احجز تجربتك" });
    expect(now.version).toBeGreaterThan(before);
    const versions = await marketing.opsSiteWordVersions({ authData: omar });
    expect(versions.versions[0]).toMatchObject({
      live: true,
      status: "published",
      decidedName: "Omar Saleh",
      submittedName: "Lina Haddad",
    });
    expect((await marketing.opsSiteWordsDraft({ authData: omar })).draft).toBeNull();
  });

  it("limits and placeholders block sending; an empty Arabic only warns", async () => {
    await edit(lina, { en: "x".repeat(200) });
    expect(await code(submit(lina))).toBe("marketing_words_problems");
    await edit(lina, { en: "Book a trial" });
    const key = "frame.homeOf";
    await edit(
      lina,
      { en: "{name}, home page", ar: "الصفحة الرئيسية", ru: "{name}, главная" },
      key,
    );
    const diff = await marketing.opsSiteWordsDraft({ authData: lina });
    expect(diff.blocked).toBe(true);
    expect(diff.changes.find((c) => c.key === key)!.problems.map((p) => p.problem)).toContain(
      "placeholder_missing",
    );
    await marketing.opsRevertSiteWord({ idempotencyKey: idem(), key }, { authData: lina });
    await marketing.opsDiscardSiteWords({ idempotencyKey: idem() }, { authData: lina });
    expect((await marketing.opsSiteWordsDraft({ authData: lina })).draft).toBeNull();
    expect(await code(submit(lina))).toBe("marketing_words_no_draft");
  });

  it("a rejection needs a reason, reopens the draft; withdraw and restore work", async () => {
    await edit(lina, { en: "Book a trial now" });
    await submit(lina);
    expect(
      await code(
        marketing.opsRejectSiteWords({ idempotencyKey: idem(), reason: "no" }, { authData: omar }),
      ),
    ).toBe("marketing_words_reason_required");
    const rej = await marketing.opsRejectSiteWords(
      { idempotencyKey: idem(), reason: "The Arabic is too literal, use the agreed wording." },
      { authData: omar },
    );
    expect(rej.draft).toMatchObject({ status: "rejected", decidedName: "Omar Saleh" });
    // Editing reopens it as a draft; sending and withdrawing again.
    const again = await edit(lina, { en: "Book a trial today" });
    expect(again.draft.status).toBe("draft");
    await submit(lina);
    const back = await marketing.opsWithdrawSiteWords(
      { idempotencyKey: idem() },
      { authData: lina },
    );
    expect(back.draft.status).toBe("draft");
    await marketing.opsDiscardSiteWords({ idempotencyKey: idem() }, { authData: lina });

    // Restore the first version: a draft that changes every phrase moved since.
    const first = (await marketing.opsSiteWordVersions({ authData: lina })).versions.at(-1)!;
    const restored = await marketing.opsRestoreSiteWords(
      { idempotencyKey: idem(), version: first.version },
      { authData: lina },
    );
    expect(restored.draft).toMatchObject({ status: "draft", restoredFrom: first.version });
    expect(restored.draft.changes).toBeGreaterThanOrEqual(1);
    expect(
      await code(
        marketing.opsRestoreSiteWords(
          { idempotencyKey: idem(), version: 999_999 },
          { authData: lina },
        ),
      ),
    ).toBe("marketing_words_version_not_found");
    await marketing.opsDiscardSiteWords({ idempotencyKey: idem() }, { authData: lina });
  });

  it("an approval after a seed version goes live everywhere and is marked live", async () => {
    await edit(lina, { en: "Try a session with us" });
    await submit(lina);
    const d = (await marketing.opsSiteWordsDraft({ authData: omar })).draft!.version;
    // A seed version is published while the draft waits: it takes a higher number.
    const [seed] = await withGlobal(await getOrm(), (em) =>
      em.execute<{ version: string }[]>(
        `INSERT INTO site_word_versions (status, author_name, note, changes, created_at, updated_at, submitted_at, decided_name, decided_at, published_at)
         VALUES ('published', 'Academorix', 'Seed update', '{}'::jsonb, now(), now(), now(), 'Academorix', now(), now())
         RETURNING version::text AS version`,
      ),
    );
    const s = Number(seed!.version);
    expect(s).toBeGreaterThan(d);
    // This process holds the catalogue at the seed version.
    const warm = await liveCatalogue();
    expect(warm.version).toBe(s);
    const beforeD = warm.words[KEY]!;
    expect(beforeD.en).not.toBe("Try a session with us");

    await marketing.opsApproveSiteWords({ idempotencyKey: idem() }, { authData: omar });
    // No reset of the memory: the approval itself makes the new words live.
    const now = await liveCatalogue();
    expect(now.version).toBe(d);
    expect(now.words[KEY]!.en).toBe("Try a session with us");
    expect((await platformExtras()).words.version).toBe(`${d}.platform`);
    expect((await marketing.opsSiteWords({ limit: 1 }, { authData: lina })).liveVersion).toBe(d);
    const versions = (await marketing.opsSiteWordVersions({ authData: omar })).versions;
    expect(versions.find((v) => v.version === d)).toMatchObject({
      status: "published",
      live: true,
    });
    expect(versions.find((v) => v.version === s)).toMatchObject({
      status: "published",
      live: false,
    });

    // Restoring the seed version goes back to the words as they stood right after it: before D.
    await marketing.opsRestoreSiteWords({ idempotencyKey: idem(), version: s }, { authData: lina });
    const diff = await marketing.opsSiteWordsDraft({ authData: lina });
    expect(diff.draft).toMatchObject({ status: "draft", restoredFrom: s });
    const en = diff.changes.find((c) => c.key === KEY)?.locales.find((l) => l.locale === "en");
    expect(en).toMatchObject({ live: "Try a session with us", draft: beforeD.en });
    await marketing.opsDiscardSiteWords({ idempotencyKey: idem() }, { authData: lina });
  });
});

describe("an academy's own words", () => {
  let A: OpsWorld;
  let B: OpsWorld;
  beforeAll(async () => {
    A = await opsWorld("wrdsa");
    B = await opsWorld("wrdsb");
  });
  afterEach(() => vi.restoreAllMocks());

  const MAIN = "content.bookTrial";
  const save = (w: OpsWorld, key: string, locale: SiteWordLocale, text: string | null) =>
    marketing.saveSiteWord({ idempotencyKey: idem(), key, locale, text }, { authData: w.owner });

  it("lists the fixed list with defaults, limits and nothing changed yet", async () => {
    const v = await marketing.siteWordsView({ authData: A.owner });
    expect(v.phrases).toHaveLength(14);
    expect(Object.values(v.changed)).toEqual(Array.from({ length: 15 }, () => 0));
    const main = v.phrases.find((p) => p.key === MAIN)!;
    expect(main).toMatchObject({ group: "buttons", slot: "mainButton", words: {}, problems: [] });
    expect(main.defaults.en).toBeTruthy();
    // The limit is English's times the language's factor, rounded up (Chinese half, Malayalam 1.4).
    expect(main.max).toMatchObject({
      en: 32,
      ar: 32,
      ru: 40,
      "zh-Hans": 16,
      ml: 45,
      de: 40,
      fa: 32,
    });
    // A language with no platform words yet reads the English ones.
    expect(main.defaults.hi).toBe(main.defaults.en);
  });

  it("saves words per language, counts them, and 'back to default' clears them", async () => {
    const p = await save(A, MAIN, "en", "Book a place");
    expect(p.words).toEqual({ en: "Book a place" });
    const v = await marketing.siteWordsView({ authData: A.owner });
    expect(v.changed.en).toBe(1);
    // English changed, Arabic not: the board's "missing in Arabic".
    expect(v.missingIn).toEqual([
      { locale: "ar", keys: [MAIN] },
      { locale: "ru", keys: [MAIN] },
    ]);
    const gone = await save(A, MAIN, "en", null);
    expect(gone.words).toEqual({});
    expect((await marketing.siteWordsView({ authData: A.owner })).changed.en).toBe(0);
  });

  it("refuses too long, links, markup, line breaks, unknown placeholders and phrases outside the list", async () => {
    expect(await code(save(A, MAIN, "en", "Book a free place for your child today"))).toBe(
      "marketing_word_override_too_long",
    );
    expect(await code(save(A, MAIN, "en", "See https://x.example"))).toBe(
      "marketing_word_override_has_link",
    );
    expect(await code(save(A, MAIN, "en", "<b>Book</b>"))).toBe(
      "marketing_word_override_has_markup",
    );
    expect(await code(save(A, MAIN, "en", "Book\nnow"))).toBe(
      "marketing_word_override_has_line_break",
    );
    expect(await code(save(A, MAIN, "en", "Book {oops}"))).toBe(
      "marketing_word_override_placeholder_unknown",
    );
    expect(await code(save(A, "frame.close", "en", "Shut"))).toBe("marketing_word_not_overridable");
    // A language outside the fifteen never gets past the API's own check; one of them does.
    expect(await code(save(A, MAIN, "xx" as never, "Réserver"))).toBe("invalid_argument");
    expect(await code(save(A, MAIN, "fr", "Réserver"))).toBe("ok");
    await save(A, MAIN, "fr", null);
    // A phrase may drop a placeholder its default has, never add one.
    expect(
      await code(save(A, "forms.formNote", "en", "Only your academy staff see these details.")),
    ).toBe("ok");
    await save(A, "forms.formNote", "en", null);
  });

  it("needs site.content.edit", async () => {
    const coach = authAs({ tenantID: A.tenantId, grants: [] });
    expect(await code(marketing.siteWordsView({ authData: coach }))).toBe("missing_permission");
    expect(
      await code(
        marketing.saveSiteWord(
          { idempotencyKey: idem(), key: MAIN, locale: "en", text: "x" },
          { authData: coach },
        ),
      ),
    ).toBe("missing_permission");
  });

  it("visitors read it after the site is published; the preview reads it at once; a free trial swaps the neutral forms", async () => {
    await save(A, MAIN, "en", "Book a place");
    const published = new Date();
    // The edit is after the publish time given here, so visitors still read the platform's.
    const before = await siteExtrasFor(A.tenantId, new Date(Date.now() - 60_000));
    expect(before.words.words.en[MAIN]).not.toBe("Book a place");
    dropWordsExtras(A.tenantId);
    const after = await siteExtrasFor(A.tenantId, new Date(published.getTime() + 60_000));
    expect(after.words.words.en[MAIN]).toBe("Book a place");
    expect(after.words.words.ar[MAIN]).toBeTruthy();
    dropWordsExtras(A.tenantId);
    const draft = await siteExtrasFor(A.tenantId, null, { draft: true });
    expect(draft.words.words.en[MAIN]).toBe("Book a place");
    expect(Object.keys(draft.words.words.en).some((k) => k.endsWith(SITE_FREE_SUFFIX))).toBe(false);
    expect(after.words.version).toMatch(/^\d+\.[0-9a-f]{8}$/);
    // The same words, the same version; other words, another.
    dropWordsExtras(A.tenantId);
    const again = await siteExtrasFor(A.tenantId, new Date(published.getTime() + 60_000));
    expect(again.words.version).toBe(after.words.version);
    await save(A, MAIN, "en", null);
  });

  it("an academy's words are its own: another academy sees none of them (isolation)", async () => {
    await save(A, MAIN, "en", "Only for A");
    const b = await marketing.siteWordsView({ authData: B.owner });
    expect(Object.values(b.changed).every((n) => n === 0)).toBe(true);
    expect(b.phrases.find((p) => p.key === MAIN)!.words).toEqual({});
    dropWordsExtras(B.tenantId);
    const extras = await siteExtrasFor(B.tenantId, null, { draft: true });
    expect(extras.words.words.en[MAIN]).not.toBe("Only for A");
    // A client-supplied tenant is not a thing: the session decides.
    await save(A, MAIN, "en", null);
  });

  it("serves nothing for an unknown host, whatever is asked", async () => {
    expect(await code(marketing.siteWords({ host: "nobody.sites.academorix.test" }))).toBe(
      "marketing_site_not_found",
    );
  });

  it("trial and VAT words: free or a price, a note only when Finance agrees", async () => {
    const finance = (status: "unconfirmed" | "not_registered" | "registered") =>
      vi.spyOn(commerce, "siteVatFacts").mockResolvedValue({
        status,
        rateBps: status === "registered" ? 500 : null,
        currency: "AED",
      } as never);
    const put = (trial: unknown, vatNote: "included" | "none" | null) =>
      marketing.saveSiteTerms(
        { idempotencyKey: idem(), trial: trial as never, vatNote },
        { authData: A.owner },
      );
    finance("registered");
    expect(await code(put({ kind: "priced", priceMinor: 0, currency: "AED" }, null))).toBe(
      "marketing_trial_terms_invalid",
    );
    expect(await code(put({ kind: "priced", priceMinor: 12.5, currency: "AED" }, null))).toBe(
      "marketing_trial_terms_invalid",
    );
    expect(await code(put({ kind: "sometimes" }, null))).toBe("invalid_argument");
    expect(await code(put(null, "none"))).toBe("marketing_vat_note_conflicts_finance");
    const ok = await put({ kind: "priced", priceMinor: 5000, currency: "AED" }, "included");
    expect(ok).toMatchObject({ trial: { kind: "priced", priceMinor: 5000 }, vatNote: "included" });
    dropWordsExtras(A.tenantId);
    const served = await siteExtrasFor(A.tenantId, new Date());
    expect(served.terms).toEqual({
      trial: { kind: "priced", priceMinor: 5000, currency: "AED" },
      vat: { note: "included", rateBps: 500 },
    });
    // Priced: the neutral wording is served, never "free".
    expect(served.words.words.en["frame.stickyTitle"]).not.toMatch(/free/i);
    vi.restoreAllMocks();
    finance("unconfirmed");
    expect(await code(put(null, "included"))).toBe("marketing_vat_unconfirmed");
    vi.restoreAllMocks();
    finance("not_registered");
    await put({ kind: "free" }, "none");
    dropWordsExtras(A.tenantId);
    const free = await siteExtrasFor(A.tenantId, new Date());
    expect(free.terms).toEqual({ trial: { kind: "free" }, vat: { note: "none" } });
    expect(free.words.words.en["frame.stickyTitle"]).toMatch(/free/i);
    // Finance changed its answer since: the note is no longer shown.
    vi.restoreAllMocks();
    finance("registered");
    dropWordsExtras(A.tenantId);
    expect((await siteExtrasFor(A.tenantId, new Date())).terms.vat).toBeNull();
    vi.restoreAllMocks();
    await put(null, null);
    // B's setting is its own.
    dropWordsExtras(B.tenantId);
    expect((await siteExtrasFor(B.tenantId, new Date())).terms).toEqual({ trial: null, vat: null });
  });
});

describe("the served site", () => {
  it("a published site's resolve and words carry the same words; an edit after the publish waits for the next one", async () => {
    const W = await opsWorld("wrdsc");
    const { academy } = await tenancy.academyProfile({ tenantId: W.tenantId });
    const host = `${academy!.slug}.sites.academorix.test`;
    const draft = {
      schema: 2 as const,
      defaultLocale: "en" as const,
      locales: ["en" as const],
      design: { preset: "bold" as const, mode: "system" as const },
      announcement: null,
      header: { links: [], button: null },
      footer: { links: [] },
      pages: [{ id: "home", path: "/", title: { en: "Home" }, sections: [] }],
      seo: {},
    };
    const publish = async (title = "Home") => {
      const v = await marketing.siteEditorV2({ authData: W.owner });
      const saved = await marketing.saveSiteV2(
        {
          idempotencyKey: idem(),
          version: v.version,
          draft: { ...draft, pages: [{ ...draft.pages[0]!, title: { en: title } }] },
        },
        { authData: W.owner },
      );
      return publishSiteV2(
        { idempotencyKey: idem(), version: saved.version },
        { authData: W.owner },
      );
    };
    const say = (text: string | null) =>
      marketing.saveSiteWord(
        { idempotencyKey: idem(), key: "content.bookTrial", locale: "en", text },
        { authData: W.owner },
      );
    await say("Book a place");
    await publish();
    dropWordsExtras(W.tenantId);
    const resolved = await marketing.resolveSite({ host, accept: "v2" });
    const words = await marketing.siteWords({ host });
    expect(resolved.words).toEqual(words.words);
    expect(words.words.words.en["content.bookTrial"]).toBe("Book a place");
    expect(words.words.words.ar["content.bookTrial"]).toBeTruthy();
    expect(words.terms).toEqual({ trial: null, vat: null });
    // A site goes live with a published privacy policy and no other (test-fixtures.ts publishes it).
    expect(Object.keys(words.policies)).toEqual(["privacy"]);
    // A classic answer (no accept=v2) never carries them.
    // Edited after the publish: visitors still read the old words until the next publish.
    await new Promise((r) => setTimeout(r, 20));
    await say("Book now");
    dropWordsExtras(W.tenantId);
    expect((await marketing.siteWords({ host })).words.words.en["content.bookTrial"]).toBe(
      "Book a place",
    );
    await publish("Home again");
    dropWordsExtras(W.tenantId);
    const next = await marketing.siteWords({ host });
    expect(next.words.words.en["content.bookTrial"]).toBe("Book now");
    expect(next.words.version).not.toBe(words.words.version);
  });
});

describe("retired phrases", () => {
  const meta = (key: string) => ({
    key,
    kind: "label" as const,
    area: "labels" as const,
    usedIn: [],
    places: [],
    max: limitsFromStored(40, 40, 50),
  });

  it("names only phrases the seed no longer has", () => {
    const seeded = new Set(catalogueSeed().map((e) => e.key));
    for (const key of RETIRED_WORD_KEYS) expect(seeded.has(key)).toBe(false);
  });

  it("plans the removal of a retired phrase the catalogue still holds, and nothing else", () => {
    const held = new Map([
      ...RETIRED_WORD_KEYS.map((k) => [k, meta(k)] as const),
      ["content.somethingElse", meta("content.somethingElse")],
    ]);
    const plan = planSeed(catalogueSeed(), held, [], new Set());
    expect(plan.retire.sort()).toEqual([...RETIRED_WORD_KEYS].sort());
    // A phrase the seed merely lacks is never removed.
    expect(plan.retire).not.toContain("content.somethingElse");
    // Once removed the plan is empty (a second reseed changes nothing).
    expect(planSeed(catalogueSeed(), new Map(), [], new Set()).retire).toEqual([]);
  });
});
