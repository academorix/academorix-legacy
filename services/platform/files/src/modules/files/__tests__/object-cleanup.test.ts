import { fromPublicId, newPublicId, withGlobal } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { settings } from "~encore/clients";

import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { brandAssets, careFiles } from "../services/bucket.service";
import {
  backoffMs,
  recordCleanup,
  removeObjectsStrict,
  STUCK_ATTEMPTS,
  sweepObjectCleanup,
} from "../actions/object-cleanup.action";
import { getOrm } from "../../../database/orm";

/*
 * The shared cleanup path and its sweep (C-12 step 2, dark: nothing but these tests writes
 * `object_cleanup` yet). A recorded key is removed by the sweep and its entry deleted; a failing
 * bucket backs the entry off and writes the stuck audit line once; a rolled-back transaction leaves
 * no entry; an object already gone counts as removed.
 */
let orm: MikroORM;
const T = newPublicId("tenant");
const SECRET = "sentinel-bucket-0a1b2c-never-printed";

const accessDenied = () => Object.assign(new Error(SECRET), { name: "AccessDenied" });

const seed = async (bucket: "care-files" | "brand-assets" = "care-files") => {
  const key = `${fromPublicId("tenant", T)}/${fromPublicId("file", newPublicId("file"))}`;
  if (bucket === "care-files") await careFiles.upload(key, Buffer.from("x"));
  else await brandAssets.upload(key, Buffer.from("x"));
  await withGlobal(orm, (em) =>
    recordCleanup(em, [{ bucket, objectKey: key, tenantId: T, reason: "removed_owned" }]),
  );
  return key;
};

interface Entry {
  attempts: number;
  next_attempt_at: Date;
  last_error: string | null;
  stuck_audited: boolean;
}
const entry = async (key: string): Promise<Entry | null> =>
  (
    await withGlobal(orm, (em) =>
      em.execute<Entry[]>(
        `SELECT attempts, next_attempt_at, last_error, stuck_audited FROM object_cleanup WHERE object_key = ?`,
        [key],
      ),
    )
  )[0] ?? null;

const stuckAudits = (publish: { mock: { calls: unknown[][] } }, key: string) =>
  publish.mock.calls.filter((c) => {
    const m = c[0] as { action: string; target: { id: string } };
    return m.action === "file.object_cleanup_stuck" && m.target.id === key;
  });

beforeAll(async () => {
  orm = await getOrm();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("removeObjectsStrict", () => {
  it("ObjectNotFound counts as removed; any other error name is a failure, by class name only", async () => {
    const bucket = {
      remove: async (k: string) => {
        if (k === "gone")
          throw Object.assign(new Error("no such object"), { name: "ObjectNotFound" });
        if (k === "denied") throw accessDenied();
      },
    };
    const { failed } = await removeObjectsStrict(bucket, ["ok", "gone", "denied"]);
    expect(failed).toEqual([{ key: "denied", error: "AccessDenied" }]);
    expect(JSON.stringify(failed)).not.toContain(SECRET);
  });
});

describe("backoff", () => {
  it("is 5 min, 15 min, 1 h, 6 h, then daily", () => {
    expect([1, 2, 3, 4, 5, 6].map(backoffMs)).toEqual([
      5 * 60_000,
      15 * 60_000,
      3_600_000,
      21_600_000,
      86_400_000,
      86_400_000,
    ]);
  });
});

describe("recordCleanup", () => {
  it("a rolled-back transaction leaves no entry and touches no object", async () => {
    const key = `${fromPublicId("tenant", T)}/rolled-back-${newPublicId("file")}`;
    await careFiles.upload(key, Buffer.from("x"));
    await expect(
      withGlobal(orm, async (em) => {
        await recordCleanup(em, [
          { bucket: "care-files", objectKey: key, tenantId: T, reason: "removed_owned" },
        ]);
        throw new Error("the caller's work failed");
      }),
    ).rejects.toThrow("the caller's work failed");
    expect(await entry(key)).toBeNull();
    expect(await careFiles.exists(key)).toBe(true);
    await careFiles.remove(key);
  });

  it("recording a key twice keeps one entry", async () => {
    const key = await seed();
    await withGlobal(orm, (em) =>
      recordCleanup(em, [{ bucket: "care-files", objectKey: key, tenantId: T, reason: "erasure" }]),
    );
    const n = await withGlobal(orm, async (em) => {
      const [r] = await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM object_cleanup WHERE object_key = ?`,
        [key],
      );
      return r!.n;
    });
    expect(n).toBe(1);
    await sweepObjectCleanup(new Date(Date.now() + 1000));
  });
});

describe("sweepObjectCleanup", () => {
  it("removes the object and its entry; a second sweep is a no-op", async () => {
    const key = await seed();
    const logo = await seed("brand-assets");
    const now = new Date(Date.now() + 1000);
    const first = await sweepObjectCleanup(now);
    expect(first.removed).toBeGreaterThanOrEqual(2);
    expect(await careFiles.exists(key)).toBe(false);
    expect(await brandAssets.exists(logo)).toBe(false);
    expect(await entry(key)).toBeNull();
    expect(await entry(logo)).toBeNull();
    const second = await sweepObjectCleanup(now);
    expect(second.removed).toBe(0);
  });

  it("an entry whose object is already gone is removed", async () => {
    const key = await seed();
    await careFiles.remove(key);
    vi.spyOn(careFiles, "remove").mockRejectedValue(
      Object.assign(new Error("no such object"), { name: "ObjectNotFound" }),
    );
    await sweepObjectCleanup(new Date(Date.now() + 1000));
    expect(await entry(key)).toBeNull();
  });

  it("a failing bucket raises attempts and backs off; the stuck audit is written once at the threshold", async () => {
    const key = await seed();
    const real = careFiles.remove.bind(careFiles);
    vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
      if (k === key) throw accessDenied();
      return real(k);
    });
    const publish = vi.spyOn(auditRecorded, "publish");
    let now = new Date(Date.now() + 1000);

    await sweepObjectCleanup(now);
    let e = (await entry(key))!;
    expect(e).toMatchObject({ attempts: 1, last_error: "AccessDenied", stuck_audited: false });
    expect(new Date(e.next_attempt_at).getTime()).toBe(now.getTime() + backoffMs(1));
    // The error message is never kept.
    expect(JSON.stringify(e)).not.toContain(SECRET);

    // Not due yet: untouched.
    await sweepObjectCleanup(new Date(now.getTime() + 60_000));
    expect((await entry(key))!.attempts).toBe(1);

    for (let attempt = 2; attempt <= STUCK_ATTEMPTS; attempt++) {
      now = new Date(new Date(e.next_attempt_at).getTime() + 1000);
      expect(stuckAudits(publish, key)).toHaveLength(0);
      const swept = await sweepObjectCleanup(now);
      e = (await entry(key))!;
      expect(e.attempts).toBe(attempt);
      expect(new Date(e.next_attempt_at).getTime()).toBe(now.getTime() + backoffMs(attempt));
      expect(e.stuck_audited).toBe(attempt >= STUCK_ATTEMPTS);
      expect(swept.stuck).toBe(attempt >= STUCK_ATTEMPTS ? 1 : 0);
    }
    expect(e.stuck_audited).toBe(true);
    const audits = stuckAudits(publish, key);
    expect(audits).toHaveLength(1);
    const msg = audits[0]![0] as {
      tenantId: string;
      dedupeKey: string;
      actor: { name: string };
      changes: { field: string; after: unknown }[];
    };
    expect(msg.tenantId).toBe(T);
    expect(msg.actor.name).toBe("File cleanup");
    expect(msg.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "attempts", after: STUCK_ATTEMPTS }),
      ]),
    );
    expect(JSON.stringify(msg)).not.toContain(SECRET);

    // Another failed attempt: still one audit line, attempts keep counting.
    now = new Date(new Date(e.next_attempt_at).getTime() + 1000);
    await sweepObjectCleanup(now);
    expect((await entry(key))!.attempts).toBe(STUCK_ATTEMPTS + 1);
    expect(stuckAudits(publish, key)).toHaveLength(1);

    // The bucket recovers: the next due sweep removes the object and the entry.
    vi.restoreAllMocks();
    e = (await entry(key))!;
    await sweepObjectCleanup(new Date(new Date(e.next_attempt_at).getTime() + 1000));
    expect(await entry(key)).toBeNull();
    expect(await careFiles.exists(key)).toBe(false);
  });

  it("the stuck threshold is the platform's files.cleanup.stuckAttempts; out of range keeps 5", async () => {
    const failing = async () => {
      const key = await seed();
      const real = careFiles.remove.bind(careFiles);
      vi.spyOn(careFiles, "remove").mockImplementation(async (k: string) => {
        if (k === key) throw accessDenied();
        return real(k);
      });
      return key;
    };
    const platform = (value: unknown) =>
      vi
        .spyOn(settings, "platformValues")
        .mockResolvedValue({ values: { "files.cleanup.stuckAttempts": value } });
    const publish = vi.spyOn(auditRecorded, "publish");

    // Ops set 2: the stuck audit comes at the second failed attempt.
    platform(2);
    const key = await failing();
    let now = new Date(Date.now() + 1000);
    await sweepObjectCleanup(now);
    expect((await entry(key))!.stuck_audited).toBe(false);
    now = new Date(new Date((await entry(key))!.next_attempt_at).getTime() + 1000);
    await sweepObjectCleanup(now);
    expect((await entry(key))!).toMatchObject({ attempts: 2, stuck_audited: true });
    expect(stuckAudits(publish, key)).toHaveLength(1);

    // A value outside 2..20 is not used: the default 5 applies, so attempt 2 is not stuck yet.
    vi.restoreAllMocks();
    platform(1);
    const other = await failing();
    const publish2 = vi.spyOn(auditRecorded, "publish");
    let at = new Date(now.getTime() + 1000);
    for (let attempt = 1; attempt <= 2; attempt++) {
      await sweepObjectCleanup(at);
      at = new Date(new Date((await entry(other))!.next_attempt_at).getTime() + 1000);
    }
    expect((await entry(other))!).toMatchObject({ attempts: 2, stuck_audited: false });
    expect(stuckAudits(publish2, other)).toHaveLength(0);
  });
});
