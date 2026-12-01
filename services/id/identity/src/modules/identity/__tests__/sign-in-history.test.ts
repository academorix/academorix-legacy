import { randomBytes, randomUUID } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { noteSignIn, recordRefusedSignIn } from "../../sign_in/services/sign-in-alert.service";
import { noteWrongPassword } from "../../sign_in/services/sign-in-lockout.service";
import {
  eraseSignInResidue,
  purgeSignInResidue,
} from "../../sign_in/actions/sign-in-residue.action";

/*
 * ACA-2771: the personal sign-in history. Written for `encore test` (not run on the box). Covers: a
 * sign-in row carries the device label, the method and the country; a wrong password and the try
 * that paused password sign-in are rows of their own (no session); the person's history shows the
 * last 90 days only, newest first, with the outcome; an academy's `audit.view` staff see their
 * members' sign-ins but never the refused tries; another person's history is never shown; the daily
 * sweep keeps 90 days; the account erase deletes the history.
 */

const password = randomBytes(18).toString("base64url");

async function person(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Lina History",
    password,
    givenName: "Lina",
    familyName: "History",
  });
  const uuid = fromPublicId("user", u.userId);
  await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${uuid}`;
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  return {
    userId: u.userId,
    uuid,
    email,
    auth: () => resolveAuth({ authorization: `Bearer ${token}` }),
  };
}

const rowsOf = (uuid: string) =>
  db.queryAll<{
    method: string | null;
    country: string | null;
    outcome: string;
    session: string | null;
  }>`
    SELECT method, country, outcome, session_id AS session FROM sign_in_events
     WHERE user_id = ${uuid} ORDER BY occurred_at DESC`;

describe("what a row records", () => {
  it("a sign-in: the device label, the method and the country", async () => {
    const p = await person("hist-row");
    await noteSignIn(
      {
        id: randomUUID(),
        userId: p.uuid,
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120.0",
        createdAt: new Date(),
        signInMethod: "passkey",
      },
      "AE",
    );
    const [row] = await rowsOf(p.uuid);
    expect(row).toMatchObject({ method: "passkey", country: "AE", outcome: "succeeded" });
  });

  it("a method that is not one is not stored; a country that is not one is refused by the table", async () => {
    const p = await person("hist-junk");
    await noteSignIn({ id: randomUUID(), userId: p.uuid, signInMethod: "telepathy" }, null);
    const [row] = await rowsOf(p.uuid);
    expect(row?.method).toBeNull();
    expect(row?.country).toBeNull();
    await expect(
      db.exec`INSERT INTO sign_in_events (user_id, new_device, outcome, country)
              VALUES (${p.uuid}, false, 'succeeded', 'Dubai')`,
    ).rejects.toThrow();
  });

  it("a wrong password and the pause are rows of their own, with no session", async () => {
    const p = await person("hist-wrong");
    await recordRefusedSignIn(p.uuid, "password_failed", { browser: "Safari", os: "iOS" }, "SA");
    await recordRefusedSignIn(p.uuid, "locked", null, null);
    const rows = await rowsOf(p.uuid);
    expect(rows.filter((r) => r.outcome === "password_failed")).toEqual([
      { method: "password", country: "SA", outcome: "password_failed", session: null },
    ]);
    expect(rows.some((r) => r.outcome === "locked")).toBe(true);
  });

  it("a wrong password through the lockout path writes one row per try", async () => {
    const p = await person("hist-lockout");
    await noteWrongPassword(p.email, 1);
    await noteWrongPassword(p.email, 1);
    await noteWrongPassword(p.email, 5);
    const rows = await rowsOf(p.uuid);
    expect(rows.filter((r) => r.outcome === "password_failed")).toHaveLength(1);
    expect(rows.filter((r) => r.outcome === "locked")).toHaveLength(1);
  });
});

describe("GET /identity/me/security/history", () => {
  it("shows the person's last 90 days, newest first, with method, country and outcome", async () => {
    const p = await person("hist-read");
    const other = await person("hist-read-other");
    await db.exec`INSERT INTO sign_in_events (user_id, occurred_at, browser, os, new_device, method, country, outcome)
      VALUES (${p.uuid}, now() - interval '100 days', 'Chrome', 'macOS', false, 'password', 'AE', 'succeeded')`;
    await recordRefusedSignIn(p.uuid, "password_failed", { browser: "Firefox", os: "Linux" }, "FR");
    await recordRefusedSignIn(other.uuid, "password_failed", null, "DE");
    const page = await identity.mySignInHistory({ limit: 50 }, { authData: await p.auth() });
    const at = page.items.map((i) => Date.parse(i.at));
    expect(at).toEqual([...at].sort((x, y) => y - x));
    for (const item of page.items)
      expect(Date.now() - Date.parse(item.at)).toBeLessThan(91 * 86_400_000);
    expect(page.items.some((i) => i.outcome === "password_failed" && i.country === "FR")).toBe(
      true,
    );
    expect(page.items.some((i) => i.country === "DE")).toBe(false);
    expect(page.items.some((i) => i.outcome === "succeeded")).toBe(true);
  });

  it("an academy's sign-ins list never shows a member's refused tries", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "History group",
      slug: testSlug("hist-acad"),
      name: "History academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const p = await person("hist-acad-member");
    await identity.addMembership({ userId: p.userId, tenantId: t.tenantId, personas: [] });
    await recordRefusedSignIn(p.uuid, "password_failed", null, "AE");
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    const page = await identity.academySignIns({ limit: 100 }, { authData: owner });
    const mine = page.items.filter((i) => i.userId === p.userId);
    expect(mine.length).toBeGreaterThan(0);
    const raw = await rowsOf(p.uuid);
    expect(mine).toHaveLength(raw.filter((r) => r.outcome === "succeeded").length);
  });
});

describe("keeping and erasing", () => {
  beforeAll(async () => {
    await db.exec`DELETE FROM sign_in_events WHERE occurred_at < now() - interval '200 days'`;
  });

  it("the daily sweep keeps 90 days", async () => {
    const p = await person("hist-sweep");
    await db.exec`INSERT INTO sign_in_events (user_id, occurred_at, new_device, outcome)
      VALUES (${p.uuid}, now() - interval '91 days', false, 'succeeded')`;
    const out = await purgeSignInResidue();
    expect(out.signInEvents).toBeGreaterThanOrEqual(1);
    const old = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM sign_in_events
       WHERE user_id = ${p.uuid} AND occurred_at < now() - interval '90 days'`;
    expect(old?.n).toBe(0);
    expect((await rowsOf(p.uuid)).length).toBeGreaterThan(0);
  });

  it("the account erase deletes the history and the address changes", async () => {
    const p = await person("hist-erase");
    await recordRefusedSignIn(p.uuid, "password_failed", null, "AE");
    await db.exec`INSERT INTO email_changes (id, user_id, status, new_email, code_expires_at)
      VALUES (${randomUUID()}, ${p.uuid}, 'pending', ${`n-${p.email}`}, now() + interval '10 minutes')`;
    const tx = await db.begin();
    await eraseSignInResidue(tx, { id: p.uuid, email: p.email, phoneNumber: null });
    await tx.commit();
    expect(await rowsOf(p.uuid)).toEqual([]);
    const changes = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM email_changes WHERE user_id = ${p.uuid}`;
    expect(changes?.n).toBe(0);
  });
});
