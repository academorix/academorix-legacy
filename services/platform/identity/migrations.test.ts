import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

describe("identity migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of ["memberships", "api_keys"])
      expect(s.get(t)).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    const global = [...s.values()]
      .filter((t) => !t.enabled)
      .map((t) => t.table)
      .sort();
    expect(global).toEqual(
      [
        "account",
        "account_data_exports",
        "assistant_auth_requests",
        "assistant_clients",
        "assistant_connections",
        "breach_rechecks",
        "console_handoff_tokens",
        "custom_host_codes",
        "jwks",
        "known_devices",
        "sign_in_events",
        "signup_claims",
        "passkey",
        "persons",
        "session",
        "twoFactor",
        "uae_pass_links",
        "user",
        "user_preferences",
        "verification",
      ].sort(),
    );
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
