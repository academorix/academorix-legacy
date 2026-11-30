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
        // ACA-2707: backup codes (hashed), the code lockout of an account without an authenticator,
        // and operator recovery requests: the account's own, code-enforced (backup-codes.ts,
        // operator-recovery.ts).
        "backup_codes",
        "factor_lockouts",
        "operator_recovery_requests",
        // Sign-in by realm (docs/plans/signin-by-realm-2026-11-16.md): an authority is not a
        // tenant; single sign-on belongs to an organization or authority; security events are
        // the person's and the realm's. Code-enforced (authority-members.ts, sso.ts,
        // security-events.ts).
        "authority_invitations",
        "authority_members",
        "scim_events",
        "scim_group_members",
        "security_events",
        "sso_connections",
        "sso_domains",
        "sso_group_roles",
        "sso_handoffs",
        "sso_identities",
        "sso_saml_requests",
        "sso_states",
        "breach_rechecks",
        "console_handoff_tokens",
        "custom_host_codes",
        "email_verification_marks",
        "desktop_sign_in_codes",
        // The device proof (ACA-810, ADR 0076): a person's device keys and their binding
        // challenges, code-enforced by user id (device-proof-store.ts).
        "device_binding_challenges",
        "device_credentials",
        // The OAuth authorization server (oauth/store.ts, ACA-2714): a client is no academy's and
        // the token endpoint finds a code before it knows a person; reads filter on the user id.
        "oauth_clients",
        "oauth_codes",
        "oauth_grants",
        "oauth_tokens",
        "jwks",
        "known_devices",
        "operator_sign_in_requests",
        "sign_in_events",
        "signup_claims",
        "signup_nonces",
        "passkey",
        "persons",
        "session",
        "twoFactor",
        "uae_pass_links",
        "user",
        "user_preferences",
        "verification",
        // ACA-2901 f4: "This wasn't me" links (hash of the id, the member, expiry, used). Code-enforced.
        "wasnt_me_links",
      ].sort(),
    );
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
