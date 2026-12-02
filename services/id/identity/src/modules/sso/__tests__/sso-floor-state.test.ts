/**
 * @file sso-floor-state.test.ts
 * @description Purpose: an organization's single sign-on connection as the Ops floor reads it
 * (ACA-2677 finding 1): none, untested or tested, and the internal floor state tenancy's home
 * notice reads. Boundary: identity's own `sso_connections`; rows written directly. Runtime: encore
 * test (identity, database).
 * Governing contract: CTO ruling 2 Dec 2026 (the floor binds only a tested connection).
 */
import { uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { db } from "../../../database/database";
import { organizationSsoConnectionState } from "../services/sso-connection-state.service";

/** A fresh organization id (only the text is stored; no tenancy row is needed here). */
const orgId = () => `acc_${uuidv7().replaceAll("-", "")}`;

async function connect(
  accountId: string,
  status: "draft" | "configured" | "failing" | "disabled",
  passed: boolean | null,
) {
  await db.exec`
    INSERT INTO sso_connections (id, realm_kind, realm_id, protocol, label, status,
      last_test_at, last_test_passed, created_by, updated_by)
    VALUES (${uuidv7()}, 'organization', ${accountId}, 'oidc', 'Microsoft Entra ID', ${status},
      ${passed === null ? null : new Date()}, ${passed}, 'usr_test', 'usr_test')`;
}

describe("the Ops floor reads a connection as none, untested or tested (ACA-2677 finding 1)", () => {
  it("no connection: none (the floor changes nothing there)", async () => {
    expect(await organizationSsoConnectionState(orgId())).toBe("none");
  });

  it("a draft, failing or never-tested connection: untested (not bound; the notice shows)", async () => {
    for (const [status, passed] of [
      ["draft", null],
      ["failing", false],
      ["configured", null],
    ] as const) {
      const id = orgId();
      await connect(id, status, passed);
      expect(await organizationSsoConnectionState(id)).toBe("untested");
    }
  });

  it("a configured connection whose last test sign-in passed: tested (the floor binds it)", async () => {
    const id = orgId();
    await connect(id, "configured", true);
    expect(await organizationSsoConnectionState(id)).toBe("tested");
  });

  it("the internal floor state names the connection, ids only", async () => {
    const id = orgId();
    await connect(id, "draft", null);
    const state = await identity.ssoFloorState({ accountId: id });
    expect(state.connection).toBe("untested");
    expect(typeof state.floorRequiresSso).toBe("boolean");
    expect(Object.keys(state).sort()).toEqual(["connection", "floorRequiresSso"]);
  });
});
