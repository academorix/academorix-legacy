import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  SITE_FORM_DEFAULTS,
  resolveWordsFor,
  type SiteDocumentV2,
  type SiteFormStepResult,
} from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { forms, marketing, notifications, people, scheduling, tenancy } from "~encore/clients";

import { hit } from "#lib/rate-limit";
import { idem } from "#lib/testing";
import { sendLimits } from "../../../infra/cache";
import {
  dayFromNow,
  opsWorld,
  weekdayOf,
  type OpsWorld,
} from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { fakeChallenge } from "../functions/challenge-provider.function";
import { getOrm } from "../../../database/orm";
import {
  checkStamp,
  familyCopy,
  familyWords,
  handleFor,
  makeStamp,
  noticeLists,
  requiredConsents,
  setSiteFormCodeForTests,
  smsCodeText,
  resendChannel,
  smsRuleFor,
  START_CONTACT,
  START_SMS_TENANT,
  START_TENANT,
  viewOf,
} from "../actions/site-forms.action";
import {
  bodyBytes,
  requireBodyWithin,
  setSitesWorkerTokenForTests,
  SITE_START_BODY_LIMIT,
  SITE_STEP_BODY_LIMIT,
  workerAuthorised,
} from "../services/site-worker-auth.service";
import { publicKey } from "../actions/site-v2.action";
import { catalogueSeed } from "../services/site-words-store.service";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * Website forms (plan sites-builder Stage 4 §9): the Worker-only bearer, the signed stamp, the
 * challenge, the code (wrong, paused, expired), idempotency, the hand-off to people as a website
 * lead that takes no place, the console settings, and tenant isolation of both new tables.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

interface World extends OpsWorld {
  host: string;
  trial: string;
  salt: string;
}

async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  const trial = (
    await scheduling.createSessions(
      {
        idempotencyKey: idem(),
        teamId: w.u10.id,
        kind: "trial",
        title: "Trial",
        notes: "",
        startLocal: `${dayFromNow(6)}T17:00`,
        durationMinutes: 60,
        resourceIds: [w.resources.pitch1],
        coachStaffIds: [w.staff.head],
        recurrence: null,
        skipBreaks: false,
        rsvp: {
          required: false,
          opensDaysBefore: 7,
          closesHoursBefore: 2,
          reminderHoursBefore: 24,
        },
        acknowledgeWarnings: true,
      },
      { authData: w.owner },
    )
  ).eventIds[0]!;
  void weekdayOf;
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id: trial, bookable: true, capacity: 10 },
    { authData: w.owner },
  );
  const doc: SiteDocumentV2 = {
    schema: 2,
    defaultLocale: "en",
    locales: ["en", "ar"],
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [
      {
        id: "home",
        path: "/",
        title: { en: "Home" },
        sections: [
          { id: "hero", kind: "hero", title: { en: "Hello" }, background: "pattern" },
          {
            id: "trials",
            kind: "trials",
            items: [{ ref: trial, label: { en: "Free trial" }, place: { en: "Pitch" } }],
          } as never,
          {
            id: "progs",
            kind: "programmes",
            items: [{ ref: w.u10.id, label: { en: "Boys football, U10" } }],
          } as never,
        ],
      },
    ],
    seo: {},
  };
  const v = await marketing.siteEditorV2({ authData: w.owner });
  await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: doc },
    { authData: w.owner },
  );
  const v2 = await marketing.siteEditorV2({ authData: w.owner });
  await publishSiteV2({ idempotencyKey: idem(), version: v2.version }, { authData: w.owner });
  // people learns the academy's root from a member's request (the lead lands there).
  await people.leadBoard({}, { authData: w.owner }).catch(() => undefined);
  const salt = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    const [r] = await em.execute<{ data_salt: string }[]>(
      `SELECT data_salt FROM site_documents WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", w.tenantId)],
    );
    return r!.data_salt;
  });
  return { ...w, host: `${academy!.slug}.sites.academorix.test`, trial, salt };
}

const details = {
  name: "Fatima Al Zaabi",
  email: "fatima.alzaabi@family.example",
  phone: "+971 50 000 0048",
  childFirstName: null,
  ageBand: "8-11",
  message: "Best after 16:00",
};

async function start(w: World, over: Partial<Parameters<typeof marketing.startSiteForm>[0]> = {}) {
  const cfg = await marketing.siteFormsConfig({ host: w.host, kind: "trial" });
  return marketing.startSiteForm({
    host: w.host,
    kind: "trial",
    locale: "en",
    stamp: cfg.stamp,
    challenge: "token",
    idempotencyKey: `k${idem().replace(/[^A-Za-z0-9]/g, "")}`.slice(0, 40),
    channel: "email",
    choice: { trial: publicKey(w.salt, w.trial), programme: null, branch: null, sport: "football" },
    details,
    ...over,
  });
}

let A: World;
let B: World;
let challenge: ReturnType<typeof fakeChallenge>;

beforeAll(async () => {
  setSiteFormCodeForTests(() => "481973");
  challenge = fakeChallenge((t) => t === "token");
  A = await world("sfa");
  B = await world("sfb");
});

afterAll(() => {
  setSiteFormCodeForTests(null);
  challenge.restore();
});

/** The platform's email words per language, the way an academy is served them (no overrides). */
const wordsOf = (trialFree: boolean) => {
  const catalogue = Object.fromEntries(catalogueSeed().map((e) => [e.key, e.text]));
  return resolveWordsFor(catalogue, {}, trialFree);
};

describe("site forms: pure rules", () => {
  it("the Worker's bearer: required once the token is set, constant-time", () => {
    expect(workerAuthorised(undefined, undefined, true)).toBe(true);
    expect(workerAuthorised(undefined, undefined, false)).toBe(false);
    expect(workerAuthorised("x", "y", false)).toBe(false);
    expect(workerAuthorised("abc", "abc", false)).toBe(true);
  });

  it("the done page lists only the copy that was sent: the proved contact, never the other one (SI20 b)", () => {
    const row = (over: Record<string, unknown>) =>
      ({
        kind: "register",
        status: "sent",
        channel: "email",
        contact_masks: { email: "f•••@family.example", sms: "+971 ••• ••12" },
        choice: { trial: null, programme: null, branch: null, sport: null },
        details: null,
        tries: 0,
        outcome: "request",
        seq: 7,
        expires_at: new Date(Date.now() + 60_000),
        resend_at: null,
        paused_until: null,
        code_expires_at: null,
        sent_at: new Date(),
        ...over,
      }) as never;
    const both = ["sms", "email"] as const;
    // Both contacts typed, proved by email: the text number received nothing.
    expect(viewOf(row({}), both).copies).toEqual([{ channel: "email", to: "f•••@family.example" }]);
    // Proved by text: the email received nothing.
    expect(viewOf(row({ channel: "sms" }), both).copies).toEqual([
      { channel: "sms", to: "+971 ••• ••12" },
    ]);
    // Not sent yet: no copy to name, even with both contacts typed.
    expect(viewOf(row({ status: "pending" }), both).copies).toEqual([]);
  });

  it("text messages have their own lower per-academy cap; email and in-app keep the shared one", () => {
    expect(START_SMS_TENANT.max).toBe(60);
    expect(START_SMS_TENANT.max).toBeLessThan(START_TENANT.max);
    expect(START_SMS_TENANT.bucket).not.toBe(START_TENANT.bucket);
    expect(START_SMS_TENANT.windowMs).toBe(3_600_000);
    expect(START_TENANT.max).toBe(300);
    expect(smsRuleFor("sms")).toBe(START_SMS_TENANT);
    expect(smsRuleFor("email")).toBeNull();
    expect(smsRuleFor(undefined)).toBeNull();
  });

  it("a resend reads the text cap for the channel the new code goes on, before the code rotates", () => {
    // Switching email -> text is a text send; staying on text is one; email stays under the shared cap.
    expect(smsRuleFor(resendChannel("email", "sms"))).toBe(START_SMS_TENANT);
    expect(smsRuleFor(resendChannel("sms", undefined))).toBe(START_SMS_TENANT);
    expect(smsRuleFor(resendChannel("sms", "sms"))).toBe(START_SMS_TENANT);
    expect(smsRuleFor(resendChannel("sms", "email"))).toBeNull();
    expect(smsRuleFor(resendChannel("email", undefined))).toBeNull();
    expect(smsRuleFor(resendChannel(null, null))).toBeNull();
  });

  it("the stamp: signed per host, too fast or too old or forged is stale", () => {
    const now = Date.now();
    const s = makeStamp("k", "h", now - 10_000);
    expect(checkStamp("k", "h", s, now)).toBe("ok");
    expect(checkStamp("k", "other", s, now)).toBe("stale");
    expect(checkStamp("j", "h", s, now)).toBe("stale");
    expect(checkStamp("k", "h", makeStamp("k", "h", now - 1_000), now)).toBe("stale");
    expect(checkStamp("k", "h", makeStamp("k", "h", now - 3 * 3_600_000), now)).toBe("stale");
    expect(checkStamp("k", "h", "garbage", now)).toBe("stale");
  });

  it("the notice lists: the team from leads holders, everyone named and sorted, unknown left out", () => {
    const l = noticeLists(
      ["usr_a", "usr_gone"],
      [
        { userId: "usr_b", name: "Mariam Saleh" },
        { userId: "usr_a", name: "Dalia Haddad" },
      ],
    );
    expect(l.team).toEqual([{ userId: "usr_a", name: "Dalia Haddad" }]);
    expect(l.people.map((p) => p.name)).toEqual(["Dalia Haddad", "Mariam Saleh"]);
  });

  it("the text message of a code is the catalogue's, in the form's language, English where it has none", () => {
    const phrase = catalogueSeed().find((e) => e.key === "email.smsCode")!.text;
    const vars = { code: "481973", academy: "Elite", minutes: 10 };
    expect(smsCodeText(phrase, "en", vars)).toBe(
      "481973 is your code for Elite. It works for 10 minutes. Never share it.",
    );
    expect(smsCodeText(phrase, "ar", vars)).toContain("481973");
    expect(smsCodeText(phrase, "ru", vars)).toContain("Elite");
    // Hindi has no text yet: English, so a family always gets a code.
    expect(smsCodeText({ ...phrase, hi: undefined }, "hi", vars)).toBe(
      smsCodeText(phrase, "en", vars),
    );
    expect(
      smsCodeText({ ...phrase, hi: "आपका कोड {code} है, {academy}। {minutes} मिनट।" }, "hi", vars),
    ).toBe("आपका कोड 481973 है, Elite। 10 मिनट।");
    // A text without the code would send nothing useful: refused, the service writes its own.
    expect(smsCodeText({ en: "Your code is ready for {academy}" }, "en", vars)).toBeNull();
    expect(smsCodeText(undefined, "en", vars)).toBeNull();
  });

  it("the family's words are the language's over English's, so a mail is never empty", () => {
    const w = familyWords(
      { en: { "email.booked": "Booked", "email.trial": "Trial" }, hi: { "email.booked": "बुक" } },
      "hi",
    );
    expect(w).toEqual({ "email.booked": "बुक", "email.trial": "Trial" });
    expect(familyWords(undefined, "fr")).toEqual({});
  });

  it("the family's copy in the new languages: Latin digits, the Gregorian calendar, English under what is not translated", () => {
    const base = {
      kind: "trial" as const,
      outcome: "booked" as const,
      academy: "Elite Sports Academy",
      group: "U10",
      place: "Downtown Sports Park",
      startsAt: "2026-11-23T16:30",
      reference: "TR-4822",
    };
    const words = wordsOf(false);
    for (const l of ["hi", "ur", "bn", "ml", "fa", "zh-Hans", "de"] as const) {
      const c = familyCopy(l, familyWords(words, l), base);
      expect(c.title, l).toBeTruthy();
      expect(c.lines[0], l).not.toMatch(/[٠-٩۰-۹০-৯०-९൦-൯]/);
      expect(c.lines[0], l).toMatch(/16:30|١٦|4:30/);
    }
    // Persian would otherwise print the solar year.
    expect(familyCopy("fa", familyWords(words, "fa"), base).lines[0]).not.toMatch(/1405/);
  });

  it("the family's copy: in their language, session words and the reference, never a name", () => {
    const base = {
      kind: "trial" as const,
      outcome: "booked" as const,
      academy: "Elite Sports Academy",
      group: "Boys football, U10",
      place: "Downtown Sports Park",
      startsAt: "2026-11-23T16:30",
      reference: "TR-4822",
    };
    const neutral = wordsOf(false);
    const booked = familyCopy("en", neutral.en, base);
    // No claim without the academy's own setting: the neutral title, no price row.
    expect(booked.title).toBe("Your trial is booked");
    expect(booked.lines[0]).toContain("Boys football, U10");
    expect(booked.lines[0]).toContain("Monday");
    expect(booked.lines[1]).toBe("Reference TR-4822");
    expect(booked.lines).toHaveLength(3);
    // The academy says the trial is free: the free form of the title and a "free" price row.
    const free = familyCopy("en", wordsOf(true).en, { ...base, trial: { kind: "free" } });
    expect(free.title).toBe("Your free trial is booked");
    expect(free.lines).toContain("Price: free");
    // The academy's price is its own record, written with the currency code in every language.
    const priced = familyCopy("ru", neutral.ru, {
      ...base,
      trial: { kind: "priced", priceMinor: 5000, currency: "AED" },
    });
    expect(priced.lines.some((l) => /AED\s50\.00/.test(l))).toBe(true);
    const ar = familyCopy("ar", neutral.ar, {
      kind: "trial",
      outcome: "requested",
      academy: "مدرسة الكثبان للسباحة",
      group: null,
      place: null,
      startsAt: null,
      reference: "TR-0001",
    });
    expect(ar.title).toBe("وصلنا طلب الحصة التجريبية");
    expect(ar.lines[0]).toContain("مدرسة الكثبان للسباحة");
    expect(ar.lines).toHaveLength(3);
    expect(
      familyCopy("ru", neutral.ru, {
        ...base,
        kind: "enquiry",
        outcome: "requested",
        academy: "A",
        group: null,
        place: null,
        startsAt: null,
        reference: "EQ-0001",
      }).title,
    ).toBe("Мы получили ваш вопрос");
    // An academy's own words (applied before this) are used as given; a phrase the catalogue lacks
    // leaves its line out instead of breaking the email.
    const own = familyCopy(
      "en",
      { ...neutral.en, "email.closing": "" },
      { ...base, outcome: "requested" },
    );
    expect(own.lines).toHaveLength(2);
  });

  it("the handle is derived per academy and key, 32 url-safe characters", () => {
    const h = handleFor("k", "ten_a", "key1");
    expect(h).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(handleFor("k", "ten_b", "key1")).not.toBe(h);
  });
});

describe("site forms: the trial flow", () => {
  it("config: on, email only without a text provider, a stamp", async () => {
    const cfg = await marketing.siteFormsConfig({ host: A.host, kind: "trial" });
    expect(cfg.on).toBe(true);
    expect(cfg.channels).toEqual(["email"]);
    expect(cfg.stamp).toMatch(/^\d+\./);
    expect(
      (await marketing.siteFormsConfig({ host: "nobody.sites.academorix.test", kind: "trial" })).on,
    ).toBe(false);
    // No enquiry form without a contact section.
    expect((await marketing.siteFormsConfig({ host: A.host, kind: "enquiry" })).on).toBe(false);
  });

  it("refuses a forged stamp, a failed challenge and bad details (no echo)", async () => {
    expect((await start(A, { stamp: "1.2.3" })).error).toBe("stale");
    expect((await start(A, { challenge: "nope" })).error).toBe("challenge_failed");
    // The check went through the provider port (ADR 0017): the fake recorded the visitor.
    challenge.assertChecked({ token: "nope" });
    const bad = await start(A, { details: { ...details, email: "fatima@family", phone: null } });
    expect(bad.error).toBe("invalid");
    expect(bad.fields.map((f) => f.code)).toContain("email_invalid");
    expect(JSON.stringify(bad)).not.toContain("fatima");
    // A code by text needs SMS to be ready.
    expect((await start(A, { channel: "sms" })).error).toBe("invalid");
  });

  it("wrong codes count down, then pause; the right code sends a request that takes no place", async () => {
    const s = await start(A);
    expect(s.ok).toBe(true);
    expect(s.view?.to).toBe("fa•••@family.example");
    expect(s.view?.status).toBe("pending");
    const h = s.handle!;
    const wrong = await marketing.confirmSiteForm({ host: A.host, handle: h, code: "000000" });
    expect(wrong.error).toBe("code_wrong");
    expect(wrong.view?.triesLeft).toBe(2);
    // Too soon for a new code.
    expect((await marketing.resendSiteForm({ host: A.host, handle: h })).error).toBe("resend_wait");
    await marketing.confirmSiteForm({ host: A.host, handle: h, code: "000001" });
    const paused = await marketing.confirmSiteForm({ host: A.host, handle: h, code: "000002" });
    expect(paused.error).toBe("paused");
    expect(
      (await marketing.confirmSiteForm({ host: A.host, handle: h, code: "481973" })).error,
    ).toBe("paused");

    const ok = await start(A);
    const done = await marketing.confirmSiteForm({
      host: A.host,
      handle: ok.handle!,
      code: "481973",
    });
    expect(done.ok).toBe(true);
    expect(done.view?.status).toBe("sent");
    expect(done.view?.outcome).toBe("requested");
    expect(done.view?.reference).toMatch(/^TR-\d{4}$/);
    // Confirming again: the same request, not a second one.
    const again = await marketing.confirmSiteForm({
      host: A.host,
      handle: ok.handle!,
      code: "481973",
    });
    expect(again.view?.duplicate).toBe(true);
    // The details are gone from marketing once handed over.
    const left = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ details: unknown }[]>(
        `SELECT details FROM site_form_requests WHERE tenant_id = ?::uuid AND status = 'sent'`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    expect(left.every((r) => r.details === null)).toBe(true);
  });

  it("a form in a widget frame counts started and sent for its key and site", async () => {
    const k = await marketing.createWidgetKey(
      { idempotencyKey: idem(), name: "Main website", kind: "live", sites: ["www.elite.example"] },
      { authData: A.owner },
    );
    const embed = { key: k.key, parent: "https://www.elite.example" };
    // Its own visitor address and family, so the other tests' rate limits stay untouched.
    const own = {
      forwardedFor: "198.51.100.23",
      details: { ...details, email: "widget.family@family.example" },
    };
    const s = await start(A, { ...own, embed });
    expect(s.ok).toBe(true);
    const done = await marketing.confirmSiteForm({
      forwardedFor: own.forwardedFor,
      host: A.host,
      handle: s.handle!,
      code: "481973",
      embed,
    });
    expect(done.ok).toBe(true);
    // A junk key or origin is dropped without changing the family's answer.
    const junk = await start(A, {
      forwardedFor: "198.51.100.24",
      details: { ...details, email: "widget.other@family.example" },
      embed: { key: "pk_live_nope", parent: "javascript:x" },
    });
    expect(junk.ok).toBe(true);
    const counts = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ event: string; n: number; origin: string; listed: boolean }[]>(
        `SELECT event, n, origin, listed FROM site_widget_counts
          WHERE tenant_id = ?::uuid AND key_id = ? AND widget = 'trial' ORDER BY event`,
        [fromPublicId("tenant", A.tenantId), k.id],
      ),
    );
    expect(counts).toEqual([
      { event: "sent", n: 1, origin: "https://www.elite.example", listed: true },
      { event: "started", n: 1, origin: "https://www.elite.example", listed: true },
    ]);
  });

  it("a double submit of the same form is one request", async () => {
    const cfg = await marketing.siteFormsConfig({ host: A.host, kind: "trial" });
    const key = `dbl${Date.now()}`;
    const one = await start(A, { idempotencyKey: key, stamp: cfg.stamp });
    const two = await start(A, { idempotencyKey: key, stamp: cfg.stamp });
    expect(two.handle).toBe(one.handle);
  });

  it("an unknown trial key is a session that started meanwhile", async () => {
    const r: SiteFormStepResult = await start(A, {
      choice: { trial: "zzzzzzzzzzzz", programme: null, branch: null, sport: null },
    });
    expect(r.error).toBe("session_started");
  });

  it("a form starts in a language of the fifteen and keeps it for the family's mail; an unknown one is English", async () => {
    // Each start has its own visitor address and family, so the other tests' rate limits stay untouched.
    const stored: string[] = [];
    for (const [i, locale] of ["zh-Hans", "xx"].entries()) {
      const cfg = await marketing.siteFormsConfig({ host: A.host, kind: "trial" });
      const r: SiteFormStepResult = await start(A, {
        locale,
        stamp: cfg.stamp,
        forwardedFor: `198.51.100.${40 + i}`,
        details: { ...details, email: `lang.family${i}@family.example` },
      });
      expect(r.error ?? null, locale).toBeNull();
      const [row] = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute<{ locale: string }[]>(
          `SELECT locale FROM site_form_requests WHERE tenant_id = ?::uuid ORDER BY created_at DESC LIMIT 1`,
          [fromPublicId("tenant", A.tenantId)],
        ),
      );
      stored.push(row!.locale);
    }
    expect(stored).toEqual(["zh-Hans", "en"]);
  });
});

describe("site forms: the lead's round SI20, SI30, SI32", () => {
  const register = async (
    w: World,
    over: Partial<Parameters<typeof marketing.startSiteForm>[0]> = {},
  ) => {
    const cfg = await marketing.siteFormsConfig({ host: w.host, kind: "register" });
    return marketing.startSiteForm({
      host: w.host,
      kind: "register",
      locale: "en",
      stamp: cfg.stamp,
      challenge: "token",
      idempotencyKey: `k${idem().replace(/[^A-Za-z0-9]/g, "")}`.slice(0, 40),
      channel: "email",
      choice: {
        trial: null,
        programme: publicKey(w.salt, w.u10.id),
        branch: null,
        sport: "football",
      },
      details: { ...own(), childFirstName: "Zayd", ageBand: null, birthYear: year - 10 } as never,
      forWhom: "child",
      ...ip(),
      ...over,
    });
  };
  const year = new Date().getUTCFullYear();
  /** A fresh visitor address per call, so the per-address limit of ten starts an hour never decides these. */
  let nth = 0;
  const ip = () => ({ forwardedFor: `203.0.113.${(nth += 1)}` });
  /** Contacts of their own too: five requests an hour per address or number is a limit of its own. */
  const own = () => ({
    ...details,
    email: `family${(nth += 1)}.${idem().replace(/\W/g, "").slice(0, 8)}@family.example`,
    phone: `+97150${String(1_000_000 + (nth += 1)).slice(1)}`,
  });

  it("which consent boxes a registration needs is the server's rule (pure)", () => {
    const doc = (paths: string[], hidden = false) => ({
      pages: paths.map((path) => ({ path, hidden })),
    });
    expect(requiredConsents(doc(["/"]), "child")).toEqual(["guardian"]);
    expect(requiredConsents(doc(["/"]), "self")).toEqual([]);
    expect(requiredConsents(doc(["/", "/terms"]), "child")).toEqual(["guardian", "terms"]);
    expect(requiredConsents(doc(["/", "/refunds"]), "self")).toEqual(["terms"]);
    expect(requiredConsents(doc(["/terms"], true), "self")).toEqual([]);
  });

  it("consent is decided from the ticked ids: a count, a yes or nothing ticked records no consent (SI32)", async () => {
    const none = await register(A);
    expect(none.error).toBe("invalid");
    expect(none.fields.map((f) => f.code)).toContain("consent_missing");
    // The old shape (a yes the browser posts) is no consent.
    const old = await register(A, { consent: true, ticks: 0 } as never);
    expect(old.fields.map((f) => f.code)).toContain("consent_missing");
    expect((await register(A, { ticked: ["terms"] })).fields.map((f) => f.code)).toContain(
      "consent_missing",
    );
    const ok = await register(A, { ticked: ["guardian"] });
    expect(ok.ok).toBe(true);
  });

  it("'for myself' and a child's birth year are checked on the server (SI20 c)", async () => {
    const codes = async (o: Parameters<typeof register>[1]) =>
      (await register(A, o)).fields.map((f) => f.code);
    // A child registering as themselves: not an adult.
    expect(await codes({ forWhom: "self", ticked: [] })).toContain("birth_year_invalid");
    // For themself with no birth year at all.
    expect(
      await codes({
        forWhom: "self",
        ticked: [],
        details: { ...own(), birthYear: null } as never,
      }),
    ).toContain("birth_year_invalid");
    // An adult's birth year for a child.
    expect(
      await codes({
        ticked: ["guardian"],
        details: { ...own(), childFirstName: "Zayd", birthYear: 1985 } as never,
      }),
    ).toContain("birth_year_invalid");
    // An adult for themself: fine, no guardian tick needed.
    const adult = await register(A, {
      forWhom: "self",
      ticked: [],
      details: { ...own(), childFirstName: null, birthYear: 1990 } as never,
    });
    expect(adult.ok).toBe(true);
  });

  it("the 60 second wait holds when the code is sent to the other contact (SI20 a)", async () => {
    vi.spyOn(notifications, "siteFormSmsReady").mockResolvedValue({
      ready: true,
      provider: "test",
    } as never);
    try {
      const s = await start(B, { ...ip(), details: own() });
      expect(s.ok).toBe(true);
      const switched = await marketing.resendSiteForm({
        host: B.host,
        handle: s.handle!,
        channel: "sms",
      });
      expect(switched.error).toBe("resend_wait");
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("the text-message cap really stops the 61st send of an hour, and the shared cap does not (SI30)", async () => {
    const tenant = `ten_captest_${idem().replace(/\W/g, "").slice(0, 10)}`;
    for (let i = 0; i < START_SMS_TENANT.max; i++) await hit(sendLimits, START_SMS_TENANT, tenant);
    await expect(hit(sendLimits, START_SMS_TENANT, tenant)).rejects.toBeTruthy();
    // The same academy's email and in-app requests are counted in their own bucket.
    await expect(hit(sendLimits, START_TENANT, tenant)).resolves.toBeUndefined();
    // And one contact's own limit stops the sixth request to the same number or address.
    const contact = `contact_${tenant}`;
    for (let i = 0; i < START_CONTACT.max; i++) await hit(sendLimits, START_CONTACT, contact);
    await expect(hit(sendLimits, START_CONTACT, contact)).rejects.toBeTruthy();
  });

  it("two confirms at the same moment hand over one request (SI20 d)", async () => {
    const real = people.createWebsiteLead.bind(people);
    const spy = vi.spyOn(people, "createWebsiteLead").mockImplementation(async (req) => {
      await new Promise((r) => setTimeout(r, 50));
      return real(req);
    });
    try {
      const s = await start(A, { ...ip(), details: own() });
      const both = await Promise.all([
        marketing.confirmSiteForm({ host: A.host, handle: s.handle!, code: "481973" }),
        marketing.confirmSiteForm({ host: A.host, handle: s.handle!, code: "481973" }),
      ]);
      expect(both.every((r) => r.ok)).toBe(true);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(both.filter((r) => r.view?.duplicate).length).toBeLessThanOrEqual(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("the family's copy goes only to the contact that was proved, and the lead says the other was not (SI20 b)", async () => {
    vi.spyOn(notifications, "siteFormSmsReady").mockResolvedValue({
      ready: true,
      provider: "test",
    } as never);
    const copy = vi.spyOn(notifications, "siteFormCopy");
    const lead = vi.spyOn(people, "createWebsiteLead");
    try {
      const s = await start(A, {
        channel: "sms",
        details: { ...details, email: "other@family.example" },
      });
      expect(s.ok).toBe(true);
      const done = await marketing.confirmSiteForm({
        host: A.host,
        handle: s.handle!,
        code: "481973",
      });
      expect(done.ok).toBe(true);
      const sent = copy.mock.calls.at(-1)![0];
      expect(sent.email).toBeNull();
      expect(sent.phone).toBeTruthy();
      expect(lead.mock.calls.at(-1)![0]).toMatchObject({ unverified: ["email"] });
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("site forms: settings and isolation", () => {
  it("defaults, a save, and academy B never sees academy A's settings", async () => {
    const d = await marketing.siteFormSettings({ authData: A.owner });
    expect(d.settings).toEqual(SITE_FORM_DEFAULTS);
    expect(d.programmes.map((p) => p.ref)).toContain(A.u10.id);
    expect(d.smsReady).toBe(false);
    expect(d.smsProvider).toBeNull();
    expect(Array.isArray(d.team) && Array.isArray(d.people)).toBe(true);
    const saved = await marketing.saveSiteFormSettings(
      { settings: { ...d.settings, trialMode: "auto", keptPlaces: 2, confirmBy: "email" } },
      { authData: A.owner },
    );
    expect(saved.settings.trialMode).toBe("auto");
    expect((await marketing.siteFormSettings({ authData: B.owner })).settings).toEqual(
      SITE_FORM_DEFAULTS,
    );
    expect(await code(marketing.siteFormSettings({ authData: A.coach }))).toBe("permission_denied");
  });

  it("says whether the registration form is on, so a Register form section can tell", async () => {
    const spy = vi.spyOn(forms, "formForTarget");
    spy.mockResolvedValueOnce({ form: null } as never);
    expect((await marketing.siteFormSettings({ authData: A.owner })).registerReady).toBe(false);
    spy.mockResolvedValueOnce({ form: { key: "reg", version: 1, fields: [] } } as never);
    expect((await marketing.siteFormSettings({ authData: A.owner })).registerReady).toBe(true);
    // On any doubt (the forms service failing) it is off, never an error.
    spy.mockRejectedValueOnce(new Error("down"));
    expect((await marketing.siteFormSettings({ authData: A.owner })).registerReady).toBe(false);
    spy.mockRestore();
  });

  it("academy B's host cannot open academy A's request; RLS is fail-closed", async () => {
    const s = await start(A);
    const other = await marketing.confirmSiteForm({
      host: B.host,
      handle: s.handle!,
      code: "481973",
    });
    expect(other.error).toBe("expired");
    expect((await marketing.viewSiteForm({ host: B.host, handle: s.handle! })).error).toBe(
      "expired",
    );
    const orm = await getOrm();
    for (const table of ["site_form_requests", "site_form_settings"]) {
      const rows = await withGlobal(orm, (em) =>
        em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`),
      );
      expect(rows[0]!.n, table).toBe(0);
    }
    const inB = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM site_form_requests WHERE tenant_id = ?::uuid`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    expect(inB[0]!.n).toBe(0);
  });
});

describe("site forms: the Worker's bearer and the body cap on every public write (ACA-2451)", () => {
  const TOKEN = "fake-sites-worker-token-for-the-test";
  const requestsOfA = async () =>
    withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const [r] = await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM site_form_requests WHERE tenant_id = ?::uuid`,
        [fromPublicId("tenant", A.tenantId)],
      );
      if (!r) throw new Error("the count query returned no row");
      return r.n;
    });
  const handle = "a".repeat(32);

  it("the cap is the JSON size of the request (pure)", () => {
    expect(bodyBytes({ a: "é" })).toBe(10);
    expect(() => requireBodyWithin({ a: "x".repeat(10) }, 100)).not.toThrow();
    expect(() => requireBodyWithin({ a: "x".repeat(200) }, 100)).toThrow();
    expect(SITE_STEP_BODY_LIMIT).toBeLessThan(SITE_START_BODY_LIMIT);
    // The endpoints' Encore `bodyLimit` options are twice these numbers, written as literals.
    expect([SITE_START_BODY_LIMIT, SITE_STEP_BODY_LIMIT]).toEqual([65536, 4096]);
  });

  it("with the token set, a start, confirm, resend or view without the bearer is not_found", async () => {
    const before = await requestsOfA();
    setSitesWorkerTokenForTests(TOKEN);
    try {
      expect(await code(start(A, { workerToken: undefined }))).toBe("not_found");
      expect(await code(start(A, { workerToken: "not-the-token" }))).toBe("not_found");
      for (const step of [
        marketing.confirmSiteForm({ host: A.host, handle, code: "481973" }),
        marketing.resendSiteForm({ host: A.host, handle }),
        marketing.viewSiteForm({ host: A.host, handle }),
        marketing.confirmSiteForm({ host: A.host, handle, code: "481973", workerToken: "nope" }),
      ])
        expect(await code(step)).toBe("not_found");
      // With the bearer, the step is read (an unknown handle is simply expired).
      const seen = await marketing.viewSiteForm({ host: A.host, handle, workerToken: TOKEN });
      expect(seen.error).toBe("expired");
    } finally {
      setSitesWorkerTokenForTests(null);
    }
    expect(await requestsOfA()).toBe(before);
  });

  // One case per public endpoint (ACA-2451): an oversized body is refused before anything is kept.
  const pad = "y".repeat(SITE_STEP_BODY_LIMIT);

  it("an oversized start is refused before anything is kept", async () => {
    const before = await requestsOfA();
    const big = "x".repeat(SITE_START_BODY_LIMIT);
    expect(await code(start(A, { details: { ...details, message: big } }))).toBe(
      "invalid_argument",
    );
    expect(await requestsOfA()).toBe(before);
  });

  it("an oversized confirm is refused before anything is kept", async () => {
    const before = await requestsOfA();
    expect(
      await code(
        marketing.confirmSiteForm({
          host: A.host,
          handle,
          code: "481973",
          embed: { key: pad, parent: "https://www.elitesports.example" },
        }),
      ),
    ).toBe("invalid_argument");
    expect(await requestsOfA()).toBe(before);
  });

  it("an oversized resend is refused before anything is kept", async () => {
    const before = await requestsOfA();
    expect(await code(marketing.resendSiteForm({ host: A.host, handle, channel: pad }))).toBe(
      "invalid_argument",
    );
    expect(await requestsOfA()).toBe(before);
  });

  it("an oversized view is refused before anything is read", async () => {
    const before = await requestsOfA();
    expect(await code(marketing.viewSiteForm({ host: `${pad}.example`, handle }))).toBe(
      "invalid_argument",
    );
    expect(await requestsOfA()).toBe(before);
  });
});
