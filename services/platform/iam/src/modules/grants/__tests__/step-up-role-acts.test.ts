/**
 * @file step-up-role-acts.test.ts
 * @description Encore suite for ACA-3565 (f3, Lukas's rule-4 review). Written for the test box; not
 * run on the build boxes (owner law FIG-88: ship first, test behind). With the platform flag
 * `security.stepUpPolicy` at its development default (on) and the academy's "Changing a role" row
 * turned on, a BORROWED owner session (the owner's own sign-in, no fresh confirmation) is refused,
 * and nothing is written, when it:
 *
 *   invites a person as admin (the invite would give the role on acceptance) · commits a staff CSV
 *   (a dry run still answers) · edits a custom role (every holder's reach changes) · makes someone
 *   an owner, even with a fresh passkey the "Confirm it's you" prompt didn't make (the owner act
 *   is the always-asked `ownershipTransfer`: its own single-use proof, not the old fresh check).
 *
 * Server-built AuthData (the test world's owner) still invites as before.
 *
 * The owner and admin here come from `identity.createUser` with no authenticator or passkey, and
 * these acts are strong, so a borrowed session is refused with `step_up_authenticator_required`
 * ("turn one on"), as development's ownership-transfer suite expects for such a member; a member
 * with one enrolled gets `step_up_required` (fix round 2 of the a2-money-baseline lane).
 *
 * CTO 3 Dec (catalogue change): inviting, importing or granting admin, or a role that can do an
 * always-asked act (finance), is always asked whatever the academy's role row says (off and on);
 * a plain role change (a coach) still follows the row.
 * Purpose: prove the call sites of invites.action.ts, staff-import.action.ts,
 * custom-roles.action.ts and endpoints.ts (`requireOwnerChangeProof`) end to end.
 * Boundary: test-only; provisions its own academy and members, never touches real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-3565.
 */
import { DEFAULT_STEP_UP_POLICY, STEP_UP_POLICY_SETTING_KEY } from "@academorix/domain";
import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, outcomeOf, testSlug } from "../../../../../service-kit/testing";

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const ownerUser = await identity.createUser({
    email: `${testSlug(`${tag}o`)}@example.test`,
    name: "Olivia Owner",
    password: null,
    givenName: "Olivia",
    familyName: "Owner",
  });
  const owner = authAs({
    tenantID: t.tenantId,
    userID: ownerUser.userId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia Owner",
  });
  await tenancy.setAcademyPlan({ plan: "pro", source: "self_serve" }, { authData: owner });
  await iam.grantFounder({ authData: owner });
  return { ...t, owner };
}

/** The same owner with a passkey proved a minute ago (what the policy row's own write asks). */
const withPasskey = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "passkey",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

/** The owner's own signed-in session, borrowed: a session, and no fresh confirmation. */
const borrowed = (a: AuthData): AuthData => ({
  ...a,
  method: "session_cookie",
  sessionRef: `sr_${newPublicId("event")}`,
  secondFactor: null,
  secondFactorAt: null,
});

const csv = (...emails: string[]) =>
  ["email,name,role", ...emails.map((e) => `${e},Sam Person,coach`)].join("\n");

describe("role acts ask 'Confirm it's you' in the caller's own session (ACA-3565 f3)", () => {
  let A: Awaited<ReturnType<typeof academy>>;

  beforeAll(async () => {
    A = await academy("suroles");
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: STEP_UP_POLICY_SETTING_KEY,
        value: { ...DEFAULT_STEP_UP_POLICY, roleChange: { on: true, minutes: 5 } },
      },
      { authData: withPasskey(A.owner) },
    );
  });

  it("a borrowed session can't invite its own address as admin; nothing is written", async () => {
    const email = `${testSlug("suadm")}@example.test`;
    expect(
      await outcomeOf(
        iam.createStaffInvite(
          { idempotencyKey: idem(), email, role: "admin" },
          { authData: borrowed(A.owner) },
        ),
      ),
    ).toBe("step_up_authenticator_required");
    const list = await iam.staffInvites({ authData: A.owner });
    expect(list.invites.find((x) => x.email === email)).toBeUndefined();
  });

  it("server-built AuthData still invites (no person to confirm, as before)", async () => {
    const email = `${testSlug("susrv")}@example.test`;
    expect(
      await outcomeOf(
        iam.createStaffInvite(
          { idempotencyKey: idem(), email, role: "coach" },
          { authData: A.owner },
        ),
      ),
    ).toBe("ok");
  });

  it("a borrowed session can't commit a staff CSV; its dry run still answers", async () => {
    const email = `${testSlug("sucsv")}@example.test`;
    const dry = await iam.importStaffInvites(
      { idempotencyKey: idem(), csv: csv(email), dryRun: true },
      { authData: borrowed(A.owner) },
    );
    expect(dry.valid).toBe(1);
    expect(
      await outcomeOf(
        iam.importStaffInvites(
          { idempotencyKey: idem(), csv: csv(email), dryRun: false },
          { authData: borrowed(A.owner) },
        ),
      ),
    ).toBe("step_up_authenticator_required");
    const list = await iam.staffInvites({ authData: A.owner });
    expect(list.invites.find((x) => x.email === email)).toBeUndefined();
  });

  it("a borrowed session can't change a custom role's reach; the role is unchanged", async () => {
    const role = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Desk plus", groups: { users_access: "read" } },
      { authData: A.owner },
    );
    expect(
      await outcomeOf(
        iam.updateCustomRole(
          { idempotencyKey: idem(), id: role.id, groups: { users_access: "full" } },
          { authData: borrowed(A.owner) },
        ),
      ),
    ).toBe("step_up_authenticator_required");
    const after = (await iam.listCustomRoles({ authData: A.owner })).items.find(
      (r) => r.id === role.id,
    );
    expect(after?.groups).toEqual({ users_access: "read" });
  });

  it("an owner grant needs the prompt's own single-use proof, not any fresh passkey", async () => {
    const userId = newPublicId("user");
    await identity.addMembership({
      userId,
      tenantId: A.tenantId,
      personas: [],
      requireVerified: false,
    });
    const give = (authData: AuthData) =>
      iam.createGrant(
        { idempotencyKey: idem(), subjectUserId: userId, role: "owner", scopeId: A.rootScopeId },
        { authData },
      );
    expect(await outcomeOf(give(borrowed(A.owner)))).toBe("step_up_authenticator_required");
    // A passkey on the session that the prompt didn't record (identity's ledger has no proof for
    // it) passed the old fresh check; the owner act refuses it.
    expect(await outcomeOf(give(withPasskey(borrowed(A.owner))))).toBe("step_up_required");
    const r = await iam.resolve({ userID: userId, tenantID: A.tenantId });
    expect(r.grants.some((g) => g.role === "owner")).toBe(false);
  });
});

/*
 * ACA-3565 catalogue change (CTO 3 Dec): an invite, an import or a grant that gives admin, or a
 * role that can do an always-asked act (finance: payouts and the payroll file), is the
 * always-asked `privilegedRole` act, whatever the academy's "Change someone's role" row says. Any
 * other role change still follows the row.
 */
describe("giving admin-level reach is always asked (ACA-3565, CTO 3 Dec)", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let admin: AuthData;

  const setRow = (on: boolean) =>
    settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: STEP_UP_POLICY_SETTING_KEY,
        value: { ...DEFAULT_STEP_UP_POLICY, roleChange: { on, minutes: 5 } },
      },
      { authData: withPasskey(A.owner) },
    );

  const member = async () => {
    const userId = newPublicId("user");
    await identity.addMembership({
      userId,
      tenantId: A.tenantId,
      personas: [],
      requireVerified: false,
    });
    return userId;
  };

  beforeAll(async () => {
    A = await academy("suprivileged");
    const adminUser = await identity.createUser({
      email: `${testSlug("supa")}@example.test`,
      name: "Adam Admin",
      password: null,
      givenName: "Adam",
      familyName: "Admin",
    });
    admin = authAs({
      tenantID: A.tenantId,
      userID: adminUser.userId,
      grants: [grant("admin", A.rootPath)],
      name: "Adam Admin",
    });
  });

  for (const rowOn of [false, true])
    describe(`with the role row ${rowOn ? "on" : "off"}`, () => {
      beforeAll(async () => {
        await setRow(rowOn);
      });

      it("a borrowed admin session can't invite an admin or a finance member", async () => {
        for (const role of ["admin", "finance"]) {
          const email = `${testSlug(`supi${role.slice(0, 2)}`)}@example.test`;
          expect(
            await outcomeOf(
              iam.createStaffInvite(
                { idempotencyKey: idem(), email, role },
                { authData: borrowed(admin) },
              ),
            ),
            role,
          ).toBe("step_up_authenticator_required");
          const list = await iam.staffInvites({ authData: A.owner });
          expect(list.invites.find((x) => x.email === email)).toBeUndefined();
        }
      });

      it("a borrowed admin session can't grant admin; nothing is written", async () => {
        const userId = await member();
        expect(
          await outcomeOf(
            iam.createGrant(
              {
                idempotencyKey: idem(),
                subjectUserId: userId,
                role: "admin",
                scopeId: A.rootScopeId,
              },
              { authData: borrowed(admin) },
            ),
          ),
        ).toBe("step_up_authenticator_required");
        const r = await iam.resolve({ userID: userId, tenantID: A.tenantId });
        expect(r.grants.some((g) => g.role === "admin")).toBe(false);
      });

      it("a borrowed admin session can't commit a staff file with an admin row", async () => {
        const email = `${testSlug("supcsv")}@example.test`;
        const file = ["email,name,role", `${email},Sam Person,admin`].join("\n");
        expect(
          await outcomeOf(
            iam.importStaffInvites(
              { idempotencyKey: idem(), csv: file, dryRun: false },
              { authData: borrowed(admin) },
            ),
          ),
        ).toBe("step_up_authenticator_required");
        const list = await iam.staffInvites({ authData: A.owner });
        expect(list.invites.find((x) => x.email === email)).toBeUndefined();
      });

      it(`a plain role change follows the row (${rowOn ? "asked" : "not asked"})`, async () => {
        const email = `${testSlug("supcoach")}@example.test`;
        expect(
          await outcomeOf(
            iam.createStaffInvite(
              { idempotencyKey: idem(), email, role: "coach" },
              { authData: borrowed(admin) },
            ),
          ),
        ).toBe(rowOn ? "step_up_authenticator_required" : "ok");
      });
    });
});
