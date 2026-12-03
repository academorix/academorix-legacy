import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant } from "#lib/testing";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * ACA-3192: `GET /safety/credentials` is the Staff credentials page's data (every staff member's
 * credentials, issuer and the last 4 of a reference). It answers only a caller who may open that
 * page, by the same console-area rule the console's nav and route gate read: `safety.manage`, or
 * `reception.checkin` (the front desk, a head coach; board SafetyMapP1). Before, any console role
 * read it (`console.access` only): a coach, finance, medical staff.
 */

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("credboard");
});

const board = (as: AuthData) => code(safety.credentialBoard({ authData: as }));
const as = (role: string) =>
  authAs({ tenantID: w.tenantId, grants: [grant(role, w.rootPath)], name: `A ${role}` });

describe("who reads the staff credential board", () => {
  it("the page's roles: owner, admin, branch manager, front desk, head coach", async () => {
    expect(await board(w.owner)).toBe("ok");
    expect(await board(w.admin)).toBe("ok");
    expect(await board(w.frontDesk)).toBe("ok");
    expect(await board(as("branch_manager"))).toBe("ok");
    expect(await board(w.headCoach)).toBe("ok");
  });

  it("no other console role: coach, finance, medical staff", async () => {
    expect(await board(w.coach)).toBe("permission_denied");
    expect(await board(as("finance"))).toBe("permission_denied");
    expect(await board(w.medic)).toBe("permission_denied");
  });

  it("nobody outside the console: the DSL rota by its role alone, a guardian, an athlete", async () => {
    expect(await board(w.dsl)).toBe("permission_denied");
    expect(await board(w.guardian)).toBe("permission_denied");
    expect(await board(w.teen)).toBe("permission_denied");
  });

  it("the refusal is the stable missing_permission code, with no row in it", async () => {
    await expect(safety.credentialBoard({ authData: w.coach })).rejects.toMatchObject({
      code: "permission_denied",
      details: { fields: [{ field: "code", message: "missing_permission" }] },
    });
  });
});
