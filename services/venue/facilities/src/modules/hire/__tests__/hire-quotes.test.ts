import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  ERROR_CODE_FIELD,
  hireQuoteLines,
  localDateIn,
  quoteTotals,
  type FacilityPricing,
  type HireExtra,
} from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, facilities, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  at,
  opsWorld,
  TZ,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { HireQuoteRow } from "../../../database/entities/entities";
import { CLEARED_EMAIL, CLEARED_NAME } from "../../venues/functions/hire-contact-retention-rule";
import { getOrm } from "../../../database/orm";
import { giveEntity } from "../../../__tests__/testing";

/*
 * Venue income, slice 3 (wave 6): quotes for managers, behind `facilities.hireIncome`. Off (the default, everywhere):
 * every endpoint answers not_found before anything is read or stored. On: a draft's lines and totals are the pure
 * rules' own figures, numbers are QT-<year>-NNNN and never shared, the status flow and the replace chain hold, a stale
 * version never wins, only `facilities.manage` reads or writes, another academy sees nothing, and the audit holds ids,
 * words and numbers, never a hirer's detail or a line's free text.
 *
 * VAT is the academy's own (its invoicing entity, read from tenancy), never a field of the request: academy A is
 * registered for VAT from a past day (500 bps), academy B's entity is registered from a future day (0 bps for now), and
 * academy C has no invoicing entity (a quote is refused). The number's year is the academy's calendar year in its zone.
 */

const spy = vi.spyOn(auditRecorded, "publish");
afterEach(() => spy.mockClear());
const events = (action: string) =>
  spy.mock.calls.map(([e]) => e).filter((e) => e.action === action);

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const setFlag = (tenantId: string, key: string, value: boolean) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();
// The academy's calendar year in its zone (Asia/Dubai, the AE entity's), not the UTC year.
const YEAR = Number(localDateIn(new Date(), TZ).slice(0, 4));
const numberOf = (n: number) => `QT-${YEAR}-${String(n).padStart(4, "0")}`;

const PRICING = {
  currency: "AED",
  hourlyMinor: 20_000,
  peakHourlyMinor: 30_000,
  peak: [{ weekdays: [0, 1, 2, 3, 4, 5, 6], from: "17:00", to: "22:00" }],
  depositMinor: 15_000,
};
const terms = { ending: "quote", minMinutes: 60, leadMinHours: 1, leadMaxDays: 60 };
// Invented people only.
const hirer = {
  hirerName: "Zainab Al Mansoori",
  hirerOrganisation: "Gulf Padel Co",
  hirerEmail: "zainab.mansoori@hirer.example",
  hirerPhone: "+971 50 123 4567",
};
const FREE_LINES = [
  { name: "Banner beside pitch 1", quantity: 2, unitMinor: 150_000 },
  { name: "Logo on the training kit", quantity: 1.5, unitMinor: 33_333 },
];

describe("hire income: quotes", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  let bare: OpsWorld;
  let otherEntityId: string;
  let pitch1: string;
  let pitch2: string;
  let pool: string;
  let lights: { id: string };
  let goals: { id: string };
  let poolRope: { id: string };
  const lightsExtra = (): HireExtra => ({
    id: lights.id,
    name: "Floodlights",
    kind: "lights",
    priceMinor: 6000,
    unit: "hour",
  });

  beforeAll(async () => {
    w = await opsWorld("quotea");
    other = await opsWorld("quoteb");
    bare = await opsWorld("quotec");
    // The academy's invoicing entity at the root (every scope below inherits it): A registered for VAT since a past
    // day, B registered from a day that has not come yet (so it charges no VAT today), C none at all.
    await giveEntity(w, "2020-01-01");
    otherEntityId = await giveEntity(
      other,
      new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10),
    );
    pitch1 = w.resources.pitch1;
    pitch2 = w.resources.pitch2;
    pool = w.resources.pool;
  });

  const owner = () => ({ authData: w.owner });
  const start = () => at(3, "16:00").toISOString();
  const end = () => at(3, "19:00").toISOString();
  const hireBody = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    kind: "hire",
    spaceId: pitch1,
    start: start(),
    end: end(),
    extras: lights ? [{ extraId: lights.id, count: 1 }] : [],
    validUntil: inDays(14),
    minorsTakePart: false,
    ...hirer,
    ...over,
  });
  const otherBody = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    kind: "sponsorship",
    lines: FREE_LINES,
    validUntil: inDays(30),
    minorsTakePart: false,
    ...hirer,
    ...over,
  });
  const make = (over: Record<string, unknown> = {}) =>
    facilities.createHireQuote(hireBody(over), owner());
  const makeSent = async (over: Record<string, unknown> = {}) => {
    const q = await make(over);
    return facilities.setHireQuoteStatus(
      { idempotencyKey: idem(), quoteId: q.id, version: q.version, to: "sent" },
      owner(),
    );
  };
  const quoteCount = async (who: OpsWorld) =>
    withTenant(await getOrm(), who.owner, (em) => em.count(HireQuoteRow, {}));
  const counter = async (who: OpsWorld) =>
    withTenant(await getOrm(), who.owner, async (em) => {
      const rows = await em.execute<{ last: number }[]>(
        `SELECT last FROM hire_quote_counters WHERE year = ?`,
        [YEAR],
      );
      return rows[0]?.last ?? 0;
    });

  it("flag off (the default): every endpoint answers not_found, for every role, and stores nothing", async () => {
    // lights is not created yet: the endpoints must answer before looking at anything in the body.
    const fakeExtra = "fhx_00000000000000000000000000";
    const fakeQuote = "fhq_00000000000000000000000000";
    for (const authData of [w.owner, w.frontDesk, w.coach, w.guardian]) {
      const as = { authData };
      for (const call of [
        () => facilities.hireQuotes({}, as),
        () => facilities.hireQuote({ quoteId: fakeQuote }, as),
        () =>
          facilities.createHireQuote(
            hireBody({ extras: [{ extraId: fakeExtra, count: 1 }] }) as never,
            as,
          ),
        () =>
          facilities.setHireQuoteStatus(
            { idempotencyKey: idem(), quoteId: fakeQuote, version: 1, to: "sent" },
            as,
          ),
        () =>
          facilities.replaceHireQuote(
            { ...hireBody({ extras: [] }), quoteId: fakeQuote, version: 1 } as never,
            as,
          ),
      ])
        await expect(call()).rejects.toMatchObject({ code: "not_found" });
    }
    expect(await quoteCount(w)).toBe(0);
    expect(events("hire.quote_created")).toHaveLength(0);
  });

  it("set up: flag on for both academies, the venue priced with a deposit, terms and extras", async () => {
    await setFlag(w.tenantId, "facilities.hireIncome", true);
    await setFlag(other.tenantId, "facilities.hireIncome", true);
    await setFlag(bare.tenantId, "facilities.hireIncome", true);
    await facilities.updateFacility(
      { idempotencyKey: idem(), resourceId: w.resources.venue, version: 0, pricing: PRICING },
      owner(),
    );
    await facilities.setHireTerms(
      { idempotencyKey: idem(), spaceId: pitch1, version: 0, ...terms },
      owner(),
    );
    lights = await facilities.createHireExtra(
      {
        idempotencyKey: idem(),
        name: "Floodlights",
        kind: "lights",
        priceMinor: 6000,
        unit: "hour",
        spaceIds: [pitch1],
      },
      owner(),
    );
    goals = await facilities.createHireExtra(
      {
        idempotencyKey: idem(),
        name: "Portable goals",
        kind: "equipment",
        priceMinor: 4000,
        unit: "booking",
        spaceIds: [],
      },
      owner(),
    );
    poolRope = await facilities.createHireExtra(
      {
        idempotencyKey: idem(),
        name: "Lane ropes",
        kind: "equipment",
        priceMinor: 1000,
        unit: "booking",
        spaceIds: [pool],
      },
      owner(),
    );
    expect((await facilities.hireQuotes({}, owner())).quotes).toEqual([]);
  });

  it("a hire quote's lines and totals are the pure rules' figures; numbers run QT-year-0001, 0002", async () => {
    const q = await make();
    const expectedLines = hireQuoteLines({
      pricing: PRICING as FacilityPricing,
      start: start(),
      end: end(),
      timeZone: TZ,
      extras: [{ extra: lightsExtra(), count: 1 }],
    }).lines;
    const expectedTotals = quoteTotals({
      currency: "AED",
      vat: { mode: "included", rateBps: 500 },
      lines: expectedLines,
      depositMinor: 15_000,
      payToConfirmBps: 10_000,
    });
    expect(q.id).toMatch(/^fhq_/);
    expect(q).toMatchObject({
      number: numberOf(1),
      kind: "hire",
      status: "draft",
      spaceId: pitch1,
      vatMode: "included",
      vatRateBps: 500,
      depositMinor: 15_000,
      payToConfirmBps: 10_000,
      currency: "AED",
      route: "quote",
      needsApproval: false,
      minorsTakePart: false,
      replacedBy: null,
      version: 1,
      hirerName: hirer.hirerName,
      hirerEmail: hirer.hirerEmail,
    });
    expect(q.lines).toEqual(expectedLines);
    expect(q.lines.map((l) => l.key)).toEqual([
      "space.off_peak",
      "space.peak",
      `extra:${lights.id}`,
    ]);
    expect(q.totals).toEqual(expectedTotals);
    // 1h off-peak 20,000 + 2h peak 60,000 + 3h floodlights 18,000 = 98,000, VAT included
    expect(q.totals.totalMinor).toBe(98_000);
    expect(q.totals.dueNowMinor).toBe(98_000 + 15_000);

    const second = await make({ extras: [{ extraId: goals.id, count: 2 }] });
    expect(second.number).toBe(numberOf(2));
    expect(second.lines.at(-1)).toEqual({
      key: `extra:${goals.id}`,
      quantity: 2,
      unitMinor: 4000,
      amountMinor: 8000,
    });
    expect(second.totals.totalMinor).toBe(80_000 + 8000);

    const created = events("hire.quote_created");
    expect(created).toHaveLength(2);
    expect(created[0]).toMatchObject({
      actor: { userId: w.owner.userID },
      target: { type: "hire_quote", id: q.id },
    });
    expect(created[0]!.changes.map((c) => [c.field, c.after])).toEqual([
      ["number", numberOf(1)],
      ["kind", "hire"],
      ["status", "draft"],
      ["totalMinor", 98_000],
    ]);
  });

  it("quotes made at once never share a number, and a replay with the same key writes once", async () => {
    const before = await counter(w);
    const made = await Promise.all([make(), make(), make(), make(), make()]);
    const numbers = made.map((m) => m.number);
    expect(new Set(numbers).size).toBe(5);
    expect([...numbers].sort()).toEqual([1, 2, 3, 4, 5].map((i) => numberOf(before + i)));
    expect(await counter(w)).toBe(before + 5);

    const key = idem();
    const first = await facilities.createHireQuote(hireBody({ idempotencyKey: key }), owner());
    const again = await facilities.createHireQuote(hireBody({ idempotencyKey: key }), owner());
    expect(again).toEqual(first);
    expect(await counter(w)).toBe(before + 6);
  });

  it("anyone under 18 taking part: the request goes for approval and no deposit is taken", async () => {
    const q = await make({ minorsTakePart: true });
    expect(q).toMatchObject({
      route: "approval",
      needsApproval: true,
      minorsTakePart: true,
      depositMinor: 0,
      status: "draft",
    });
    expect(q.totals.depositMinor).toBe(0);
    expect(q.totals.dueNowMinor).toBe(q.totals.payToConfirmMinor);
    // and the same quote again for adults only carries the deposit
    expect((await make()).depositMinor).toBe(15_000);
  });

  it("with refundable deposits switched off for the academy no quote carries one", async () => {
    await setFlag(w.tenantId, "facilities.hireDeposits", false);
    try {
      expect((await make()).depositMinor).toBe(0);
    } finally {
      await setFlag(w.tenantId, "facilities.hireDeposits", true);
    }
    expect((await make()).depositMinor).toBe(15_000);
  });

  it("a quote's VAT follows the academy's tax.rounding: per line by default, once on the document when it says so", async () => {
    const lines = [10, 10, 10].map((unitMinor, i) => ({
      name: `Item ${i + 1}`,
      quantity: 1,
      unitMinor,
    }));
    const vatOf = async () =>
      (await facilities.createHireQuote(otherBody({ lines }), owner())).totals.vatMinor;
    // three lines of 10 minor at 5% VAT added: per line each rounds to 1 (3), once on the 30 it is 1.5 -> 2
    expect(await vatOf()).toBe(3);
    const put = (value: string) =>
      settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key: "tax.rounding", value },
        { authData: w.owner },
      );
    await put("document");
    try {
      expect(await vatOf()).toBe(2);
    } finally {
      await put("line");
    }
    expect(await vatOf()).toBe(3);
  });

  it("a longest hire in the space's terms is enforced on a quote's window, and clearing it lifts it (V5d)", async () => {
    const current = async () =>
      (await facilities.hireTerms(owner())).terms.find((t) => t.spaceId === pitch1)!;
    const put = async (maxMinutes: number | null) =>
      facilities.setHireTerms(
        {
          idempotencyKey: idem(),
          spaceId: pitch1,
          version: (await current()).version,
          ...terms,
          maxMinutes,
        },
        owner(),
      );
    expect(await put(120)).toMatchObject({ maxMinutes: 120 });
    const three = { start: at(3, "16:00").toISOString(), end: at(3, "19:00").toISOString() };
    const two = { start: at(3, "16:00").toISOString(), end: at(3, "18:00").toISOString() };
    await expect(make(three)).rejects.toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("longest hire is 120 minutes"),
    });
    expect((await make(two)).status).toBe("draft"); // exactly the longest hire is allowed
    expect(await put(null)).toMatchObject({ maxMinutes: null });
    expect((await make(three)).status).toBe("draft"); // no longest hire: the general limit of a day applies
  });

  it("the window is checked against the space's terms: too short, too soon, too far, backwards", async () => {
    const windows: [Date, Date][] = [
      [at(3, "16:00"), at(3, "16:30")], // shorter than the 60 minute minimum
      [new Date(Date.now() + 10 * 60_000), new Date(Date.now() + 130 * 60_000)], // inside the 1 hour notice
      [at(90, "16:00"), at(90, "18:00")], // beyond 60 days ahead
      [at(3, "18:00"), at(3, "16:00")], // ends before it starts
    ];
    for (const [from, to] of windows)
      await expect(
        make({ start: from.toISOString(), end: to.toISOString() }),
      ).rejects.toMatchObject({
        code: "invalid_argument",
        message: expect.any(String),
      });
    await expect(make({ start: "soon", end: end() })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    // a hire window is 24 hours at most (V5d)
    await expect(
      make({ start: at(3, "16:00").toISOString(), end: at(4, "17:00").toISOString() }),
    ).rejects.toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("24 hours"),
    });
    await expect(
      make({ start: at(3, "16:00").toISOString(), end: at(3, "16:30").toISOString() }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("60 minutes"),
    });
  });

  it("a space with no terms, an unknown space and a missing space are refused", async () => {
    await expect(make({ spaceId: pitch2, extras: [] })).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("not for hire"),
    });
    await expect(make({ spaceId: w.resources.venue, extras: [] })).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(
      make({ spaceId: "res_00000000000000000000000000", extras: [] }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(make({ spaceId: other.resources.pitch1, extras: [] })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(make({ spaceId: undefined })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("extras must be active and offered on the space; each once, whole counts", async () => {
    for (const extras of [
      [{ extraId: poolRope.id, count: 1 }], // offered on the pool only
      [{ extraId: "fhx_00000000000000000000000000", count: 1 }],
      [
        { extraId: goals.id, count: 1 },
        { extraId: goals.id, count: 1 },
      ],
      [{ extraId: goals.id, count: 0 }],
      [{ extraId: goals.id, count: 1.5 }],
    ])
      await expect(make({ extras })).rejects.toMatchObject({ code: "invalid_argument" });
    const off = await facilities.setHireExtraActive(
      { idempotencyKey: idem(), extraId: goals.id, version: 1, active: false },
      owner(),
    );
    await expect(make({ extras: [{ extraId: goals.id, count: 1 }] })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await facilities.setHireExtraActive(
      { idempotencyKey: idem(), extraId: goals.id, version: off.version, active: true },
      owner(),
    );
    expect((await make({ extras: [{ extraId: goals.id, count: 1 }] })).status).toBe("draft");
  });

  it("a sponsorship: free lines (amount computed by the server), VAT added, half to confirm, no space, no deposit", async () => {
    const q = await facilities.createHireQuote(otherBody(), owner());
    const lines = FREE_LINES.map((l, i) => ({
      key: `line:${i + 1}`,
      name: l.name,
      quantity: l.quantity,
      unitMinor: l.unitMinor,
      amountMinor: Math.round(l.quantity * l.unitMinor),
    }));
    expect(lines.map((l) => l.amountMinor)).toEqual([300_000, 50_000]);
    expect(q.lines).toEqual(lines);
    expect(q.totals).toEqual(
      quoteTotals({
        currency: "AED",
        vat: { mode: "added", rateBps: 500 },
        lines,
        depositMinor: 0,
        payToConfirmBps: 5000,
      }),
    );
    expect(q.totals).toMatchObject({
      subtotalMinor: 350_000,
      vatMinor: 17_500,
      totalMinor: 367_500,
    });
    expect(q).toMatchObject({
      kind: "sponsorship",
      spaceId: null,
      start: null,
      end: null,
      vatMode: "added",
      depositMinor: 0,
      payToConfirmBps: 5000,
      status: "draft",
      currency: "AED",
      route: "quote",
    });
    const custom = await facilities.createHireQuote(
      otherBody({ kind: "group_deal", payToConfirmBps: 3000, minorsTakePart: true }),
      owner(),
    );
    expect(custom).toMatchObject({ kind: "group_deal", payToConfirmBps: 3000, route: "approval" });
    expect(custom.totals.payToConfirmMinor).toBe(Math.round((367_500 * 3000) / 10_000));
    // a sponsorship may name the space it concerns
    expect(
      (await facilities.createHireQuote(otherBody({ spaceId: pitch1 }), owner())).spaceId,
    ).toBe(pitch1);
  });

  it("VAT is the academy's own: a rate sent in the request is ignored, the stored rate is its regime's", async () => {
    // The request type has no VAT field; a client that sends one anyway changes nothing.
    const q = await facilities.createHireQuote({ ...otherBody(), vatRateBps: 0 } as never, owner());
    expect(q.vatRateBps).toBe(500);
    expect(q.totals).toMatchObject({
      subtotalMinor: 350_000,
      vatMinor: 17_500,
      totalMinor: 367_500,
    });
    const hire = await facilities.createHireQuote(
      { ...hireBody(), vatRateBps: 2500 } as never,
      owner(),
    );
    expect(hire).toMatchObject({ vatMode: "included", vatRateBps: 500 });
    // VAT included: the total is the sum of the lines, the VAT is the 5% inside it
    expect(hire.totals.totalMinor).toBe(98_000);
    expect(hire.totals.vatMinor).toBe(
      quoteTotals({
        currency: "AED",
        vat: { mode: "included", rateBps: 500 },
        lines: hire.lines,
        depositMinor: 15_000,
        payToConfirmBps: 10_000,
      }).vatMinor,
    );
    expect(hire.totals.vatMinor).toBeGreaterThan(0);
    // a replacement is a new document and reads the rate again
    const sent = await facilities.setHireQuoteStatus(
      { idempotencyKey: idem(), quoteId: q.id, version: q.version, to: "sent" },
      owner(),
    );
    const replaced = await facilities.replaceHireQuote(
      { ...otherBody(), vatRateBps: 0, quoteId: q.id, version: sent.version } as never,
      owner(),
    );
    expect(replaced.vatRateBps).toBe(500);
  });

  it("an entity not registered for VAT yet gives rate 0: the quote carries no VAT, then 5% once it is registered", async () => {
    const theirs = { authData: other.owner };
    const q = await facilities.createHireQuote(otherBody(), theirs);
    expect(q).toMatchObject({ vatMode: "added", vatRateBps: 0, currency: "AED" });
    expect(q.totals).toEqual(
      quoteTotals({
        currency: "AED",
        vat: { mode: "added", rateBps: 0 },
        lines: q.lines,
        depositMinor: 0,
        payToConfirmBps: 5000,
      }),
    );
    expect(q.totals).toMatchObject({ subtotalMinor: 350_000, vatMinor: 0, totalMinor: 350_000 });
    // the registration day arrives (a past effective date): the next quote is at 5%, the old one is never rewritten
    await tenancy.setEntityVatStatus(
      {
        idempotencyKey: idem(),
        id: otherEntityId,
        status: "registered",
        effectiveFrom: "2020-01-01",
      },
      theirs,
    );
    const later = await facilities.createHireQuote(otherBody(), theirs);
    expect(later).toMatchObject({ vatRateBps: 500 });
    expect(later.totals).toMatchObject({ vatMinor: 17_500, totalMinor: 367_500 });
    expect((await facilities.hireQuote({ quoteId: q.id }, theirs)).vatRateBps).toBe(0);
  });

  it("an academy with no invoicing entity gets no quote: a coded refusal, nothing stored, no number burned", async () => {
    const mine = { authData: bare.owner };
    const refusal = {
      code: "failed_precondition",
      message: "set the academy's invoicing entity before making a quote",
      details: expect.objectContaining({
        fields: expect.arrayContaining([
          { field: ERROR_CODE_FIELD, message: "facilities_hire_quote_needs_invoicing_entity" },
        ]),
      }),
    };
    await expect(facilities.createHireQuote(otherBody(), mine)).rejects.toMatchObject(refusal);
    expect(await quoteCount(bare)).toBe(0);
    expect(await counter(bare)).toBe(0);
    expect((await facilities.hireQuotes({}, mine)).quotes).toEqual([]);
    // once the academy sets its entity up the same request works, and it is its number 1
    await giveEntity(bare, "2020-01-01");
    const first = await facilities.createHireQuote(otherBody(), mine);
    expect(first).toMatchObject({ number: numberOf(1), vatRateBps: 500 });
  });

  it("what a quote is made of is checked: kind, lines, share to confirm, hirer", async () => {
    const bad: [string, Record<string, unknown>][] = [
      ["kind", { kind: "event" }],
      ["no lines", { lines: [] }],
      ["empty name", { lines: [{ name: "  ", quantity: 1, unitMinor: 100 }] }],
      ["long name", { lines: [{ name: "x".repeat(81), quantity: 1, unitMinor: 100 }] }],
      ["zero quantity", { lines: [{ name: "A", quantity: 0, unitMinor: 100 }] }],
      ["three decimals", { lines: [{ name: "A", quantity: 1.234, unitMinor: 100 }] }],
      ["fractional price", { lines: [{ name: "A", quantity: 1, unitMinor: 10.5 }] }],
      ["negative price", { lines: [{ name: "A", quantity: 1, unitMinor: -1 }] }],
      ["share too high", { payToConfirmBps: 10_001 }],
      ["share fractional", { payToConfirmBps: 5000.5 }],
      ["window on a sponsorship", { start: start(), end: end() }],
      ["extras on a sponsorship", { extras: [{ extraId: goals.id, count: 1 }] }],
      ["no hirer name", { hirerName: "   " }],
      ["bad email", { hirerEmail: "not-an-email" }],
      ["bad phone", { hirerPhone: "call me maybe" }],
      // control characters and line breaks never get in (the text goes into email headers and HTML in slice 4)
      ["line break in the name", { hirerName: "Rashid\r\nBcc: x@example.test" }],
      ["control character in the name", { hirerName: "Rash\u0000id" }],
      ["line break in the organisation", { hirerOrganisation: "Gulf\nLeague" }],
      ["control character in the email", { hirerEmail: "a\u0007b@example.test" }],
      [
        "line separator in a line name",
        { lines: [{ name: "A\u2028B", quantity: 1, unitMinor: 100 }] },
      ],
      ["minors unanswered", { minorsTakePart: undefined }],
    ];
    for (const [what, over] of bad)
      await expect(
        facilities.createHireQuote(otherBody(over), owner()),
        what,
      ).rejects.toMatchObject({ code: "invalid_argument" });
    // a hire is paid in full to confirm, and its lines come from the prices, not from the request
    await expect(make({ payToConfirmBps: 5000 })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(
      make({ lines: [{ name: "Free", quantity: 1, unitMinor: 1 }] }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    expect(
      await make({ payToConfirmBps: 10_000, hirerOrganisation: "", hirerPhone: "" }),
    ).toMatchObject({ hirerOrganisation: null, hirerPhone: null });
  });

  it("an extra's count is a whole number from 1 to 100", async () => {
    const extraId = lights.id;
    // NaN and Infinity cannot be sent at all (Encore cannot serialise them), so the wire never carries them
    for (const count of [0, -1, 1.5, 101])
      await expect(make({ extras: [{ extraId, count }] })).rejects.toMatchObject({
        code: "invalid_argument",
      });
    expect((await make({ extras: [{ extraId, count: 100 }] })).status).toBe("draft");
  });

  it("validity: in the future and at most 90 days ahead", async () => {
    for (const validUntil of [
      inDays(-1),
      new Date(Date.now() - 1000).toISOString(),
      inDays(91),
      "later",
    ])
      await expect(make({ validUntil })).rejects.toMatchObject({ code: "invalid_argument" });
    expect((await make({ validUntil: inDays(89) })).status).toBe("draft");
  });

  it("status moves follow the flow; viewed, accepted and replaced are not set here; a stale version never wins", async () => {
    const q = await make();
    const set = (version: number, to: string, quoteId = q.id) =>
      facilities.setHireQuoteStatus({ idempotencyKey: idem(), quoteId, version, to }, owner());
    for (const to of ["accepted", "viewed", "replaced"])
      await expect(set(1, to)).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(set(1, "accepted")).rejects.toMatchObject({
      message: expect.stringContaining("hirer"),
    });
    await expect(set(1, "paid")).rejects.toMatchObject({ code: "invalid_argument" });
    // a draft goes only to sent
    await expect(set(1, "declined")).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(set(1, "expired")).rejects.toMatchObject({ code: "failed_precondition" });
    const sent = await set(1, "sent");
    expect(sent).toMatchObject({ status: "sent", version: 2 });
    // the same version again is stale
    await expect(set(1, "sent")).rejects.toMatchObject({ code: "aborted" });
    await expect(set(1, "declined")).rejects.toMatchObject({ code: "aborted" });
    const declined = await set(2, "declined");
    expect(declined).toMatchObject({ status: "declined", version: 3 });
    // declined is final
    await expect(set(3, "sent")).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("declined"),
    });
    const moves = events("hire.quote_status").filter((e) => e.target.id === q.id);
    expect(moves.map((e) => e.changes.find((c) => c.field === "status")?.after)).toEqual([
      "sent",
      "declined",
    ]);
    // sent can also be expired by hand
    const other2 = await makeSent();
    expect(await set(other2.version, "expired", other2.id)).toMatchObject({ status: "expired" });
  });

  it("a quote whose validity passed cannot go out; a sent one read late becomes expired on that read", async () => {
    const orm = await getOrm();
    const past = () => new Date(Date.now() - 3_600_000);
    const draft = await make();
    await withTenant(orm, w.owner, (em) =>
      em.nativeUpdate(HireQuoteRow, { id: draft.id }, { validUntil: past() }),
    );
    await expect(
      facilities.setHireQuoteStatus(
        { idempotencyKey: idem(), quoteId: draft.id, version: 1, to: "sent" },
        owner(),
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect((await facilities.hireQuote({ quoteId: draft.id }, owner())).status).toBe("draft");

    const sent = await makeSent();
    await withTenant(orm, w.owner, (em) =>
      em.nativeUpdate(HireQuoteRow, { id: sent.id }, { validUntil: past() }),
    );
    const read = await facilities.hireQuote({ quoteId: sent.id }, owner());
    expect(read).toMatchObject({ status: "expired", version: sent.version + 1 });
    const listed = await facilities.hireQuotes({ status: "expired" }, owner());
    expect(listed.quotes.map((x) => x.id)).toContain(sent.id);
    expect(
      (await facilities.hireQuotes({ status: "sent" }, owner())).quotes.map((x) => x.id),
    ).not.toContain(sent.id);
    const status = events("hire.quote_status").filter((e) => e.target.id === sent.id);
    expect(status.at(-1)!.changes.map((c) => [c.field, c.after])).toEqual([
      ["version", sent.version + 1],
      ["status", "expired"],
    ]);
    // an expired quote is final: it cannot be replaced
    await expect(
      facilities.replaceHireQuote(
        { ...hireBody(), quoteId: sent.id, version: read.version },
        owner(),
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("replace: the old quote is replaced and points at a new draft with a new number, in one go", async () => {
    const old = await makeSent();
    const replaced = await facilities.replaceHireQuote(
      {
        ...hireBody({ extras: [{ extraId: goals.id, count: 1 }], validUntil: inDays(20) }),
        quoteId: old.id,
        version: old.version,
      },
      owner(),
    );
    expect(replaced).toMatchObject({ status: "draft", version: 1, kind: "hire", route: "quote" });
    expect(replaced.id).not.toBe(old.id);
    expect(replaced.number).not.toBe(old.number);
    expect(replaced.totals.totalMinor).toBe(80_000 + 4000);
    const oldNow = await facilities.hireQuote({ quoteId: old.id }, owner());
    expect(oldNow).toMatchObject({
      status: "replaced",
      replacedBy: replaced.id,
      version: old.version + 1,
      number: old.number,
    });
    const audit = events("hire.quote_replaced");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ target: { type: "hire_quote", id: old.id } });
    expect(audit[0]!.changes.map((c) => [c.field, c.after])).toEqual([
      ["status", "replaced"],
      ["replacedBy", replaced.id],
      ["number", replaced.number],
      ["kind", "hire"],
      ["totalMinor", 84_000],
    ]);
    // the old one cannot be replaced twice, a draft cannot be replaced, and the same version again is stale
    await expect(
      facilities.replaceHireQuote(
        { ...hireBody(), quoteId: old.id, version: oldNow.version },
        owner(),
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      facilities.replaceHireQuote(
        { ...hireBody(), quoteId: old.id, version: old.version },
        owner(),
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    await expect(
      facilities.replaceHireQuote(
        { ...hireBody(), quoteId: replaced.id, version: replaced.version },
        owner(),
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a replacement that fails changes nothing and burns no number; the kind cannot change", async () => {
    const old = await makeSent();
    const before = await counter(w);
    for (const over of [
      { start: at(3, "16:00").toISOString(), end: at(3, "16:30").toISOString() }, // too short
      { validUntil: inDays(-1) },
      {
        kind: "sponsorship",
        lines: FREE_LINES,
        spaceId: undefined,
        start: undefined,
        end: undefined,
        extras: undefined,
      },
    ])
      await expect(
        facilities.replaceHireQuote(
          { ...hireBody(over), quoteId: old.id, version: old.version },
          owner(),
        ),
      ).rejects.toMatchObject({ code: "invalid_argument" });
    expect(await counter(w)).toBe(before);
    expect(await facilities.hireQuote({ quoteId: old.id }, owner())).toMatchObject({
      status: "sent",
      version: old.version,
      replacedBy: null,
    });
  });

  it("list and read: newest first, filters, the hirer's contact for managers, an unknown id is not_found", async () => {
    const all = (await facilities.hireQuotes({}, owner())).quotes;
    expect(all.length).toBeGreaterThan(5);
    const stamps = all.map((q) => q.createdAt);
    expect([...stamps].sort().reverse()).toEqual(stamps);
    expect(all[0]).toMatchObject({ hirerName: hirer.hirerName, hirerEmail: hirer.hirerEmail });
    const drafts = (await facilities.hireQuotes({ status: "draft" }, owner())).quotes;
    expect(drafts.length).toBeGreaterThan(0);
    expect(drafts.every((q) => q.status === "draft")).toBe(true);
    const sponsorships = (await facilities.hireQuotes({ kind: "sponsorship" }, owner())).quotes;
    expect(sponsorships.every((q) => q.kind === "sponsorship")).toBe(true);
    expect(
      (await facilities.hireQuotes({ kind: "hire", status: "replaced" }, owner())).quotes.every(
        (q) => q.status === "replaced",
      ),
    ).toBe(true);
    await expect(facilities.hireQuotes({ status: "paid" }, owner())).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(facilities.hireQuotes({ kind: "event" }, owner())).rejects.toMatchObject({
      code: "invalid_argument",
    });
    const one = await facilities.hireQuote({ quoteId: all[0]!.id }, owner());
    expect(one).toEqual(all[0]);
    await expect(
      facilities.hireQuote({ quoteId: "fhq_00000000000000000000000000" }, owner()),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("only facilities.manage reads or writes quotes: front desk, a coach and a guardian are refused", async () => {
    const q = await make();
    for (const authData of [w.frontDesk, w.coach, w.guardian]) {
      const as = { authData };
      for (const call of [
        () => facilities.createHireQuote(hireBody(), as),
        () => facilities.hireQuotes({}, as),
        () => facilities.hireQuote({ quoteId: q.id }, as),
        () =>
          facilities.setHireQuoteStatus(
            { idempotencyKey: idem(), quoteId: q.id, version: q.version, to: "sent" },
            as,
          ),
        () => facilities.replaceHireQuote({ ...hireBody(), quoteId: q.id, version: q.version }, as),
      ])
        await expect(call()).rejects.toMatchObject({ code: "permission_denied" });
    }
    expect(await facilities.hireQuote({ quoteId: q.id }, owner())).toMatchObject({
      status: "draft",
      version: q.version,
    });
  });

  it("another academy reads and changes none of it, and has its own number series", async () => {
    const theirs = { authData: other.owner };
    const mine = (await facilities.hireQuotes({}, owner())).quotes[0]!;
    // earlier tests made quotes in this academy too: what matters is that none of MINE is in their list, or in their count
    const countBefore = await quoteCount(other);
    const numberBefore = await counter(other);
    expect((await facilities.hireQuotes({}, theirs)).quotes.map((q) => q.id)).not.toContain(
      mine.id,
    );
    await expect(facilities.hireQuote({ quoteId: mine.id }, theirs)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      facilities.setHireQuoteStatus(
        { idempotencyKey: idem(), quoteId: mine.id, version: mine.version, to: "sent" },
        theirs,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      facilities.replaceHireQuote(
        { ...otherBody(), quoteId: mine.id, version: mine.version },
        theirs,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await quoteCount(other)).toBe(countBefore);
    // a sponsorship needs no terms: their next quote is the next number of THEIR series, whatever mine has reached
    const first = await facilities.createHireQuote(otherBody(), theirs);
    expect(first.number).toBe(numberOf(numberBefore + 1));
    expect((await facilities.hireQuote({ quoteId: mine.id }, owner())).number).toBe(mine.number);
  });

  it("the audit records ids, words and numbers: never a hirer's detail nor a line's free text", async () => {
    // earlier tests' calls were cleared after each test: make one of each here
    const s = await facilities.createHireQuote(otherBody(), owner());
    const sent = await facilities.setHireQuoteStatus(
      { idempotencyKey: idem(), quoteId: s.id, version: s.version, to: "sent" },
      owner(),
    );
    await facilities.replaceHireQuote(
      { ...otherBody(), quoteId: s.id, version: sent.version },
      owner(),
    );
    const mine = [
      ...events("hire.quote_created"),
      ...events("hire.quote_status"),
      ...events("hire.quote_replaced"),
    ];
    expect(mine).toHaveLength(3);
    const text = JSON.stringify(mine);
    for (const secret of [
      hirer.hirerName,
      hirer.hirerEmail,
      hirer.hirerPhone,
      hirer.hirerOrganisation,
      "Zainab",
      "hirer.example",
      FREE_LINES[0]!.name,
      FREE_LINES[1]!.name,
    ])
      expect(text).not.toContain(secret);
  });

  it("a manager of another branch cannot read, settle, change or replace this branch's quotes, sponsorships included", async () => {
    const outsider = {
      authData: authAs({
        tenantID: w.tenantId,
        grants: [grant("branch_manager", `${w.rootPath}.elsewhere`)],
      }),
    };
    // a sent hire quote on pitch 1 (this branch) and a sponsorship (manageable only at academy level)
    const hire = await makeSent();
    const sponsorship = await facilities.createHireQuote(otherBody(), owner());
    // the hire quote's validity has passed: a read by the owner would settle it, a read by the outsider must not
    await withTenant(await getOrm(), w.owner, (em) =>
      em.nativeUpdate(
        HireQuoteRow,
        { id: hire.id },
        { validUntil: new Date(Date.now() - 3_600_000) },
      ),
    );

    // a reader with no facilities access is refused (nothing listed); one with access still sees none of these
    const listed = await facilities.hireQuotes({}, outsider).then(
      (r) => r.quotes.map((q) => q.id),
      () => [] as string[],
    );
    expect(listed).not.toContain(hire.id);
    expect(listed).not.toContain(sponsorship.id);
    for (const id of [hire.id, sponsorship.id])
      await expect(facilities.hireQuote({ quoteId: id }, outsider)).rejects.toMatchObject({
        code: expect.stringMatching(/not_found|permission_denied/),
      });
    await expect(
      facilities.setHireQuoteStatus(
        { idempotencyKey: idem(), quoteId: hire.id, version: hire.version, to: "declined" },
        outsider,
      ),
    ).rejects.toMatchObject({ code: expect.stringMatching(/not_found|permission_denied/) });
    await expect(
      facilities.replaceHireQuote(
        { ...hireBody({ extras: [] }), quoteId: hire.id, version: hire.version } as never,
        outsider,
      ),
    ).rejects.toMatchObject({ code: expect.stringMatching(/not_found|permission_denied/) });

    // the outsider's reads moved nothing: still "sent" at the same version
    const row = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(HireQuoteRow, { id: hire.id }),
    );
    expect(row).toMatchObject({ status: "sent", version: hire.version });
    // the owner's own read does settle it (one version up, one audit line)
    const mine = await facilities.hireQuote({ quoteId: hire.id }, owner());
    expect(mine).toMatchObject({ status: "expired", version: hire.version + 1 });
  });

  it("the list reaches a branch manager's older quotes past the newest 500 rows they may not manage", async () => {
    const orm = await getOrm();
    const old = await make(); // a hire quote on pitch 1
    const oldRow = await withTenant(orm, w.owner, (em) =>
      em.findOneOrFail(HireQuoteRow, { id: old.id }),
    );
    const branchManager = {
      authData: authAs({
        tenantID: w.tenantId,
        grants: [grant("branch_manager", oldRow.scopePath)],
      }),
    };
    // 520 NEWER academy-level quotes (a sponsorship is managed at the root only): the old hire quote is now beyond
    // the first page of 500 rows, all of which the branch manager may not manage
    const sponsorship = await facilities.createHireQuote(otherBody(), owner());
    await withTenant(orm, w.owner, (em) =>
      em.execute(
        `INSERT INTO hire_quotes (id, tenant_id, scope_id, scope_path, number, year, kind, status, space_id,
           starts_at, ends_at, lines, vat_mode, vat_rate_bps, deposit_minor, pay_to_confirm_bps, totals, currency,
           valid_until, hirer_name, hirer_organisation, hirer_email, hirer_phone, minors_take_part, replaced_by,
           version, created_by, updated_by, created_at, updated_at)
         SELECT gen_random_uuid(), tenant_id, scope_id, scope_path, 'QT-9999-' || lpad(g::text, 5, '0'), year, kind,
           'draft', space_id, starts_at, ends_at, lines, vat_mode, vat_rate_bps, deposit_minor, pay_to_confirm_bps,
           totals, currency, valid_until, hirer_name, hirer_organisation, hirer_email, hirer_phone, minors_take_part,
           NULL, 1, created_by, updated_by, now() + g * interval '1 second', now() + g * interval '1 second'
         FROM hire_quotes, generate_series(1, 520) AS g WHERE number = ?`,
        [sponsorship.number],
      ),
    );
    expect(await quoteCount(w)).toBeGreaterThan(520); // the clones really are there (RLS would hide a stray insert)
    const listed = (await facilities.hireQuotes({}, branchManager)).quotes.map((q) => q.id);
    expect(listed).toContain(old.id);
    expect(listed).not.toContain(sponsorship.id);
    // and the owner, who manages everything, still gets the page limit
    expect((await facilities.hireQuotes({}, owner())).quotes).toHaveLength(100);
  });

  it("a stored quote puts the academy on the hirer-contact retention list once, by id only (ACA-749)", async () => {
    await make();
    const n = await withGlobal(await getOrm(), async (em) => {
      const [r] = await em.execute<{ n: number }[]>(
        "SELECT count(*)::int AS n FROM hire_known_tenants WHERE tenant_id = ?::uuid",
        [fromPublicId("tenant", w.tenantId)],
      );
      return r?.n;
    });
    expect(n).toBe(1);
  });

  it("a quote whose hirer the retention job cleared reads back as hirer removed (ACA-749)", async () => {
    const q = await make();
    expect(q.hirerRemoved).toBe(false);
    // what the daily job writes, 24 months after the hire
    await withTenant(await getOrm(), w.owner, (em) =>
      em.execute(
        `UPDATE hire_quotes SET hirer_name = ?, hirer_email = ?, hirer_organisation = NULL, hirer_phone = NULL
          WHERE id = ?::uuid`,
        [CLEARED_NAME, CLEARED_EMAIL, fromPublicId("hireQuote", q.id)],
      ),
    );
    const read = await facilities.hireQuote({ quoteId: q.id }, owner());
    expect(read.hirerRemoved).toBe(true);
    expect(read.totals).toEqual(q.totals);
  });

  it("flag off again: the same academy is not_found once more, and what was stored stays untouched", async () => {
    const before = await quoteCount(w);
    expect(before).toBeGreaterThan(0);
    await setFlag(w.tenantId, "facilities.hireIncome", false);
    await expect(facilities.hireQuotes({}, owner())).rejects.toMatchObject({ code: "not_found" });
    await expect(facilities.createHireQuote(hireBody(), owner())).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await quoteCount(w)).toBe(before);
  });
});
