import { newPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../lib/testing";

/*
 * ACA-2006: identity's self-service writes are listed under "own" in
 * tools/scripts/data/write-permissions.json: the subject is always the caller, so no staff permission
 * names them. This pins the two whose request names something other than the caller's own record:
 * switching to an academy the caller does not belong to answers not_found, and an invitation token the
 * caller's own verified address does not match is refused. The callers' own paths stay covered by the
 * switch-tenant, profile, appearance, step-up, data-export, account-deletion and desktop-sign-in tests.
 */

const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

describe("identity own writes (ACA-2006)", () => {
  it("switchTenant answers not_found for an academy the caller does not belong to", async () => {
    const root = testSlug("iow");
    const a = {
      ...authAs({ tenantID: root, grants: [grant("owner", root)], name: "Ola Owner" }),
      sessionID: "ses_test",
    };
    const req = { idempotencyKey: idem(), tenantId: newPublicId("tenant") } as never;
    expect(await outcome(identity.switchTenant(req, { authData: a }))).toBe(
      "not_found/identity_academy_not_found",
    );
  });

  it("acceptAuthorityInvitation refuses a token the caller's own address does not match", async () => {
    const a = authAs({ tenantID: null, name: "Nadia Nobody" });
    expect(
      await outcome(identity.acceptAuthorityInvitation({ token: "x" } as never, { authData: a })),
    ).toBe("failed_precondition/identity_authority_invitation_unusable");
  });
});
