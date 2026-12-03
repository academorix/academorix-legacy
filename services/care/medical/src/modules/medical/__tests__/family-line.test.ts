import { describe, expect, it } from "vitest";

import {
  OPENING_CAP_SECONDS,
  OPENING_GAP_SECONDS,
  openingKey,
  recordMedicalRead,
  type OpeningKey,
  type OpeningMarks,
} from "../functions/family-line.function";

/*
 * ACA-3500 (f3): the family's "Who viewed" line is one per viewer, per card, per opening; the audit
 * chain keeps `record.viewed` for every read. The card screen refreshes every 60 s. An opening
 * lasts at most 30 minutes (f4).
 */

/**
 * A sliding marker with its own clock, like the cache keyspace: the expiry is reset on every touch
 * and the value is the opening's start. The reads pass the same clock (`now`).
 */
function fakeMarks() {
  let clock = 1_700_000_000_000;
  const marks_ = new Map<string, { until: number; started: number }>();
  const id = (k: OpeningKey) => JSON.stringify(k);
  const marks: OpeningMarks = {
    async touch(k, now) {
      const m = marks_.get(id(k));
      const open = m !== undefined && m.until > now;
      marks_.set(id(k), {
        until: now + OPENING_GAP_SECONDS * 1000,
        started: open ? m.started : now,
      });
      return open ? m.started : null;
    },
    async restart(k, now) {
      marks_.set(id(k), { until: now + OPENING_GAP_SECONDS * 1000, started: now });
    },
    async forget(k) {
      marks_.delete(id(k));
    },
  };
  return { marks, wait: (ms: number) => (clock += ms), now: () => clock };
}

function trail() {
  const rows = { audit: 0, family: 0 };
  return {
    rows,
    trail: {
      audit: async () => void rows.audit++,
      familyLine: async () => void rows.family++,
    },
  };
}

const read = (over: Partial<Parameters<typeof openingKey>[0]> = {}) =>
  openingKey({
    tenantId: "ten_1",
    actorUserId: "usr_staff",
    athleteId: "ath_1",
    target: "medical_card",
    eventId: null,
    basis: "medical_staff",
    reasonKind: "emergency",
    ...over,
  });

describe("recordMedicalRead (ACA-3500 f3)", () => {
  it("5 refreshes in one opening: 1 family line, 5 audit rows", async () => {
    const { marks, wait, now } = fakeMarks();
    const { rows, trail: t } = trail();
    for (let i = 0; i < 5; i++) {
      await recordMedicalRead(t, marks, read(), true, now());
      wait(60_000);
    }
    expect(rows).toEqual({ audit: 5, family: 1 });
  });

  it("keeps one line for an opening held open much longer than the gap (sliding)", async () => {
    const { marks, wait, now } = fakeMarks();
    const { rows, trail: t } = trail();
    for (let i = 0; i < 30; i++) {
      await recordMedicalRead(t, marks, read(), true, now());
      wait(60_000);
    }
    expect(rows).toEqual({ audit: 30, family: 1 });
  });

  it("a card kept open longer than 30 minutes starts a new family line (f4 cap)", async () => {
    const { marks, wait, now } = fakeMarks();
    const { rows, trail: t } = trail();
    // One read a minute for an hour: lines at 0 and 30 minutes.
    for (let i = 0; i < 60; i++) {
      await recordMedicalRead(t, marks, read(), true, now());
      wait(60_000);
    }
    expect(rows).toEqual({ audit: 60, family: 2 });
  });

  it("caps an opening at exactly OPENING_CAP_SECONDS, the gap still applying inside it", async () => {
    const { marks, wait, now } = fakeMarks();
    const { rows, trail: t } = trail();
    const cap = OPENING_CAP_SECONDS * 1000;
    await recordMedicalRead(t, marks, read(), true, now()); // line 1 at 0
    // Refreshes every 2 minutes (inside the 150 s gap) up to just under the cap: no new line.
    while (now() + 120_000 < cap + 1_700_000_000_000) {
      wait(120_000);
      await recordMedicalRead(t, marks, read(), true, now());
    }
    expect(rows.family).toBe(1);
    wait(1_700_000_000_000 + cap - now()); // exactly 30 minutes after the start
    await recordMedicalRead(t, marks, read(), true, now()); // line 2: a new opening
    wait(60_000);
    await recordMedicalRead(t, marks, read(), true, now()); // inside the new opening
    expect(rows.family).toBe(2);
    // A gap inside the new opening still closes it before the cap.
    wait(OPENING_GAP_SECONDS * 1000 + 1);
    await recordMedicalRead(t, marks, read(), true, now());
    expect(rows.family).toBe(3);
  });

  it("three hours of refreshes: one line per 30 minutes, every read audited", async () => {
    const { marks, wait, now } = fakeMarks();
    const { rows, trail: t } = trail();
    for (let i = 0; i < 180; i++) {
      await recordMedicalRead(t, marks, read(), true, now());
      wait(60_000);
    }
    expect(rows).toEqual({ audit: 180, family: 6 });
  });

  it("a marker start in the future, or a failed restart, writes the line", async () => {
    const { rows, trail: t } = trail();
    const future: OpeningMarks = {
      touch: async (_k, now) => now + 60_000,
      restart: async () => undefined,
      forget: async () => undefined,
    };
    await recordMedicalRead(t, future, read(), true, 1_000);
    const stuck: OpeningMarks = {
      touch: async () => 0,
      restart: async () => {
        throw new Error("cache down");
      },
      forget: async () => undefined,
    };
    await recordMedicalRead(t, stuck, read(), true, OPENING_CAP_SECONDS * 1000);
    expect(rows).toEqual({ audit: 2, family: 2 });
  });

  it("a new opening (after a gap longer than OPENING_GAP_SECONDS) writes a new family line", async () => {
    const { marks, wait, now } = fakeMarks();
    const { rows, trail: t } = trail();
    await recordMedicalRead(t, marks, read(), true, now());
    wait(60_000);
    await recordMedicalRead(t, marks, read(), true, now());
    wait(OPENING_GAP_SECONDS * 1000 + 1);
    await recordMedicalRead(t, marks, read(), true, now());
    expect(rows).toEqual({ audit: 3, family: 2 });
  });

  it("another viewer, child, record, session or reason is its own opening", async () => {
    const { marks, now } = fakeMarks();
    const { rows, trail: t } = trail();
    await recordMedicalRead(t, marks, read(), true, now());
    await recordMedicalRead(t, marks, read({ actorUserId: "usr_other" }), true, now());
    await recordMedicalRead(t, marks, read({ athleteId: "ath_2" }), true, now());
    await recordMedicalRead(t, marks, read({ target: "medical_profile" }), true, now());
    await recordMedicalRead(t, marks, read({ eventId: "evt_1" }), true, now());
    await recordMedicalRead(t, marks, read({ reasonKind: "treatment" }), true, now());
    await recordMedicalRead(t, marks, read({ basis: "on_duty", reasonKind: null }), true, now());
    expect(rows).toEqual({ audit: 7, family: 7 });
  });

  it("the on-duty coach gets one line per session window", async () => {
    const { marks, wait, now } = fakeMarks();
    const { rows, trail: t } = trail();
    const duty = (eventId: string) =>
      read({ actorUserId: "usr_coach", basis: "on_duty", reasonKind: null, eventId });
    for (let i = 0; i < 5; i++) {
      await recordMedicalRead(t, marks, duty("evt_a"), true, now());
      wait(60_000);
    }
    await recordMedicalRead(t, marks, duty("evt_b"), true, now());
    expect(rows).toEqual({ audit: 6, family: 2 });
  });

  it("a read the family does not see is audited only and opens nothing", async () => {
    const { marks, now } = fakeMarks();
    const { rows, trail: t } = trail();
    await recordMedicalRead(t, marks, read(), false, now());
    await recordMedicalRead(t, marks, read(), true, now());
    expect(rows).toEqual({ audit: 2, family: 1 });
  });

  it("writes the line when the marker cannot be read (fails towards the family seeing more)", async () => {
    const { rows, trail: t } = trail();
    const broken: OpeningMarks = {
      touch: async () => {
        throw new Error("cache down");
      },
      restart: async () => undefined,
      forget: async () => undefined,
    };
    for (let i = 0; i < 3; i++) await recordMedicalRead(t, broken, read(), true);
    expect(rows).toEqual({ audit: 3, family: 3 });
  });

  it("drops the marker when the family line fails, so the next read writes it", async () => {
    const { marks, now } = fakeMarks();
    const rows = { audit: 0, family: 0 };
    let fail = true;
    const flaky = {
      audit: async () => void rows.audit++,
      familyLine: async () => {
        if (fail) throw new Error("publish failed");
        rows.family++;
      },
    };
    await expect(recordMedicalRead(flaky, marks, read(), true, now())).rejects.toThrow(
      "publish failed",
    );
    fail = false;
    await recordMedicalRead(flaky, marks, read(), true, now());
    expect(rows).toEqual({ audit: 2, family: 1 });
  });

  it("the audit record is written before anything else, and a failed audit writes no line", async () => {
    const { marks, now } = fakeMarks();
    let family = 0;
    const t = {
      audit: async () => {
        throw new Error("audit down");
      },
      familyLine: async () => void family++,
    };
    await expect(recordMedicalRead(t, marks, read(), true, now())).rejects.toThrow("audit down");
    expect(family).toBe(0);
  });

  it("the key holds ids and fixed words only", () => {
    expect(read({ eventId: null, reasonKind: null })).toEqual({
      tenant: "ten_1",
      actor: "usr_staff",
      athlete: "ath_1",
      target: "medical_card",
      event: "-",
      reason: "medical_staff.-",
    });
  });
});
