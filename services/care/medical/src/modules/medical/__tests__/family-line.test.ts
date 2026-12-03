import { describe, expect, it } from "vitest";

import {
  OPENING_GAP_SECONDS,
  openingKey,
  recordMedicalRead,
  type OpeningKey,
  type OpeningMarks,
} from "../functions/family-line.function";

/*
 * ACA-3500 (f3): the family's "Who viewed" line is one per viewer, per card, per opening; the audit
 * chain keeps `record.viewed` for every read. The card screen refreshes every 60 s.
 */

/** A sliding marker with its own clock, like the cache keyspace (expiry reset on every touch). */
function fakeMarks() {
  let now = 0;
  const until = new Map<string, number>();
  const id = (k: OpeningKey) => JSON.stringify(k);
  const marks: OpeningMarks = {
    async touch(k) {
      const open = (until.get(id(k)) ?? -1) > now;
      until.set(id(k), now + OPENING_GAP_SECONDS * 1000);
      return open;
    },
    async forget(k) {
      until.delete(id(k));
    },
  };
  return { marks, wait: (ms: number) => (now += ms) };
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
    reasonCode: "emergency",
    ...over,
  });

describe("recordMedicalRead (ACA-3500 f3)", () => {
  it("5 refreshes in one opening: 1 family line, 5 audit rows", async () => {
    const { marks, wait } = fakeMarks();
    const { rows, trail: t } = trail();
    for (let i = 0; i < 5; i++) {
      await recordMedicalRead(t, marks, read(), true);
      wait(60_000);
    }
    expect(rows).toEqual({ audit: 5, family: 1 });
  });

  it("keeps one line for an opening held open much longer than the gap (sliding)", async () => {
    const { marks, wait } = fakeMarks();
    const { rows, trail: t } = trail();
    for (let i = 0; i < 60; i++) {
      await recordMedicalRead(t, marks, read(), true);
      wait(60_000);
    }
    expect(rows).toEqual({ audit: 60, family: 1 });
  });

  it("a new opening (after a gap longer than OPENING_GAP_SECONDS) writes a new family line", async () => {
    const { marks, wait } = fakeMarks();
    const { rows, trail: t } = trail();
    await recordMedicalRead(t, marks, read(), true);
    wait(60_000);
    await recordMedicalRead(t, marks, read(), true);
    wait(OPENING_GAP_SECONDS * 1000 + 1);
    await recordMedicalRead(t, marks, read(), true);
    expect(rows).toEqual({ audit: 3, family: 2 });
  });

  it("another viewer, child, record, session or reason is its own opening", async () => {
    const { marks } = fakeMarks();
    const { rows, trail: t } = trail();
    await recordMedicalRead(t, marks, read(), true);
    await recordMedicalRead(t, marks, read({ actorUserId: "usr_other" }), true);
    await recordMedicalRead(t, marks, read({ athleteId: "ath_2" }), true);
    await recordMedicalRead(t, marks, read({ target: "medical_profile" }), true);
    await recordMedicalRead(t, marks, read({ eventId: "evt_1" }), true);
    await recordMedicalRead(t, marks, read({ reasonCode: "treatment" }), true);
    await recordMedicalRead(t, marks, read({ basis: "on_duty", reasonCode: null }), true);
    expect(rows).toEqual({ audit: 7, family: 7 });
  });

  it("the on-duty coach gets one line per session window", async () => {
    const { marks, wait } = fakeMarks();
    const { rows, trail: t } = trail();
    const duty = (eventId: string) =>
      read({ actorUserId: "usr_coach", basis: "on_duty", reasonCode: null, eventId });
    for (let i = 0; i < 5; i++) {
      await recordMedicalRead(t, marks, duty("evt_a"), true);
      wait(60_000);
    }
    await recordMedicalRead(t, marks, duty("evt_b"), true);
    expect(rows).toEqual({ audit: 6, family: 2 });
  });

  it("a read the family does not see is audited only and opens nothing", async () => {
    const { marks } = fakeMarks();
    const { rows, trail: t } = trail();
    await recordMedicalRead(t, marks, read(), false);
    await recordMedicalRead(t, marks, read(), true);
    expect(rows).toEqual({ audit: 2, family: 1 });
  });

  it("writes the line when the marker cannot be read (fails towards the family seeing more)", async () => {
    const { rows, trail: t } = trail();
    const broken: OpeningMarks = {
      touch: async () => {
        throw new Error("cache down");
      },
      forget: async () => undefined,
    };
    for (let i = 0; i < 3; i++) await recordMedicalRead(t, broken, read(), true);
    expect(rows).toEqual({ audit: 3, family: 3 });
  });

  it("drops the marker when the family line fails, so the next read writes it", async () => {
    const { marks } = fakeMarks();
    const rows = { audit: 0, family: 0 };
    let fail = true;
    const flaky = {
      audit: async () => void rows.audit++,
      familyLine: async () => {
        if (fail) throw new Error("publish failed");
        rows.family++;
      },
    };
    await expect(recordMedicalRead(flaky, marks, read(), true)).rejects.toThrow("publish failed");
    fail = false;
    await recordMedicalRead(flaky, marks, read(), true);
    expect(rows).toEqual({ audit: 2, family: 1 });
  });

  it("the audit record is written before anything else, and a failed audit writes no line", async () => {
    const { marks } = fakeMarks();
    let family = 0;
    const t = {
      audit: async () => {
        throw new Error("audit down");
      },
      familyLine: async () => void family++,
    };
    await expect(recordMedicalRead(t, marks, read(), true)).rejects.toThrow("audit down");
    expect(family).toBe(0);
  });

  it("the key holds ids and fixed words only", () => {
    expect(read({ eventId: null, reasonCode: null })).toEqual({
      tenant: "ten_1",
      actor: "usr_staff",
      athlete: "ath_1",
      target: "medical_card",
      event: "-",
      reason: "medical_staff.-",
    });
  });
});
