import { fromPublicId, uuidv7 } from "@academorix/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { iam, identity, support, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import {
  overrideEmailSender,
  type EmailInput,
} from "../../../../../../platform/notifications/src/modules/notifications/services/channels.service";
import { db } from "../../../database/database";
import { WEB_DELETION_LIMITS } from "../actions/account-deletion-web";
import { webDeletionIdentifier } from "../actions/web-deletion-link";

/*
 * ACA-2557 (Legal v2.2 T10): account deletion from the website, without the app. The visitor types
 * the address; the account's own inbox gets a single-use link; pressing "Delete my account" on the
 * page it opens marks the account exactly as the app does (sessions end, sign-in stops, the data is
 * erased within 30 days). The answer never says whether an address has an account, a link works
 * once and for 60 minutes, and an academy owner or an Ops operator is never marked this way.
 */

const sent: EmailInput[] = [];
beforeEach(() => {
  sent.length = 0;
  overrideEmailSender(async (i) => {
    sent.push(i);
    return { status: "sent", providerRef: "re_test" };
  });
});
afterEach(() => overrideEmailSender(null));

const LINK = /\/delete-account\/([A-Za-z0-9_-]{43})/;

/** The token of the last link mailed to `email` (the request answers at the floor, the mail may follow). */
async function mailedToken(email: string): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const mail = [...sent].reverse().find((m) => m.to === email);
    const token = mail ? LINK.exec(mail.html)?.[1] : undefined;
    if (token) return token;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no deletion link mailed to ${email}`);
}

async function member(prefix: string) {
  const email = `${testSlug(prefix)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Web Deletion",
    password: null,
    givenName: "Web",
    familyName: "Deletion",
  });
  const uuid = fromPublicId("user", u.userId);
  await db.exec`
    INSERT INTO "session" (id, "userId", token, "expiresAt", "createdAt", "updatedAt")
    VALUES (${uuidv7()}, ${uuid}, ${`tok-${uuidv7()}`}, now() + interval '1 day', now(), now())`;
  return { email, userId: u.userId, uuid };
}

const markedAt = async (uuid: string) =>
  (
    await db.queryRow<{ at: Date | null }>`
      SELECT "deletion_requested_at" AS at FROM "user" WHERE id = ${uuid}`
  )?.at ?? null;

const sessions = async (uuid: string) =>
  (
    await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${uuid}`
  )?.n ?? 0;

async function ownerOfAnAcademy(prefix: string) {
  const m = await member(prefix);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "Web deletion group",
    slug: testSlug(prefix),
    name: "Web deletion academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const boss = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await identity.addMembership({ userId: m.userId, tenantId: t.tenantId, personas: [] });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: m.userId, role: "owner", scopeId: t.rootScopeId },
    { authData: boss },
  );
  return m;
}

describe("POST /identity/deletion-requests (ACA-2557)", () => {
  it("answers the same for an account and an unknown address, and mails only the account", async () => {
    const m = await member("webdel-known");
    const unknown = `${testSlug("webdel-none")}@example.test`;

    await expect(identity.requestWebDeletion({ email: m.email, locale: "en" })).resolves.toEqual({
      status: "link_sent",
    });
    await expect(identity.requestWebDeletion({ email: unknown, locale: "en" })).resolves.toEqual({
      status: "link_sent",
    });

    const token = await mailedToken(m.email);
    expect(sent.some((s) => s.to === unknown)).toBe(false);
    const mail = sent.find((s) => s.to === m.email);
    expect(mail?.subject).toBe("Confirm you want to delete your Academorix account");
    // Nothing is marked by asking: only the confirm on the page does that.
    expect(await markedAt(m.uuid)).toBeNull();
    expect(await sessions(m.uuid)).toBe(1);
    // Only the hash is stored, with the account as its value, for 60 minutes.
    const row = await db.queryRow<{ value: string; expiresAt: Date }>`
      SELECT value, "expiresAt" FROM verification WHERE identifier = ${webDeletionIdentifier(token)}`;
    expect(row?.value).toBe(m.uuid);
    const minutes = ((row?.expiresAt.getTime() ?? 0) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(55);
    expect(minutes).toBeLessThanOrEqual(60);
    const plain = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM verification WHERE identifier LIKE ${`%${token}%`}`;
    expect(plain?.n).toBe(0);
  });

  it("links to the page in the language the request was made in", async () => {
    const m = await member("webdel-ar");
    await identity.requestWebDeletion({ email: m.email, locale: "ar" });
    await mailedToken(m.email);
    const mail = sent.find((s) => s.to === m.email);
    expect(mail?.html).toMatch(/\/ar\/delete-account\/[A-Za-z0-9_-]{43}/);
    expect(mail?.html).toContain('dir="rtl"');
  });

  it("refuses a malformed address with a field message", async () => {
    await expect(identity.requestWebDeletion({ email: "not-an-address" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("keeps one live link per account: a new request replaces the one before", async () => {
    const m = await member("webdel-replace");
    await identity.requestWebDeletion({ email: m.email });
    const first = await mailedToken(m.email);
    sent.length = 0;
    await identity.requestWebDeletion({ email: m.email });
    const second = await mailedToken(m.email);
    expect(second).not.toBe(first);
    await expect(identity.confirmWebDeletion({ token: first })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(identity.confirmWebDeletion({ token: second })).resolves.toEqual({
      outcome: "requested",
    });
  });

  it("sends nothing for an account already asked for", async () => {
    const m = await member("webdel-asked");
    await db.exec`UPDATE "user" SET "deletion_requested_at" = now() WHERE id = ${m.uuid}`;
    await expect(identity.requestWebDeletion({ email: m.email })).resolves.toEqual({
      status: "link_sent",
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(sent.some((s) => s.to === m.email)).toBe(false);
  });

  it("limits requests per address", async () => {
    const m = await member("webdel-limit");
    for (let i = 0; i < WEB_DELETION_LIMITS.email.max; i++)
      await identity.requestWebDeletion({ email: m.email });
    await expect(identity.requestWebDeletion({ email: m.email })).rejects.toMatchObject({
      code: "resource_exhausted",
    });
  });
});

describe("POST /identity/deletion-requests/confirm (ACA-2557)", () => {
  it("marks the account like the app does: sessions end and sign-in stops", async () => {
    const m = await member("webdel-confirm");
    await identity.requestWebDeletion({ email: m.email });
    const token = await mailedToken(m.email);
    sent.length = 0;

    await expect(identity.confirmWebDeletion({ token })).resolves.toEqual({
      outcome: "requested",
    });

    expect(await markedAt(m.uuid)).not.toBeNull();
    expect(await sessions(m.uuid)).toBe(0);
    // The member is told once that the request was received (erased within 30 days).
    const notice = sent.find((s) => s.to === m.email);
    expect(notice?.subject).toBe("We received your request to delete your account");
    expect(notice?.text).toContain("within 30 days");
  });

  it("works once: the same link pressed again is refused and changes nothing", async () => {
    const m = await member("webdel-once");
    await identity.requestWebDeletion({ email: m.email });
    const token = await mailedToken(m.email);
    await identity.confirmWebDeletion({ token });
    const first = await markedAt(m.uuid);
    await expect(identity.confirmWebDeletion({ token })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    expect(await markedAt(m.uuid)).toEqual(first);
  });

  it("refuses an expired link, a made-up token and a malformed one", async () => {
    const m = await member("webdel-expired");
    await identity.requestWebDeletion({ email: m.email });
    const token = await mailedToken(m.email);
    await db.exec`
      UPDATE verification SET "expiresAt" = now() - interval '1 minute'
      WHERE identifier = ${webDeletionIdentifier(token)}`;
    for (const t of [token, "Z".repeat(43), "short", `${token}x`])
      await expect(identity.confirmWebDeletion({ token: t })).rejects.toMatchObject({
        code: "invalid_argument",
      });
    expect(await markedAt(m.uuid)).toBeNull();
    expect(await sessions(m.uuid)).toBe(1);
  });

  it("refuses an academy owner until ownership is transferred: nothing is marked", async () => {
    const m = await ownerOfAnAcademy("webdel-owner");
    await identity.requestWebDeletion({ email: m.email });
    const token = await mailedToken(m.email);
    await expect(identity.confirmWebDeletion({ token })).resolves.toEqual({
      outcome: "owner_must_transfer",
    });
    expect(await markedAt(m.uuid)).toBeNull();
    expect(await sessions(m.uuid)).toBe(1);
  });

  it("sends an Ops operator to the signed-in path: the inbox alone never deletes the account", async () => {
    const m = await member("webdel-op");
    await support.devAddOperator({ userId: m.userId, capabilities: ["support"] });
    await identity.requestWebDeletion({ email: m.email });
    const token = await mailedToken(m.email);
    await expect(identity.confirmWebDeletion({ token })).resolves.toEqual({
      outcome: "operator_must_sign_in",
    });
    expect(await markedAt(m.uuid)).toBeNull();
    expect(await sessions(m.uuid)).toBe(1);
  });

  it("a link for an account that was erased meanwhile is refused", async () => {
    const m = await member("webdel-erased");
    await identity.requestWebDeletion({ email: m.email });
    const token = await mailedToken(m.email);
    await db.exec`UPDATE "user" SET "erased_at" = now() WHERE id = ${m.uuid}`;
    await expect(identity.confirmWebDeletion({ token })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("the app's request and the website's confirm mark the account once between them", async () => {
    const m = await member("webdel-both");
    await identity.requestWebDeletion({ email: m.email });
    const token = await mailedToken(m.email);
    await identity.requestDeletion(
      { idempotencyKey: idem() },
      { authData: authAs({ tenantID: null, userID: m.userId }) },
    );
    const first = await markedAt(m.uuid);
    expect(first).not.toBeNull();
    sent.length = 0;
    await expect(identity.confirmWebDeletion({ token })).resolves.toEqual({
      outcome: "requested",
    });
    expect(await markedAt(m.uuid)).toEqual(first);
    // No second "request received" email.
    expect(sent.some((s) => s.subject === "We received your request to delete your account")).toBe(
      false,
    );
  });
});
