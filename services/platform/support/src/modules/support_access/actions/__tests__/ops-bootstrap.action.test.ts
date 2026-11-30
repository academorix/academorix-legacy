import { newPublicId, withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import { OperatorRosterChangeRow, OperatorRosterRow } from "../../../../database/entities/entities";
import {
  BOOTSTRAP_CAPABILITIES,
  BOOTSTRAP_REASON,
  applyOpsBootstrap,
  bootstrapIn,
  decideBootstrap,
  parseBootstrapEmails,
  writeBootstrap,
} from "../ops-bootstrap.action";
import { OPERATOR_ENROL_WINDOW_MS, assertRosterAuthority } from "../internal.action";
import { getOrm } from "../../../../database/orm";

/*
 * ACA-2142: the first operators come from the OpsBootstrapOperators secret, applied once on an empty roster; a request
 * with no caller can no longer add one. The roster is shared by every test of this service, so the bootstrap cases run
 * inside a transaction that empties the roster and is ROLLED BACK at the end (nothing a test does here is kept).
 */

const NOW = new Date("2026-11-24T12:00:00Z");
const u1 = newPublicId("user");
const u2 = newPublicId("user");
const found = (...ids: string[]) =>
  ids.map((userId, i) => ({ email: `op${i}@example.test`, userId }));

class Rollback extends Error {}
/** Run `fn` in a transaction that is ROLLED BACK at the end: nothing it writes is kept (the roster is shared). */
async function rolledBack<T>(
  fn: (em: Parameters<typeof bootstrapIn>[0]) => Promise<T>,
): Promise<T> {
  let out: T | undefined;
  await withGlobal(await getOrm(), async (em) => {
    out = await fn(em);
    throw new Rollback();
  }).catch((e) => {
    if (!(e instanceof Rollback)) throw e;
  });
  return out as T;
}

describe("parsing the secret", () => {
  it("takes up to five valid addresses, lower case, no duplicates, any separator", () => {
    expect(
      parseBootstrapEmails("A@x.test, b@x.test;b@x.test\nc@x.test  d@x.test e@x.test f@x.test"),
    ).toEqual(["a@x.test", "b@x.test", "c@x.test", "d@x.test", "e@x.test"]);
    expect(parseBootstrapEmails("not-an-address, @x.test, a@b, a@b@c.test")).toEqual([]);
    expect(parseBootstrapEmails("")).toEqual([]);
    expect(parseBootstrapEmails(undefined)).toEqual([]);
  });
});

describe("the decision (pure)", () => {
  it("applies only on an empty, never-used roster, to the verified accounts, once each", () => {
    expect(decideBootstrap({ rosterCount: 0, changeCount: 0 }, found(u1, u2))).toEqual({
      users: found(u1, u2),
    });
    expect(
      decideBootstrap({ rosterCount: 0, changeCount: 0 }, [...found(u1), ...found(u1)]),
    ).toEqual({
      users: found(u1),
    });
  });
  it("refuses a roster with anyone on it, and one that was ever used (everyone removed later)", () => {
    expect(decideBootstrap({ rosterCount: 1, changeCount: 1 }, found(u1))).toEqual({
      reason: "roster_not_empty",
    });
    expect(decideBootstrap({ rosterCount: 0, changeCount: 3 }, found(u1))).toEqual({
      reason: "roster_was_used",
    });
  });
  it("waits when no verified account exists yet (the cron tries again in 10 minutes)", () => {
    expect(decideBootstrap({ rosterCount: 0, changeCount: 0 }, [])).toEqual({
      reason: "no_account_yet",
    });
  });
});

describe("the writes and the whole step (rolled back)", () => {
  it("writes roster and support, a 7-day enrolment window and one trail row each", async () => {
    const r = await rolledBack(async (em) => {
      await writeBootstrap(em, found(u1, u2), NOW);
      return {
        rows: await em.find(OperatorRosterRow, { userId: { $in: [u1, u2] as never[] } }),
        trail: await em.find(OperatorRosterChangeRow, { userId: { $in: [u1, u2] as never[] } }),
      };
    });
    expect(r.rows.map((x) => x.userId).sort()).toEqual([u1, u2].sort());
    for (const row of r.rows) {
      expect(row.capabilities).toEqual([...BOOTSTRAP_CAPABILITIES]);
      expect(row.addedBy).toBeNull();
      expect(row.enrolUntil!.getTime()).toBe(NOW.getTime() + OPERATOR_ENROL_WINDOW_MS);
    }
    expect(r.trail).toHaveLength(2);
    expect(
      r.trail.every(
        (t) => t.change === "added" && t.changedBy === null && t.reason === BOOTSTRAP_REASON,
      ),
    ).toBe(true);
  });

  it("the whole step, run twice: the second run (the cron every 10 minutes) changes nothing", async () => {
    const r = await rolledBack(async (em) => {
      // Whatever the shared roster holds, make it a known state: one operator present.
      await writeBootstrap(em, found(u1), NOW);
      const first = await bootstrapIn(em, found(u2), NOW);
      return { first, u2Added: await em.count(OperatorRosterRow, { userId: u2 as never }) };
    });
    expect(r.first).toEqual({ applied: 0, reason: "roster_not_empty" });
    expect(r.u2Added).toBe(0);
  });

  it("applyOpsBootstrap is a no-op with the secret unset, and never asks identity", async () => {
    let asked = 0;
    const res = await applyOpsBootstrap({
      emails: [],
      resolve: async () => (asked++, []),
      now: () => NOW,
    });
    expect(res).toEqual({ applied: 0, reason: "unset" });
    expect(asked).toBe(0);
  });
});

describe("a request with no caller can no longer add an operator", () => {
  it("assertRosterAuthority refuses without a caller, whatever the roster holds", async () => {
    await expect(assertRosterAuthority()).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("addOperator and removeOperator with no caller are refused", async () => {
    await expect(
      support.addOperator({ userId: u1, reason: "no caller, was the old bootstrap" }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(support.removeOperator({ userId: u1, reason: "no caller" })).rejects.toMatchObject(
      { code: "permission_denied" },
    );
  });
});
