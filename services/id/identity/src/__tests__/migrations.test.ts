import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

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
        // ACA-2777: account merges (ids, states, a ticket's hash, an operator's reason, counts) and
        // the address kept as the kept account's alias for 90 days: the accounts' own, code-enforced
        // (account-merge.ts, account-merge-ops.ts, account-merge-store.ts).
        "account_merges",
        "email_aliases",
        // ACA-2772: account changes already told (dedupe) and the countries an account signed in
        // from (HMACs): the account's own, code-enforced (account-change.ts, sign-in-country.ts).
        "account_changes",
        "known_countries",
        // ACA-2771: an account's address changes (the pending code's HMAC, the held previous address
        // and the undo token's hash): the account's own, code-enforced (email-change.ts); a proposal's
        // academy endpoints filter by the caller's own academy (email-change-proposal.ts).
        "email_changes",
        "account_data_exports",
        // Sign-in by realm (cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md): an authority is not a
        // ACA-2707: backup codes (hashed), the code lockout of an account without an authenticator,
        // and operator recovery requests: the account's own, code-enforced (backup-codes.ts,
        // operator-recovery.ts).
        "backup_codes",
        "factor_lockouts",
        "operator_recovery_requests",
        // ACA-2707 wave 0: "Reset second step" requests (two operators), code-enforced
        // (operator-factor-reset-requests.ts).
        "operator_factor_reset_requests",
        // ACA-2768: a member's self-serve recovery (its emailed codes and the waiting request): one
        // person's own account, code-enforced (member-recovery.ts).
        "member_recovery_codes",
        "member_recovery_requests",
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
        // ACA-2783: refresh-token families and their hashed tokens, the session's own (global like
        // "session"), code-enforced by token hash or server-held session id (refresh-token-store.ts).
        "refresh_families",
        "refresh_tokens",
        "session",
        // ACA-2770: trusted devices (a token's HMAC, the coarse label and times), the account's own,
        // code-enforced by token hash or the caller's user id (trusted-device-store.ts).
        "trusted_devices",
        "twoFactor",
        "uae_pass_links",
        "user",
        "user_preferences",
        "verification",
        // ACA-2901 f4: "This wasn't me" links (hash of the id, the member, expiry, used). Code-enforced.
        "wasnt_me_links",
        // ACA-2919: revoked-before stamps (member id, scope, time, cause). Code-enforced: read by
        // the authHandler by the verified credential's member id only (token-revocation.ts).
        "token_revocations",
        // ACA-2919 kill switch: the incident pause (ids and times; platform-wide by design).
        "token_revocation_check_pauses",
      ].sort(),
    );
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
