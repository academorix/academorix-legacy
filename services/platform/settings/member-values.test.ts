import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { authAs, idem } from "../../lib/testing";
import { provisionAcademy } from "./test-fixtures";

/*
 * Spec 057 V.26: `memberValuesInternal` reads other members' per-tenant-user values in the
 * caller's own academy only (tenant from AuthData), resolved over the academy floor.
 */

type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;
let B: Academy;
const VIS = "privacy.profile.visibility";
const LB = "privacy.leaderboards";

beforeAll(async () => {
  A = await provisionAcademy("mva");
  B = await provisionAcademy("mvb");
});

describe("memberValuesInternal", () => {
  it("returns each member's effective value, the academy's for members who never chose", async () => {
    const parent = authAs({ tenantID: A.tenantId });
    const other = authAs({ tenantID: A.tenantId });
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: VIS, value: "private" },
      { authData: parent },
    );
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: LB, value: false },
      { authData: parent },
    );
    const out = await settings.memberValuesInternal(
      { keys: [VIS, LB], userIds: [parent.userID, other.userID] },
      { authData: A.owner },
    );
    expect(out.academy).toEqual({ [VIS]: "team", [LB]: true });
    expect(out.members[parent.userID]).toEqual({ [VIS]: "private", [LB]: false });
    expect(out.members[other.userID]).toEqual({ [VIS]: "team", [LB]: true });
  });

  it("isolation: another academy never sees A's member values", async () => {
    const parent = authAs({ tenantID: A.tenantId });
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: VIS, value: "private" },
      { authData: parent },
    );
    const out = await settings.memberValuesInternal(
      { keys: [VIS], userIds: [parent.userID] },
      { authData: B.owner },
    );
    expect(out.members[parent.userID]).toEqual({ [VIS]: "team" });
  });

  it("refuses keys that are not public per-member settings, and too many users", async () => {
    await expect(
      settings.memberValuesInternal(
        { keys: ["security.password.minLength"], userIds: [] },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      settings.memberValuesInternal(
        {
          keys: [VIS],
          userIds: Array.from({ length: 501 }, () => authAs({ tenantID: null }).userID),
        },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
