import { PLAN_LIMIT_FIELD } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { people, tenancy } from "~encore/clients";

import { buildWorld, draft, idem, type TestWorld } from "./testing";

/*
 * The Free plan's athlete limit (5, a hard stop) where athletes are created: the console
 * create flow, the CSV import (all or nothing) and reactivating an archived athlete. An
 * academy without a plan record (provisioned by us) has no limit.
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildWorld("plan");
  await tenancy.setAcademyPlan({ plan: "free", source: "self_serve" }, { authData: W.owner });
});

const create = () => people.createAthlete(draft(null) as never, { authData: W.owner });
const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

describe("Free plan: 5 athletes", () => {
  it("creates five, then refuses the sixth with an upgrade prompt", async () => {
    const made = [];
    for (let i = 0; i < 5; i++) made.push(await create());
    const e = await create().catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect((e as Error).message).toMatch(/Free plan includes 5 athletes\. Upgrade to add more/);
    expect(fields(e)).toEqual([{ field: PLAN_LIMIT_FIELD, message: "athletes" }]);

    // Archiving frees a place; reactivating needs one back.
    const first = made[0]!.athlete.id;
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: first, action: "archive", reason: "Moved away" } as never,
      { authData: W.owner },
    );
    const sixth = await create();
    const back = await people
      .setAthleteStatus({ idempotencyKey: idem(), id: first, action: "reactivate" } as never, {
        authData: W.owner,
      })
      .catch((x: unknown) => x);
    expect(fields(back)).toEqual([{ field: PLAN_LIMIT_FIELD, message: "athletes" }]);

    // The import is refused whole, before its first row.
    const csv = [
      "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email",
      "Rami,Farouk,2017-06-01,male,Dina,dina.plan@example.com",
    ].join("\n");
    const imp = await people
      .importAthletes({ idempotencyKey: idem(), csv, dryRun: false } as never, {
        authData: W.owner,
      })
      .catch((x: unknown) => x);
    expect(fields(imp)).toEqual([{ field: PLAN_LIMIT_FIELD, message: "athletes" }]);
    expect(sixth.athlete.status).toBe("active");
  });

  it("paid plans bill extra athletes instead of blocking", async () => {
    await tenancy.setAcademyPlan({ plan: "starter" }, { authData: W.owner });
    await expect(create()).resolves.toMatchObject({ athlete: { status: "active" } });
    await tenancy.setAcademyPlan({ plan: "free" }, { authData: W.owner });
  });

  it("an academy with no plan record has no limit", async () => {
    const other = await buildWorld("noplan");
    const made = [];
    for (let i = 0; i < 6; i++)
      made.push(await people.createAthlete(draft(null) as never, { authData: other.owner }));
    expect(made).toHaveLength(6);
  });
});
