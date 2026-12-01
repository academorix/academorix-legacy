import { randomBytes, randomUUID } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { identity, support, tenancy } from "~encore/clients";

import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { testSlug } from "../../../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  overrideEmailSender,
  type EmailInput,
} from "../../../../../../platform/notifications/src/modules/notifications/services/channels.service";
import { recordAccountChange, type AccountChangeInput } from "../actions/account-change";
import { ACCOUNT_EVENT_KEYS, accountEvent, type AccountEventKey } from "../actions/account-events";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { formatChangeAt, placeName } from "../services/mailer.service";
import { changeKeyFor, refused } from "../../security/functions/security-hooks.function";
import {
  eraseSignInResidue,
  purgeSignInResidue,
} from "../../sign_in/actions/sign-in-residue.action";
import { noteSignInCountry } from "../actions/sign-in-country";
import {
  noteWrongPassword,
  sendLockoutEmail,
} from "../../sign_in/services/sign-in-lockout.service";

/*
 * ACA-2772: a security email and an audit event for every account change. Written for `encore
 * test` (not run on the box). For every event in the one table (account-events.ts): told twice with
 * the same key, the email kind is sent once (per recipient), the security event exists once and the
 * audit line exists once in the account's academy (or none where the table names the caller). Then:
 * the email names the change, the time, the device and the place with "This wasn't me" → recovery
 * and carries no code, token or address; an operator's links are Ops'; an unverified address gets no
 * mail; another account's academy never gets a line (tenant isolation); and the wiring: a wrong
 * password, the lockout, a new country, the password changed and sessions revoked on Better Auth's
 * own routes.
 */

const password = randomBytes(18).toString("base64url");
let tenantId: string;
let otherTenantId: string;

async function provision(label: string) {
  return tenancy.provisionTenant({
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
}

beforeAll(async () => {
  tenantId = (await provision("acct-change")).tenantId;
  otherTenantId = (await provision("acct-change-b")).tenantId;
});

interface Account {
  userId: string;
  uuid: string;
  email: string;
}

/** An account, verified (or not), an active member of the academy. */
async function account(label: string, verified = true, academy = tenantId): Promise<Account> {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Huda Account",
    password,
    givenName: "Huda",
    familyName: "Account",
  });
  const uuid = fromPublicId("user", u.userId);
  await db.exec`UPDATE "user" SET "emailVerified" = ${verified} WHERE id = ${uuid}`;
  await identity.addMembership({ userId: u.userId, tenantId: academy, personas: [] });
  return { userId: u.userId, uuid, email };
}

const sent: EmailInput[] = [];
beforeEach(() => {
  sent.length = 0;
  overrideEmailSender(async (i) => {
    sent.push(i);
    return { status: "sent", providerRef: "re_test" };
  });
});
afterEach(() => {
  overrideEmailSender(null);
  vi.restoreAllMocks();
});

const eventsOf = (userId: string, action: string) =>
  db.queryAll<{ details: Record<string, unknown>; actor_id: string | null }>`
    SELECT details, actor_id FROM security_events
     WHERE action = ${action} AND (actor_id = ${userId} OR subject_id = ${userId})`;

const claimsOf = (uuid: string, event: string) =>
  db.queryAll<{ dedupe_hash: string }>`
    SELECT dedupe_hash FROM account_changes WHERE user_id = ${uuid} AND event = ${event}`;

/** Wait for background work (a wrong password is told after the answer). */
async function until<T>(read: () => Promise<T[]>, n: number): Promise<T[]> {
  for (let i = 0; i < 40; i++) {
    const rows = await read();
    if (rows.length >= n) return rows;
    await new Promise((r) => setTimeout(r, 100));
  }
  return read();
}

const inputFor = (key: AccountEventKey, a: Account): AccountChangeInput => ({
  event: key,
  userUuid: a.uuid,
  dedupe: "change-1",
  device: { browser: "Chrome", os: "macOS" },
  country: "AE",
  previousEmail: key === "email.changed" ? `old-${a.email}` : undefined,
  lockout: key === "sign_in.locked" ? { attempts: 5, minutes: 15 } : undefined,
});

describe("every account event is told once: the email, the security event, the audit row", () => {
  for (const key of ACCOUNT_EVENT_KEYS)
    it(`${key} is told once`, async () => {
      const spec = accountEvent(key);
      const a = await account(`acct-${key.replace(/[._]/g, "-")}`);
      const publish = vi.spyOn(auditRecorded, "publish");
      expect(await recordAccountChange(inputFor(key, a))).toBe("told");
      // A retried hook, a retried request, a second instance: nothing more.
      expect(await recordAccountChange(inputFor(key, a))).toBe("already_told");

      const mails = spec.email === null ? 0 : key === "email.changed" ? 2 : 1;
      expect(sent).toHaveLength(mails);
      expect(sent.map((m) => m.to).sort()).toEqual(
        mails === 0 ? [] : key === "email.changed" ? [a.email, `old-${a.email}`].sort() : [a.email],
      );
      expect(new Set(sent.map((m) => m.idempotencyKey)).size).toBe(mails);
      expect(await claimsOf(a.uuid, key)).toHaveLength(1);

      const events = (await eventsOf(a.userId, spec.security)).filter(
        (e) => e.details.event === key,
      );
      expect(events).toHaveLength(spec.by.security === "dispatcher" ? 1 : 0);

      const lines = publish.mock.calls
        .map(([m]) => m)
        .filter((m) => m.action === spec.audit && m.target.id === a.userId);
      expect(lines.map((l) => l.tenantId)).toEqual(
        spec.audit && spec.by.audit === "dispatcher" ? [tenantId] : [],
      );
      // Value-free: the event word, never an address, a device or a place.
      expect(JSON.stringify(lines) + JSON.stringify(events)).not.toMatch(
        /@|Chrome|macOS|AE"|United Arab Emirates/,
      );
    });
});

describe("a claim is one account's: the same event and key on two accounts are both told", () => {
  for (const key of ACCOUNT_EVENT_KEYS)
    it(`${key} on two accounts with the same key tells each`, async () => {
      const spec = accountEvent(key);
      const slug = key.replace(/[._]/g, "-");
      const a = await account(`acct-pair-a-${slug}`);
      const b = await account(`acct-pair-b-${slug}`);
      expect(await recordAccountChange(inputFor(key, a))).toBe("told");
      expect(await recordAccountChange(inputFor(key, b))).toBe("told");
      expect(await claimsOf(a.uuid, key)).toHaveLength(1);
      expect(await claimsOf(b.uuid, key)).toHaveLength(1);
      const to = sent.map((m) => m.to);
      expect(to.filter((t) => t === a.email)).toHaveLength(spec.email === null ? 0 : 1);
      expect(to.filter((t) => t === b.email)).toHaveLength(spec.email === null ? 0 : 1);
      for (const x of [a, b]) {
        const events = (await eventsOf(x.userId, spec.security)).filter(
          (e) => e.details.event === key,
        );
        expect(events).toHaveLength(spec.by.security === "dispatcher" ? 1 : 0);
      }
    });
});

describe("the account-change email", () => {
  it("names the change, the time, the device and the place, with This wasn't me → recovery", async () => {
    const a = await account("acct-mail");
    await recordAccountChange({
      ...inputFor("passkey.added", a),
      at: new Date("2026-11-29T09:14:00Z"),
    });
    expect(sent).toHaveLength(1);
    const [mail] = sent;
    expect(mail?.subject).toBe("A passkey was added to your account");
    expect(mail?.text).toContain("Chrome on macOS");
    expect(mail?.text).toContain("United Arab Emirates");
    expect(mail?.text).toContain("29 Nov 2026");
    expect(mail?.html).toContain(new URL("/forgot-password", envConfig().authUrl).toString());
    expect(mail?.html).toContain("This wasn&#x27;t me");
    // No code, token, sign-in link or address in the words.
    expect(`${mail?.subject}\n${mail?.text}`).not.toMatch(/\b\d{6,}\b|[?&](token|code)=|@/);
  });

  it("is written in the account's language (Arabic: right to left)", async () => {
    const a = await account("acct-mail-ar");
    await db.exec`UPDATE "user" SET locale = 'ar' WHERE id = ${a.uuid}`;
    await recordAccountChange(inputFor("totp.disabled", a));
    expect(sent[0]?.html).toContain('dir="rtl"');
    expect(sent[0]?.subject).toMatch(/[؀-ۿ]/);
    expect(sent[0]?.text).toContain(placeName("AE", "ar") ?? "missing");
  });

  it("an operator's review and recovery links are Ops'", async () => {
    const a = await account("acct-mail-op");
    await support.devAddOperator({ userId: a.userId, capabilities: [] });
    await recordAccountChange(inputFor("password.changed", a));
    const ops = envConfig().opsUrl;
    expect(sent[0]?.html).toContain(ops ? new URL("/", ops).toString() : "/me/security");
  });

  it("an unverified address gets no mail; the event is still recorded", async () => {
    const a = await account("acct-unverified", false);
    expect(await recordAccountChange(inputFor("passkey.removed", a))).toBe("told");
    expect(sent).toEqual([]);
    expect(await eventsOf(a.userId, "passkey.removed")).toHaveLength(1);
  });

  it("no account: nothing at all", async () => {
    expect(
      await recordAccountChange({ event: "passkey.added", userUuid: randomUUID(), dedupe: "x" }),
    ).toBe("no_account");
    expect(sent).toEqual([]);
  });

  it("another academy never gets a line about this account (tenant isolation)", async () => {
    const a = await account("acct-iso");
    await account("acct-iso-other", true, otherTenantId);
    const publish = vi.spyOn(auditRecorded, "publish");
    await recordAccountChange(inputFor("password.changed", a));
    const tenants = publish.mock.calls.map(([m]) => m.tenantId);
    expect(tenants).toContain(tenantId);
    expect(tenants).not.toContain(otherTenantId);
  });

  it("a change made by an administrator names them; one that happened to the account names the system", async () => {
    const a = await account("acct-actor");
    const publish = vi.spyOn(auditRecorded, "publish");
    await recordAccountChange({
      ...inputFor("sign_in.password_failed", a),
      actor: { system: "Academorix sign-in" },
    });
    const line = publish.mock.calls.map(([m]) => m).find((m) => m.target.id === a.userId);
    expect(line?.actor).toMatchObject({ userId: null, role: "system" });
    const [event] = await eventsOf(a.userId, "sign_in.password_failed");
    expect(event?.actor_id).toBeNull();
  });

  it("a claim is swept after 30 days and erased with the account", async () => {
    const a = await account("acct-sweep");
    await recordAccountChange(inputFor("passkey.added", a));
    await recordAccountChange(inputFor("passkey.removed", a));
    await db.exec`
      UPDATE account_changes SET at = now() - interval '40 days'
       WHERE user_id = ${a.uuid} AND event = 'passkey.added'`;
    expect((await purgeSignInResidue()).accountChanges).toBeGreaterThanOrEqual(1);
    expect(await claimsOf(a.uuid, "passkey.added")).toHaveLength(0);
    expect(await claimsOf(a.uuid, "passkey.removed")).toHaveLength(1);
    const tx = await db.begin();
    await eraseSignInResidue(tx, { id: a.uuid, email: a.email, phoneNumber: null });
    await tx.commit();
    expect(await claimsOf(a.uuid, "passkey.removed")).toHaveLength(0);
  });

  it("writes the time with Latin digits in every language", () => {
    expect(formatChangeAt(new Date("2026-11-29T09:14:00Z"), "ar")).not.toMatch(/[٠-٩]/);
    expect(formatChangeAt(new Date("2026-11-29T09:14:00Z"), "ar")).toMatch(/09|9/);
    expect(placeName("FR", "fr")).toBe("France");
    expect(placeName(null, "en")).toBeNull();
    expect(placeName("not-a-code", "en")).toBeNull();
  });
});

describe("the wiring", () => {
  it("a wrong password is one event and one audit line per try, no email", async () => {
    const a = await account("acct-wrong");
    await noteWrongPassword(a.email, 1);
    await noteWrongPassword(a.email, 1);
    await noteWrongPassword(a.email, 2);
    expect(await until(() => eventsOf(a.userId, "sign_in.password_failed"), 2)).toHaveLength(2);
    expect(sent).toEqual([]);
    // An address without an account: nothing (and no error).
    await expect(noteWrongPassword("nobody-here@example.test", 1)).resolves.toBeUndefined();
  });

  it("a wrong password through Better Auth is recorded after the answer", async () => {
    const a = await account("acct-wrong-route");
    await expect(
      getAuth().api.signInEmail({ body: { email: a.email, password: "not-the-password-1" } }),
    ).rejects.toBeTruthy();
    expect(await until(() => eventsOf(a.userId, "sign_in.password_failed"), 1)).toHaveLength(1);
  });

  it("the lockout is told once per window, with the sign-in attempts mail", async () => {
    const a = await account("acct-locked");
    await sendLockoutEmail(a.email);
    await sendLockoutEmail(a.email);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toMatch(/sign-in|attempt|paused/i);
    expect(await eventsOf(a.userId, "sign_in.locked")).toHaveLength(1);
  });

  it("two accounts locked in the same window are each told", async () => {
    const a = await account("acct-locked-pair-a");
    const b = await account("acct-locked-pair-b");
    const now = Date.now();
    await sendLockoutEmail(a.email, now);
    await sendLockoutEmail(b.email, now);
    expect(sent.map((m) => m.to).sort()).toEqual([a.email, b.email].sort());
    expect(await eventsOf(a.userId, "sign_in.locked")).toHaveLength(1);
    expect(await eventsOf(b.userId, "sign_in.locked")).toHaveLength(1);
  });

  it("the same wrong try on two accounts in one window is a line for each", async () => {
    const a = await account("acct-wrong-pair-a");
    const b = await account("acct-wrong-pair-b");
    const now = Date.now();
    await noteWrongPassword(a.email, 1, now);
    await noteWrongPassword(b.email, 1, now);
    expect(await until(() => eventsOf(a.userId, "sign_in.password_failed"), 1)).toHaveLength(1);
    expect(await until(() => eventsOf(b.userId, "sign_in.password_failed"), 1)).toHaveLength(1);
  });

  it("a new country: the first is silent, a new one is told once, a known one never", async () => {
    const a = await account("acct-country");
    const session = {
      id: randomUUID(),
      userId: a.uuid,
      userAgent: "Mozilla/5.0 (Macintosh) Chrome/131",
    };
    expect(await noteSignInCountry(session, "AE")).toBe("first_country");
    expect(await noteSignInCountry(session, null)).toBe("no_country");
    expect(sent).toEqual([]);
    expect(await noteSignInCountry(session, "FR")).toBe("new_country");
    expect(await noteSignInCountry(session, "FR")).toBe("known_country");
    expect(await noteSignInCountry(session, "AE")).toBe("known_country");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toBe("Your account was signed in from a new country");
    expect(sent[0]?.text).toContain("France");
    expect(await eventsOf(a.userId, "sign_in.new_country")).toHaveLength(1);
    // The code itself is never stored: only HMACs.
    const stored = await db.queryAll<{ country_hash: string }>`
      SELECT country_hash FROM known_countries WHERE user_id = ${a.uuid}`;
    expect(stored).toHaveLength(2);
    expect(stored.map((r) => r.country_hash).join()).not.toMatch(/\b(AE|FR)\b/);
  });

  it("the password changed while signed in, and other sessions revoked, on Better Auth's routes", async () => {
    const a = await account("acct-routes");
    const first = (await getAuth().api.signInEmail({ body: { email: a.email, password } })).token;
    await getAuth().api.signInEmail({ body: { email: a.email, password } });
    const headers = new Headers({ authorization: `Bearer ${first}` });
    await getAuth().api.revokeOtherSessions({ headers });
    expect(await eventsOf(a.userId, "session.revoked")).not.toHaveLength(0);
    expect(sent.map((m) => m.subject)).toContain("A session was signed out of your account");
    sent.length = 0;
    await getAuth().api.changePassword({
      body: { currentPassword: password, newPassword: `${password}-next` },
      headers,
    });
    expect(await eventsOf(a.userId, "password.changed")).toHaveLength(1);
    expect(sent.map((m) => m.subject)).toEqual(["Your password was changed"]);
  });

  it("a refused answer is never told; a change's key never holds a raw id or token", () => {
    expect(refused(new Error("no"))).toBe(true);
    expect(refused({ status: 400 })).toBe(true);
    expect(refused({ statusCode: 401 })).toBe(true);
    expect(refused({ status: true })).toBe(false);
    expect(refused({ token: "t" })).toBe(false);
    const facts = { sessionId: "s1", now: Date.UTC(2026, 10, 29, 9, 14) };
    const pk = changeKeyFor("/passkey/verify-registration", {
      ...facts,
      body: {},
      returned: { id: "credential-123" },
    });
    expect(pk).not.toContain("credential-123");
    const rv = changeKeyFor("/revoke-session", {
      ...facts,
      body: { token: "tok-abc" },
      returned: null,
    });
    expect(rv).not.toContain("tok-abc");
    expect(changeKeyFor("/two-factor/disable", { ...facts, body: {}, returned: null })).not.toBe(
      changeKeyFor("/two-factor/disable", {
        ...facts,
        now: facts.now + 120_000,
        body: {},
        returned: null,
      }),
    );
  });
});
