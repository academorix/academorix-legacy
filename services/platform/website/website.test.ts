import { ADD_ONS, CODE_CATALOGUE_BOOK, offerPriceFor } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { support, tenancy, website } from "~encore/clients";

import { authAs, idem, testSlug } from "../../lib/testing";
import { formatFixed } from "./catalogue-wire";
import { ADD_ON_CHIPS, OWNER_LIVE_OVERRIDES } from "./status-rule";
import {
  REASON,
  deleteTestChip,
  insertTestChip,
  isTestKey,
  isoFromNow,
  outcome,
  websiteWorld,
  withTestProvider,
  type WebsiteWorld,
} from "./test-world";

/*
 * Website control, Encore tests: the operator capability, the two-operator rule, step-up, the
 * promotions state machine, one live bar per page, placeholders on the public endpoint, status chips,
 * providers, public shapes (no operator ids) and the operator trail.
 *
 * Encore runs the test files in parallel on one database, so no test here edits a seeded row: the
 * tests that change a chip use a chip of their own (`insertTestChip`) and the tests that edit a provider
 * use a test-only provider (`withTestProvider`), both removed at the end. The seeded rows are only read.
 */

const NOT_FOUND = "not_found/website_not_found";
const STEP_UP = "permission_denied/operator_step_up_required";
const SECOND = "permission_denied/website_second_operator_needed";
const STATE = "failed_precondition/website_promotion_state";
const INVALID = "invalid_argument/website_promotion_invalid";

const copy = (text: string) => ({
  en: {
    tag: "Founding",
    text,
    linkLabel: "See the offer",
    dismissLabel: "Dismiss the announcement",
    ariaLabel: "Announcement",
  },
});

describe("website control", () => {
  let W: WebsiteWorld;
  beforeAll(async () => {
    W = await websiteWorld();
  });

  /** A promotion for one test page, created by `a`, submitted by `a`. */
  async function draft(page: string, over: Record<string, unknown> = {}) {
    const key = `t_${testSlug("p")}`;
    const p = await website.createWebsitePromotion(
      {
        idempotencyKey: idem(),
        key,
        name: `Test ${key}`,
        kind: "announcement_bar",
        copy: copy("{plan} at {price} a month for {months} months. {placesLeft} places left."),
        linkHref: "/founding",
        targets: { mode: "paths", groups: [], paths: [page], excludePaths: [] },
        startsAt: isoFromNow(-3_600_000),
        endsAt: null,
        priority: 50,
        liveSource: "founding_places_left",
        ...over,
      },
      { authData: W.a },
    );
    return p;
  }

  async function live(page: string, over: Record<string, unknown> = {}) {
    const p = await draft(page, over);
    await website.submitWebsitePromotion({ id: p.id, idempotencyKey: idem() }, { authData: W.a });
    return website.approveWebsitePromotion(
      { id: p.id, idempotencyKey: idem(), reason: REASON },
      { authData: W.b },
    );
  }

  const page = () => `/test-${testSlug("pg")}`;

  describe("capability and sign-in", () => {
    it("every operator reads; writes need the roster capability `website` (anyone else: not_found)", async () => {
      const read = await website.websitePromotions({}, { authData: W.reader });
      expect(read.canEdit).toBe(false);
      expect((await website.websitePromotions({}, { authData: W.a })).canEdit).toBe(true);
      expect(
        await outcome(
          website.createWebsitePromotion(
            { idempotencyKey: idem(), key: `t_${testSlug("r")}` },
            { authData: W.reader },
          ),
        ),
      ).toBe(NOT_FOUND);
      expect(
        await outcome(
          website.setWebsiteStatus(
            { idempotencyKey: idem(), key: "/product/shop", status: "coming", reason: REASON },
            { authData: W.reader },
          ),
        ),
      ).toBe(NOT_FOUND);
      expect(
        await outcome(
          website.importWebsiteCatalogue({ idempotencyKey: idem() }, { authData: W.reader }),
        ),
      ).toBe(NOT_FOUND);
    });

    it("an academy member is not an operator: not_found, never a hint that the module exists", async () => {
      const member = authAs({ tenantID: null, name: "Not an operator" });
      expect(await outcome(website.websitePromotions({}, { authData: member }))).toBe(NOT_FOUND);
      expect(await outcome(website.websiteCatalogue({ authData: member }))).toBe(NOT_FOUND);
    });

    it("an operator without a second factor on this sign-in is refused", async () => {
      const noFactor = { ...W.a, secondFactor: null };
      expect(await outcome(website.websitePromotions({}, { authData: noFactor }))).toMatch(
        /^permission_denied\//,
      );
    });
  });

  describe("promotions", () => {
    it("seeds one DRAFT that reproduces today's founding bar and is never live by migration", async () => {
      const { promotions } = await website.websitePromotions({}, { authData: W.a });
      const seed = promotions.find((p) => p.key === "founding_announcement")!;
      expect(seed.state).toBe("draft");
      expect(seed.shownState).toBe("draft");
      expect(seed.startsAt).toBeNull();
      expect(seed.kind).toBe("announcement_bar");
      expect(seed.copy.en!.text).toContain("{placesLeft} places left.");
      expect(seed.missingLocales).toEqual(["ar", "ru"]);
      const pub = await website.publicWebsitePromotions({ path: "/" });
      expect(pub.promotions.some((p) => p.key === "founding_announcement")).toBe(false);
    });

    it("draft -> submit -> approve needs a DIFFERENT operator (two-operator rule)", async () => {
      const pg = page();
      const p = await draft(pg);
      expect(p.state).toBe("draft");
      // Not approvable before it is submitted.
      expect(
        await outcome(
          website.approveWebsitePromotion(
            { id: p.id, idempotencyKey: idem(), reason: REASON },
            { authData: W.b },
          ),
        ),
      ).toBe(STATE);
      const s = await website.submitWebsitePromotion(
        { id: p.id, idempotencyKey: idem() },
        { authData: W.a },
      );
      expect(s.state).toBe("submitted");
      expect(s.canApprove).toBe(false);
      expect(
        await outcome(
          website.approveWebsitePromotion(
            { id: p.id, idempotencyKey: idem(), reason: REASON },
            { authData: W.a },
          ),
        ),
      ).toBe(SECOND);
      const asB = await website.websitePromotion({ id: p.id }, { authData: W.b });
      expect(asB.canApprove).toBe(true);
      const ok = await website.approveWebsitePromotion(
        { id: p.id, idempotencyKey: idem(), reason: REASON },
        { authData: W.b },
      );
      expect(ok.state).toBe("approved");
      expect(ok.shownState).toBe("live");
    });

    it("approve, pause, resume and end need a fresh second factor; a reason is required", async () => {
      const p = await draft(page());
      await website.submitWebsitePromotion({ id: p.id, idempotencyKey: idem() }, { authData: W.a });
      expect(
        await outcome(
          website.approveWebsitePromotion(
            { id: p.id, idempotencyKey: idem(), reason: REASON },
            { authData: W.stale },
          ),
        ),
      ).toBe(STEP_UP);
      expect(
        await outcome(
          website.approveWebsitePromotion(
            { id: p.id, idempotencyKey: idem(), reason: "short" },
            { authData: W.b },
          ),
        ),
      ).toBe("invalid_argument/operator_reason_must_be_characters");
      await website.approveWebsitePromotion(
        { id: p.id, idempotencyKey: idem(), reason: REASON },
        { authData: W.b },
      );
      for (const act of ["pause", "end"] as const) {
        const fn = act === "pause" ? website.pauseWebsitePromotion : website.endWebsitePromotion;
        expect(
          await outcome(
            fn({ id: p.id, idempotencyKey: idem(), reason: REASON }, { authData: W.stale }),
          ),
        ).toBe(STEP_UP);
      }
    });

    it("reject needs a reason, shows it, and the draft can be edited and resubmitted", async () => {
      const p = await draft(page());
      await website.submitWebsitePromotion({ id: p.id, idempotencyKey: idem() }, { authData: W.a });
      expect(
        await outcome(
          website.updateWebsitePromotion(
            { id: p.id, idempotencyKey: idem(), name: "x" },
            { authData: W.a },
          ),
        ),
      ).toBe(STATE);
      const r = await website.rejectWebsitePromotion(
        { id: p.id, idempotencyKey: idem(), reason: "The wording promises too much" },
        { authData: W.b },
      );
      expect(r.state).toBe("rejected");
      expect(r.rejectionReason).toBe("The wording promises too much");
      const back = await website.updateWebsitePromotion(
        { id: p.id, idempotencyKey: idem(), name: "Reworded" },
        { authData: W.a },
      );
      expect(back.newRevision).toBe(false);
      expect(back.promotion.state).toBe("draft");
    });

    it("validation names what is wrong, in words a person can act on", async () => {
      expect(
        await outcome(
          website.createWebsitePromotion(
            { idempotencyKey: idem(), key: "Bad Key" },
            { authData: W.a },
          ),
        ),
      ).toBe(INVALID);
      const p = await draft(page(), { startsAt: null });
      expect(
        await outcome(
          website.submitWebsitePromotion({ id: p.id, idempotencyKey: idem() }, { authData: W.a }),
        ),
      ).toBe(INVALID);
      expect(
        await outcome(
          website.updateWebsitePromotion(
            { id: p.id, idempotencyKey: idem(), copy: copy("{nope} here") },
            { authData: W.a },
          ),
        ),
      ).toBe(INVALID);
      expect(
        await outcome(
          website.updateWebsitePromotion(
            { id: p.id, idempotencyKey: idem(), linkHref: "javascript:x" },
            { authData: W.a },
          ),
        ),
      ).toBe(INVALID);
      expect(
        await outcome(
          website.updateWebsitePromotion(
            {
              id: p.id,
              idempotencyKey: idem(),
              targets: { mode: "paths", groups: [], paths: [], excludePaths: [] },
            },
            { authData: W.a },
          ),
        ),
      ).toBe(INVALID);
      expect(await outcome(website.websitePromotion({ id: "nope" }, { authData: W.a }))).toBe(
        NOT_FOUND,
      );
    });

    it("a repeated create with the same Idempotency-Key replays; a second key for the same promotion is refused", async () => {
      const key = `t_${testSlug("i")}`;
      const k = idem();
      const a = await website.createWebsitePromotion({ idempotencyKey: k, key }, { authData: W.a });
      const b = await website.createWebsitePromotion({ idempotencyKey: k, key }, { authData: W.a });
      expect(b.id).toBe(a.id);
      expect(
        await outcome(
          website.createWebsitePromotion({ idempotencyKey: idem(), key }, { authData: W.a }),
        ),
      ).toBe(STATE);
    });
  });

  describe("the public promotions endpoint", () => {
    it("shows a live promotion on its page only, with placeholders resolved on the server", async () => {
      const pg = page();
      await live(pg);
      const left = (await tenancy.foundingPlaces({ key: "founding_2026" })).left;
      const offer = CODE_CATALOGUE_BOOK.foundingOffers.founding_2026!;
      const price = formatFixed(
        offerPriceFor(offer, { book: "high", currency: "AED" })!.monthlyPriceMinor,
        "AED",
        "en",
      );
      const r = await website.publicWebsitePromotions({ path: `/ar${pg}/?utm=1`, locale: "en" });
      expect(r.path).toBe(pg);
      expect(r.cacheControl).toBe("public, max-age=60");
      expect(r.promotions).toHaveLength(1);
      const p = r.promotions[0]!;
      expect(p.text).toContain(`Pro at ${price} a month for ${offer.lockMonths} months.`);
      expect(price).toMatch(/\.00$/);
      expect(p.text).not.toContain("{");
      const hasPlaces = Boolean(left && left > 0);
      // With a number left the sentence names it; without one the sentence is not there at all.
      expect(p.text.includes("places left")).toBe(hasPlaces);
      expect(p.text.includes(`${left} places left.`)).toBe(hasPlaces);
      expect(p.href).toBe("/founding");
      expect(p.dismissKey).toMatch(/:1$/);
      // Another page sees nothing.
      expect(
        (await website.publicWebsitePromotions({ path: "/somewhere-else" })).promotions.some(
          (x) => x.key === p.key,
        ),
      ).toBe(false);
    });

    it("never shows a bar on the page its own link leads to (the founding bar on /founding)", async () => {
      const pg = page();
      // Targets this page and links to it (in another language, with a trailing slash): hidden here.
      await live(pg, { linkHref: `/ar${pg}/` });
      expect((await website.publicWebsitePromotions({ path: pg })).promotions).toHaveLength(0);
      expect(
        (await website.publicWebsitePromotions({ path: `/ru${pg}`, locale: "ru" })).promotions,
      ).toHaveLength(0);
      // A bar that links elsewhere still shows on the same kind of page.
      const other = page();
      await live(other);
      expect((await website.publicWebsitePromotions({ path: other })).promotions).toHaveLength(1);
    });

    it("falls back to English when the asked language has no words, and honours the currency", async () => {
      const pg = page();
      await live(pg);
      const ar = await website.publicWebsitePromotions({ path: pg, locale: "ar" });
      expect(ar.promotions[0]!.locale).toBe("en");
      // Every one of the fifteen site languages (and a path under its prefix) answers, in English words
      for (const l of [
        "hi",
        "ur",
        "bn",
        "ml",
        "fil",
        "fa",
        "zh-hans",
        "fr",
        "es",
        "pt-br",
        "de",
        "tr",
      ]) {
        const r = await website.publicWebsitePromotions({ path: `/${l}${pg}`, locale: l });
        expect(r.path).toBe(pg);
        expect(r.locale).toBe("en");
        expect(r.promotions).toHaveLength(1);
        expect(r.promotions[0]!.locale).toBe("en");
        expect(r.promotions[0]!.text).toBe(ar.promotions[0]!.text);
      }
      expect(
        (await website.publicWebsitePromotions({ path: pg, locale: "xx" })).promotions[0]!.locale,
      ).toBe("en");
      const usd = await website.publicWebsitePromotions({ path: pg, currency: "USD" });
      expect(usd.promotions[0]!.text).toContain("$");
    });

    it("exposes no operator id, state history or internal field", async () => {
      const pg = page();
      await live(pg);
      const r = await website.publicWebsitePromotions({ path: pg });
      const text = JSON.stringify(r);
      for (const o of [W.a, W.b]) expect(text).not.toContain(o.userID);
      expect(text).not.toMatch(
        /createdBy|submittedBy|approvedBy|actorUserId|rejectionReason|state/,
      );
      expect(Object.keys(r.promotions[0]!).sort()).toEqual(
        [
          "ariaLabel",
          "dismissKey",
          "dismissLabel",
          "endsAt",
          "href",
          "key",
          "kind",
          "linkLabel",
          "locale",
          "priority",
          "tag",
          "text",
        ].sort(),
      );
      expect(await outcome(website.publicWebsitePromotions({ path: "pricing" }))).toBe(
        "invalid_argument/website_path_invalid",
      );
    });

    it("time windows: not yet started and already ended promotions are not shown", async () => {
      const future = page();
      await live(future, { startsAt: isoFromNow(3_600_000) });
      expect((await website.publicWebsitePromotions({ path: future })).promotions).toHaveLength(0);
      const past = page();
      await live(past, { startsAt: isoFromNow(-7_200_000), endsAt: isoFromNow(-3_600_000) });
      expect((await website.publicWebsitePromotions({ path: past })).promotions).toHaveLength(0);
    });

    it("pause hides, resume shows, end removes; the history records each move without any wording", async () => {
      const pg = page();
      const p = await live(pg);
      const shown = async () =>
        (await website.publicWebsitePromotions({ path: pg })).promotions.length;
      expect(await shown()).toBe(1);
      await website.pauseWebsitePromotion(
        { id: p.id, idempotencyKey: idem(), reason: REASON },
        { authData: W.a },
      );
      expect(await shown()).toBe(0);
      await website.resumeWebsitePromotion(
        { id: p.id, idempotencyKey: idem(), reason: REASON },
        { authData: W.a },
      );
      expect(await shown()).toBe(1);
      const ended = await website.endWebsitePromotion(
        { id: p.id, idempotencyKey: idem(), reason: REASON },
        { authData: W.a },
      );
      expect(ended.state).toBe("ended");
      expect(await shown()).toBe(0);
      expect(
        await outcome(
          website.resumeWebsitePromotion(
            { id: p.id, idempotencyKey: idem(), reason: REASON },
            { authData: W.a },
          ),
        ),
      ).toBe(STATE);
      const h = await website.websitePromotionHistory({ id: p.id }, { authData: W.a });
      expect(h.changes.map((c) => c.action)).toEqual(
        expect.arrayContaining(["created", "submit", "approve", "pause", "resume", "end"]),
      );
      expect(JSON.stringify(h)).not.toContain("places left");
    });

    it("only one announcement bar shows on a page: the highest priority wins, and the list reports the clash", async () => {
      const pg = page();
      const low = await live(pg, { priority: 10, copy: copy("Low bar. {placesLeft} left.") });
      const high = await live(pg, { priority: 90, copy: copy("High bar for {plan}.") });
      const r = await website.publicWebsitePromotions({ path: pg });
      expect(r.promotions.map((x) => x.key)).toEqual([high.key]);
      const { clashes, promotions } = await website.websitePromotions({}, { authData: W.a });
      expect(clashes).toContainEqual({
        winnerId: high.id,
        loserIds: expect.arrayContaining([low.id]),
      });
      expect(promotions.find((x) => x.id === low.id)!.clash).toMatchObject({
        winning: false,
        clashesWith: [high.id],
      });
      expect(promotions.find((x) => x.id === high.id)!.clash!.winning).toBe(true);
      // A callout is not a bar: it shows next to the winner.
      const callout = await live(pg, {
        kind: "pricing_callout",
        priority: 1,
        copy: copy("Callout for {plan}."),
      });
      expect(
        (await website.publicWebsitePromotions({ path: pg })).promotions.map((x) => x.key).sort(),
      ).toEqual([callout.key, high.key].sort());
    });

    it("editing a live promotion makes a new draft revision; approving it takes over, the old one ends", async () => {
      const pg = page();
      const v1 = await live(pg, { copy: copy("First wording for {plan}.") });
      const edit = await website.updateWebsitePromotion(
        { id: v1.id, idempotencyKey: idem(), copy: copy("Second wording for {plan}.") },
        { authData: W.a },
      );
      expect(edit.newRevision).toBe(true);
      expect(edit.promotion.revision).toBe(2);
      expect(edit.promotion.revisionOf).toBe(v1.id);
      expect(edit.promotion.state).toBe("draft");
      expect((await website.publicWebsitePromotions({ path: pg })).promotions[0]!.text).toContain(
        "First wording",
      );
      // A second edit reuses the open draft revision.
      const again = await website.updateWebsitePromotion(
        { id: v1.id, idempotencyKey: idem(), priority: 60 },
        { authData: W.a },
      );
      expect(again.promotion.id).toBe(edit.promotion.id);
      await website.submitWebsitePromotion(
        { id: edit.promotion.id, idempotencyKey: idem() },
        { authData: W.a },
      );
      await website.approveWebsitePromotion(
        { id: edit.promotion.id, idempotencyKey: idem(), reason: REASON },
        { authData: W.b },
      );
      const now = (await website.publicWebsitePromotions({ path: pg })).promotions;
      expect(now).toHaveLength(1);
      expect(now[0]!.text).toContain("Second wording");
      expect(now[0]!.dismissKey).toMatch(/:2$/);
      expect((await website.websitePromotion({ id: v1.id }, { authData: W.a })).shownState).toBe(
        "ended",
      );
    });

    it("lists filter by state, kind and page", async () => {
      const pg = page();
      const p = await live(pg);
      const byPage = await website.websitePromotions({ path: pg }, { authData: W.a });
      expect(byPage.promotions.map((x) => x.id)).toContain(p.id);
      expect(
        (
          await website.websitePromotions({ state: "live", path: pg }, { authData: W.a })
        ).promotions.map((x) => x.id),
      ).toContain(p.id);
      expect(
        (
          await website.websitePromotions({ state: "draft", path: pg }, { authData: W.a })
        ).promotions.map((x) => x.id),
      ).not.toContain(p.id);
      expect(
        (
          await website.websitePromotions({ kind: "page_banner", path: pg }, { authData: W.a })
        ).promotions.map((x) => x.id),
      ).not.toContain(p.id);
    });
  });

  describe("the editor's live values", () => {
    it("resolves the placeholders from the catalogue in force; placesLeft only with a number", async () => {
      const r = await website.websitePlaceholders({ currency: "AED" }, { authData: W.reader });
      expect(r).toMatchObject({ offerKey: "founding_2026", currency: "AED", source: "code" });
      expect(r.values.price).toMatch(/249\.00/);
      expect(r.values.months).toBe("12");
      const left = (await tenancy.foundingPlaces({ key: "founding_2026" })).left;
      const hasPlaces = Boolean(left && left > 0);
      expect("placesLeft" in r.values).toBe(hasPlaces);
      expect(r.values.placesLeft).toBe(hasPlaces ? String(left) : undefined);
      expect(
        await outcome(website.websitePlaceholders({ offerKey: "nope" }, { authData: W.reader })),
      ).toBe(INVALID);
    });
  });

  describe("status chips", () => {
    it("seeds Shop as Live (owner, 2026-11-16) and Oversight as Beta by invitation; the public endpoint lists all", async () => {
      const { statuses } = await website.websiteStatuses({ authData: W.reader });
      expect(statuses.find((s) => s.key === "/product/shop")!.status).toBe("live");
      // The four add-ons that say Live: one chip per add-on page, none with a code ceiling.
      for (const slug of ["own-domain", "payroll-wps", "shop", "workforce"]) {
        const chip = statuses.find((s) => s.key === `/pricing/add-ons/${slug}`)!;
        expect(chip, slug).toMatchObject({ status: "live", kind: "page", codeCeiling: null });
      }
      // Owner, 2026-11-16 (migration 7): the "AI and analysis" topic on each of the ten sport pages says Live.
      for (const sport of [
        "athletics",
        "basketball",
        "football",
        "gymnastics",
        "handball",
        "karate",
        "padel",
        "swimming",
        "tennis",
        "volleyball",
      ]) {
        const chip = statuses.find((s) => s.key === `/sports/${sport}#ai-and-analysis`)!;
        expect(chip, sport).toMatchObject({ status: "live", kind: "topic", codeCeiling: null });
      }
      expect(statuses.find((s) => s.key === "/oversight")!.status).toBe("beta_invite");
      const pub = await website.publicWebsiteStatuses();
      expect(pub.cacheControl).toBe("public, max-age=60");
      expect(pub.statuses.find((s) => s.key === "/oversight")).toEqual({
        key: "/oversight",
        kind: "page",
        status: "beta_invite",
        note: {},
      });
      // Test-only chips (other files, other tests) come and go while this runs: compare the seeded ones.
      expect(pub.statuses.filter((c) => !isTestKey(c.key))).toHaveLength(
        statuses.filter((c) => !isTestKey(c.key)).length,
      );
      expect(JSON.stringify(pub)).not.toMatch(/changedBy|reason/);
    });

    it("setting a chip needs `website`, a fresh factor and a reason; the history keeps who and why", async () => {
      // A chip of this test's own: the seeded chips are never edited (parallel files read them).
      const key = await insertTestChip("set", "beta_invite");
      try {
        const set = (a = W.a, over: Record<string, unknown> = {}) =>
          website.setWebsiteStatus(
            { idempotencyKey: idem(), key, status: "beta_invite", reason: REASON, ...over },
            { authData: a },
          );
        expect(await outcome(set(W.stale))).toBe(STEP_UP);
        expect(await outcome(set(W.a, { reason: "no" }))).toBe(
          "invalid_argument/operator_reason_must_be_characters",
        );
        expect(await outcome(set(W.a, { status: "ready" }))).toBe(
          "invalid_argument/website_status_invalid",
        );
        expect(await outcome(set(W.a, { key: "/nope" }))).toBe(NOT_FOUND);
        expect(await outcome(set(W.a, { notes: { en: "x".repeat(201) } }))).toBe(
          "invalid_argument/website_status_invalid",
        );
        const r = await set(W.a, {
          status: "live",
          notes: { en: "Open to every authority", ar: "مفتوح" },
          reason: "Oversight opened to all authorities",
        });
        expect(r.status).toBe("live");
        expect(r.changedBy).toBe(W.a.userID);
        expect(
          (await website.publicWebsiteStatuses()).statuses.find((s) => s.key === key)!.note.en,
        ).toBe("Open to every authority");
        const h = await website.websiteStatusHistory({ key }, { authData: W.reader });
        expect(h.changes[0]).toMatchObject({
          action: "set",
          from: "beta_invite",
          to: "live",
          reason: "Oversight opened to all authorities",
          fields: ["status", "notes"],
        });
        expect(JSON.stringify(h)).not.toContain("Open to every authority");
      } finally {
        await deleteTestChip(key);
      }
    });

    // The wiring from the rule to the error code (status.ts): a chip whose add-on the code marks as not
    // built can only be Coming, and the endpoint answers failed_precondition/website_status_not_built and
    // leaves the stored status alone. Every real add-on chip is an owner override today, so no real chip
    // is refused; this test gives a chip of its own a ceiling the same way the real ones get theirs: its
    // key is added to ADD_ON_CHIPS (in this file's copy of the module) for a priced add-on the code does
    // not sell yet. The rule itself is proven on pure inputs in status-rule.test.ts.
    describe("a chip with a code ceiling", () => {
      const NOT_BUILT = "failed_precondition/website_status_not_built";
      const notSold = Object.entries(ADD_ONS).find(
        ([, a]) => a.launchState === "soon" || a.launchState === "after_launch",
      )?.[0];
      const chips = ADD_ON_CHIPS as Record<string, string>;
      const overrides = OWNER_LIVE_OVERRIDES as Record<string, { addOn: string | null }>;
      let key: string;
      beforeAll(async () => {
        if (!notSold) throw new Error("the price book has no add-on that is not on sale");
        key = await insertTestChip("ceiling", "coming");
        chips[key] = notSold;
      });
      afterAll(async () => {
        delete chips[key];
        delete overrides[key];
        await deleteTestChip(key);
      });
      const set = (status: "live" | "beta_invite" | "coming") =>
        outcome(
          website.setWebsiteStatus(
            { idempotencyKey: idem(), key, status, reason: REASON },
            { authData: W.a },
          ),
        );
      const stored = async () =>
        (await website.websiteStatuses({ authData: W.reader })).statuses.find(
          (c) => c.key === key,
        )!;

      it("is refused Live and Beta with failed_precondition/website_status_not_built, and the stored status does not change", async () => {
        expect((await stored()).codeCeiling).toBe("coming");
        expect(await set("live")).toBe(NOT_BUILT);
        expect(await set("beta_invite")).toBe(NOT_BUILT);
        const after = await stored();
        expect(after.status).toBe("coming");
        expect(after.changedBy).toBeNull();
        expect(
          (await website.websiteStatusHistory({ key }, { authData: W.reader })).changes,
        ).toHaveLength(0);
        // Coming is always allowed.
        expect(await set("coming")).toBe("ok");
      });

      it("an owner override takes the ceiling away: the same chip then accepts every status", async () => {
        overrides[key] = { addOn: notSold! };
        expect((await stored()).codeCeiling).toBeNull();
        expect(await set("beta_invite")).toBe("ok");
        expect(await set("live")).toBe("ok");
        expect((await stored()).status).toBe("live");
      });
    });
  });

  describe("providers", () => {
    // The editing tests use test-only providers (never a seeded row), unregistered and deleted at the end.
    const edited = withTestProvider("edit");
    // A provider the code locks as a subprocessor, through the same SUBPROCESSOR_FROM_CODE path as Unifonic.
    const locked = withTestProvider("locked", {
      value: true,
      lock: "from_code",
      evidence: "Test evidence: managed account",
    });
    afterAll(async () => {
      await edited.cleanup();
      await locked.cleanup();
    });

    it("lists the product status from the code (locked) and the gaps against the owner's rules", async () => {
      const r = await website.websiteProviders({ authData: W.reader });
      expect(r.canEdit).toBe(false);
      const by = Object.fromEntries(r.providers.map((p) => [p.key, p]));
      for (const k of [
        "stripe",
        "unifonic",
        "twilio",
        "resend",
        "footbar",
        "uae_pass",
        "zapier",
        "webhooks_api",
      ])
        expect(by[k]!.ownerRule).toBe("live");
      for (const k of [
        "quickbooks",
        "xero",
        "odoo",
        "meta",
        "tiktok",
        "zendesk",
        "freshdesk",
        "tawk_to",
      ])
        expect(by[k]!.productStatus).toBe("coming");
      for (const k of ["zoho", "snapchat", "buffer", "youtube"]) {
        expect(by[k]!.showOnSite).toBe(false);
        expect(by[k]!.ownerRule).toBe("never_shown");
      }
      expect(by.intercom).toBeUndefined();
      expect(by.chatwoot!).toMatchObject({ subprocessor: false, subprocessorLock: "never" });
      // Managed Academorix SMS accounts (secrets in the code): subprocessors, taken from the code, locked.
      for (const k of ["unifonic", "twilio"])
        expect(by[k]!).toMatchObject({ subprocessor: true, subprocessorLock: "from_code" });
      expect(by.unifonic!.subprocessorEvidence).toContain("sms-config.ts");
      expect(by.anthropic!.subprocessor).toBe(true);
      expect(by.amazon_bedrock!.subprocessor).toBe(true);
      expect(by.expo!.subprocessor).toBe(true);
      expect(by.resend!.subprocessor).toBe(true);
      // Owner, 2026-11-16: Stripe and Cloudflare are subprocessors with no known location (the gap
      // stays open); Resend is ours (Live) and connecting your own Resend is Coming; WhatsApp is
      // Coming; Google Calendar is Live; there is no Intercom provider.
      for (const k of ["stripe", "cloudflare"])
        expect(by[k]!, k).toMatchObject({ subprocessor: true, processingLocation: null });
      expect(by.resend!.productStatus).toBe("live");
      expect(by.resend_byo!).toMatchObject({ productStatus: "coming", subprocessor: false });
      expect(by.whatsapp!.productStatus).toBe("coming");
      expect(by.google_calendar!.productStatus).toBe("live");
      // The code and the owner's rules agree now: no gap to report.
      expect(r.disagreements).toEqual([]);
    });

    it("editing site fields: wording, show on site, subprocessor facts; the product status cannot be written", async () => {
      const set = (over: Record<string, unknown>, a = W.a) =>
        website.setWebsiteProvider(
          { idempotencyKey: idem(), key: edited.key, reason: REASON, ...over },
          { authData: a },
        );
      expect(await outcome(set({ showOnSite: true }, W.stale))).toBe(STEP_UP);
      expect(await outcome(set({ showOnSite: true }, W.reader))).toBe(NOT_FOUND);
      expect(await outcome(set({ wording: { en: "x".repeat(81) } }))).toBe(
        "invalid_argument/website_provider_invalid",
      );
      // A subprocessor needs a processing location: clearing it is refused.
      expect(
        await outcome(
          set({ subprocessor: true, processingLocation: "", purpose: { en: "Sends email" } }),
        ),
      ).toBe("invalid_argument/website_provider_invalid");
      const r = await set({
        showOnSite: true,
        wording: { en: "Resend", ar: "ريسند" },
        subprocessor: true,
        processingLocation: "United States",
        purpose: { en: "Sends email" },
      });
      expect(r.processingLocation).toBe("United States");
      expect(r.productStatus).toBe("live"); // from the code (the test provider declares live), untouched
      expect(r.changedBy).toBe(W.a.userID);
      expect(
        await outcome(
          website.setWebsiteProvider(
            { idempotencyKey: idem(), key: "nope", reason: REASON },
            { authData: W.a },
          ),
        ),
      ).toBe(NOT_FOUND);
      const h = await website.websiteProviderHistory({ key: edited.key }, { authData: W.a });
      expect(h.changes[0]!.fields).toEqual(
        expect.arrayContaining(["wording", "processingLocation"]),
      );
    });

    it("a provider the code locks as a subprocessor keeps its flag: refused, and the row does not change", async () => {
      const set = (subprocessor: boolean) =>
        website.setWebsiteProvider(
          {
            idempotencyKey: idem(),
            key: locked.key,
            reason: REASON,
            subprocessor,
            processingLocation: "UAE",
            purpose: { en: "Support chat" },
          },
          { authData: W.a },
        );
      expect(await outcome(set(false))).toBe("invalid_argument/website_provider_invalid");
      const row = (await website.websiteProviders({ authData: W.reader })).providers.find(
        (p) => p.key === locked.key,
      )!;
      expect(row).toMatchObject({
        subprocessor: true,
        subprocessorLock: "from_code",
        processingLocation: null,
        changedBy: null,
      });
      expect(await outcome(set(true))).toBe("ok");
    });

    it("a locked subprocessor flag cannot be changed (Unifonic and Twilio are subprocessors), and there is no intercom provider", async () => {
      const set = (key: string, subprocessor: boolean) =>
        website.setWebsiteProvider(
          {
            idempotencyKey: idem(),
            key,
            reason: REASON,
            subprocessor,
            processingLocation: "UAE",
            purpose: { en: "Support chat" },
          },
          { authData: W.a },
        );
      expect(await outcome(set("intercom", true))).toBe(NOT_FOUND);
      expect(await outcome(set("unifonic", false))).toBe(
        "invalid_argument/website_provider_invalid",
      );
      expect(await outcome(set("twilio", false))).toBe("invalid_argument/website_provider_invalid");
      const pub = (await website.publicWebsiteProviders()).groups.flatMap((g) => g.providers);
      expect(pub.find((p) => p.key === "unifonic")!.subprocessor).toBe(true);
      expect(pub.some((p) => p.key === "intercom")).toBe(false);
    });

    it("the public list groups providers, hides what is not shown, and carries no operator id", async () => {
      const pub = await website.publicWebsiteProviders();
      const all = pub.groups.flatMap((g) => g.providers);
      expect(pub.groups.map((g) => g.group)).toEqual(
        expect.arrayContaining(["payments", "messaging", "ai"]),
      );
      for (const hidden of [
        "zoho",
        "snapchat",
        "buffer",
        "youtube",
        "chatwoot",
        "twenty",
        "glitchtip",
      ])
        expect(all.some((p) => p.key === hidden)).toBe(false);
      expect(all.find((p) => p.key === "stripe")!.status).toBe("live");
      expect(all.find((p) => p.key === "quickbooks")!.status).toBe("coming");
      // The wording edited above, on the test-only provider.
      const shown = all.find((p) => p.key === edited.key)!;
      expect(shown.wording.ar).toBe("ريسند");
      expect(shown.wording.ru).toBe("Resend");
      expect(all.some((p) => p.key === "intercom")).toBe(false);
      expect(JSON.stringify(pub)).not.toMatch(/changedBy|changedAt|reason/);
      expect(JSON.stringify(pub)).not.toContain(W.a.userID);
    });
  });

  describe("the operator trail", () => {
    it("every write is in it with ids, states and field names, never wording", async () => {
      const key = `t_${testSlug("tr")}`;
      const p = await website.createWebsitePromotion(
        {
          idempotencyKey: idem(),
          key,
          name: "Trail check",
          copy: copy("A very secret sentence for {plan}."),
        },
        { authData: W.a },
      );
      const { entries } = await support.operatorTrail({ limit: 100 }, { authData: W.roster });
      const mine = entries.filter(
        (e) => e.action === "website.promotion_created" && e.body.includes(key),
      );
      expect(mine).toHaveLength(1);
      expect(mine[0]!.body).toContain("-> draft");
      expect(mine[0]!.body).toContain("fields:");
      expect(JSON.stringify(entries)).not.toContain("A very secret sentence");
      expect(p.state).toBe("draft");
    });
  });
});
