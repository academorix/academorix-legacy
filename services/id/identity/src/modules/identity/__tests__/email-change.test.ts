import { randomBytes, randomUUID } from "node:crypto";
import {
  createServer,
  request,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import { fromPublicId } from "@academorix/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { SESSION_ROTATION_DUE } from "../../../../../../platform/service-kit/principal-guard-rule";
import {
  authAs,
  grant,
  idem,
  outcomeOf,
  refusalCode,
  testSlug,
} from "../../../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  overrideEmailSender,
  type EmailInput,
} from "../../../../../../platform/notifications/src/modules/notifications/services/channels.service";
import { accountChangesGate } from "../actions/account-changes-flag";
import { betterAuth } from "../actions/api.action";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { devEmailChangeCode, devEmailUndoToken } from "../actions/email-change";
import { EMAIL_CHANGE_TRIES } from "../actions/email-change-rule";
import { addressHeld } from "../actions/email-change-store";
import { accountExists } from "../../signup/services/signup-gate.service";
import { sessionRotationGate } from "../actions/session-rotation";

/*
 * ACA-2771: change email. Written for `encore test` (not run on the box). Covers the acceptance
 * tests of the issue and the HIGH treatment:
 *   - the new address stays unconfirmed until its code is typed; the old address gets the notice with
 *     the 7-day undo link; the undo works within 7 days (the address back, every session ended,
 *     trusted devices forgotten, a reset link) and fails after, and works once; after two changes in
 *     a row the first link's undo is final (the later link is gone), and the later link undone first
 *     leaves the first one working;
 *   - an address a single sign-on owns is refused (the current one and the new one);
 *   - no enumeration on a taken address: the same answer and the same mails to the asker, no code,
 *     the other account's owner told, and no code ever confirms it; an address held for an undo is
 *     taken for everyone else (another change, a sign-up, an invite): a new account on it is refused on
 *     both of createUser's paths (with a password, and passwordless as every invite makes one), a staff
 *     invite of it is refused, and the owner's undo still puts it back after those tries;
 *   - replay: an idempotent replay answers the same and changes nothing twice; the undo token is
 *     single use; five wrong codes spend the change;
 *   - refusals: no fresh second step, a support session, an API key, the flag off (not found);
 *   - JWT and sessions refreshed: other sessions are marked to replace their token (ended while token
 *     rotation is off), this session's token is replaced in the answer;
 *   - an owner's or admin's proposal: never set silently (the staff member confirms from the new
 *     address with their own fresh second step), owner / admin of the whole academy only, an admin
 *     never an owner's, tenant isolation (another academy's staff is not found; a withdraw touches
 *     only its own academy's proposal), audit lines carry no address;
 *   - Better Auth's own change-email routes answer 404 through the real auth handler for JSON and
 *     form-urlencoded bodies alike.
 */

const password = randomBytes(18).toString("base64url");

async function provision(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

type Academy = Awaited<ReturnType<typeof provision>>;

interface Person {
  userId: string;
  uuid: string;
  email: string;
  token: string;
  auth: () => Promise<AuthData>;
}

const address = (label: string) => `${testSlug(label)}@example.test`;

/** A verified account signed in with a password session (and switched into `academy` with `role`). */
async function person(label: string, academy?: Academy, role?: string): Promise<Person> {
  const email = address(label);
  const u = await identity.createUser({
    email,
    name: "Salma Change",
    password,
    givenName: "Salma",
    familyName: "Change",
  });
  const uuid = fromPublicId("user", u.userId);
  await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${uuid}`;
  // The role first, then the sign-in: a grant marks the member's live sessions for a new token
  // (ACA-2769, `sessionRotationGate` is on in these tests).
  if (academy && role) {
    await identity.addMembership({ userId: u.userId, tenantId: academy.tenantId, personas: [] });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: u.userId, role, scopeId: academy.rootScopeId },
      { authData: academy.owner },
    );
  }
  let token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  if (academy && role) {
    // A mark that lands after the sign-in is answered the way the API client does: rotate, try again.
    for (let attempt = 0; ; attempt++) {
      const signedIn = await resolveAuth({ authorization: `Bearer ${token}` });
      try {
        const switched = await identity.switchTenant(
          { idempotencyKey: idem(), tenantId: academy.tenantId },
          { authData: signedIn },
        );
        // The switch itself gives the session a new token (ACA-2769).
        token = switched.sessionToken ?? token;
        break;
      } catch (e) {
        if (attempt >= 2 || refusalCode(e) !== SESSION_ROTATION_DUE) throw e;
        const rotated = await identity.rotateMySession({}, { authData: signedIn });
        token = rotated.sessionToken ?? token;
      }
    }
  }
  // createUser with a password is a Better Auth sign-up, which mails its own verification link:
  // setup, not the case under test, so the mail asserts below never count it.
  for (let i = sent.length - 1; i >= 0; i--) if (sent[i]!.to === email) sent.splice(i, 1);
  const current = token;
  return {
    userId: u.userId,
    uuid,
    email,
    token: current,
    auth: () => resolveAuth({ authorization: `Bearer ${current}` }),
  };
}

/** The caller's AuthData with a second factor proved just now. */
const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date().toISOString(),
});

const ask = (who: AuthData, newEmail: string, idempotencyKey = idem()) =>
  identity.changeMyEmail({ idempotencyKey, newEmail }, { authData: who });
const confirm = (who: AuthData, code: string, idempotencyKey = idem()) =>
  identity.confirmMyEmail({ idempotencyKey, code }, { authData: who });

const emailOf = async (uuid: string) =>
  (await db.queryRow<{ email: string; verified: boolean }>`
    SELECT email, "emailVerified" AS verified FROM "user" WHERE id = ${uuid}`) ?? null;

const sessionsOf = async (uuid: string) =>
  (
    await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${uuid}`
  )?.n ?? 0;

const eventsOf = (userId: string, action: string) =>
  db.queryAll<{ details: Record<string, unknown> }>`
    SELECT details FROM security_events
     WHERE action = ${action} AND (actor_id = ${userId} OR subject_id = ${userId})`;

/** The code mailed for the account's last request (dev outbox; local / test only). */
function codeFor(userId: string): string {
  const code = devEmailChangeCode(userId);
  if (!code) throw new Error("no code was issued");
  return code;
}

function undoTokenFor(userId: string): string {
  const token = devEmailUndoToken(userId);
  if (!token) throw new Error("no undo token was issued");
  return token;
}

/** A verified single sign-on domain, so its addresses are the identity provider's. */
async function ssoDomain(domain: string): Promise<void> {
  const conn = randomUUID();
  await db.exec`
    INSERT INTO sso_connections (id, realm_kind, realm_id, protocol, label, status, created_by, updated_by)
    VALUES (${conn}, 'organization', ${`acc_${randomUUID()}`}, 'oidc', 'Test IdP', 'configured', 'usr_test', 'usr_test')`;
  await db.exec`
    INSERT INTO sso_domains (id, connection_id, domain, verification_token, status, verified_at)
    VALUES (${randomUUID()}, ${conn}, ${domain}, 'token', 'verified', now())`;
}

const sent: EmailInput[] = [];
beforeEach(() => {
  sent.length = 0;
  overrideEmailSender(async (i) => {
    sent.push(i);
    return { status: "sent", providerRef: "re_test" };
  });
  accountChangesGate.flag = async () => true;
  sessionRotationGate.flag = async () => true;
});
afterEach(() => {
  overrideEmailSender(null);
  vi.restoreAllMocks();
});

describe("the person's own change: nothing changes until the new address's code", () => {
  it("needs a fresh second step; then a code goes to the new address only", async () => {
    const p = await person("ec-own");
    const next = address("ec-own-new");
    expect(await outcomeOf(ask(await p.auth(), next))).toBe("step_up_required");
    const started = await ask(fresh(await p.auth()), next);
    expect(started.sentTo).toBe(next);
    expect(new Date(started.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(await emailOf(p.uuid)).toEqual({ email: p.email, verified: true });
    const code = codeFor(p.userId);
    const toNew = sent.filter((m) => m.to === next);
    expect(toNew).toHaveLength(1);
    expect(toNew[0]?.subject).toContain(code);
    expect(sent.some((m) => m.to === p.email)).toBe(false);
    expect(await eventsOf(p.userId, "email.change_requested")).toHaveLength(1);
    // The pending change is visible to the person; the address is still the old one.
    const mine = await identity.myEmailChange({ authData: await p.auth() });
    expect(mine.pending?.newEmail).toBe(next);
    expect(mine.pending?.proposedBy).toBe("self");
  });

  it("the code changes it: verified, the old address told with the undo link, the new one told", async () => {
    const p = await person("ec-confirm");
    const other = await p.auth();
    const next = address("ec-confirm-new");
    // A second session of the account, and a trusted device of Better Auth's two-factor.
    const second = (await getAuth().api.signInEmail({ body: { email: p.email, password } })).token;
    await db.exec`INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
      VALUES (${randomUUID()}, ${`trust-device-${randomUUID()}`}, ${p.uuid}, now() + interval '30 days', now(), now())`;
    await ask(fresh(other), next);
    const code = codeFor(p.userId);
    sent.length = 0;
    const changed = await confirm(await p.auth(), code);
    expect(changed.email).toBe(next);
    const undoUntil = new Date(changed.undoUntil).getTime();
    expect(undoUntil - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    expect(await emailOf(p.uuid)).toEqual({ email: next, verified: true });
    // The old address: the account-change mail with the undo link; the new one: the plain one.
    const toOld = sent.filter((m) => m.to === p.email);
    const toNew = sent.filter((m) => m.to === next);
    expect(toOld).toHaveLength(1);
    expect(toNew).toHaveLength(1);
    expect(toOld[0]?.html).toContain("/email/undo#token=");
    expect(toNew[0]?.html).not.toContain("/email/undo");
    expect(toOld[0]?.html).not.toContain(next);
    // Trusted devices forgotten; the other session must replace its token; the answer rotated ours.
    const trusted = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM verification WHERE identifier LIKE 'trust-device-%' AND value = ${p.uuid}`;
    expect(trusted?.n).toBe(0);
    const marked = await db.queryRow<{ due: boolean | null }>`
      SELECT "rotateDue" AS due FROM "session" WHERE token = ${second}`;
    expect(marked?.due).toBe(true);
    expect(changed.sessionToken ?? null).not.toBe(p.token);
    expect(await eventsOf(p.userId, "email.changed")).toHaveLength(1);
    // The previous address is held for its undo: nobody else may take it.
    expect(await addressHeld(p.email)).toBe(true);
    expect(await accountExists(p.email)).toBe(true);
  });

  it("while token rotation is off, the other sessions are ended instead", async () => {
    sessionRotationGate.flag = async () => false;
    const p = await person("ec-norot");
    await getAuth().api.signInEmail({ body: { email: p.email, password } });
    expect(await sessionsOf(p.uuid)).toBe(2);
    await ask(fresh(await p.auth()), address("ec-norot-new"));
    await confirm(await p.auth(), codeFor(p.userId));
    expect(await sessionsOf(p.uuid)).toBe(1);
  });

  it("five wrong codes spend the change; the right code then fails too", async () => {
    const p = await person("ec-wrong");
    await ask(fresh(await p.auth()), address("ec-wrong-new"));
    const code = codeFor(p.userId);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 1; i < EMAIL_CHANGE_TRIES; i++)
      expect(await outcomeOf(confirm(await p.auth(), wrong))).toBe("identity_email_code_invalid");
    expect(await outcomeOf(confirm(await p.auth(), wrong))).toBe("identity_email_code_spent");
    expect(await outcomeOf(confirm(await p.auth(), code))).toBe("identity_email_change_none");
    expect((await emailOf(p.uuid))?.email).toBe(p.email);
  });

  it("an expired code fails and leaves the address", async () => {
    const p = await person("ec-expired");
    await ask(fresh(await p.auth()), address("ec-expired-new"));
    await db.exec`UPDATE email_changes SET code_expires_at = now() - interval '1 minute'
                   WHERE user_id = ${p.uuid} AND status = 'pending'`;
    expect(await outcomeOf(confirm(await p.auth(), codeFor(p.userId)))).toBe(
      "identity_email_change_expired",
    );
    expect((await emailOf(p.uuid))?.email).toBe(p.email);
  });

  it("a replayed confirm answers the same and changes nothing twice", async () => {
    const p = await person("ec-replay");
    await ask(fresh(await p.auth()), address("ec-replay-new"));
    const key = idem();
    const code = codeFor(p.userId);
    // One AuthData for both: the first answer replaced the session's token (the session id stays).
    const a = await p.auth();
    const first = await confirm(a, code, key);
    const again = await confirm(a, code, key);
    expect(again.email).toBe(first.email);
    expect(again.undoUntil).toBe(first.undoUntil);
    expect(await eventsOf(p.userId, "email.changed")).toHaveLength(1);
  });

  it("withdrawing the waiting change leaves nothing to confirm", async () => {
    const p = await person("ec-cancel");
    await ask(fresh(await p.auth()), address("ec-cancel-new"));
    const code = codeFor(p.userId);
    expect(
      (await identity.cancelMyEmailChange({ idempotencyKey: idem() }, { authData: await p.auth() }))
        .cancelled,
    ).toBe(true);
    expect(await outcomeOf(confirm(await p.auth(), code))).toBe("identity_email_change_none");
  });

  it("refuses the same address, a support session, an API key and the flag off", async () => {
    const p = await person("ec-refuse");
    expect(await outcomeOf(ask(fresh(await p.auth()), p.email))).toBe("identity_email_same");
    const a = fresh(await p.auth());
    const support: AuthData = {
      ...a,
      actingFor: {
        operatorUserID: "usr_operator",
        operatorName: "Op",
        grantID: "grt_x",
        grantScope: "root",
        sessionID: "ses_x",
        special: false,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };
    expect(await outcomeOf(ask(support, address("ec-refuse-2")))).toBe(
      "identity_not_available_in_support_session",
    );
    // An academy API key never reaches the handler: identity's `humanOnly` middleware (service-kit/read-only.ts,
    // mounted on the whole service long before this endpoint) refuses every identity endpoint to a key
    // first. The handler's own `refuseNonPerson` api_key branch is the second line behind it.
    expect(await outcomeOf(ask({ ...a, method: "api_key" }, address("ec-refuse-3")))).toBe(
      "api_key_not_allowed",
    );
    accountChangesGate.flag = async () => false;
    expect(await outcomeOf(ask(a, address("ec-refuse-4")))).toBe(
      "identity_account_changes_unavailable",
    );
    expect(await outcomeOf(identity.myEmailChange({ authData: a }))).toBe(
      "identity_account_changes_unavailable",
    );
  });
});

describe("an address a single sign-on owns is refused", () => {
  it("the new address in a verified single sign-on domain", async () => {
    const domain = `${testSlug("sso")}.example.test`;
    await ssoDomain(domain);
    const p = await person("ec-sso-new");
    expect(await outcomeOf(ask(fresh(await p.auth()), `someone@${domain}`))).toBe(
      "identity_email_managed_by_sso",
    );
    expect(devEmailChangeCode(p.userId)).toBeNull();
    expect(await eventsOf(p.userId, "email.change_refused")).toHaveLength(1);
  });

  it("the current address in a verified single sign-on domain", async () => {
    const domain = `${testSlug("sso-cur")}.example.test`;
    await ssoDomain(domain);
    const p = await person("ec-sso-cur");
    const managed = `staff-${testSlug("m")}@${domain}`;
    await db.exec`UPDATE "user" SET email = ${managed} WHERE id = ${p.uuid}`;
    expect(await outcomeOf(ask(fresh(await p.auth()), address("ec-sso-cur-new")))).toBe(
      "identity_email_managed_by_sso",
    );
    expect((await identity.myEmailChange({ authData: await p.auth() })).managedBySso).toBe(true);
  });
});

describe("no enumeration on a taken address", () => {
  it("answers exactly as for a free one, mails no code, tells the owner, and never confirms", async () => {
    const owner = await person("ec-taken-owner");
    const asker = await person("ec-taken-asker");
    const control = await person("ec-taken-control");
    const takenAnswer = await ask(fresh(await asker.auth()), owner.email);
    const freeAnswer = await ask(fresh(await control.auth()), address("ec-taken-free"));
    expect(Object.keys(takenAnswer).sort()).toEqual(Object.keys(freeAnswer).sort());
    expect(takenAnswer.sentTo).toBe(owner.email);
    // No code was issued for the taken address (the asker's dev code is the control's only).
    expect(devEmailChangeCode(asker.userId)).toBeNull();
    // The owner is told, without the asker's address or a code.
    const toOwner = sent.filter((m) => m.to === owner.email);
    expect(toOwner).toHaveLength(1);
    expect(toOwner[0]?.html).not.toContain(asker.email);
    expect(toOwner[0]?.subject).not.toMatch(/\d{6}/);
    for (const code of ["000000", "123456", "999999"])
      expect(await outcomeOf(confirm(await asker.auth(), code))).toBe(
        "identity_email_code_invalid",
      );
    expect((await emailOf(asker.uuid))?.email).toBe(asker.email);
    expect((await emailOf(owner.uuid))?.email).toBe(owner.email);
  });

  it("an address taken between the request and the confirm is refused like a wrong code", async () => {
    const p = await person("ec-race");
    const next = address("ec-race-new");
    await ask(fresh(await p.auth()), next);
    const code = codeFor(p.userId);
    await identity.createUser({
      email: next,
      name: "Late Comer",
      password,
      givenName: "Late",
      familyName: "Comer",
    });
    expect(await outcomeOf(confirm(await p.auth(), code))).toBe("identity_email_code_invalid");
    expect((await emailOf(p.uuid))?.email).toBe(p.email);
  });

  it("an address held for another account's undo is taken: another change and a new account fail", async () => {
    const first = await person("ec-held-a");
    await ask(fresh(await first.auth()), address("ec-held-a-new"));
    await confirm(await first.auth(), codeFor(first.userId));
    const second = await person("ec-held-b");
    await ask(fresh(await second.auth()), first.email);
    expect(devEmailChangeCode(second.userId)).toBeNull();
    expect(
      await outcomeOf(
        identity.createUser({
          email: first.email,
          name: "Taker",
          password,
          givenName: "Ta",
          familyName: "Ker",
        }),
      ),
    ).toBe("identity_email_address_held");
  });

  it("a held address takes no passwordless account and no staff invite; the owner's undo still restores it", async () => {
    // The attack: with the owner's password and second factor, move the address away, then make an
    // account on it (an academy of one's own inviting it as staff) so "This wasn't me" can't put it back.
    const academy = await provision("ec-held-inv");
    const owner = await person("ec-held-c");
    const next = address("ec-held-c-new");
    await ask(fresh(await owner.auth()), next);
    await confirm(await owner.auth(), codeFor(owner.userId));
    const token = undoTokenFor(owner.userId);
    expect(await addressHeld(owner.email)).toBe(true);
    // The passwordless path every invite, SSO sign-in and SCIM use (no Better Auth hook on it).
    expect(
      await outcomeOf(
        identity.createUser({
          email: owner.email,
          name: "Shell Account",
          password: null,
          givenName: "Shell",
          familyName: "Account",
          verified: false,
          sendVerification: false,
        }),
      ),
    ).toBe("identity_email_address_held");
    // A staff invite of the held address, by an academy's owner.
    expect(
      await outcomeOf(
        iam.createStaffInvite(
          { idempotencyKey: idem(), email: owner.email, role: "coach" },
          { authData: academy.owner },
        ),
      ),
    ).toBe("identity_email_address_held");
    // Nothing was made on the address, and nothing was mailed to it.
    const made = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "user" WHERE email = ${owner.email}`;
    expect(made?.n).toBe(0);
    expect(sent.some((m) => m.to === owner.email && !m.html.includes("/email/undo"))).toBe(false);
    // The owner's undo still works: the address back on the account, every session ended.
    const undone = await identity.undoEmailChange({ idempotencyKey: idem(), token });
    expect(undone.restored).toBe(true);
    expect(await emailOf(owner.uuid)).toEqual({ email: owner.email, verified: true });
    expect(await sessionsOf(owner.uuid)).toBe(0);
    expect(await addressHeld(owner.email)).toBe(false);
    // Once it is back, the address is the owner's account again: createUser reuses it, makes none.
    const again = await identity.createUser({
      email: owner.email,
      name: "Shell Account",
      password: null,
      givenName: "Shell",
      familyName: "Account",
      verified: false,
      sendVerification: false,
    });
    expect(again.userId).toBe(owner.userId);
  });
});

describe("This wasn't me: the undo from the previous address", () => {
  async function changed(label: string) {
    const p = await person(label);
    const next = address(`${label}-new`);
    await ask(fresh(await p.auth()), next);
    await confirm(await p.auth(), codeFor(p.userId));
    return { p, next, token: undoTokenFor(p.userId) };
  }

  it("within 7 days: the address back, every session ended, trusted devices forgotten, a reset link", async () => {
    const { p, next, token } = await changed("ec-undo");
    await db.exec`INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
      VALUES (${randomUUID()}, ${`trust-device-${randomUUID()}`}, ${p.uuid}, now() + interval '30 days', now(), now())`;
    expect(await sessionsOf(p.uuid)).toBeGreaterThan(0);
    sent.length = 0;
    const undone = await identity.undoEmailChange({ idempotencyKey: idem(), token });
    expect(undone).toEqual({ restored: true, recovery: "reset_link_sent" });
    expect(await emailOf(p.uuid)).toEqual({ email: p.email, verified: true });
    expect(await sessionsOf(p.uuid)).toBe(0);
    const trusted = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM verification WHERE identifier LIKE 'trust-device-%' AND value = ${p.uuid}`;
    expect(trusted?.n).toBe(0);
    // Recovery opened at the restored address (a reset link), and the replaced address is told.
    expect(sent.some((m) => m.to === p.email && m.html.includes("reset-password"))).toBe(true);
    expect(sent.some((m) => m.to === next)).toBe(true);
    expect(await eventsOf(p.userId, "email.change_undone")).toHaveLength(1);
    // Once: the same link again is gone.
    expect(await outcomeOf(identity.undoEmailChange({ idempotencyKey: idem(), token }))).toBe(
      "identity_email_undo_gone",
    );
    // The hold is over: the restored address is the account's own again.
    expect(await addressHeld(p.email)).toBe(false);
  });

  it("fails after 7 days and changes nothing", async () => {
    const { p, next, token } = await changed("ec-undo-late");
    await db.exec`UPDATE email_changes SET undo_until = now() - interval '1 minute'
                   WHERE user_id = ${p.uuid} AND status = 'confirmed'`;
    expect(await outcomeOf(identity.undoEmailChange({ idempotencyKey: idem(), token }))).toBe(
      "identity_email_undo_gone",
    );
    expect((await emailOf(p.uuid))?.email).toBe(next);
    expect(await sessionsOf(p.uuid)).toBeGreaterThan(0);
  });

  it("a made-up or malformed token is the same answer", async () => {
    expect(
      await outcomeOf(identity.undoEmailChange({ idempotencyKey: idem(), token: "x".repeat(43) })),
    ).toBe("identity_email_undo_gone");
    expect(
      await outcomeOf(identity.undoEmailChange({ idempotencyKey: idem(), token: "short" })),
    ).toBe("identity_email_undo_gone");
  });

  /** Two changes in a row (orig → first → second), with each change's undo link. */
  async function chained(label: string) {
    const p = await person(label);
    const first = address(`${label}-a`);
    const second = address(`${label}-b`);
    // One AuthData for both: each confirm replaced the session's token (the session id stays).
    const a = await p.auth();
    await ask(fresh(a), first);
    await confirm(a, codeFor(p.userId));
    const firstToken = undoTokenFor(p.userId);
    await ask(fresh(a), second);
    await confirm(a, codeFor(p.userId));
    const secondToken = undoTokenFor(p.userId);
    expect(secondToken).not.toBe(firstToken);
    expect((await emailOf(p.uuid))?.email).toBe(second);
    return { p, first, second, firstToken, secondToken };
  }

  it("the owner's undo is final: a later change's link is gone and the address stays", async () => {
    const { p, first, firstToken, secondToken } = await chained("ec-undo-chain");
    const undone = await identity.undoEmailChange({ idempotencyKey: idem(), token: firstToken });
    expect(undone.restored).toBe(true);
    expect((await emailOf(p.uuid))?.email).toBe(p.email);
    // The second change went with the first: its link (mailed to `first`) moves nothing.
    expect(
      await outcomeOf(identity.undoEmailChange({ idempotencyKey: idem(), token: secondToken })),
    ).toBe("identity_email_undo_gone");
    expect(await emailOf(p.uuid)).toEqual({ email: p.email, verified: true });
    expect(await eventsOf(p.userId, "email.change_undone")).toHaveLength(1);
    const open = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM email_changes
       WHERE user_id = ${p.uuid} AND (status = 'confirmed' OR undo_token_hash IS NOT NULL)`;
    expect(open?.n).toBe(0);
    // Nothing holds either address any more, and the first link is spent too.
    expect(await addressHeld(first)).toBe(false);
    expect(await addressHeld(p.email)).toBe(false);
    expect(
      await outcomeOf(identity.undoEmailChange({ idempotencyKey: idem(), token: firstToken })),
    ).toBe("identity_email_undo_gone");
  });

  it("undoing the later change first leaves the owner's earlier link working", async () => {
    const { p, first, firstToken, secondToken } = await chained("ec-undo-chain-rev");
    await identity.undoEmailChange({ idempotencyKey: idem(), token: secondToken });
    expect((await emailOf(p.uuid))?.email).toBe(first);
    const undone = await identity.undoEmailChange({ idempotencyKey: idem(), token: firstToken });
    expect(undone.restored).toBe(true);
    expect(await emailOf(p.uuid)).toEqual({ email: p.email, verified: true });
    expect(
      await outcomeOf(identity.undoEmailChange({ idempotencyKey: idem(), token: secondToken })),
    ).toBe("identity_email_undo_gone");
    expect((await emailOf(p.uuid))?.email).toBe(p.email);
  });

  it("works with the flag switched off (a change is never stranded)", async () => {
    const { p, token } = await changed("ec-undo-flagoff");
    accountChangesGate.flag = async () => false;
    expect((await identity.undoEmailChange({ idempotencyKey: idem(), token })).restored).toBe(true);
    expect((await emailOf(p.uuid))?.email).toBe(p.email);
  });
});

describe("an owner's or admin's proposal: never set silently", () => {
  let academy: Academy;
  let other: Academy;
  beforeAll(async () => {
    academy = await provision("ec-prop");
    other = await provision("ec-prop-b");
  });

  const propose = (who: AuthData, userId: string, newEmail: string, idempotencyKey = idem()) =>
    identity.proposeStaffEmail({ userId, idempotencyKey, newEmail }, { authData: who });

  it("an admin proposes; the coach's address stays until they confirm from the new mailbox", async () => {
    const admin = await person("ec-prop-admin", academy, "admin");
    const coach = await person("ec-prop-coach", academy, "coach");
    const next = address("ec-prop-coach-new");
    const publish = vi.spyOn(auditRecorded, "publish");
    expect(await outcomeOf(propose(await admin.auth(), coach.userId, next))).toBe(
      "step_up_required",
    );
    const proposal = await propose(fresh(await admin.auth()), coach.userId, next);
    expect(proposal.userId).toBe(coach.userId);
    expect(new Date(proposal.expiresAt).getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    expect((await emailOf(coach.uuid))?.email).toBe(coach.email);
    // The code went to the new address, naming the academy; the audit line has no address.
    const toNew = sent.filter((m) => m.to === next);
    expect(toNew).toHaveLength(1);
    expect(toNew[0]?.html).toContain("ec-prop academy");
    const lines = publish.mock.calls.map((c) => JSON.stringify(c[0]));
    expect(lines.some((l) => l.includes("member.email_change_proposed"))).toBe(true);
    expect(lines.some((l) => l.includes(next))).toBe(false);
    // The admin sees this academy's waiting proposal.
    const status = await identity.staffEmailProposal(
      { userId: coach.userId },
      { authData: await admin.auth() },
    );
    expect(status.pending?.newEmail).toBe(next);
    // The coach confirms with their own fresh second step (the code alone is not enough).
    const mine = await identity.myEmailChange({ authData: await coach.auth() });
    expect(mine.pending?.proposedBy).toBe("academy");
    expect(mine.pending?.academyId).toBe(academy.tenantId);
    const code = codeFor(coach.userId);
    expect(await outcomeOf(confirm(await coach.auth(), code))).toBe("step_up_required");
    const changed = await confirm(fresh(await coach.auth()), code);
    expect(changed.email).toBe(next);
    expect((await emailOf(coach.uuid))?.email).toBe(next);
  });

  it("refuses a coach as the caller, yourself, an owner by an admin, and an API key", async () => {
    const admin = await person("ec-prop-r-admin", academy, "admin");
    const coach = await person("ec-prop-r-coach", academy, "coach");
    const owner = await person("ec-prop-r-owner", academy, "owner");
    expect(await outcomeOf(propose(fresh(await coach.auth()), admin.userId, address("x1")))).toBe(
      "missing_permission",
    );
    expect(await outcomeOf(propose(fresh(await admin.auth()), admin.userId, address("x2")))).toBe(
      "identity_email_propose_self",
    );
    expect(await outcomeOf(propose(fresh(await admin.auth()), owner.userId, address("x3")))).toBe(
      "identity_email_propose_owner_needs_owner",
    );
    // An API key is refused by identity's `humanOnly` middleware before the handler (see above).
    const keyed = { ...fresh(await admin.auth()), method: "api_key" as const };
    expect(await outcomeOf(propose(keyed, coach.userId, address("x4")))).toBe(
      "api_key_not_allowed",
    );
    // An owner may propose for an admin.
    expect(await outcomeOf(propose(fresh(await owner.auth()), admin.userId, address("x5")))).toBe(
      "ok",
    );
  });

  it("tenant isolation: another academy's staff is not found; a withdraw touches only its own proposal", async () => {
    const adminA = await person("ec-iso-admin-a", academy, "admin");
    const adminB = await person("ec-iso-admin-b", other, "admin");
    const coachB = await person("ec-iso-coach-b", other, "coach");
    expect(
      await outcomeOf(propose(fresh(await adminA.auth()), coachB.userId, address("iso-1"))),
    ).toBe("identity_staff_member_not_found");
    expect(
      await outcomeOf(
        identity.staffEmailProposal({ userId: coachB.userId }, { authData: await adminA.auth() }),
      ),
    ).toBe("identity_staff_member_not_found");
    await propose(fresh(await adminB.auth()), coachB.userId, address("iso-2"));
    expect(
      await outcomeOf(
        identity.withdrawStaffEmailProposal(
          { userId: coachB.userId, idempotencyKey: idem() },
          { authData: await adminA.auth() },
        ),
      ),
    ).toBe("identity_staff_member_not_found");
    const still = await identity.myEmailChange({ authData: await coachB.auth() });
    expect(still.pending?.academyId).toBe(other.tenantId);
    const withdrawn = await identity.withdrawStaffEmailProposal(
      { userId: coachB.userId, idempotencyKey: idem() },
      { authData: await adminB.auth() },
    );
    expect(withdrawn.withdrawn).toBe(true);
    expect((await identity.myEmailChange({ authData: await coachB.auth() })).pending).toBeNull();
  });

  it("a taken address answers like a free one; the person's own request replaces a proposal", async () => {
    const admin = await person("ec-prop-t-admin", academy, "admin");
    const coach = await person("ec-prop-t-coach", academy, "coach");
    const someone = await person("ec-prop-t-someone");
    const answer = await propose(fresh(await admin.auth()), coach.userId, someone.email);
    expect(answer.userId).toBe(coach.userId);
    expect(devEmailChangeCode(coach.userId)).toBeNull();
    expect(sent.filter((m) => m.to === someone.email)).toHaveLength(1);
    await ask(fresh(await coach.auth()), address("ec-prop-t-own"));
    const mine = await identity.myEmailChange({ authData: await coach.auth() });
    expect(mine.pending?.proposedBy).toBe("self");
  });
});

describe("Better Auth's own change-email routes are off (the real auth handler)", () => {
  let server: Server;
  let port = 0;
  beforeAll(async () => {
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      Promise.resolve(betterAuth(req, res)).catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const where = server.address();
    port = typeof where === "object" && where ? where.port : 0;
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  function post(path: string, contentType: string, body: string, token: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const r = request(
        {
          hostname: "127.0.0.1",
          port,
          method: "POST",
          path,
          headers: {
            "content-type": contentType,
            "content-length": String(Buffer.byteLength(body)),
            authorization: `Bearer ${token}`,
          },
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? 0));
        },
      );
      r.on("error", reject);
      r.end(body);
    });
  }

  it("answers 404 for JSON and form-urlencoded, and the address stays", async () => {
    const p = await person("ec-ba");
    const next = address("ec-ba-new");
    for (const path of [
      "/auth/change-email",
      "/auth/email-otp/change-email",
      "/auth/email-otp/request-email-change",
    ]) {
      expect(
        await post(
          path,
          "application/json",
          JSON.stringify({ newEmail: next, email: next, otp: "000000" }),
          p.token,
        ),
        `${path} json`,
      ).toBe(404);
      expect(
        await post(
          path,
          "application/x-www-form-urlencoded",
          new URLSearchParams({ newEmail: next, email: next, otp: "000000" }).toString(),
          p.token,
        ),
        `${path} form`,
      ).toBe(404);
    }
    expect((await emailOf(p.uuid))?.email).toBe(p.email);
  });
});
