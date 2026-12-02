import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, config, facilities } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import {
  authAs,
  gateTestOperator,
  grant,
  idem,
  outcomeOf,
} from "../../../../platform/service-kit/testing";
import {
  fakeEngine,
  overrideEngine,
} from "../../../../platform/ai/src/modules/ai/functions/engine.function";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  at,
  dayFromNow,
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { PriceSuggestionRow } from "../database/entities/entities";
import { moneyGate } from "../modules/facilities/functions/gate.function";
import { getOrm } from "../database/orm";
import { SUGGESTION_NOTE_TOOL } from "../modules/venues/functions/space-money-core";

/*
 * ACA-1495 (LV8): use and money by space, with off-peak price suggestions. Written, not run here (the box runs no Encore
 * suite); the pure rules are run in space-money-core.test.ts.
 *
 * What this proves, against the threat model (apps/academorix/docs/src/internal/security/threat-model-space-money-aca-1495.md):
 *   - flag off (the default): every endpoint answers not_found, for every role, and stores nothing;
 *   - money gate: with `payments` off every endpoint answers money_module_off, before anything is read;
 *   - only `facilities.manage` reads or moves anything; a manager of another branch sees nothing;
 *   - a suggestion never applies itself; nobody approves or rejects their own proposal; nobody proposes or decides inside
 *     a support session; the approval must name exactly the proposed price (tampering); a stale version or a price
 *     changed since the suggestion is refused; a replayed approval changes nothing twice;
 *   - another academy can't read, propose, approve, reject, withdraw or dismiss (not_found), and RLS hides the rows;
 *   - the database itself refuses a self-approved row (CHECK);
 *   - the Assistant only writes the sentence; a note with a digit falls back to the fixed one; AI off = fixed sentence.
 */

const spy = vi.spyOn(auditRecorded, "publish");
afterEach(() => {
  spy.mockClear();
  overrideEngine(null);
});
const events = (action: string) =>
  spy.mock.calls.map(([e]) => e).filter((e) => e.action === action);

async function setFlag(tenantId: string, key: string, value: boolean | null) {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "space money test" },
    { authData: gateTestOperator },
  );
  moneyGate.reset();
}

const PRICING = {
  currency: "AED",
  hourlyMinor: 20_000,
  peakHourlyMinor: 30_000,
  peak: [{ weekdays: [0, 1, 2, 3, 4, 5, 6], from: "17:00", to: "22:00" }],
};

const as = (authData: AuthData) => ({ authData });

/** A manager's own session, as an operator acting for them inside a support grant. */
const supportSession = (a: AuthData): AuthData => ({
  ...a,
  actingFor: {
    operatorUserID: newPublicId("user"),
    operatorName: "Sam Support",
    grantID: newPublicId("supportGrant"),
    grantScope: "academy",
    sessionID: newPublicId("impersonationSession"),
    special: false,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  },
});

describe("use and money by space, off-peak price suggestions", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  let second: AuthData;
  let elsewhere: AuthData;
  const fakeSuggestion = "fps_00000000000000000000000000";

  beforeAll(async () => {
    w = await opsWorld("smoneya");
    other = await opsWorld("smoneyb");
    // Pitch 1 carries its OWN price (the suggestion goes where the price is set).
    await facilities.updateFacility(
      { idempotencyKey: idem(), resourceId: w.resources.pitch1, version: 0, pricing: PRICING },
      as(w.owner),
    );
    await facilities.updateFacility(
      { idempotencyKey: idem(), resourceId: other.resources.pitch1, version: 0, pricing: PRICING },
      as(other.owner),
    );
    second = authAs({
      tenantID: w.tenantId,
      grants: [grant("owner", w.rootPath)],
      name: "Second Owner",
    });
    elsewhere = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", `${w.rootPath}.elsewhere`)],
      name: "Other Branch",
    });
  });

  const every = (who: AuthData) => {
    const k = () => idem();
    const range = { from: dayFromNow(0), to: dayFromNow(6) };
    return [
      () => facilities.spaceUse(range, as(who)),
      () => facilities.priceSuggestions({}, as(who)),
      () => facilities.runPriceSuggestions({ idempotencyKey: k() }, as(who)),
      () =>
        facilities.proposePriceChange(
          { idempotencyKey: k(), suggestionId: fakeSuggestion, version: 1, priceMinor: 16_000 },
          as(who),
        ),
      () =>
        facilities.approvePriceChange(
          { idempotencyKey: k(), suggestionId: fakeSuggestion, version: 2, priceMinor: 16_000 },
          as(who),
        ),
      () =>
        facilities.rejectPriceChange(
          { idempotencyKey: k(), suggestionId: fakeSuggestion, version: 2 },
          as(who),
        ),
      () =>
        facilities.withdrawPriceChange(
          { idempotencyKey: k(), suggestionId: fakeSuggestion, version: 2 },
          as(who),
        ),
      () =>
        facilities.dismissPriceSuggestion(
          { idempotencyKey: k(), suggestionId: fakeSuggestion, version: 1 },
          as(who),
        ),
    ];
  };

  const rows = async (who: OpsWorld) =>
    withTenant(await getOrm(), who.owner, (em) => em.count(PriceSuggestionRow, {}));

  const pitchPrice = async (who: AuthData, pitch: string) => {
    const list = await facilities.facilities({}, as(who));
    const f = list.facilities.find((x) => x.resource.id === pitch);
    return {
      price: f?.profile.pricing?.hourlyMinor ?? null,
      peak: f?.profile.pricing?.peakHourlyMinor ?? null,
      version: f?.profile.version ?? null,
    };
  };

  it("flag off (the default): every endpoint answers not_found for every role, and nothing is stored", async () => {
    for (const who of [w.owner, w.frontDesk, w.coach, w.guardian])
      for (const call of every(who))
        expect(await outcomeOf(call())).toBe("facilities_space_money_not_available");
    expect(await rows(w)).toBe(0);
    expect(events("price_suggestion.made")).toHaveLength(0);
  });

  it("flag on, money module off: every endpoint answers money_module_off before anything is read", async () => {
    await setFlag(w.tenantId, "facilities.spaceMoney", true);
    await setFlag(other.tenantId, "facilities.spaceMoney", true);
    await setFlag(w.tenantId, "payments", false);
    for (const call of every(w.owner)) expect(await outcomeOf(call())).toBe("money_module_off");
    expect(await rows(w)).toBe(0);
    await setFlag(w.tenantId, "payments", true);
    await setFlag(other.tenantId, "payments", true);
  });

  it("only facilities.manage: front desk, coach and family are refused; another branch's manager sees nothing", async () => {
    for (const who of [w.frontDesk, w.coach, w.guardian])
      for (const call of every(who)) expect(await outcomeOf(call())).toBe("missing_permission");
    // A manager elsewhere passes the "manages somewhere" gate but no space of this branch is theirs.
    const use = await facilities.spaceUse(
      { from: dayFromNow(0), to: dayFromNow(6) },
      as(elsewhere),
    );
    expect(use.rows).toEqual([]);
    const run = await facilities.runPriceSuggestions({ idempotencyKey: idem() }, as(elsewhere));
    expect(run.made).toEqual([]);
    expect(run.skipped).toEqual([]);
  });

  it("use and income per space: integer minutes, basis points and minor units; only confirmed hires are income", async () => {
    const hire = await facilities.createFacilityBooking(
      {
        idempotencyKey: idem(),
        acknowledgeWarnings: false,
        resourceId: w.resources.pitch1,
        kind: "hire",
        title: "Corporate five-a-side",
        start: at(2, "09:00").toISOString(),
        end: at(2, "11:00").toISOString(),
        headcount: 10,
        customer: { kind: "external", name: "Invented League", email: "bookings@invented.example" },
      },
      as(w.owner),
    );
    expect(hire.status).toBe("confirmed");
    const use = await facilities.spaceUse(
      { from: dayFromNow(0), to: dayFromNow(6), bucket: "day" },
      as(w.owner),
    );
    expect(use.currency).toBe("AED");
    expect(use.buckets).toHaveLength(7);
    const pitch = use.rows.find((r) => r.spaceId === w.resources.pitch1);
    expect(pitch?.ownPrice).toBe(true);
    expect(pitch?.offPeakHourlyMinor).toBe(20_000);
    expect(pitch?.cells[2]?.hireCount).toBe(1);
    expect(pitch?.cells[2]?.hireIncomeMinor).toBe(hire.quote?.totalMinor);
    expect(pitch?.cells[2]?.offPeakUsedMinutes).toBe(120);
    expect(use.total.hireIncomeMinor).toBe(hire.quote?.totalMinor);
    for (const row of use.rows)
      for (const c of [...row.cells, row.total])
        for (const v of Object.values(c)) expect(Number.isInteger(v)).toBe(true);
    // Counts only: no hire title, hirer or contact reaches the wire (ported from the w6 build's use test).
    const wire = JSON.stringify(use);
    for (const personal of [
      "Corporate five-a-side",
      "Invented League",
      "bookings@invented.example",
    ])
      expect(wire).not.toContain(personal);
    // Another academy never sees this academy's spaces or income.
    const theirs = await facilities.spaceUse(
      { from: dayFromNow(0), to: dayFromNow(6) },
      as(other.owner),
    );
    expect(theirs.rows.some((r) => r.spaceId === w.resources.pitch1)).toBe(false);
    expect(theirs.total.hireIncomeMinor).toBe(0);
  });

  it("refuses a bad range with a stable code", async () => {
    for (const q of [
      { from: dayFromNow(6), to: dayFromNow(0) },
      { from: "2025-01-01", to: "2026-12-31" },
      { from: dayFromNow(0), to: dayFromNow(100), bucket: "day" },
      { from: dayFromNow(0), to: dayFromNow(6), bucket: "hour" },
      { from: "yesterday", to: dayFromNow(6) },
    ])
      expect(await outcomeOf(facilities.spaceUse(q, as(w.owner)))).toBe(
        "facilities_space_money_range_invalid",
      );
  });

  it("a run suggests a lower off-peak price for a quiet space and never changes a price; AI off = the fixed sentence", async () => {
    const before = await pitchPrice(w.owner, w.resources.pitch1);
    const run = await facilities.runPriceSuggestions({ idempotencyKey: idem() }, as(w.owner));
    const s = run.made.find((m) => m.spaceId === w.resources.pitch1);
    expect(s).toMatchObject({
      status: "open",
      direction: "lower",
      currency: "AED",
      currentMinor: 20_000,
      suggestedMinor: 16_000,
      changeBps: -2000,
      aiGenerated: false,
      proposedMinor: null,
      canPropose: true,
      canDecide: false,
    });
    // The fixed sentence: words only, never a number.
    expect(s?.note).toContain("mostly unused");
    expect(/\d/.test(s?.note ?? "0")).toBe(false);
    // The pitch's price is untouched by a suggestion.
    expect(await pitchPrice(w.owner, w.resources.pitch1)).toEqual(before);
    // Spaces with no price of their own are listed with why.
    expect(run.skipped.find((x) => x.spaceId === w.resources.pool)?.reason).toBe("no_price");
    const made = events("price_suggestion.made");
    expect(made).toHaveLength(1);
    expect(JSON.stringify(made[0])).not.toContain("Invented");
  });

  it("a second run supersedes the open suggestion, and the Assistant's sentence is used only when it holds no number", async () => {
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: null,
      },
      as(w.owner),
    );
    let answer = {
      notes: [
        { key: "s1", note: "Weekday mornings are quiet, so a lower off-peak price may fill them." },
      ],
    };
    overrideEngine({
      ...fakeEngine(),
      generate: async (r) => ({
        text: "",
        toolCalls: [
          { name: r.tools?.[0]?.name ?? SUGGESTION_NOTE_TOOL, input: JSON.stringify(answer) },
        ],
        usage: { inputTokens: 10, outputTokens: 10 },
      }),
    });
    const first = await facilities.priceSuggestions({}, as(w.owner));
    const old = first.suggestions.find((x) => x.spaceId === w.resources.pitch1);
    const run = await facilities.runPriceSuggestions({ idempotencyKey: idem() }, as(w.owner));
    const s = run.made.find((m) => m.spaceId === w.resources.pitch1);
    expect(s?.aiGenerated).toBe(true);
    expect(s?.note).toBe("Weekday mornings are quiet, so a lower off-peak price may fill them.");
    const all = await facilities.priceSuggestions({ show: "all" }, as(w.owner));
    expect(all.suggestions.find((x) => x.id === old?.id)?.status).toBe("superseded");
    // A note with a number is dropped for the fixed sentence.
    answer = { notes: [{ key: "s1", note: "Drop it to 160 an hour." }] };
    const again = await facilities.runPriceSuggestions({ idempotencyKey: idem() }, as(w.owner));
    const t = again.made.find((m) => m.spaceId === w.resources.pitch1);
    expect(t?.aiGenerated).toBe(false);
    expect(t?.note).not.toContain("160");
    // So is a note that states a number in words, a fraction or a currency name.
    answer = {
      notes: [{ key: "s1", note: "Halve the off-peak price, about ten dirhams an hour less." }],
    };
    const words = await facilities.runPriceSuggestions({ idempotencyKey: idem() }, as(w.owner));
    const u = words.made.find((m) => m.spaceId === w.resources.pitch1);
    expect(u?.aiGenerated).toBe(false);
    expect(u?.note).not.toContain("dirham");
  });

  const openOne = async () => {
    const run = await facilities.runPriceSuggestions({ idempotencyKey: idem() }, as(w.owner));
    const s = run.made.find((m) => m.spaceId === w.resources.pitch1);
    if (!s) throw new Error("no suggestion for pitch 1");
    return s;
  };

  it("propose: whole minor units inside the bounds only; never inside a support session", async () => {
    const s = await openOne();
    for (const priceMinor of [0, 1, 9_999, 30_001, 20_000, 16_000.5, 25_000_000])
      expect(
        await outcomeOf(
          facilities.proposePriceChange(
            { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor },
            as(w.owner),
          ),
        ),
      ).toBe("facilities_price_change_price_invalid");
    expect(
      await outcomeOf(
        facilities.proposePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor: 16_000 },
          as(supportSession(w.owner)),
        ),
      ),
    ).toBe("facilities_price_change_in_support_session");
    expect(
      await outcomeOf(
        facilities.proposePriceChange(
          {
            idempotencyKey: idem(),
            suggestionId: s.id,
            version: s.version + 5,
            priceMinor: 16_000,
          },
          as(w.owner),
        ),
      ),
    ).toBe("facilities_price_suggestion_changed_while_you_were");
  });

  it("a price change needs a person: an academy API key neither proposes, decides, withdraws nor dismisses", async () => {
    const machine = (x: AuthData): AuthData => ({ ...x, method: "api_key", apiKeyAccess: "write" });
    const before = await pitchPrice(w.owner, w.resources.pitch1);
    const s = await openOne();
    expect(
      await outcomeOf(
        facilities.proposePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor: 16_000 },
          as(machine(w.owner)),
        ),
      ),
    ).toBe("facilities_price_change_needs_a_person");
    expect(
      await outcomeOf(
        facilities.dismissPriceSuggestion(
          { idempotencyKey: idem(), suggestionId: s.id, version: s.version },
          as(machine(w.owner)),
        ),
      ),
    ).toBe("facilities_price_change_needs_a_person");
    // A key may read the suggestion, but it is offered no move.
    const seen = await facilities.priceSuggestions({}, as(machine(w.owner)));
    expect(seen.suggestions.find((x) => x.id === s.id)).toMatchObject({
      status: "open",
      canPropose: false,
      canDismiss: false,
    });
    // A person proposes; a second manager's key can't approve or reject it, and the proposer's key can't withdraw it.
    const p = await facilities.proposePriceChange(
      { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor: 16_000 },
      as(w.owner),
    );
    expect(
      await outcomeOf(
        facilities.approvePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version, priceMinor: 16_000 },
          as(machine(second)),
        ),
      ),
    ).toBe("facilities_price_change_needs_a_person");
    expect(
      await outcomeOf(
        facilities.rejectPriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version },
          as(machine(second)),
        ),
      ),
    ).toBe("facilities_price_change_needs_a_person");
    expect(
      await outcomeOf(
        facilities.withdrawPriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version },
          as(machine(w.owner)),
        ),
      ),
    ).toBe("facilities_price_change_needs_a_person");
    // Nothing moved: the price stands and the proposal still waits; the proposer withdraws it for the next case.
    expect((await pitchPrice(w.owner, w.resources.pitch1)).price).toBe(before.price);
    const wd = await facilities.withdrawPriceChange(
      { idempotencyKey: idem(), suggestionId: s.id, version: p.version },
      as(w.owner),
    );
    expect(wd.status).toBe("withdrawn");
  });

  it("the second-person rule: the proposer can't approve or reject; the approval must name the proposed price", async () => {
    const s = await openOne();
    const before = await pitchPrice(w.owner, w.resources.pitch1);
    const p = await facilities.proposePriceChange(
      { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor: 16_000 },
      as(w.owner),
    );
    expect(p).toMatchObject({
      status: "proposed",
      proposedMinor: 16_000,
      proposedBy: w.owner.userID,
      canDecide: false,
      canWithdraw: true,
    });
    // The proposer: refused, for approve and reject alike.
    expect(
      await outcomeOf(
        facilities.approvePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version, priceMinor: 16_000 },
          as(w.owner),
        ),
      ),
    ).toBe("facilities_price_change_self_approval");
    expect(
      await outcomeOf(
        facilities.rejectPriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version },
          as(w.owner),
        ),
      ),
    ).toBe("facilities_price_change_self_approval");
    // A support session can't decide, even for a different manager.
    expect(
      await outcomeOf(
        facilities.approvePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version, priceMinor: 16_000 },
          as(supportSession(second)),
        ),
      ),
    ).toBe("facilities_price_change_in_support_session");
    // Tampering: approving another price than the proposed one is refused.
    expect(
      await outcomeOf(
        facilities.approvePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version, priceMinor: 10_000 },
          as(second),
        ),
      ),
    ).toBe("facilities_price_change_mismatch");
    // A stale version is refused.
    expect(
      await outcomeOf(
        facilities.approvePriceChange(
          {
            idempotencyKey: idem(),
            suggestionId: s.id,
            version: p.version - 1,
            priceMinor: 16_000,
          },
          as(second),
        ),
      ),
    ).toBe("facilities_price_suggestion_changed_while_you_were");
    // A manager of another branch: not found.
    expect(
      await outcomeOf(
        facilities.approvePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version, priceMinor: 16_000 },
          as(elsewhere),
        ),
      ),
    ).toBe("facilities_price_suggestion_not_found");
    // Nothing changed so far.
    expect(await pitchPrice(w.owner, w.resources.pitch1)).toEqual(before);

    // A second manager approves exactly the proposed price: the off-peak price changes, peak stays.
    const key = idem();
    const ok = await facilities.approvePriceChange(
      { idempotencyKey: key, suggestionId: s.id, version: p.version, priceMinor: 16_000 },
      as(second),
    );
    expect(ok).toMatchObject({
      status: "applied",
      decidedBy: second.userID,
      proposedBy: w.owner.userID,
    });
    const after = await pitchPrice(w.owner, w.resources.pitch1);
    expect(after).toEqual({ price: 16_000, peak: 30_000, version: (before.version ?? 0) + 1 });
    // A replay of the same request answers the same and changes nothing twice.
    const replay = await facilities.approvePriceChange(
      { idempotencyKey: key, suggestionId: s.id, version: p.version, priceMinor: 16_000 },
      as(second),
    );
    expect(replay.id).toBe(ok.id);
    expect(await pitchPrice(w.owner, w.resources.pitch1)).toEqual(after);
    // A new request on the applied suggestion is refused.
    expect(
      await outcomeOf(
        facilities.approvePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: ok.version, priceMinor: 16_000 },
          as(second),
        ),
      ),
    ).toBe("facilities_price_suggestion_not_open");
    // The audit holds ids and numbers: before, after, who proposed. Never a name.
    const applied = events("price_change.applied");
    expect(applied).toHaveLength(1);
    expect(JSON.stringify(applied[0])).toContain("16000");
    expect(JSON.stringify(applied[0])).not.toContain("Olivia");
    // Put the price back for the tests below (as a manager edits it directly).
    await facilities.updateFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch1,
        version: after.version ?? 0,
        pricing: PRICING,
      },
      as(w.owner),
    );
  });

  it("a price changed since the suggestion refuses the proposal and the approval", async () => {
    const s = await openOne();
    const p = await facilities.proposePriceChange(
      { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor: 16_000 },
      as(w.owner),
    );
    const now = await pitchPrice(w.owner, w.resources.pitch1);
    await facilities.updateFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch1,
        version: now.version ?? 0,
        pricing: { ...PRICING, hourlyMinor: 21_000 },
      },
      as(w.owner),
    );
    expect(
      await outcomeOf(
        facilities.approvePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version, priceMinor: 16_000 },
          as(second),
        ),
      ),
    ).toBe("facilities_price_changed_since_suggestion");
    // The manager's own price stands.
    expect((await pitchPrice(w.owner, w.resources.pitch1)).price).toBe(21_000);
    // Withdrawn by the proposer (a second manager can't withdraw it), and the price restored.
    expect(
      await outcomeOf(
        facilities.withdrawPriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: p.version },
          as(second),
        ),
      ),
    ).toBe("facilities_price_change_not_proposer");
    const wd = await facilities.withdrawPriceChange(
      { idempotencyKey: idem(), suggestionId: s.id, version: p.version },
      as(w.owner),
    );
    expect(wd.status).toBe("withdrawn");
    const v = await pitchPrice(w.owner, w.resources.pitch1);
    await facilities.updateFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch1,
        version: v.version ?? 0,
        pricing: PRICING,
      },
      as(w.owner),
    );
  });

  it("reject by a second manager, dismiss an open one, and an expired one takes no proposal", async () => {
    const s = await openOne();
    const p = await facilities.proposePriceChange(
      { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor: 17_000 },
      as(w.owner),
    );
    const r = await facilities.rejectPriceChange(
      { idempotencyKey: idem(), suggestionId: s.id, version: p.version },
      as(second),
    );
    expect(r).toMatchObject({ status: "rejected", decidedBy: second.userID });
    expect((await pitchPrice(w.owner, w.resources.pitch1)).price).toBe(20_000);

    const d = await openOne();
    const dismissed = await facilities.dismissPriceSuggestion(
      { idempotencyKey: idem(), suggestionId: d.id, version: d.version },
      as(second),
    );
    expect(dismissed.status).toBe("dismissed");

    const e = await openOne();
    await withTenant(await getOrm(), w.owner, (em) =>
      em.nativeUpdate(
        PriceSuggestionRow,
        { id: e.id },
        { expiresAt: new Date(Date.now() - 60_000) },
      ),
    );
    expect(
      await outcomeOf(
        facilities.proposePriceChange(
          { idempotencyKey: idem(), suggestionId: e.id, version: e.version, priceMinor: 16_000 },
          as(w.owner),
        ),
      ),
    ).toBe("facilities_price_suggestion_expired");
    const live = await facilities.priceSuggestions({}, as(w.owner));
    expect(live.suggestions.some((x) => x.id === e.id)).toBe(false);
  });

  it("tenant isolation: another academy can't read or move a suggestion, and RLS hides the rows", async () => {
    const s = await openOne();
    const them = as(other.owner);
    expect(
      (await facilities.priceSuggestions({ show: "all" }, them)).suggestions.some(
        (x) => x.id === s.id,
      ),
    ).toBe(false);
    for (const call of [
      () =>
        facilities.proposePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor: 16_000 },
          them,
        ),
      () =>
        facilities.approvePriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor: 16_000 },
          them,
        ),
      () =>
        facilities.rejectPriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: s.version },
          them,
        ),
      () =>
        facilities.withdrawPriceChange(
          { idempotencyKey: idem(), suggestionId: s.id, version: s.version },
          them,
        ),
      () =>
        facilities.dismissPriceSuggestion(
          { idempotencyKey: idem(), suggestionId: s.id, version: s.version },
          them,
        ),
    ])
      expect(await outcomeOf(call())).toBe("facilities_price_suggestion_not_found");
    // Their own run never names this academy's spaces.
    const theirRun = await facilities.runPriceSuggestions({ idempotencyKey: idem() }, them);
    expect(theirRun.made.every((m) => m.spaceId !== w.resources.pitch1)).toBe(true);
    // RLS: read as the other academy, this academy's row is not there; still untouched.
    const seen = await withTenant(await getOrm(), other.owner, (em) =>
      em.count(PriceSuggestionRow, { id: s.id }),
    );
    expect(seen).toBe(0);
    const mine = await facilities.priceSuggestions({}, as(w.owner));
    expect(mine.suggestions.find((x) => x.id === s.id)?.status).toBe("open");
  });

  it("the database refuses a self-approved price change (second-person CHECK)", async () => {
    const s = await openOne();
    const p = await facilities.proposePriceChange(
      { idempotencyKey: idem(), suggestionId: s.id, version: s.version, priceMinor: 16_000 },
      as(w.owner),
    );
    await expect(
      withTenant(await getOrm(), w.owner, (em) =>
        em.nativeUpdate(
          PriceSuggestionRow,
          { id: p.id },
          {
            status: "applied",
            decidedBy: w.owner.userID,
            decidedAt: new Date(),
            appliedProfileVersion: 99,
          },
        ),
      ),
    ).rejects.toThrow();
    const still = await facilities.priceSuggestions({}, as(w.owner));
    expect(still.suggestions.find((x) => x.id === p.id)?.status).toBe("proposed");
  });
});
