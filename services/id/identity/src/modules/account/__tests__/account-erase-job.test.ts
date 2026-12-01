import { readFileSync } from "node:fs";

import { testSlug } from "#lib/testing";
import { newPublicId, uuidv7 } from "@academorix/db";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACCOUNT_ERASED_RETRY,
  retryBudgetMs,
} from "../../../../../../platform/service-kit/account-erased-retry";
import {
  ERASE_AFTER_DAYS,
  ERASE_MARGIN_DAYS,
  ERASE_WITHIN_DAYS,
  eraseDeletedAccounts,
  eraseThreshold,
} from "../actions/account-erase-job.action";
import { db } from "../../../infra/database";
import { retentionWindowDays } from "../../../../../../academorix/marketing/src/modules/website_leads/services/retention-window.service";

/*
 * S.64: the erase cron anonymises an account once, in one transaction, and never again — a past
 * deletion is neither re-erased nor re-announced on later runs; a recent request waits.
 * ACA-2557 (Legal v2.2 T10): every account is fully erased within 30 days of its request, never
 * after: the sweep erases at 28 days, and the 2 days left cover missed runs and the subscribers.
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
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const at = (iso: string) => new Date(iso).getTime();

/** The erase job's schedule as jobs.ts declares it (read from the source, as Encore does). */
function eraseSchedule(): string {
  const src = readFileSync(new URL("../../../infra/cron.ts", import.meta.url), "utf8");
  const m = /new CronJob\("identity-erase-deleted-accounts", \{[\s\S]*?schedule: "([^"]+)"/.exec(
    src,
  );
  if (!m?.[1]) throw new Error("jobs.ts: no schedule for identity-erase-deleted-accounts");
  return m[1];
}

/** The values a minute or hour cron field allows: `*`, `*\/n`, `a`, `a,b`. */
function cronField(field: string, size: number): Set<number> {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const step = /^\*\/(\d+)$/.exec(part);
    if (part === "*") for (let i = 0; i < size; i++) out.add(i);
    else if (step) for (let i = 0; i < size; i += Number(step[1])) out.add(i);
    else if (/^\d+$/.test(part) && Number(part) < size) out.add(Number(part));
    else throw new Error(`cron field not understood here: ${field}`);
  }
  return out;
}

/**
 * The UTC times a 5-field cron schedule runs in [from, to). Minute and hour fields only: a day,
 * month or weekday restriction would leave gaps this test has not measured, so it is refused.
 */
function cronRuns(schedule: string, from: number, to: number): number[] {
  const [min = "", hour = "", dom, mon, dow] = schedule.trim().split(/\s+/);
  if (dom !== "*" || mon !== "*" || dow !== "*") throw new Error(`not daily-or-finer: ${schedule}`);
  const mins = cronField(min, 60);
  const hours = cronField(hour, 24);
  const runs: number[] = [];
  for (let t = Math.ceil(from / MINUTE) * MINUTE; t < to; t += MINUTE) {
    const d = new Date(t);
    if (mins.has(d.getUTCMinutes()) && hours.has(d.getUTCHours())) runs.push(t);
  }
  return runs;
}

/** The longest wait between two runs of the schedule (over two days, so a daily job shows 24 h). */
function longestGap(schedule: string): number {
  const runs = cronRuns(schedule, at("2020-01-01T00:00:00Z"), at("2020-01-03T00:00:00Z") + 1);
  let gap = 0;
  for (let i = 1; i < runs.length; i++) gap = Math.max(gap, (runs[i] ?? 0) - (runs[i - 1] ?? 0));
  return runs.length < 2 ? Number.POSITIVE_INFINITY : gap;
}

/** Hourly runs that may fail or be missed in a row and still leave the deadline met. */
const MISSED_RUNS_TOLERATED = 12;
/** A generous bound on one sweep run (it erases each due account in its own short transaction). */
const RUN_ALLOWANCE_MS = HOUR;

describe("erased within 30 days of the request (ACA-2557, Legal v2.2 T10)", () => {
  afterEach(() => {
    vi.useRealTimers();
    retentionWindowDays.setForTest(null);
  });

  it("promises 30 days and erases at 28, two days early", () => {
    expect(ERASE_WITHIN_DAYS).toBe(30);
    expect(ERASE_MARGIN_DAYS).toBe(2);
    expect(ERASE_AFTER_DAYS).toBe(28);
    const now = at("2026-12-31T12:03:00Z");
    expect(eraseThreshold(now, 30).toISOString()).toBe("2026-12-03T12:03:00.000Z");
  });

  it("runs at least hourly (jobs.ts): back to daily fails here", () => {
    expect(eraseSchedule()).toBe("3 * * * *");
    expect(longestGap(eraseSchedule())).toBeLessThanOrEqual(HOUR);
    // What a daily schedule (the old "3 2 * * *") measures as: 24 hours, refused above.
    expect(longestGap("3 2 * * *")).toBe(DAY);
  });

  it("the 2-day margin covers missed runs, the run itself and every subscriber's retries", () => {
    const sweepDelay = longestGap(eraseSchedule()) * (1 + MISSED_RUNS_TOLERATED);
    const downstream = retryBudgetMs(ACCOUNT_ERASED_RETRY);
    expect(sweepDelay + RUN_ALLOWANCE_MS + downstream).toBeLessThanOrEqual(ERASE_MARGIN_DAYS * DAY);
  });

  it("fixed requests, swept on the real schedule, are erased with the subscribers done by day 30", async () => {
    // Requests in 2020, so the swept window holds this test's users only. Each expected run is
    // written out: the first run of jobs.ts's schedule at or after the request turns 28 days old.
    const cases = [
      // Just after an hourly run.
      { requested: "2020-01-01T00:03:00.001Z", erasedAt: "2020-01-29T01:03:00.000Z" },
      // Just after the old daily run (02:03 UTC): the case a daily sweep pushed to day 31.
      { requested: "2020-01-01T02:03:00.001Z", erasedAt: "2020-01-29T03:03:00.000Z" },
      // Exactly at a run, and just before one.
      { requested: "2020-01-01T04:03:00.000Z", erasedAt: "2020-01-29T04:03:00.000Z" },
      { requested: "2020-01-01T05:02:59.999Z", erasedAt: "2020-01-29T05:03:00.000Z" },
      // The last millisecond of a month, 28 days before a leap day.
      { requested: "2020-01-31T23:59:59.999Z", erasedAt: "2020-02-29T00:03:00.000Z" },
    ];
    const pending = new Map<string, (typeof cases)[number]>();
    for (const c of cases) pending.set(await user(new Date(c.requested)), c);
    const erasedRun = new Map<string, number>();

    retentionWindowDays.setForTest({ "retention.account.deletionGraceDays": ERASE_WITHIN_DAYS });
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const run of cronRuns(
      eraseSchedule(),
      at("2020-01-27T00:00:00Z"),
      at("2020-03-02T00:00:00Z"),
    )) {
      vi.setSystemTime(run);
      const { erased } = await eraseDeletedAccounts();
      if (erased === 0) continue;
      for (const id of pending.keys())
        if (!erasedRun.has(id) && (await row(id))?.erased_at) erasedRun.set(id, run);
      if (erasedRun.size === pending.size) break;
    }

    for (const [id, c] of pending) {
      const run = erasedRun.get(id);
      expect(run, c.requested).toBeDefined();
      expect(new Date(run ?? 0).toISOString(), c.requested).toBe(c.erasedAt);
      // The promise: the sweep, then the longest any subscriber can take, still before day 30.
      const deadline = at(c.requested) + ERASE_WITHIN_DAYS * DAY;
      expect((run ?? 0) + retryBudgetMs(ACCOUNT_ERASED_RETRY), c.requested).toBeLessThan(deadline);
      // Even if the next twelve runs had failed too.
      expect(
        (run ?? 0) + MISSED_RUNS_TOLERATED * HOUR + retryBudgetMs(ACCOUNT_ERASED_RETRY),
      ).toBeLessThan(deadline);
    }
  }, 300_000);

  it("erases a request 28 days old and leaves one an hour younger", async () => {
    const due = await user(new Date(Date.now() - ERASE_AFTER_DAYS * DAY - MINUTE));
    const notYet = await user(new Date(Date.now() - ERASE_AFTER_DAYS * DAY + HOUR));

    await eraseDeletedAccounts();

    const gone = await row(due);
    expect(gone?.name).toBe("Deleted user");
    expect(gone?.erased_at ?? null).not.toBeNull();
    const waiting = await row(notYet);
    expect(waiting?.name).toBe("Erase Me");
    expect(waiting?.erased_at ?? null).toBeNull();
  });
});

/** An outside assistant's OAuth grant for the user in some academy (ACA-2714 tables). */
async function oauthGrant(userId: string): Promise<string> {
  const client = `https://client.example.test/${testSlug("oauth")}`;
  await db.exec`
    INSERT INTO oauth_clients (id, kind, name, redirect_uris, auth_method)
    VALUES (${client}, 'metadata_document', 'Test client', ${["https://client.example.test/cb"]}::text[], 'none')`;
  const id = `oag_${uuidv7()}`;
  await db.exec`
    INSERT INTO oauth_grants (id, user_id, tenant_id, client_id, scopes, resource, expires_at)
    VALUES (${id}, ${userId}, ${newPublicId("tenant")}, ${client}, ${["schedule.read"]}::text[],
            'https://mcp.example.test', now() + interval '90 days')`;
  return id;
}

const grantCount = async (userId: string) =>
  (
    await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM oauth_grants WHERE user_id = ${userId}`
  )?.n ?? -1;

describe("an erased account takes its outside assistants' grants with it (ACA-2755)", () => {
  it("deletes the erased member's OAuth grants and leaves everyone else's", async () => {
    const due = await user(daysAgo(ERASE_AFTER_DAYS + 1));
    const kept = await user(null);
    await oauthGrant(due);
    await oauthGrant(due);
    await oauthGrant(kept);
    await eraseDeletedAccounts();
    expect(await grantCount(due)).toBe(0);
    expect(await grantCount(kept)).toBe(1);
  });
});
