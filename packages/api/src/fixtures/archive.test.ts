import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : `unknown: ${String(e)}`),
  );
let n = 0;
const key = () => `a${++n}`;

describe("archiveRecords", () => {
  it("requires a reason for athletes and archives them (enrollments end)", async () => {
    const c = await signedIn("reem@elite.academy");
    expect(
      await code(
        c.archiveRecords({ idempotencyKey: key(), resource: "athletes", ids: ["ath_adam"] }),
      ),
    ).toBe("invalid_argument");
    const r = await c.archiveRecords({
      idempotencyKey: key(),
      resource: "athletes",
      ids: ["ath_adam"],
      reason: "Moved abroad",
    });
    expect(r.archived).toEqual(["ath_adam"]);
    expect(c.world.athletes.find((a) => a.id === "ath_adam")!.status).toBe("archived");
  });

  it("refuses a team with athletes, archives an empty one, and is idempotent", async () => {
    const c = await signedIn("reem@elite.academy");
    const withKids = await c.archiveRecords({
      idempotencyKey: key(),
      resource: "teams",
      ids: ["tea_u10"],
    });
    expect(withKids.archived).toEqual([]);
    expect(withKids.failed[0]!.reason).toMatch(/enrolled — transfer them first/);

    const empty = c.world.teams.find(
      (t) =>
        t.status === "active" &&
        !c.world.enrollments.some((e) => e.teamId === t.id && e.endedOn === null),
    );
    if (empty) {
      const k = key();
      const a = await c.archiveRecords({ idempotencyKey: k, resource: "teams", ids: [empty.id] });
      const b = await c.archiveRecords({ idempotencyKey: k, resource: "teams", ids: [empty.id] });
      expect(a).toEqual(b);
      expect(a.archived).toEqual([empty.id]);
    }
  });

  it("refuses a branch that still has active teams", async () => {
    const c = await signedIn("reem@elite.academy");
    const r = await c.archiveRecords({
      idempotencyKey: key(),
      resource: "branches",
      ids: ["scp_downtown"],
    });
    expect(r.failed[0]!.reason).toMatch(/active team/);
  });

  it("archives business entities through the settings store", async () => {
    const c = await signedIn("reem@elite.academy");
    const r = await c.archiveRecords({
      idempotencyKey: key(),
      resource: "business-entities",
      ids: ["ent_elite_llc", "ent_missing"],
    });
    expect(r.archived).toEqual(["ent_elite_llc"]);
    expect(r.failed.map((f) => f.id)).toEqual(["ent_missing"]);
  });

  it("is owner/admin only for structure and rejects unknown resources", async () => {
    const c = await signedIn("hessa@elite.academy");
    expect(
      await code(c.archiveRecords({ idempotencyKey: key(), resource: "teams", ids: ["tea_u10"] })),
    ).toBe("permission_denied");
    expect(
      await code(
        c.archiveRecords({ idempotencyKey: key(), resource: "invoices" as never, ids: ["x"] }),
      ),
    ).toBe("invalid_argument");
  });
});
