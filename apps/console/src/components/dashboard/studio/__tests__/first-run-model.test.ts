import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  checklistRead,
  familiesToChaseRead,
  firstRunOpen,
  getAppsRead,
  latchFirstRun,
  resumeRead,
  type FirstRunRead,
} from "../first-run-model";

const OUT: FirstRunRead = { settled: false, show: false };
const YES: FirstRunRead = { settled: true, show: true };
const NO: FirstRunRead = { settled: true, show: false };

describe("first-run cards: the body waits, then decides once (no layout shift)", () => {
  const base = { homeReady: true, settingsSettled: true, waited: false };

  it("holds the body while the role home's boot holds it", () => {
    assert.equal(firstRunOpen({ ...base, homeReady: false, reads: [YES] }), false);
    assert.equal(firstRunOpen({ ...base, homeReady: false, reads: [YES], waited: true }), false);
  });

  it("holds the body while any card's read, or the person's layout, is out", () => {
    assert.equal(firstRunOpen({ ...base, reads: [YES, OUT] }), false);
    assert.equal(firstRunOpen({ ...base, reads: [YES, NO], settingsSettled: false }), false);
    assert.equal(firstRunOpen({ ...base, reads: [YES, NO] }), true);
    assert.equal(firstRunOpen({ ...base, reads: [] }), true);
  });

  it("opens when the boot wait ran out, whatever is still out", () => {
    assert.equal(
      firstRunOpen({ ...base, reads: [OUT], settingsSettled: false, waited: true }),
      true,
    );
  });

  it("decides nothing before the body opens", () => {
    assert.equal(latchFirstRun(null, false, [{ id: "a", read: YES }]), null);
  });

  it("decides each card at the moment the body opens: answered and there, or absent", () => {
    const d = latchFirstRun(null, true, [
      { id: "shown", read: YES },
      { id: "nothing", read: NO },
      // Still out when the wait ran out: absent for the visit, never a skeleton that collapses.
      { id: "late", read: { settled: false, show: true } },
    ]);
    assert.deepEqual(d, { shown: true, nothing: false, late: false });
  });

  it("keeps the decision: a later answer never adds or removes a painted card", () => {
    const first = latchFirstRun(null, true, [
      { id: "a", read: YES },
      { id: "b", read: OUT },
    ]);
    assert.ok(first);
    const later = latchFirstRun(first, true, [
      { id: "a", read: NO },
      { id: "b", read: YES },
    ]);
    assert.equal(later, first);
    assert.deepEqual(later, { a: true, b: false });
  });
});

describe("families to chase", () => {
  it("is for guardians.manage only, decided at once for anyone else", () => {
    assert.deepEqual(
      familiesToChaseRead({ allowed: false, invites: undefined, failed: false }),
      NO,
    );
  });
  it("waits for the list; there only with someone to chase (or to say it failed)", () => {
    assert.deepEqual(
      familiesToChaseRead({ allowed: true, invites: undefined, failed: false }),
      OUT,
    );
    assert.deepEqual(familiesToChaseRead({ allowed: true, invites: 0, failed: false }), NO);
    assert.deepEqual(familiesToChaseRead({ allowed: true, invites: 2, failed: false }), YES);
    assert.deepEqual(familiesToChaseRead({ allowed: true, invites: undefined, failed: true }), YES);
  });
});

describe("get the apps", () => {
  const base = {
    elsewhere: false,
    dismissalsReady: true,
    dismissed: false,
    historyPending: false,
    signedInOnApp: false,
  };
  it("never in the desktop app or a phone's browser", () => {
    assert.deepEqual(getAppsRead({ ...base, elsewhere: true, dismissalsReady: false }), NO);
  });
  it("waits for the dismissals and the sign-in history", () => {
    assert.deepEqual(getAppsRead({ ...base, dismissalsReady: false }), OUT);
    assert.deepEqual(getAppsRead({ ...base, historyPending: true }), OUT);
  });
  it("dismissed, or signed in on the app: absent; else there", () => {
    assert.deepEqual(getAppsRead({ ...base, dismissed: true, historyPending: true }), NO);
    assert.deepEqual(getAppsRead({ ...base, signedInOnApp: true }), NO);
    assert.deepEqual(getAppsRead(base), YES);
  });
});

describe("the first-run checklist", () => {
  const base = {
    canManage: true,
    tenantId: "ten_1",
    welcome: false,
    planStatus: "trialing" as string | null | undefined,
    planSettled: true,
    dismissalsReady: true,
    dismissed: false,
    readiness: true,
    readinessSettled: true,
  };
  it("not for those who do not manage the academy", () => {
    assert.deepEqual(checklistRead({ ...base, canManage: false, planSettled: false }), NO);
  });
  it("waits for the plan, then shows only on the trial (or right after sign-up)", () => {
    assert.deepEqual(checklistRead({ ...base, planStatus: undefined, planSettled: false }), OUT);
    assert.deepEqual(checklistRead({ ...base, planStatus: null }), NO);
    assert.deepEqual(checklistRead({ ...base, planStatus: "active" }), NO);
    assert.deepEqual(checklistRead({ ...base, welcome: true, planStatus: "active" }), YES);
  });
  it("on ?welcome=1 still waits for the plan: the card draws its limits and usage", () => {
    assert.deepEqual(
      checklistRead({ ...base, welcome: true, planStatus: undefined, planSettled: false }),
      OUT,
    );
    // A failed plan read is an answer: the card paints without the plan lines, once.
    assert.deepEqual(
      checklistRead({ ...base, welcome: true, planStatus: undefined, planSettled: true }),
      YES,
    );
  });
  it("waits for the dismissals and the readiness list it is drawn from", () => {
    assert.deepEqual(checklistRead({ ...base, dismissalsReady: false }), OUT);
    assert.deepEqual(checklistRead({ ...base, dismissed: true, readinessSettled: false }), NO);
    assert.deepEqual(checklistRead({ ...base, readiness: false, readinessSettled: false }), OUT);
    // The list failed: no half-ticked card.
    assert.deepEqual(checklistRead({ ...base, readiness: false }), NO);
    assert.deepEqual(checklistRead(base), YES);
  });
});

describe("the resume card", () => {
  const base = {
    summarySettled: true,
    rows: 0,
    reminderAsked: false,
    securitySettled: true,
    enrolled: false,
  };
  it("waits for the summary", () => {
    assert.deepEqual(resumeRead({ ...base, summarySettled: false, rows: 1 }), OUT);
  });
  it("a journey left open, no security step put off: there, whatever security says", () => {
    assert.deepEqual(resumeRead({ ...base, rows: 1, securitySettled: false }), YES);
  });
  it("a journey left open and a security step put off: waits for the security read", () => {
    // The read decides the reminder row and the step's count: never painted on a guess.
    assert.deepEqual(
      resumeRead({ ...base, rows: 1, reminderAsked: true, securitySettled: false }),
      OUT,
    );
    assert.deepEqual(resumeRead({ ...base, rows: 1, reminderAsked: true }), YES);
    assert.deepEqual(resumeRead({ ...base, rows: 1, reminderAsked: true, enrolled: true }), YES);
  });
  it("a security step put off: waits for the security read, absent once enrolled", () => {
    assert.deepEqual(resumeRead({ ...base, reminderAsked: true, securitySettled: false }), OUT);
    assert.deepEqual(resumeRead({ ...base, reminderAsked: true, enrolled: true }), NO);
    assert.deepEqual(resumeRead({ ...base, reminderAsked: true }), YES);
    assert.deepEqual(resumeRead(base), NO);
  });
});
