import { describe, expect, it } from "vitest";
import { accounts as identity } from "~encore/clients";

import { authAs, testSlug } from "#lib/testing";
import { cleanDetails, recordSecurityEvent } from "../services/security-events-store.service";

/*
 * Sign-in by realm, step f: security events keep words and counts only, the person reads their
 * own, and a realm's events are its administrators' (another organization's owner: not_found).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("security events", () => {
  it("keeps words and counts, never an address or free text", () => {
    expect(
      cleanDetails({
        method: "password",
        count: 3,
        ok: true,
        email: "sara@example.org",
        note: "two words",
        token: "a".repeat(80),
      }),
    ).toEqual({ method: "password", count: 3, ok: true });
  });

  it("shows a person their own events and nobody else's", async () => {
    const me = (
      await identity.createUser({
        email: `${testSlug("se")}@example.test`,
        name: "Sec Events",
        password: null,
        givenName: "Sec",
        familyName: "Events",
        verified: true,
      })
    ).userId;
    const other = (
      await identity.createUser({
        email: `${testSlug("so")}@example.test`,
        name: "Other",
        password: null,
        givenName: "Other",
        familyName: "Person",
        verified: true,
      })
    ).userId;
    await recordSecurityEvent({
      action: "step_up.succeeded",
      actorId: me,
      details: { factor: "totp" },
    });
    await recordSecurityEvent({ action: "passkey.added", actorId: other });
    const mine = await identity.mySecurityEvents(
      {},
      { authData: authAs({ tenantID: null, userID: me, name: "Sec" }) },
    );
    expect(mine.events.map((e) => e.action)).toEqual(["step_up.succeeded"]);
    expect(mine.events[0]!.details).toEqual({ factor: "totp" });
    expect(
      await code(
        identity.organizationSecurityEvents(
          { id: "acc_nonsense" },
          { authData: authAs({ tenantID: null, userID: me, name: "Sec" }) },
        ),
      ),
    ).toBe("not_found");
  });
});
