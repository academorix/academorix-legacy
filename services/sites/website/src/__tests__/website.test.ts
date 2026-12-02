import {
  CODE_CATALOGUE_BOOK,
  offerPriceFor,
  quotableVersionAt,
  quotedMonthlyMinor,
} from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { support, tenancy, website } from "~encore/clients";

import { authAs, idem, testSlug } from "#lib/testing";
import { formatFixed } from "../modules/catalogue/functions/catalogue-wire.function";
import { PROMOTION_CURRENCIES } from "../modules/promotions/functions/placeholders.function";
import { LOCATION_FROM_SOURCE } from "../modules/providers/functions/provider-locations.function";
import {
  REASON,
  isoFromNow,
  keepChips,
  outcome,
  restoreResendProvider,
  websiteWorld,
  type WebsiteWorld,
} from "./test-world";

/*
 * Website control, Encore tests: the operator capability, the two-operator rule, step-up, the
 * promotions state machine, one live bar per page, placeholders on the public endpoint, status chips,
 * providers, public shapes (no operator ids) and the operator trail.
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
      // ACA-2135: the seed sells free months, never a founding price.
      expect(seed.copy.en!.text).toContain("{months} months free on {plan}");
      expect(seed.copy.en!.text).not.toContain("{price}");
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
      expect(p.text.includes(`${left} places left.`)).toBe(hasPlaces);
      expect(p.text.includes("places left")).toBe(hasPlaces);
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

    /** The plan's monthly list price in `currency` as a checkout quotes it today, written like the site. */
    const listIn = (currency: string): string => {
      const plan = CODE_CATALOGUE_BOOK.foundingOffers.founding_2026?.plan ?? "pro";
      const v = quotableVersionAt(new Date(), "high", currency);
      const minor = v
        ? quotedMonthlyMinor({ book: "high", version: v.version, currency }, plan)
        : null;
      expect(minor, `a ${currency} list price`).not.toBeNull();
      return formatFixed(minor ?? 0, currency, "en");
    };

    it("ACA-2488: writes {list} in QAR, KWD, BHD and OMR too, from the price books billing quotes", async () => {
      const pg = page();
      await live(pg, { copy: copy("{plan} free for {months} months, then {list} a month.") });
      // The dinars and the rial have three decimals; QAR is on the AED digits (D11).
      expect(listIn("KWD")).toMatch(/38\.000/);
      expect(listIn("BHD")).toMatch(/46\.000/);
      expect(listIn("OMR")).toMatch(/47\.000/);
      expect(listIn("QAR")).toMatch(/449\.00/);
      const aed = await website.publicWebsitePromotions({ path: pg });
      const [first] = aed.promotions;
      expect(first).toBeDefined();
      for (const currency of PROMOTION_CURRENCIES) {
        const r = await website.publicWebsitePromotions({ path: pg, currency });
        const [p] = r.promotions;
        expect(p?.text, currency).toContain(`then ${listIn(currency)} a month.`);
        expect(p?.text).not.toContain("{");
        // The asked currency's sentence is the one in the map, and the map is the same for every ask.
        expect(p?.textByCurrency[currency]).toBe(p?.text);
        expect(p?.textByCurrency).toEqual(first?.textByCurrency);
        // The same promotion and revision in every currency: one dismissal covers them all.
        expect(p?.dismissKey).toBe(first?.dismissKey);
      }
      // Any case is read; a currency the site does not price in answers in AED, never an error.
      const lower = await website.publicWebsitePromotions({ path: pg, currency: "kwd" });
      expect(lower.promotions[0]?.text).toContain(listIn("KWD"));
      const other = await website.publicWebsitePromotions({ path: pg, currency: "EUR" });
      expect(other.promotions[0]?.text).toBe(first?.text);
      expect(first?.text).toContain(listIn("AED"));
    });

    it("ACA-2488: a sentence with no value is dropped in every currency alike", async () => {
      const pg = page();
      // `{placesLeft}` has a value only while places are left: with none, the sentence cannot be
      // written in any currency and the promotion is not shown; with some, it is written in all seven.
      await live(pg, { copy: copy("Only {placesLeft} places left at {list} a month.") });
      const left = (await tenancy.foundingPlaces({ key: "founding_2026" })).left;
      const shown = left !== null && left > 0;
      const r = await website.publicWebsitePromotions({ path: pg, currency: "OMR" });
      expect(r.promotions).toHaveLength(shown ? 1 : 0);
      expect(r.promotions.every((p) => p.text.includes(listIn("OMR")))).toBe(true);
      expect(Object.keys(r.promotions[0]?.textByCurrency ?? {}).sort()).toEqual(
        shown ? [...PROMOTION_CURRENCIES].sort() : [],
      );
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
          "textByCurrency",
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
      // ACA-2135: the offer is free months; its price during the offer is 0.
      expect(r.values.price).toMatch(/(^|\D)0\.00$/);
      expect(r.values.months).toBe("12");
      const left = (await tenancy.foundingPlaces({ key: "founding_2026" })).left;
      const hasPlaces = Boolean(left && left > 0);
      expect(r.values.placesLeft).toBe(hasPlaces ? String(left) : undefined);
      expect("placesLeft" in r.values).toBe(hasPlaces);
      expect(
        await outcome(website.websitePlaceholders({ offerKey: "nope" }, { authData: W.reader })),
      ).toBe(INVALID);
    });

    it("ACA-2488: previews the Gulf currencies too, with their own decimals", async () => {
      const kwd = await website.websitePlaceholders({ currency: "KWD" }, { authData: W.reader });
      expect(kwd.currency).toBe("KWD");
      expect(kwd.values.price).toMatch(/(^|\D)0\.000$/);
      expect(kwd.values.list).toMatch(/38\.000/);
      const qar = await website.websitePlaceholders({ currency: "qar" }, { authData: W.reader });
      expect(qar.currency).toBe("QAR");
      expect(qar.values.list).toMatch(/449\.00/);
      // Not a site currency: the preview is in AED, as the public endpoint answers it.
      const eur = await website.websitePlaceholders({ currency: "EUR" }, { authData: W.reader });
      expect(eur.currency).toBe("AED");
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
      expect(statuses.find((s) => s.key === "/oversight")!.status).toBe("beta_invite");
      const pub = await website.publicWebsiteStatuses();
      expect(pub.cacheControl).toBe("public, max-age=60");
      expect(pub.statuses.find((s) => s.key === "/oversight")).toEqual({
        key: "/oversight",
        kind: "page",
        status: "beta_invite",
        note: {},
      });
      expect(pub.statuses).toHaveLength(statuses.length);
      expect(JSON.stringify(pub)).not.toMatch(/changedBy|reason/);
    });

    it("setting a chip needs `website`, a fresh factor and a reason; the history keeps who and why", async () => {
      const set = (a = W.a, over: Record<string, unknown> = {}) =>
        website.setWebsiteStatus(
          {
            idempotencyKey: idem(),
            key: "/oversight",
            status: "beta_invite",
            reason: REASON,
            ...over,
          },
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
        (await website.publicWebsiteStatuses()).statuses.find((s) => s.key === "/oversight")!.note
          .en,
      ).toBe("Open to every authority");
      const h = await website.websiteStatusHistory({ key: "/oversight" }, { authData: W.reader });
      expect(h.changes[0]).toMatchObject({
        action: "set",
        from: "beta_invite",
        to: "live",
        reason: "Oversight opened to all authorities",
        fields: ["status", "notes"],
      });
      expect(JSON.stringify(h)).not.toContain("Open to every authority");
      await set(W.a, { reason: "Back to beta by invitation as before", notes: {} });
    });

    // Intended behaviour (status-rule.ts): a chip whose add-on the code marks as not built can only be
    // Coming, and the endpoint answers failed_precondition/website_status_not_built. Owner decision
    // 2026-11-16 (migrations 5 and 7): every add-on chip is day one and the price book says `live` for
    // each add-on on sale (ACA-1542), so their chips have no ceiling. The Ads connector is off sale (CTO
    // 28 Nov): its two chips are capped at Coming (migration 13 brought the stored ones down). The rule
    // itself is proven on pure inputs in status-rule.test.ts. Here: an owner-override chip of an add-on
    // on sale accepts every status and is put back to the seeded Live at the end.
    it("an operator may set an owner-overridden add-on chip Live, because no ceiling applies to it", async () => {
      const key = "/white-label#white-label";
      const set = (status: "live" | "beta_invite" | "coming") =>
        outcome(
          website.setWebsiteStatus(
            { idempotencyKey: idem(), key, status, reason: REASON },
            { authData: W.a },
          ),
        );
      const { statuses } = await website.websiteStatuses({ authData: W.reader });
      expect(statuses.find((c) => c.key === key)?.codeCeiling).toBeNull();
      try {
        expect(await set("coming")).toBe("ok");
        expect(await set("beta_invite")).toBe("ok");
        expect(await set("live")).toBe("ok");
      } finally {
        await set("live");
      }
    });

    it("the Ads connector's chips say Coming and cannot be set higher while it is off sale (CTO 28 Nov)", async () => {
      const NOT_BUILT = "failed_precondition/website_status_not_built";
      const ADS_KEYS = ["/product/marketing#ads", "/pricing/add-ons/ads-connector"];
      const { statuses } = await website.websiteStatuses({ authData: W.reader });
      // Setting Coming writes this file's reason on the chips: put migration 13's rows back for migrations.test.ts.
      const putBack = await keepChips(ADS_KEYS);
      try {
        for (const key of ADS_KEYS) {
          expect(
            statuses.find((c) => c.key === key),
            key,
          ).toMatchObject({
            status: "coming",
            codeCeiling: "coming",
          });
          const set = (status: "live" | "beta_invite" | "coming") =>
            outcome(
              website.setWebsiteStatus(
                { idempotencyKey: idem(), key, status, reason: REASON },
                { authData: W.a },
              ),
            );
          expect(await set("live"), key).toBe(NOT_BUILT);
          expect(await set("beta_invite"), key).toBe(NOT_BUILT);
          expect(await set("coming"), key).toBe("ok");
        }
      } finally {
        await putBack();
      }
    });
  });

  describe("providers", () => {
    // The editing test sets Resend's location and wording; put the seeded row back for other files.
    afterAll(restoreResendProvider);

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
      // The retired self-hosted chat is no provider at all (ACA-2838, migration 11).
      expect(by.chatwoot).toBeUndefined();
      for (const k of ["twenty", "glitchtip"])
        expect(by[k], k).toMatchObject({ subprocessor: false, subprocessorLock: "never" });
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
        expect(by[k]!, k).toMatchObject({
          subprocessor: true,
          processingLocation: null,
          locationSource: null,
        });
      // ACA-1088: Resend, WhatsApp and Google Calendar carry the location read from the provider's own
      // page, with the page and the day it was read.
      for (const k of ["resend", "whatsapp", "google_calendar"]) {
        expect(by[k]!.processingLocation, k).toBe(LOCATION_FROM_SOURCE[k]!.location);
        expect(by[k]!.locationSource, k).toMatchObject({
          sources: [...LOCATION_FROM_SOURCE[k]!.sources],
          readOn: LOCATION_FROM_SOURCE[k]!.readOn,
        });
      }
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
          { idempotencyKey: idem(), key: "resend", reason: REASON, ...over },
          { authData: a },
        );
      expect(await outcome(set({ showOnSite: true }, W.stale))).toBe(STEP_UP);
      expect(await outcome(set({ showOnSite: true }, W.reader))).toBe(NOT_FOUND);
      expect(await outcome(set({ wording: { en: "x".repeat(81) } }))).toBe(
        "invalid_argument/website_provider_invalid",
      );
      // Resend is a subprocessor: clearing its location is refused.
      expect(await outcome(set({ processingLocation: "" }))).toBe(
        "invalid_argument/website_provider_invalid",
      );
      const r = await set({
        wording: { en: "Resend", ar: "ريسند" },
        processingLocation: "United States",
      });
      expect(r.processingLocation).toBe("United States");
      // An operator's own location claims no source.
      expect(r.locationSource).toBeNull();
      expect(r.productStatus).toBe("live"); // from the code (Resend is our own provider), untouched
      expect(r.changedBy).toBe(W.a.userID);
      expect(
        await outcome(
          website.setWebsiteProvider(
            { idempotencyKey: idem(), key: "nope", reason: REASON },
            { authData: W.a },
          ),
        ),
      ).toBe(NOT_FOUND);
      const h = await website.websiteProviderHistory({ key: "resend" }, { authData: W.a });
      expect(h.changes[0]!.fields).toEqual(
        expect.arrayContaining(["wording", "processingLocation"]),
      );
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
      for (const hidden of ["zoho", "snapchat", "buffer", "youtube", "twenty", "glitchtip"])
        expect(all.some((p) => p.key === hidden)).toBe(false);
      expect(all.find((p) => p.key === "stripe")!.status).toBe("live");
      expect(all.find((p) => p.key === "quickbooks")!.status).toBe("coming");
      const resend = all.find((p) => p.key === "resend")!;
      expect(resend.wording.ar).toBe("ريسند");
      expect(resend.wording.ru).toBe("Resend");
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
