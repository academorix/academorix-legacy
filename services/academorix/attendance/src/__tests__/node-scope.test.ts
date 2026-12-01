import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance, tenancy } from "~encore/clients";

import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { opsWorld, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";

/*
 * Check-in credentials on their own node (ACA-2649, CTO 28 Nov). A credential opens every
 * branch's gates, so it is the academy root's: a branch manager on North (reception.checkin on
 * North only) neither issues one nor changes one; a change to an existing credential is
 * not_found and writes nothing. The academy's desk (reception.checkin on the root) still does.
 */
const band = () => `04${Math.random().toString(16).slice(2, 12).toUpperCase()}`;

describe("credentials: a North branch grant never writes the academy's credentials", () => {
  let A: OpsWorld;
  let north: ReturnType<typeof authAs>;
  let holder: string;
  let credentialId: string;

  beforeAll(async () => {
    A = await opsWorld("cknode");
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "North" },
      { authData: A.owner },
    );
    north = authAs({
      tenantID: A.tenantId,
      userID: newPublicId("user"),
      grants: [grant("branch_manager", node.path)],
    });
    // A staff holder: staff ids are checked by their prefix only (credentials.ts checkHolder).
    holder = newPublicId("staff");
    credentialId = (
      await attendance.issueCredential(
        { idempotencyKey: idem(), uid: band(), kind: "nfc", holderKind: "staff", holderId: holder },
        { authData: A.frontDesk },
      )
    ).id;
  });

  /** The credential's status as the academy's desk reads it. */
  const statusOf = async (id: string) =>
    (
      await attendance.listCredentials({ holderId: holder }, { authData: A.frontDesk })
    ).credentials.find((c) => c.id === id)?.status ?? null;

  it("issuing at the academy root is refused to a North branch manager", async () => {
    await expect(
      attendance.issueCredential(
        { idempotencyKey: idem(), uid: band(), kind: "nfc", holderKind: "staff", holderId: holder },
        { authData: north },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("a North branch manager revoking the academy's credential: not_found, nothing written", async () => {
    await expect(
      attendance.revokeCredential(
        { idempotencyKey: idem(), id: credentialId },
        { authData: north },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      attendance.activateCredential(
        { idempotencyKey: idem(), id: credentialId },
        { authData: north },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await statusOf(credentialId)).toBe("issued");
  });

  it("the academy's desk (reception.checkin on the root) still changes it", async () => {
    const c = await attendance.activateCredential(
      { idempotencyKey: idem(), id: credentialId },
      { authData: A.frontDesk },
    );
    expect(c.status).toBe("active");
  });
});
