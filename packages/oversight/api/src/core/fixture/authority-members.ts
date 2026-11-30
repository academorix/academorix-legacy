import type { Page } from "../../contracts/common";
import type {
  AuthApi,
  AuthorityPrincipalView,
  SecurityAction,
  SecurityEvent,
} from "../../contracts/auth";
import { ApiError } from "../errors";
import { isAdministrator } from "./access";
import { adminOf } from "./admin-state";
import { currentSession } from "./auth-data";
import { decodeCursor, encodeCursor } from "./paging";
import type { FixtureRuntime } from "./runtime";

/*
 * The authority principal and the authority's security log on sample data. Both are the identity
 * service's on a real server (`GET /identity/authority/me`, `GET /authority/security-events`); the
 * demo derives them from the session and from the lines the demo's own writes leave in the audit log.
 * An authority is not a tenant: nothing here carries a tenant, a grant or a scope.
 */

/** The audit lines that are security events, and what each one did. */
const ACTION_OF: Readonly<Record<string, SecurityAction>> = {
  locked_after_attempts: "sign_in.locked",
  registered_passkey: "passkey.added",
  removed_only_passkey: "passkey.removed",
  stepped_up: "step_up.succeeded",
  signed_out_everywhere: "session.signed_out_everywhere",
  revoked_session: "session.revoked",
  saved_sign_in_policy: "sign_in_policy.changed",
  tested_sign_in: "sso.connection.tested",
  saved_directory_connection: "sso.connection.updated",
  changed_directory_domain: "sso.domain.changed",
  turned_on_provisioning: "sso.scim.enabled",
  turned_off_provisioning: "sso.scim.disabled",
  ran_provisioning_sync: "sso.sync.ran",
  invited_official: "authority.member.invited",
  resent_invitation: "authority.member.invited",
  changed_official: "authority.member.changed",
  suspended_official: "authority.member.changed",
  lifted_suspension: "authority.member.changed",
  removal_requested: "authority.member.removed",
  withdrew_invitation: "authority.member.removed",
};

/** The events a person's own session makes: the ones that can say which device it was. */
const DEVICE_ACTIONS: ReadonlySet<SecurityAction> = new Set([
  "sign_in.succeeded",
  "passkey.added",
  "passkey.removed",
  "session.revoked",
  "session.signed_out_everywhere",
  "step_up.succeeded",
]);

type Calls = Pick<AuthApi, "getAuthorityPrincipal" | "listSecurityEvents">;

export function authorityMembersFixture(rt: FixtureRuntime): Calls {
  return {
    getAuthorityPrincipal: () =>
      rt.read("getAuthorityPrincipal", (): AuthorityPrincipalView => {
        const { world, official } = rt.caller();
        return {
          principal: "authority",
          authority: {
            authorityId: world.authority.id,
            role: official.role,
            admin: isAdministrator(rt, official),
            allReach: official.all,
            officeIds: official.officeIds,
            areaIds: [],
            sports: null,
          },
          realm: { kind: "authority", id: world.authority.id },
        };
      }),

    listSecurityEvents: (input) =>
      rt.read("listSecurityEvents", (): Page<SecurityEvent> => {
        const { world, official } = rt.caller();
        if (!isAdministrator(rt, official))
          throw new ApiError("permission_denied", "Only an administrator reads the security log.");
        const limit = Math.min(Math.max(Math.trunc(input?.limit ?? 50), 1), 100);
        // The device of this session: the demo knows no other, so only what this official did is labelled.
        const device = currentSession(rt)?.device;
        const all: SecurityEvent[] = [];
        for (const line of [...adminOf(rt).auditLog].reverse()) {
          const action = ACTION_OF[line.what.key];
          if (!action) continue;
          const who = world.officials.find((o) => o.key === line.actor);
          const counts = Object.fromEntries(
            Object.entries(line.what.params ?? {}).filter(
              (e): e is [string, number] => typeof e[1] === "number",
            ),
          );
          all.push({
            id: `sev_${line.id}`,
            at: world.at(line.at),
            action,
            actor: who ? { id: who.id, role: who.role } : null,
            ...(Object.keys(counts).length ? { counts } : {}),
            ...(device && who?.id === official.id && DEVICE_ACTIONS.has(action) ? { device } : {}),
          });
        }
        const start = decodeCursor(input?.cursor, all.length);
        return {
          items: all.slice(start, start + limit),
          total: all.length,
          ...(start + limit < all.length ? { nextCursor: encodeCursor(start + limit) } : {}),
        };
      }),
  };
}
