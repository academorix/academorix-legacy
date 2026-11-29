import { randomUUID } from "node:crypto";

import { uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { testSlug } from "../../../../../../lib/testing";
import { db } from "../../../infra/database";
import { codeBrowserIdentifier, codeIdentifier } from "../functions/sign-in-code-rule";
import { eraseSignInResidue, purgeSignInResidue } from "../actions/sign-in-residue";

/*
 * ACA-1450 (ID-D12 follow-ups 13, 108, 122, 128, 131): Better Auth's one-time rows and the Ops
 * request rows do not outlive their expiry by more than a day, and the account erase takes the
 * erased account's rows at once — by id, by address (magic link in any case, the typed code and
 * its browser binding) and by number.
 */

const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000);

async function verificationRow(identifier: string, value: string, expiresAt: Date) {
  const id = uuidv7();
  await db.exec`
    INSERT INTO verification (id, identifier, value, "expiresAt")
    VALUES (${id}, ${identifier}, ${value}, ${expiresAt})`;
  return id;
}

const exists = async (id: string) =>
  (await db.queryRow<{ n: number }>`SELECT count(*)::int AS n FROM verification WHERE id = ${id}`)!
    .n === 1;

async function user() {
  const id = uuidv7();
  const email = `${testSlug("residue")}@example.test`;
  const phone = `+9715${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  await db.exec`
    INSERT INTO "user" (id, name, email, "emailVerified", "phoneNumber", "phoneNumberVerified")
    VALUES (${id}, 'Residue', ${email}, true, ${phone}, true)`;
  return { id, email, phone };
}

async function operatorRequest(userId: string, expiresAt: Date) {
  const id = randomUUID();
  await db.exec`
    INSERT INTO operator_sign_in_requests (id, user_id, link_hash, code_hash, challenge, expires_at)
    VALUES (${id}::uuid, ${userId}, ${`link-${id}`}, 'code', 'challenge', ${expiresAt})`;
  return id;
}

const operatorRequestExists = async (id: string) =>
  (await db.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM operator_sign_in_requests WHERE id = ${id}::uuid`)!.n === 1;

describe("sign-in residue (ACA-1450)", () => {
  it("the daily sweep deletes rows expired over an hour ago and keeps live and just-expired rows", async () => {
    const u = await user();
    const old = await verificationRow(
      `magic-link:${testSlug("old")}`,
      JSON.stringify({ type: "magic-link", email: u.email }),
      minutesFromNow(-120),
    );
    const recent = await verificationRow(
      `reset-password:${testSlug("recent")}`,
      u.id,
      minutesFromNow(-10),
    );
    const live = await verificationRow(
      `magic-link:${testSlug("live")}`,
      JSON.stringify({ type: "magic-link", email: u.email }),
      minutesFromNow(10),
    );
    const oldOps = await operatorRequest(u.id, minutesFromNow(-120));
    const liveOps = await operatorRequest(u.id, minutesFromNow(10));

    const out = await purgeSignInResidue();
    expect(out.verification).toBeGreaterThanOrEqual(1);
    expect(out.operatorRequests).toBeGreaterThanOrEqual(1);

    expect(await exists(old)).toBe(false);
    expect(await exists(recent)).toBe(true);
    expect(await exists(live)).toBe(true);
    expect(await operatorRequestExists(oldOps)).toBe(false);
    expect(await operatorRequestExists(liveOps)).toBe(true);
  });

  it("the account erase deletes the account's live rows by id, address and number, and nobody else's", async () => {
    const u = await user();
    const other = await user();
    const byId = await verificationRow(`reset-password:${testSlug("r")}`, u.id, minutesFromNow(30));
    const byAddress = await verificationRow(
      `magic-link:${testSlug("m")}`,
      // Typed in another case: still the same address.
      JSON.stringify({ type: "magic-link", email: u.email.toUpperCase(), name: "" }),
      minutesFromNow(10),
    );
    const byNumber = await verificationRow(
      `phone-number-otp-${u.phone}`,
      "123456:0",
      minutesFromNow(5),
    );
    // The typed code and its browser binding name the address in their identifier.
    const byCode = await verificationRow(codeIdentifier(u.email), "hash:0", minutesFromNow(10));
    const byCodeBrowser = await verificationRow(
      codeBrowserIdentifier(u.email),
      "browser-hash",
      minutesFromNow(10),
    );
    const othersCode = await verificationRow(
      codeIdentifier(other.email),
      "hash:0",
      minutesFromNow(10),
    );
    // Another person's magic link whose address merely contains this one stays.
    const othersLink = await verificationRow(
      `magic-link:${testSlug("o")}`,
      JSON.stringify({ type: "magic-link", email: `x${u.email}` }),
      minutesFromNow(10),
    );
    const othersReset = await verificationRow(
      `reset-password:${testSlug("or")}`,
      other.id,
      minutesFromNow(30),
    );
    // A non-JSON value is never cast.
    const plain = await verificationRow(`2fa-attempts-${testSlug("a")}`, "0", minutesFromNow(5));
    const ops = await operatorRequest(u.id, minutesFromNow(10));
    const othersOps = await operatorRequest(other.id, minutesFromNow(10));

    const tx = await db.begin();
    try {
      await eraseSignInResidue(tx, { id: u.id, email: u.email, phoneNumber: u.phone });
      await tx.commit();
    } catch (e) {
      await tx.rollback();
      throw e;
    }

    expect(await exists(byId)).toBe(false);
    expect(await exists(byAddress)).toBe(false);
    expect(await exists(byNumber)).toBe(false);
    expect(await exists(byCode)).toBe(false);
    expect(await exists(byCodeBrowser)).toBe(false);
    expect(await operatorRequestExists(ops)).toBe(false);

    expect(await exists(othersLink)).toBe(true);
    expect(await exists(othersReset)).toBe(true);
    expect(await exists(othersCode)).toBe(true);
    expect(await exists(plain)).toBe(true);
    expect(await operatorRequestExists(othersOps)).toBe(true);
  });
});
