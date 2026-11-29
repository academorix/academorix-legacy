import { REQUIRED_CREDENTIALS } from "@academorix/domain";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { idem } from "../../../../lib/testing";

/**
 * Test helper for other services' tests: record verified, in-date required credentials so the
 * vetting gate (row 2.56) clears these staff for team and private-session assignment. Lives in
 * safety's folder because Encore attributes a client call to the service whose file makes it.
 * `as` needs `safety.manage` (an owner).
 */
export async function clearStaff(staffIds: readonly string[], as: { authData: AuthData }) {
  for (const staffId of staffIds) {
    await safety.syncStaff({ staffId, name: "Test Coach", title: "Coach" }, as);
    for (const kind of REQUIRED_CREDENTIALS)
      await safety.saveCredential(
        {
          idempotencyKey: idem(),
          staffId,
          kind,
          issuer: "Test issuer",
          referenceLast4: null,
          issuedOn: "2020-01-01",
          expiresOn: "2099-01-01",
        },
        as,
      );
  }
}
