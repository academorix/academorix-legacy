import { uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { testSlug } from "../../lib/testing";
import {
  ERASE_SWEEP_LEAD_MS,
  ERASE_WITHIN_DAYS,
  eraseDeletedAccounts,
  eraseThreshold,
} from "./account-erase-job";
import { db } from "./db";

/*
 * S.64: the erase cron anonymises an account once, in one transaction, and never again — a past
 * deletion is neither re-erased nor re-announced on later runs; a recent request waits.
 * ACA-2557 (Legal v2.2 T10): every account is erased within 30 days of its request, never after.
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
    const due = await user(daysAgo(ERASE_WITHIN_DAYS + 1));
    const recent = await user(daysAgo(ERASE_WITHIN_DAYS - 1));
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
});

const HOUR = 3_600_000;
const hoursAgo = (h: number) => new Date(Date.now() - h * HOUR);

describe("erased within 30 days of the request (ACA-2557, Legal v2.2 T10)", () => {
  it("the deadline is 30 days and the hourly sweep erases two runs before it", () => {
    expect(ERASE_WITHIN_DAYS).toBe(30);
    expect(ERASE_SWEEP_LEAD_MS).toBe(2 * HOUR);
    const now = Date.UTC(2026, 11, 31, 12, 3);
    // Due once the request is 30 days old less the lead: the request time at or before this.
    expect(eraseThreshold(now, 30).getTime()).toBe(now - 30 * 24 * HOUR + 2 * HOUR);
  });

  it("an hourly run never leaves a request past its 30th day", () => {
    // The worst case: a request made just after a run's threshold. The next due run is at most one
    // hour after the request turns 30 days less the lead, so it lands before the deadline.
    const requested = Date.UTC(2026, 10, 1, 9, 17, 41);
    const deadline = requested + 30 * 24 * HOUR;
    const firstDueRun = Math.ceil((deadline - ERASE_SWEEP_LEAD_MS) / HOUR) * HOUR;
    expect(eraseThreshold(firstDueRun, 30).getTime()).toBeGreaterThanOrEqual(requested);
    expect(firstDueRun).toBeLessThan(deadline);
    // One failed run: the next one is still not after the deadline.
    expect(firstDueRun + HOUR).toBeLessThanOrEqual(deadline);
  });

  it("erases a request inside the last hour before its deadline and leaves one that has longer", async () => {
    const inLastHour = await user(hoursAgo(30 * 24 - 1));
    const notYet = await user(hoursAgo(30 * 24 - 3));

    await eraseDeletedAccounts();

    const gone = await row(inLastHour);
    expect(gone?.name).toBe("Deleted user");
    expect(gone?.erased_at ?? null).not.toBeNull();
    const waiting = await row(notYet);
    expect(waiting?.name).toBe("Erase Me");
    expect(waiting?.erased_at ?? null).toBeNull();
  });
});
