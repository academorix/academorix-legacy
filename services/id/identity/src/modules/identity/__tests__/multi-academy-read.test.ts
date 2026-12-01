import { describe, expect, it } from "vitest";

import {
  MULTI_ACADEMY_MAX_USERS,
  MULTI_ACADEMY_READS_AT_ONCE,
  multiAcademyAmong,
} from "../actions/multi-academy-read";

/*
 * ACA-2630 r8 (batched-delivery): `multiAcademyMembers` reads each user's memberships as that user
 * (RLS), once per user. Pure: no Encore, no database; the read is a counting fake, so the bounds
 * are asserted as work done (reads, reads in flight), never as wall-clock time.
 */

const HERE = "ten_here";
const ELSEWHERE = "ten_elsewhere";

/** A fake membership read: counts calls and the most in flight at once, answers after a tick. */
function countingReader(memberships: (userId: string) => string[]) {
  const calls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const read = async (userId: string) => {
    calls.push(userId);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight--;
    return memberships(userId).map((tenantId) => ({ tenantId }));
  };
  return { read, calls, maxInFlight: () => maxInFlight };
}

const users = (n: number) =>
  Array.from({ length: n }, (_, i) => `usr_${String(i).padStart(3, "0")}`);

describe("multi-academy members, read per user at a bounded pace (ACA-2630 r8)", () => {
  it("a hand-off claim of 25: one read per user, eight in flight at most, never one at a time", async () => {
    const ids = users(25);
    const r = countingReader(() => [HERE, ELSEWHERE]);
    const out = await multiAcademyAmong(ids, HERE, r.read);
    expect(r.calls).toHaveLength(25);
    expect(new Set(r.calls).size).toBe(25);
    expect(r.maxInFlight()).toBe(MULTI_ACADEMY_READS_AT_ONCE);
    expect(MULTI_ACADEMY_READS_AT_ONCE).toBeGreaterThan(1);
    expect(out).toEqual(ids);
  });

  it("answers only members of two or more academies, one of them the caller's, in the asked order", async () => {
    const ids = ["usr_a", "usr_b", "usr_c", "usr_d", "usr_e"];
    const of: Record<string, string[]> = {
      usr_a: [HERE, ELSEWHERE], // two, one here: yes
      usr_b: [HERE], // one academy: no
      usr_c: [ELSEWHERE, "ten_third"], // two, none here: no
      usr_d: [], // none: no
      usr_e: [ELSEWHERE, HERE, "ten_third"], // three, one here: yes
    };
    const r = countingReader((u) => of[u] ?? []);
    expect(await multiAcademyAmong(ids, HERE, r.read)).toEqual(["usr_a", "usr_e"]);
    expect(r.calls).toHaveLength(5);
  });

  it("reads each distinct user once and at most 100 users a call", async () => {
    const ids = users(130);
    const r = countingReader(() => [HERE, ELSEWHERE]);
    const out = await multiAcademyAmong([...ids, ...ids.slice(0, 10)], HERE, r.read);
    expect(r.calls).toHaveLength(MULTI_ACADEMY_MAX_USERS);
    expect(r.calls).toEqual(expect.arrayContaining(ids.slice(0, MULTI_ACADEMY_MAX_USERS)));
    expect(out).toEqual(ids.slice(0, MULTI_ACADEMY_MAX_USERS));
  });

  it("fewer users than the pace: one read each, no idle readers", async () => {
    const r = countingReader(() => [HERE, ELSEWHERE]);
    expect(await multiAcademyAmong(["usr_x", "usr_y"], HERE, r.read)).toEqual(["usr_x", "usr_y"]);
    expect(r.calls).toEqual(["usr_x", "usr_y"]);
    expect(r.maxInFlight()).toBe(2);
    const none = countingReader(() => []);
    expect(await multiAcademyAmong([], HERE, none.read)).toEqual([]);
    expect(none.calls).toHaveLength(0);
  });

  it("a failed read fails the call, as before, and no further read starts", async () => {
    const ids = users(40);
    const calls: string[] = [];
    const read = async (userId: string) => {
      calls.push(userId);
      await new Promise((r) => setTimeout(r, 1));
      if (userId === "usr_003") throw new Error("database unavailable");
      return [{ tenantId: HERE }, { tenantId: ELSEWHERE }];
    };
    await expect(multiAcademyAmong(ids, HERE, read)).rejects.toThrow("database unavailable");
    // The reads already in flight finish; none is started after the failure.
    const settled = calls.length;
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.length).toBe(settled);
    expect(calls.length).toBeLessThan(ids.length);
  });
});
