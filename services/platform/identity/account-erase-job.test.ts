import { uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { testSlug } from "../../lib/testing";
import { ERASE_AFTER_DAYS, eraseDeletedAccounts } from "./account-erase-job";
import { db } from "./db";
import { codeBrowserIdentifier, codeIdentifier } from "./sign-in-code-rule";

/*
 * S.64: the erase cron anonymises an account once, in one transaction, and never again — a past
 * deletion is neither re-erased nor re-announced on later runs; a recent request waits.
 */

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);

async function user(requestedAt: Date | null) {
  const id = uuidv7();
  await db.exec`
    INSERT INTO "user" (id, name, email, "emailVerified", image, "deletion_requested_at",
                        "phoneNumber", "phoneNumberVerified", "preferredName",
                        "avatarChoice", "avatar")
    VALUES (${id}, 'Erase Me', ${`${testSlug("erase")}@example.test`}, true,
            'https://example.test/me.png', ${requestedAt},
            ${`+9715${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`}, true, 'Mo', 'f07',
            '{"hair":"bob"}'::jsonb)`;
  await db.exec`
    INSERT INTO "account" (id, "accountId", "providerId", "userId", password, "updatedAt")
    VALUES (${uuidv7()}, ${id}, 'credential', ${id}, 'hash', now())`;
  return id;
}

const row = (id: string) =>
  db.queryRow<{
    name: string;
    email: string;
    image: string | null;
    phoneNumber: string | null;
    preferredName: string | null;
    avatarChoice: string | null;
    avatar: unknown;
    erased_at: Date | null;
  }>`
    SELECT name, email, image, "phoneNumber", "preferredName", "avatarChoice", "avatar", "erased_at"
      FROM "user" WHERE id = ${id}`;
const accounts = async (id: string) =>
  (await db.queryRow<{
    n: number;
  }>`SELECT count(*)::int AS n FROM "account" WHERE "userId" = ${id}`)!.n;

describe("erase-deleted-accounts (S.64)", () => {
  it("erases a due account once and never re-erases or re-publishes it", async () => {
    const due = await user(daysAgo(ERASE_AFTER_DAYS + 1));
    const recent = await user(daysAgo(ERASE_AFTER_DAYS - 1));
    const kept = await user(null);

    const first = await eraseDeletedAccounts();
    expect(first.erased).toBeGreaterThanOrEqual(1);
    const erased = await row(due);
    expect(erased).toMatchObject({
      name: "Deleted user",
      image: null,
      phoneNumber: null,
      preferredName: null,
      avatarChoice: null,
      avatar: null,
    });
    expect(erased!.email).toMatch(/^deleted\+usr_.+@invalid\.academorix\.com$/);
    expect(erased!.erased_at).not.toBeNull();
    expect(await accounts(due)).toBe(0);

    // Not yet due, and never requested: untouched.
    expect((await row(recent))!.name).toBe("Erase Me");
    expect(await accounts(recent)).toBe(1);
    expect((await row(kept))!.name).toBe("Erase Me");

    // A second run finds nothing left to erase: no second publish, erased_at unchanged.
    const second = await eraseDeletedAccounts();
    expect(second.erased).toBe(0);
    expect((await row(due))!.erased_at).toEqual(erased!.erased_at);
  });

  it("clears the typed-code rows that hold the address, and sweeps old verification rows", async () => {
    const due = await user(daysAgo(ERASE_AFTER_DAYS + 1));
    const email = (await row(due))!.email;
    const keep = `${testSlug("keep")}@example.test`;
    const put = (identifier: string, expires: Date) =>
      db.exec`INSERT INTO "verification" (id, identifier, value, "expiresAt")
              VALUES (${uuidv7()}, ${identifier}, 'x', ${expires})`;
    const soon = new Date(Date.now() + 600_000);
    await put(codeIdentifier(email), soon);
    await put(codeBrowserIdentifier(email), soon);
    await put(codeIdentifier(keep), soon);
    await put(`sweep-${testSlug("old")}`, daysAgo(3));
    await eraseDeletedAccounts();
    const left = async (identifier: string) =>
      (await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM "verification" WHERE identifier = ${identifier}`)!.n;
    expect(await left(codeIdentifier(email))).toBe(0);
    expect(await left(codeBrowserIdentifier(email))).toBe(0);
    expect(await left(codeIdentifier(keep))).toBe(1);
    const old = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "verification" WHERE identifier LIKE 'sweep-%'
        AND "expiresAt" < now() - interval '1 day'`;
    expect(old!.n).toBe(0);
  });
});
