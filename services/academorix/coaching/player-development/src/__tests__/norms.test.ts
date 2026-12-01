import { beforeAll, describe, expect, it } from "vitest";
import { player_development as development } from "~encore/clients";

import { idem } from "#lib/testing";
import { code, devWorld, type DevWorld } from "./test-world";

/* Tenant-editable norm tables (row 2.34): owners / admins replace coded rows; other tenants
 * and the coded table stay untouched; an empty save resets. */

let A: DevWorld;
let B: DevWorld;

beforeAll(async () => {
  A = await devWorld("norma");
  B = await devWorld("normb");
});

const boys12 = {
  testKey: "sprint_20m",
  gender: "male",
  age: 12,
  p10: 5,
  p25: 4.5,
  p50: 4,
  p75: 3.5,
  p90: 3,
};

const save = (rows: (typeof boys12)[], who = A.owner) =>
  development.saveNormTable(
    { idempotencyKey: idem(), testKey: "sprint_20m", rows },
    { authData: who },
  );

describe("norm tables", () => {
  it("only owners / admins edit; coaches and families can't", async () => {
    expect(await code(save([boys12], A.coach))).toBe("permission_denied");
    expect(await code(save([boys12], A.guardian))).toBe("permission_denied");
    const coded = await development.normTable({ testKey: "sprint_20m" }, { authData: A.coach });
    expect(coded.custom).toBe(false);
    expect(coded.canEdit).toBe(false);
  });

  it("rejects rows that don't improve towards P90", async () => {
    expect(await code(save([{ ...boys12, p10: 3, p90: 5 }]))).toBe("invalid_argument");
    expect(await code(save([{ ...boys12, age: 30 }]))).toBe("invalid_argument");
  });

  it("saves the academy's rows, isolates them per tenant, and resets", async () => {
    const out = await save([boys12]);
    expect(out.custom).toBe(true);
    expect(out.canEdit).toBe(true);
    expect(out.rows).toHaveLength(24);
    expect(out.rows.find((r) => r.gender === "male" && r.age === 12)?.p50).toBe(4);

    const seen = await development.normTable({ testKey: "sprint_20m" }, { authData: A.guardian });
    expect(seen.custom).toBe(true);
    const other = await development.normTable({ testKey: "sprint_20m" }, { authData: B.owner });
    expect(other.custom).toBe(false);
    expect(other.rows.find((r) => r.gender === "male" && r.age === 12)?.p50).not.toBe(4);

    const reset = await save([]);
    expect(reset.custom).toBe(false);
  });
});
