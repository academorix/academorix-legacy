import { fromPublicId, newPublicId, withGlobal } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { support, website } from "~encore/clients";

import { authAs, idem } from "#lib/testing";
import { purgeCounts } from "../actions/content-activity.action";
import { publishPage, runDuePages } from "../actions/content-pages.action";
import { LOCALES } from "../functions/content-rule.function";
import {
  fakeContent,
  resetFakeContent,
  type ContentStore,
} from "../functions/content-store.function";
import type { NavDoc } from "../functions/content-structure.function";
import { getOrm } from "../../../database/orm";
import {
  REASON,
  restoreChip,
  websiteWorld,
  type WebsiteWorld,
} from "../../../__tests__/test-world";

/*
 * The content bridge (Pages, Page detail, Structure, Redirects, Activity, fallbacks), on the in-memory
 * stand-in for the content engine (provider-mode: no test calls Sanity). The capability, step-up, reasons,
 * the state rules (blocked publish, loops, chains), and that the history keeps ids and field names only.
 */

const NOT_FOUND = "not_found/website_not_found";
const STEP_UP = "permission_denied/operator_step_up_required";
const BLOCKED = "failed_precondition/website_content_blocked";
const STATE = "failed_precondition/website_content_state";
const REDIRECT_INVALID = "invalid_argument/website_redirect_invalid";
const REDIRECT_EXISTS = "already_exists/website_redirect_exists";
const SHORT_REASON = "invalid_argument/operator_reason_must_be_characters";
const UNAVAILABLE = "unavailable/website_content_unavailable";

/**
 * The refusal as `<encore code>/<stable code>`. The stable codes of the content bridge are not in the shared
 * catalogue yet (the foundation adds them), so the code is read from the error's own details here.
 */
const out = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: { fields?: { field: string; message: string }[] } };
    const stable = err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message;
    return `${err.code}/${stable ?? "-"}`;
  }
};

/** Fifteen site languages; the fixture writes Football in English only and Tennis in en, ar, ru, hi, fr, es. */
const NON_EN = LOCALES.filter((l) => l !== "en");
const TENNIS = ["en", "ar", "ru", "hi", "fr", "es"];
const published15 = (over: Record<string, string> = {}) =>
  Object.fromEntries(LOCALES.map((l) => [l, over[l] ?? "published"]));

const T0 = Date.now() - 1000;
const mineOnly = <T extends { at: string }>(rows: T[]): T[] =>
  rows.filter((r) => Date.parse(r.at) >= T0);

describe("website content bridge", () => {
  let W: WebsiteWorld;
  beforeAll(async () => {
    W = await websiteWorld();
  });
  beforeEach(() => {
    resetFakeContent();
  });

  const pricing = { docType: "page", slug: "pricing" };

  describe("pages", () => {
    it("lists every page with languages and status, and the tab counts", async () => {
      const r = await website.websitePages({}, { authData: W.reader });
      expect(r.source).toBe("fake");
      expect(r.canEdit).toBe(false);
      expect(r.counts).toEqual({
        all: 13,
        changes: 1,
        missingLanguage: 2,
        scheduled: 0,
        drafts: 0,
      });
      const p = r.pages.find((x) => x.address === "/pricing")!;
      expect(p).toMatchObject({
        key: "page:pricing",
        kind: "pricing",
        status: "changes",
        languages: published15({ ru: "draft" }),
        draftLocales: ["ru"],
        missingLocales: [],
      });
      // Intended behaviour: every one of the fifteen site languages has a status. The ORDER of keys in a
      // JSON object is not part of the wire contract (Encore's serializer writes a Record's keys
      // alphabetically), so readers walk the site order of `SITE_LOCALES` themselves, never Object.keys.
      expect(Object.keys(p.languages).sort()).toEqual([...LOCALES].sort());
      expect(p.editUrl).toContain("academorix.sanity.studio");
      const f = r.pages.find((x) => x.address === "/sports/football")!;
      expect(f).toMatchObject({
        status: "missing_language",
        missingLocales: NON_EN,
        kind: "sport",
      });
      const t = r.pages.find((x) => x.address === "/sports/tennis")!;
      expect(t.status).toBe("missing_language");
      expect(t.missingLocales).toEqual(LOCALES.filter((l) => !TENNIS.includes(l)));
      expect(t.languages.hi).toBe("published");
      expect(t.languages.tr).toBe("missing");
      expect(r.pages.find((x) => x.address === "/legal/privacy")!.legal).toBe(true);
      expect(r.pages.find((x) => x.address === "/")!.kind).toBe("landing");
    });

    it("filters by search, kind, language, status and editor, and pages through", async () => {
      const a = { authData: W.a };
      expect((await website.websitePages({ q: "FOOT" }, a)).pages.map((x) => x.address)).toEqual([
        "/sports/football",
      ]);
      expect((await website.websitePages({ type: "sport" }, a)).total).toBe(2);
      expect(
        (await website.websitePages({ language: "ar", languageStatus: "missing" }, a)).total,
      ).toBe(1);
      expect(
        (await website.websitePages({ language: "ru" }, a)).pages.map((x) => x.address).sort(),
      ).toEqual(["/pricing", "/sports/football"]);
      // any of the fifteen languages filters the same way
      expect(
        (await website.websitePages({ language: "fr" }, a)).pages.map((x) => x.address),
      ).toEqual(["/sports/football"]);
      expect(
        (await website.websitePages({ language: "zh-hans" }, a)).pages.map((x) => x.address).sort(),
      ).toEqual(["/sports/football", "/sports/tennis"]);
      expect(
        (await website.websitePages({ language: "pt-br", languageStatus: "published" }, a)).total,
      ).toBe(11);
      expect((await website.websitePages({ status: "changes" }, a)).total).toBe(1);
      expect((await website.websitePages({ status: "missing_language" }, a)).total).toBe(2);
      expect((await website.websitePages({ status: "scheduled" }, a)).total).toBe(0);
      const first = await website.websitePages({ limit: 5 }, a);
      expect(first.pages).toHaveLength(5);
      expect(first.next).toBe("5");
      expect(
        (await website.websitePages({ limit: 5, cursor: first.next! }, a)).pages[0]!.address,
      ).not.toBe(first.pages[0]!.address);
      fakeContent().names["fake-editor-2"] = "Omar Saleh";
      await fakeContent().studioEdit("page-founding", { title: "Founding!" }, "fake-editor-2");
      const by = await website.websitePages({ editedBy: "omar" }, a);
      expect(by.pages.map((x) => x.address)).toEqual(["/founding"]);
      expect(by.pages[0]!.lastEditedBy).toEqual({ id: "fake-editor-2", name: "Omar Saleh" });
    });

    it("the page: sections in order with per-language status, history, and what a publish would do", async () => {
      const d = await website.websitePage(pricing, { authData: W.reader });
      expect(d.sections.map((s) => s.label)).toEqual([
        "A bill you can read first",
        "Plan picker",
        "Add-ons",
        "Questions",
        "Help band",
      ]);
      const plans = d.sections.find((s) => s.key === "plans")!;
      expect(plans).toMatchObject({
        index: 2,
        languages: published15({ ru: "draft" }),
        draftLocales: ["ru"],
        source: "price_book",
      });
      expect(d.sections[0]!.languages.ru).toBe("published");
      expect(d.publish.locales).toEqual(["ru"]);
      expect(d.publish.canPublish).toBe(true);
      expect(d.publish.changes.map((c) => `${c.locale}:${c.sectionKey}:${c.change}`)).toEqual([
        "ru:plans:changed",
      ]);
      expect(d.publish.changes[0]!.words).toBeGreaterThan(0);
      expect(d.publish.unchanged).toEqual(LOCALES.filter((l) => l !== "ru"));
      expect(d.previewPaths).toEqual(
        Object.fromEntries(LOCALES.map((l) => [l, l === "en" ? "/pricing" : `/${l}/pricing`])),
      );
      expect(d.previewPaths["zh-hans"]).toBe("/zh-hans/pricing");
      expect(d.canEdit).toBe(false);
      const fb = await website.websitePage(
        { docType: "sport", slug: "football" },
        { authData: W.a },
      );
      expect(fb.visitorsSeeEnglish).toEqual(NON_EN);
      expect(fb.publish.locales).toEqual([]);
      expect(fb.publish.canPublish).toBe(false);
      expect(
        await out(website.websitePage({ docType: "page", slug: "nope" }, { authData: W.a })),
      ).toBe(NOT_FOUND);
      expect(
        await out(website.websitePage({ docType: "banana", slug: "x" }, { authData: W.a })),
      ).toBe("invalid_argument/website_content_invalid");
    });

    it("publish needs the capability, then a fresh second factor", async () => {
      const body = { ...pricing, idempotencyKey: idem() };
      expect(await out(website.publishWebsitePage(body, { authData: W.reader }))).toBe(NOT_FOUND);
      expect(
        await out(
          website.publishWebsitePage({ ...body, idempotencyKey: idem() }, { authData: W.stale }),
        ),
      ).toBe(STEP_UP);
      expect(fakeContent().has("drafts.page-pricing-ru")).toBe(true);
      expect(
        await out(
          website.publishWebsitePage(
            { ...body, idempotencyKey: idem(), reason: "short" },
            { authData: W.a },
          ),
        ),
      ).toBe(SHORT_REASON);
    });

    it("publishing makes the draft live, drops the draft, records ids and field names only, and replays", async () => {
      const key = idem();
      const r = await website.publishWebsitePage(
        { ...pricing, idempotencyKey: key, reason: REASON },
        { authData: W.a },
      );
      expect(r.published).toEqual(["ru"]);
      expect(r.page.status).toBe("published");
      expect(r.page.languages.ru).toBe("published");
      expect(fakeContent().has("drafts.page-pricing-ru")).toBe(false);
      expect(JSON.stringify(fakeContent().get("page-pricing-ru"))).toContain("new words");
      // the same request again changes nothing and answers the same
      const again = await website.publishWebsitePage(
        { ...pricing, idempotencyKey: key, reason: REASON },
        { authData: W.a },
      );
      expect(again.published).toEqual(["ru"]);
      // a second publish has nothing to publish
      expect(
        await out(
          website.publishWebsitePage({ ...pricing, idempotencyKey: idem() }, { authData: W.a }),
        ),
      ).toBe(STATE);
      const act = await website.websiteActivity(
        { type: "page", since: "24h" },
        { authData: W.reader },
      );
      const mine = mineOnly(act.entries).filter(
        (e) => e.action === "publish" && e.subject === "/pricing" && e.source === "ops",
      );
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        actorUserId: W.a.userID,
        fields: ["ru"],
        from: "draft",
        to: "published",
        reason: REASON,
      });
      expect(JSON.stringify(act.entries)).not.toContain("new words");
    });

    it("a broken link blocks the publish and the preview names the section and the link", async () => {
      const store = fakeContent();
      const live = store.get("sport-tennis-ru")!;
      await store.commit([
        {
          createOrReplace: {
            ...live,
            _id: "drafts.sport-tennis-ru",
            sections: [
              ...live.sections!,
              { _type: "cta", _key: "help", title: "Help band", href: "/product/shop-old" },
            ],
          },
        },
      ]);
      const p = await website.websitePagePublishPreview(
        { docType: "sport", slug: "tennis", locales: "ru" },
        { authData: W.reader },
      );
      expect(p.canPublish).toBe(false);
      const links = p.checks.find((c) => c.id === "links")!;
      expect(links.problems).toEqual([
        {
          locale: "ru",
          sectionKey: "help",
          sectionLabel: "Help band",
          code: "broken_link",
          subject: "/product/shop-old",
        },
      ]);
      expect(
        await out(
          website.publishWebsitePage(
            { docType: "sport", slug: "tennis", idempotencyKey: idem() },
            { authData: W.a },
          ),
        ),
      ).toBe(BLOCKED);
      expect(store.has("drafts.sport-tennis-ru")).toBe(true);
    });

    it("restore: a version becomes a new draft; it needs a reason and a version of this page", async () => {
      await website.publishWebsitePage({ ...pricing, idempotencyKey: idem() }, { authData: W.a });
      const d = await website.websitePage(pricing, { authData: W.a });
      const v = d.history.find((h) => h.action === "published" && h.locale === "ru")!;
      expect(v).toMatchObject({ version: 1, restorable: true });
      const body = { ...pricing, locale: "ru" as const, revision: v.revision };
      expect(
        await out(
          website.restoreWebsitePageVersion(
            { ...body, idempotencyKey: idem(), reason: "no" },
            { authData: W.a },
          ),
        ),
      ).toBe(SHORT_REASON);
      expect(
        await out(
          website.restoreWebsitePageVersion(
            { ...body, idempotencyKey: idem(), reason: REASON },
            { authData: W.stale },
          ),
        ),
      ).toBe(STEP_UP);
      expect(
        await out(
          website.restoreWebsitePageVersion(
            { ...body, idempotencyKey: idem(), reason: REASON },
            { authData: W.reader },
          ),
        ),
      ).toBe(NOT_FOUND);
      expect(
        await out(
          website.restoreWebsitePageVersion(
            { ...body, revision: "tx-nope", idempotencyKey: idem(), reason: REASON },
            { authData: W.a },
          ),
        ),
      ).toBe(STATE);
      const row = await website.restoreWebsitePageVersion(
        { ...body, idempotencyKey: idem(), reason: REASON },
        { authData: W.a },
      );
      expect(row.languages.ru).toBe("draft");
      expect(fakeContent().has("drafts.page-pricing-ru")).toBe(true);
      const act = await website.websiteActivity(
        { type: "page", result: "restore", since: "24h" },
        { authData: W.a },
      );
      expect(act.entries[0]).toMatchObject({
        subject: "/pricing",
        fields: ["ru"],
        version: 1,
        reason: REASON,
      });
    });

    it("schedule: the time must be ahead, the cron publishes what is due, unschedule removes it", async () => {
      const soon = new Date(Date.now() + 3_600_000).toISOString();
      const body = { ...pricing, idempotencyKey: idem() };
      expect(
        await out(
          website.scheduleWebsitePage(
            { ...body, at: new Date(Date.now() - 1000).toISOString() },
            { authData: W.a },
          ),
        ),
      ).toBe("invalid_argument/website_content_invalid");
      expect(
        await out(
          website.scheduleWebsitePage(
            { ...body, idempotencyKey: idem(), at: soon },
            { authData: W.stale },
          ),
        ),
      ).toBe(STEP_UP);
      const s = await website.scheduleWebsitePage(
        { ...body, idempotencyKey: idem(), at: soon },
        { authData: W.a },
      );
      expect(s.scheduledFor).toBe(soon);
      expect(s.page.status).toBe("scheduled");
      expect((await website.websitePages({ status: "scheduled" }, { authData: W.a })).total).toBe(
        1,
      );
      // not due yet
      expect((await runDuePages(new Date())).published).toBe(0);
      // due: publishes, and the schedule goes
      const done = await runDuePages(new Date(Date.now() + 2 * 3_600_000));
      expect(done).toMatchObject({ due: 1, published: 1, dropped: 0 });
      expect(fakeContent().has("drafts.page-pricing-ru")).toBe(false);
      expect((await website.websitePages({ status: "scheduled" }, { authData: W.a })).total).toBe(
        0,
      );
      // unschedule when there is none
      expect(
        await out(
          website.unscheduleWebsitePage({ ...pricing, idempotencyKey: idem() }, { authData: W.a }),
        ),
      ).toBe(STATE);
    });

    it("a scheduled page that has become blocked is dropped from the schedule and says so in the history", async () => {
      const soon = new Date(Date.now() + 3_600_000).toISOString();
      await website.scheduleWebsitePage(
        { ...pricing, idempotencyKey: idem(), at: soon },
        { authData: W.a },
      );
      const store = fakeContent();
      const d = store.get("drafts.page-pricing-ru")!;
      await store.commit([
        {
          createOrReplace: {
            ...d,
            sections: [...d.sections!, { _type: "cta", _key: "x", title: "X", href: "/gone" }],
          },
        },
      ]);
      expect(await runDuePages(new Date(Date.now() + 2 * 3_600_000))).toMatchObject({
        due: 1,
        published: 0,
        dropped: 1,
      });
      const act = await website.websiteActivity(
        { result: "schedule_failed", since: "24h" },
        { authData: W.a },
      );
      expect(act.entries.some((e) => e.subject === "page:pricing")).toBe(true);
      expect((await website.websitePages({ status: "scheduled" }, { authData: W.a })).total).toBe(
        0,
      );
    });

    it("unscheduling records who and when", async () => {
      const soon = new Date(Date.now() + 3_600_000).toISOString();
      await website.scheduleWebsitePage(
        { ...pricing, idempotencyKey: idem(), at: soon },
        { authData: W.a },
      );
      const r = await website.unscheduleWebsitePage(
        { ...pricing, idempotencyKey: idem() },
        { authData: W.b },
      );
      expect(r.scheduledFor).toBeNull();
      const act = await website.websiteActivity(
        { result: "unschedule", since: "24h" },
        { authData: W.a },
      );
      expect(act.entries[0]).toMatchObject({ actorUserId: W.b.userID, subject: "/pricing" });
    });

    it("a scheduled publish runs as the operator who scheduled it, and is in the history and the operator trail", async () => {
      const soon = new Date(Date.now() + 3_600_000).toISOString();
      await website.scheduleWebsitePage(
        { ...pricing, idempotencyKey: idem(), at: soon },
        { authData: W.a },
      );
      expect(await runDuePages(new Date(Date.now() + 2 * 3_600_000))).toMatchObject({
        due: 1,
        published: 1,
        dropped: 0,
      });
      const act = await website.websiteActivity(
        { result: "scheduled_publish", since: "24h" },
        { authData: W.a },
      );
      expect(act.entries[0]).toMatchObject({
        actorUserId: W.a.userID,
        subject: "/pricing",
        fields: ["ru"],
      });
      const { entries } = await support.operatorTrail({ limit: 100 }, { authData: W.roster });
      const mine = entries.filter(
        (e) => e.action === "website.page_scheduled_publish" && e.body.includes("/pricing"),
      );
      expect(mine.length).toBeGreaterThanOrEqual(1);
      expect(mine[0]!.body).toContain("run by the schedule");
      expect(mine[0]!.body).not.toContain("new words");
    });

    it("a schedule whose operator no longer holds `website` is dropped, not published, and says so", async () => {
      // A user who is not on the roster (any more) scheduled this page.
      const gone = fromPublicId("user", newPublicId("user"));
      await withGlobal(await getOrm(), (em) =>
        em.execute(
          `INSERT INTO website_page_schedules (doc_type, slug, publish_at, locales, scheduled_by, scheduled_at)
           VALUES (?, ?, ?, ARRAY['ru']::text[], ?, now())`,
          ["page", "pricing", new Date(Date.now() - 1000), gone],
        ),
      );
      expect(await runDuePages(new Date())).toMatchObject({ due: 1, published: 0, dropped: 1 });
      expect(fakeContent().has("drafts.page-pricing-ru")).toBe(true);
      const act = await website.websiteActivity(
        { result: "schedule_dropped", since: "24h" },
        { authData: W.a },
      );
      expect(act.entries[0]).toMatchObject({ subject: "page:pricing", to: null });
      expect((await website.websitePages({ status: "scheduled" }, { authData: W.a })).total).toBe(
        0,
      );
    });

    it("a publish the content engine refuses leaves its history row AND a correcting one, and the draft", async () => {
      const real = fakeContent();
      const failing = Object.assign(Object.create(real) as ContentStore, {
        commit: async () => {
          throw new Error("engine said no");
        },
      });
      await expect(
        publishPage(failing, {
          type: "page",
          slug: "pricing",
          locales: [],
          userId: W.a.userID,
          reason: null,
          action: "publish",
        }),
      ).rejects.toThrow("engine said no");
      expect(real.has("drafts.page-pricing-ru")).toBe(true);
      const act = await website.websiteActivity({ type: "page", since: "24h" }, { authData: W.a });
      const mine = mineOnly(act.entries).filter((e) => e.subject === "/pricing");
      expect(mine.map((e) => e.action)).toEqual(
        expect.arrayContaining(["publish", "publish_failed"]),
      );
      expect(mine.find((e) => e.action === "publish_failed")).toMatchObject({
        from: "draft",
        to: "draft",
        fields: ["ru"],
      });
    });
  });

  describe("redirects", () => {
    const list = (a = W.a, q: Record<string, string> = {}) =>
      website.websiteRedirects(q, { authData: a });

    it("lists the seeded redirects with their checks and counts; reading is open, no one else", async () => {
      const r = await list(W.reader);
      expect(r.canEdit).toBe(false);
      expect(r.counts.all).toBeGreaterThanOrEqual(12);
      expect(r.counts.loops).toBe(0);
      expect(r.counts.permanent + r.counts.temporary).toBe(r.counts.all);
      const f = r.redirects.find((x) => x.from === "/features")!;
      expect(f).toMatchObject({
        to: "/product",
        status: 301,
        kind: "permanent",
        locales: true,
        addedBy: null,
        hits30d: 0,
      });
      expect(f.check.state).toBe("target_not_published");
      expect(r.redirects.find((x) => x.from === "/product/safety")!.check.state).toBe("clean");
      expect(
        await out(
          website.websiteRedirects({}, { authData: authAs({ tenantID: null, name: "Owner" }) }),
        ),
      ).toBe(NOT_FOUND);
    });

    it("adds a redirect (capability, second factor), and refuses a repeat and a loop", async () => {
      const body = { from: "/spring-camp", to: "/pricing", idempotencyKey: idem() };
      expect(await out(website.createWebsiteRedirect(body, { authData: W.reader }))).toBe(
        NOT_FOUND,
      );
      expect(
        await out(
          website.createWebsiteRedirect({ ...body, idempotencyKey: idem() }, { authData: W.stale }),
        ),
      ).toBe(STEP_UP);
      const r = await website.createWebsiteRedirect(
        { ...body, locales: false, kind: "temporary", reason: REASON },
        { authData: W.a },
      );
      expect(r).toMatchObject({
        from: "/spring-camp",
        to: "/pricing",
        status: 302,
        kind: "temporary",
        locales: false,
        addedBy: W.a.userID,
      });
      expect(r.check.state).toBe("clean");
      expect(
        await out(
          website.createWebsiteRedirect({ ...body, idempotencyKey: idem() }, { authData: W.a }),
        ),
      ).toBe(REDIRECT_EXISTS);
      expect(
        await out(
          website.createWebsiteRedirect(
            { from: "/pricing", to: "/spring-camp", idempotencyKey: idem() },
            { authData: W.a },
          ),
        ),
      ).toBe(REDIRECT_INVALID);
      expect(
        await out(
          website.createWebsiteRedirect(
            { from: "/x", to: "/x", idempotencyKey: idem() },
            { authData: W.a },
          ),
        ),
      ).toBe(REDIRECT_INVALID);
      expect(
        await out(
          website.createWebsiteRedirect(
            { from: "nope", to: "/x", idempotencyKey: idem() },
            { authData: W.a },
          ),
        ),
      ).toBe(REDIRECT_INVALID);
      expect(
        await out(
          website.createWebsiteRedirect(
            { from: "/ok", to: "/y", reason: "short", idempotencyKey: idem() },
            { authData: W.a },
          ),
        ),
      ).toBe(SHORT_REASON);
      // the audit keeps the path and field names, nothing else
      const act = await website.websiteActivity(
        { type: "redirect", result: "add", since: "24h" },
        { authData: W.a },
      );
      expect(act.entries.find((e) => e.subject === "/spring-camp")).toMatchObject({
        actorUserId: W.a.userID,
        to: "/pricing",
        fields: ["to", "status"],
        reason: REASON,
      });
    });

    it("a chain warns and suggests the fix; an unpublished target warns; neither is blocked", async () => {
      const chain = await website.createWebsiteRedirect(
        { from: "/m", to: "/product/money", idempotencyKey: idem() },
        { authData: W.a },
      );
      expect(chain.check).toMatchObject({
        state: "chain",
        hops: 2,
        suggestedTo: "/product/payments",
        finalTarget: "/product/payments",
      });
      const gone = await website.createWebsiteRedirect(
        { from: "/rugby", to: "/sports/rugby", idempotencyKey: idem() },
        { authData: W.a },
      );
      expect(gone.check.state).toBe("target_not_published");
      const r = await list(W.a, { filter: "problems" });
      expect(r.redirects.map((x) => x.from)).toEqual(expect.arrayContaining(["/m", "/rugby"]));
      expect((await list(W.a, { q: "rugby" })).total).toBe(1);
    });

    it("the live check as you type: loop with its path, the redirect that closes it, repeats, the suggested fix", async () => {
      const a = await website.createWebsiteRedirect(
        { from: "/sports/swimming-old", to: "/sports/swim", idempotencyKey: idem() },
        { authData: W.a },
      );
      const loop = await website.websiteRedirectCheck(
        { from: "/sports/swim", to: "/sports/swimming-old" },
        { authData: W.reader },
      );
      expect(loop).toMatchObject({
        valid: true,
        loop: true,
        blocked: true,
        loopPath: ["/sports/swim", "/sports/swimming-old", "/sports/swim"],
      });
      expect(loop.closesLoopWith).toEqual({
        id: a.id,
        from: "/sports/swimming-old",
        to: "/sports/swim",
      });
      const dupe = await website.websiteRedirectCheck(
        { from: "/features", to: "/pricing" },
        { authData: W.reader },
      );
      expect(dupe.blocked).toBe(true);
      expect(dupe.duplicateOf?.from).toBe("/features");
      // editing one does not count against itself
      expect(
        (
          await website.websiteRedirectCheck(
            { from: "/features", to: "/pricing", excludeId: dupe.duplicateOf!.id },
            { authData: W.reader },
          )
        ).blocked,
      ).toBe(false);
      const chain = await website.websiteRedirectCheck(
        { from: "/n", to: "/product/money" },
        { authData: W.reader },
      );
      expect(chain).toMatchObject({
        chain: true,
        hops: 2,
        suggestedTo: "/product/payments",
        blocked: false,
      });
      const bad = await website.websiteRedirectCheck(
        { from: "oops", to: "/x" },
        { authData: W.reader },
      );
      expect(bad).toMatchObject({ valid: false, blocked: true, invalid: ["from_invalid"] });
    });

    it("edit and remove: field names only in the history; a loop cannot be introduced by an edit", async () => {
      const r = await website.createWebsiteRedirect(
        { from: "/e1", to: "/pricing", idempotencyKey: idem() },
        { authData: W.a },
      );
      const e = await website.updateWebsiteRedirect(
        { id: r.id, to: "/enterprise", kind: "temporary", idempotencyKey: idem(), reason: REASON },
        { authData: W.b },
      );
      expect(e).toMatchObject({ to: "/enterprise", status: 302 });
      expect(
        await out(
          website.updateWebsiteRedirect(
            { id: r.id, to: "/e1", idempotencyKey: idem() },
            { authData: W.a },
          ),
        ),
      ).toBe(REDIRECT_INVALID);
      const act = await website.websiteActivity(
        { type: "redirect", result: "edit", since: "24h" },
        { authData: W.a },
      );
      expect(act.entries.find((x) => x.subject === "/e1")).toMatchObject({
        actorUserId: W.b.userID,
        fields: ["to", "status"],
      });
      expect(
        await out(
          website.deleteWebsiteRedirect(
            { id: r.id, idempotencyKey: idem() },
            { authData: W.stale },
          ),
        ),
      ).toBe(STEP_UP);
      const gone = await website.deleteWebsiteRedirect(
        { id: r.id, idempotencyKey: idem() },
        { authData: W.a },
      );
      expect(gone).toEqual({ removed: true, from: "/e1" });
      expect(
        await out(
          website.deleteWebsiteRedirect({ id: r.id, idempotencyKey: idem() }, { authData: W.a }),
        ),
      ).toBe(NOT_FOUND);
      expect((await list(W.a, { q: "/e1" })).total).toBe(0);
    });

    it("import: the preview judges every row; the import adds the ready ones once", async () => {
      const csv =
        "from,to,type\n/coaches,/product/schedule\n/blog/launch,/resources,temporary\n/features,/product\n/a,/a\n/p,/q\n/q,/p\nbad,/z\n";
      const p = await website.previewWebsiteRedirectImport(
        { csv, idempotencyKey: idem() },
        { authData: W.reader },
      );
      expect(p.rows.map((r) => r.state)).toEqual([
        "ready",
        "ready",
        "exists",
        "invalid",
        "ready",
        "loop",
        "invalid",
      ]);
      expect(p).toMatchObject({
        ready: 3,
        exists: 1,
        loops: 1,
        invalid: 2,
        repeated: 0,
        truncated: false,
      });
      expect(p.rows[1]!.kind).toBe("temporary");
      expect(
        await out(
          website.importWebsiteRedirects({ csv, idempotencyKey: idem() }, { authData: W.reader }),
        ),
      ).toBe(NOT_FOUND);
      const r = await website.importWebsiteRedirects(
        { csv, idempotencyKey: idem(), reason: REASON },
        { authData: W.a },
      );
      expect(r).toEqual({ added: 3, skipped: 1, loops: 1, invalid: 2 });
      const again = await website.importWebsiteRedirects(
        { csv, idempotencyKey: idem() },
        { authData: W.a },
      );
      expect(again.added).toBe(0);
      expect((await list(W.a, { q: "/coaches" })).total).toBe(1);
    });

    it("the document the edge reads: rules, a version, no operator ids; the use counter counts known redirects only", async () => {
      const doc = await website.publicWebsiteRedirects();
      expect(doc.rules.find((x) => x.from === "/features")).toEqual({
        from: "/features",
        to: "/product",
        status: 301,
        locales: true,
      });
      expect(doc.version).toMatch(/^\d+-\d+$/);
      expect(doc.cacheControl).toBe("public, max-age=60");
      expect(JSON.stringify(doc)).not.toMatch(/\b(usr|per|ath|tnt)_[0-9a-z]{20,}\b/);
      expect((await website.publicWebsiteRedirectHit({ from: "/features" })).counted).toBe(true);
      expect((await website.publicWebsiteRedirectHit({ from: "/unknown-path" })).counted).toBe(
        false,
      );
      const row = (await list(W.a, { q: "/features" })).redirects[0]!;
      expect(row.hits30d).toBeGreaterThanOrEqual(1);
      await expect(website.publicWebsiteRedirectHit({ from: "nope" })).rejects.toMatchObject({
        code: "invalid_argument",
      });
    });
  });

  describe("structure", () => {
    it("reads the site map: groups, pages, topics, header buttons per language, previous and next, the link check", async () => {
      const s = await website.websiteStructure({ authData: W.reader });
      expect(s.canEdit).toBe(false);
      expect(s.hasDraft).toBe(false);
      expect(s.groups.map((g) => g.key)).toEqual(["product", "sports", "pricing"]);
      const sched = s.groups[0]!.pages[0]!;
      expect(sched).toMatchObject({
        href: "/product/schedule",
        hasBar: true,
        previous: null,
        next: "/product/payments",
      });
      expect(sched.headerCta?.labels).toEqual({
        en: "Book a free trial",
        ar: "ar: Book a free trial",
        ru: "ru: Book a free trial",
      });
      expect(s.check.problems).toEqual([]);
      expect(s.check.warnings.map((w) => w.href)).toEqual(["/product/payments", "/safety"]);
      expect(s.check.links).toBeGreaterThan(10);
    });

    it("saving goes to a draft of the navigation, link checks ride along, publishing makes it live", async () => {
      const edits = [
        {
          op: "move" as const,
          href: "/product/payments",
          menu: "product",
          after: "/product/coach-studio",
        },
        { op: "copy_bar" as const, href: "/product/payments", from: "/product/schedule" },
      ];
      expect(
        await out(
          website.saveWebsiteStructure({ edits, idempotencyKey: idem() }, { authData: W.reader }),
        ),
      ).toBe(NOT_FOUND);
      expect(
        await out(
          website.saveWebsiteStructure({ edits: [], idempotencyKey: idem() }, { authData: W.a }),
        ),
      ).toBe("invalid_argument/website_content_invalid");
      const saved = await website.saveWebsiteStructure(
        { edits, idempotencyKey: idem() },
        { authData: W.a },
      );
      expect(saved.structure.hasDraft).toBe(true);
      expect(saved.structure.changes.map((c) => `${c.kind}:${c.href}`)).toEqual(
        expect.arrayContaining(["moved:/product/payments", "bar_added:/product/payments"]),
      );
      expect(saved.structure.groups[0]!.pages.map((p) => p.href)).toEqual([
        "/product/schedule",
        "/product/coach-studio",
        "/product/payments",
        "/safety",
      ]);
      // the live site is untouched until publish
      expect(
        (fakeContent().get("navigation-en") as NavDoc).menus![0]!.groups![0]!.items![1]!.href,
      ).toBe("/product/payments");
      expect(fakeContent().has("drafts.navigation-en")).toBe(true);
      expect(
        await out(
          website.publishWebsiteStructure({ idempotencyKey: idem() }, { authData: W.stale }),
        ),
      ).toBe(STEP_UP);
      const pub = await website.publishWebsiteStructure(
        { idempotencyKey: idem(), reason: REASON },
        { authData: W.a },
      );
      expect(pub.published).toEqual([...LOCALES]);
      expect(pub.structure.hasDraft).toBe(false);
      expect(
        fakeContent()
          .drafts()
          .filter((d) => d.includes("navigation")),
      ).toEqual([]);
      expect(
        (fakeContent().get("navigation-en") as NavDoc).menus![0]!.groups![0]!.items![2]!.href,
      ).toBe("/product/payments");
      expect(
        await out(website.publishWebsiteStructure({ idempotencyKey: idem() }, { authData: W.a })),
      ).toBe(STATE);
      const act = await website.websiteActivity(
        { type: "structure", since: "24h" },
        { authData: W.a },
      );
      expect(act.entries.filter((e) => e.source === "ops").map((e) => e.action)).toEqual(
        expect.arrayContaining(["publish", "save_draft"]),
      );
      expect(JSON.stringify(act.entries)).not.toContain("Schedule and registers");
    });

    it("a link to a page that is not published blocks the publish and names where; discard drops the draft", async () => {
      const store = fakeContent();
      const nav = store.get("navigation-en") as NavDoc;
      nav.menus![1]!.groups![0]!.items!.push({ title: "Rugby", href: "/sports/rugby" });
      await store.commit([{ createOrReplace: { ...nav, _id: "drafts.navigation-en" } }]);
      const v = await website.websiteStructure({ authData: W.a });
      expect(v.check.problems).toEqual([
        {
          code: "broken_link",
          where: "menu:sports",
          label: "Rugby",
          href: "/sports/rugby",
          blocking: true,
        },
      ]);
      expect(
        await out(website.publishWebsiteStructure({ idempotencyKey: idem() }, { authData: W.a })),
      ).toBe(BLOCKED);
      expect((await website.websiteStructureCheck({ authData: W.reader })).problems).toHaveLength(
        1,
      );
      // a draft can still be saved with the problem in it
      const ok = await website.saveWebsiteStructure(
        {
          edits: [
            {
              op: "set_topics",
              href: "/product/schedule",
              topics: [{ label: "Overview", id: "overview", href: null, coming: false }],
            },
          ],
          idempotencyKey: idem(),
        },
        { authData: W.a },
      );
      expect(ok.structure.check.problems).toHaveLength(1);
      const gone = await website.discardWebsiteStructure(
        { idempotencyKey: idem() },
        { authData: W.a },
      );
      expect(gone.structure.hasDraft).toBe(false);
      expect(gone.structure.check.problems).toEqual([]);
      expect(
        await out(website.discardWebsiteStructure({ idempotencyKey: idem() }, { authData: W.a })),
      ).toBe(STATE);
    });

    it("an edit that cannot apply is refused with its number and code", async () => {
      const e = await website
        .saveWebsiteStructure(
          { edits: [{ op: "start_bar", href: "/product/schedule" }], idempotencyKey: idem() },
          { authData: W.a },
        )
        .catch((x: Error) => x);
      expect(String(e)).toContain("#1 bar_exists");
    });
  });

  describe("activity and fallbacks", () => {
    it("merges Ops writes with the editor's own changes, and does not repeat the Ops token's writes", async () => {
      const store = fakeContent();
      const before = mineOnly(
        (await website.websiteActivity({ since: "24h", limit: 200 }, { authData: W.reader }))
          .entries,
      ).filter(
        (e) => e.source === "ops" && e.action === "publish" && e.subject === "/pricing",
      ).length;
      await store.studioEdit("page-enterprise", { title: "Enterprise!" }, "fake-editor-1");
      await website.publishWebsitePage({ ...pricing, idempotencyKey: idem() }, { authData: W.a });
      const act = await website.websiteActivity(
        { since: "24h", limit: 200 },
        { authData: W.reader },
      );
      expect(act.engineAvailable).toBe(true);
      const engine = act.entries.filter((e) => e.source === "content_engine");
      expect(engine.map((e) => `${e.subject}:${e.action}:${e.engineAuthor?.name}`)).toEqual([
        "/enterprise:draft_saved:Lina Haddad",
      ]);
      expect(engine[0]).toMatchObject({ type: "page", actorUserId: null, fields: ["title"] });
      expect(
        mineOnly(act.entries).filter(
          (e) => e.source === "ops" && e.action === "publish" && e.subject === "/pricing",
        ),
      ).toHaveLength(before + 1);
      // filters
      expect(
        (
          await website.websiteActivity({ type: "redirect", since: "24h" }, { authData: W.a })
        ).entries.every((e) => e.type === "redirect"),
      ).toBe(true);
      expect(
        (await website.websiteActivity({ actor: "lina", since: "24h" }, { authData: W.a })).entries,
      ).toHaveLength(1);
      expect(
        (
          await website.websiteActivity({ actor: W.a.userID, since: "24h" }, { authData: W.a })
        ).entries.every((e) => e.actorUserId === W.a.userID),
      ).toBe(true);
      expect(
        (await website.websiteActivity({ q: "enterprise", since: "24h" }, { authData: W.a }))
          .matched,
      ).toBeGreaterThanOrEqual(1);
    });

    it("includes what the other parts of the website service recorded (status, promotions...)", async () => {
      try {
        await website.setWebsiteStatus(
          { key: "/product/shop", status: "coming", reason: REASON, idempotencyKey: idem() },
          { authData: W.a },
        );
        const act = await website.websiteActivity(
          { type: "status", since: "24h" },
          { authData: W.reader },
        );
        expect(act.entries[0]).toMatchObject({
          type: "status",
          subject: "/product/shop",
          action: "set",
        });
      } finally {
        // The chip is seeded Live (migration 5); other test files read the seed.
        await restoreChip("/product/shop", "live");
      }
    });

    it("the content engine not answering: the activity still reads and says so; page reads are unavailable", async () => {
      fakeContent().down = true;
      const act = await website.websiteActivity({ since: "24h" }, { authData: W.reader });
      expect(act.engineAvailable).toBe(false);
      expect(await out(website.websitePages({}, { authData: W.reader }))).toBe(UNAVAILABLE);
      expect(await out(website.websiteStructure({ authData: W.reader }))).toBe(UNAVAILABLE);
      expect(
        await out(
          website.publishWebsitePage({ ...pricing, idempotencyKey: idem() }, { authData: W.a }),
        ),
      ).toBe(UNAVAILABLE);
      // redirects need no engine; the targets just cannot be judged
      expect(
        (await website.websiteRedirects({}, { authData: W.reader })).counts.all,
      ).toBeGreaterThan(0);
    });

    it("the site reports a fallback: counted per path and day, validated, and listed with what visitors saw", async () => {
      const one = await website.publicWebsiteFallbackReport({ kind: "prices", path: "/pricing" });
      const two = await website.publicWebsiteFallbackReport({
        kind: "prices",
        path: "/ar/pricing?x=1",
        locale: "ar",
      });
      expect(one).toMatchObject({ kind: "prices", path: "/pricing", locale: null });
      expect(two).toMatchObject({ path: "/pricing", locale: "ar" });
      // every site language is kept as itself; anything else is counted without one
      expect(
        await website.publicWebsiteFallbackReport({
          kind: "words",
          path: "/hi/pricing",
          locale: "zh-hans",
        }),
      ).toMatchObject({ path: "/pricing", locale: "zh-hans" });
      expect(
        await website.publicWebsiteFallbackReport({
          kind: "words",
          path: "/pricing",
          locale: "xx",
        }),
      ).toMatchObject({ locale: null });
      expect(
        (await website.publicWebsiteFallbackReport({ kind: "prices", path: "/pricing" })).count,
      ).toBe(one.count + 1);
      await expect(
        website.publicWebsiteFallbackReport({ kind: "other", path: "/pricing" }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
      await expect(
        website.publicWebsiteFallbackReport({ kind: "words", path: "pricing" }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
      const r = await website.websiteFallbacks({ authData: W.reader });
      const prices = r.items.find(
        (i) => i.kind === "prices" && i.where === "/pricing" && i.locale === null,
      )!;
      expect(prices).toMatchObject({ visitorsSee: "code_copy", origin: "reported" });
      expect(prices.hits).toBeGreaterThanOrEqual(2);
      // found by Ops: a published page with no Arabic and Russian
      const found = r.items.find((i) => i.origin === "found" && i.where === "/sports/football")!;
      expect(found).toMatchObject({ kind: "words", visitorsSee: "english_only", locale: null });
      expect(r.oldestSince).toBe(r.items[0]!.since);
      expect(JSON.stringify(r)).not.toMatch(/\b(usr|per|ath|tnt)_[0-9a-z]{20,}\b/);
    });

    it("a day holds at most 300 path+locale rows per kind: a new row past that counts under /other", async () => {
      const kind = "fallback_settings";
      const reset = async () =>
        withGlobal(await getOrm(), (em) =>
          em.execute(`DELETE FROM website_content_counts WHERE kind = ?`, [kind]),
        );
      await reset();
      try {
        await withGlobal(await getOrm(), (em) =>
          em.execute(
            `INSERT INTO website_content_counts (kind, path, locale, day, hits, first_at, last_at)
             SELECT ?, '/cap-' || n, '-', current_date, 1, now(), now() FROM generate_series(1, 300) AS n`,
            [kind],
          ),
        );
        // a path already counted today still counts as itself
        expect(
          await website.publicWebsiteFallbackReport({ kind: "settings", path: "/cap-1" }),
        ).toMatchObject({ path: "/cap-1", count: 2 });
        // the unit is a path+locale row: the same path in another language is a new row, so it goes to /other...
        const other = await website.publicWebsiteFallbackReport({
          kind: "settings",
          path: "/cap-1",
          locale: "ar",
        });
        expect(other).toMatchObject({ path: "/cap-1", locale: "ar", count: 1 });
        // ...and a repeat of that same path+locale is the same /other row, not another
        expect(
          await website.publicWebsiteFallbackReport({
            kind: "settings",
            path: "/cap-1",
            locale: "ar",
          }),
        ).toMatchObject({ count: 2 });
        // a new one is answered as itself but stored under /other
        const fresh = await website.publicWebsiteFallbackReport({
          kind: "settings",
          path: "/cap-fresh",
        });
        expect(fresh).toMatchObject({ path: "/cap-fresh", count: 1 });
        const rows = await withGlobal(await getOrm(), (em) =>
          em.execute<{ path: string; locale: string; hits: number }[]>(
            `SELECT path, locale, hits FROM website_content_counts WHERE kind = ? AND path IN ('/cap-fresh', '/other') ORDER BY locale`,
            [kind],
          ),
        );
        expect(rows).toEqual([
          { path: "/other", locale: "-", hits: 1 },
          { path: "/other", locale: "ar", hits: 2 },
        ]);
        const total = await withGlobal(await getOrm(), (em) =>
          em.execute<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM website_content_counts WHERE kind = ?`,
            [kind],
          ),
        );
        expect(total[0]?.n).toBe(302);
      } finally {
        await reset();
      }
    });

    it("the counters the public site writes are kept 90 days, then purged", async () => {
      await withGlobal(await getOrm(), (em) =>
        em.execute(
          `INSERT INTO website_content_counts (kind, path, locale, day, hits, first_at, last_at)
           VALUES ('fallback_prices', '/purge-old', '-', current_date - 120, 3, now(), now()),
                  ('fallback_prices', '/purge-new', '-', current_date - 10, 3, now(), now())`,
        ),
      );
      expect((await purgeCounts()).purged).toBeGreaterThanOrEqual(1);
      const left = await withGlobal(await getOrm(), (em) =>
        em.execute<{ path: string }[]>(
          `SELECT path FROM website_content_counts WHERE path IN ('/purge-old', '/purge-new')`,
        ),
      );
      expect(left.map((r) => r.path)).toEqual(["/purge-new"]);
    });

    it("the overview: counts, structure, redirects, fallbacks, recent; last known counts while the engine is down", async () => {
      const o = await website.websiteContentOverview({ authData: W.reader });
      expect(o.engine.state).toBe("ok");
      expect(o.pages).toMatchObject({
        total: 13,
        published: 13,
        changes: 1,
        missingLanguage: 2,
        scheduled: 0,
        drafts: 0,
        // Football is written in English only, Tennis also in ar, ru, hi, fr and es.
        missingByLocale: Object.fromEntries(
          LOCALES.map((l) => [l, l === "en" ? 0 : TENNIS.includes(l) ? 1 : 2]),
        ),
      });
      expect(o.structure).toMatchObject({
        menuGroups: 3,
        problems: 0,
        pagesWithoutBar: ["/product/payments", "/safety"],
      });
      expect(o.redirects.total).toBeGreaterThanOrEqual(12);
      expect(o.redirects.loops).toBe(0);
      expect(o.canEdit).toBe(false);
      fakeContent().down = true;
      const down = await website.websiteContentOverview({ authData: W.reader });
      expect(down.engine.state).toBe("unreachable");
      expect(down.pages?.total).toBe(13);
      expect(down.engine.asOf).toBe(o.engine.asOf);
    });
  });

  describe("access", () => {
    it("an academy owner or admin gets not_found on every operator endpoint; the public ones need no sign-in", async () => {
      for (const role of ["owner", "admin"]) {
        const a = authAs({ tenantID: null, name: `An ${role}` });
        for (const call of [
          () => website.websitePages({}, { authData: a }),
          () => website.websitePage(pricing, { authData: a }),
          () => website.websiteRedirects({}, { authData: a }),
          () => website.websiteStructure({ authData: a }),
          () => website.websiteActivity({}, { authData: a }),
          () => website.websiteFallbacks({ authData: a }),
          () => website.websiteContentOverview({ authData: a }),
        ])
          expect(await out(call())).toBe(NOT_FOUND);
      }
      expect((await website.publicWebsiteRedirects()).rules.length).toBeGreaterThan(0);
    });

    it("the new tables are global like the rest: no tenant, no row-level security", async () => {
      await withGlobal(await getOrm(), async (em) => {
        const rows = await em.execute<{ relname: string; relrowsecurity: boolean }[]>(
          `SELECT relname, relrowsecurity FROM pg_class
            WHERE relname IN ('website_redirects', 'website_content_counts', 'website_page_schedules')`,
        );
        expect(rows.map((r) => r.relname).sort()).toEqual([
          "website_content_counts",
          "website_page_schedules",
          "website_redirects",
        ]);
        for (const r of rows) expect(r.relrowsecurity).toBe(false);
      });
    });
  });
});
