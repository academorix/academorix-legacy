/**
 * Technical ops (ACA-505), Encore suite: the cron catalogue matches every CronJob under services/,
 * and the operator-only routes (jobs view, dead-letter retry, and the registration kit put-back
 * retry of the ACA-1912 follow-up) refuse academy members and validate their input.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import { idem } from "#lib/testing";
import { CRON_CATALOGUE } from "../functions/cron-catalogue.function";
import { supportWorld, type SupportWorld } from "../../../contracts/testing/test-world";

const servicesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../..");

/**
 * The service folder of a file: the nearest folder at or above it that holds an encore.service.ts
 * (`academorix/assistant`), never the file's own folder (ACA-2958 C5: after Window B a cron sits in
 * `src/modules/<module>/…`, and the catalogue kept old and deep folders side by side).
 */
function serviceFolder(dir: string): string {
  let d = dir;
  while (d.startsWith(servicesDir) && d !== servicesDir) {
    if (existsSync(join(d, "encore.service.ts"))) return relative(servicesDir, d);
    d = dirname(d);
  }
  return relative(servicesDir, dir);
}

/** Every `new CronJob("name", { title, every | schedule })` under services/, sorted by name. */
function scanCronJobs() {
  const out: { name: string; title: string; schedule: string; service: string }[] = [];
  const walk = (dir: string) => {
    for (const n of readdirSync(dir)) {
      if (["node_modules", "encore.gen", ".encore", "scripts"].includes(n)) continue;
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts") && !p.endsWith(".test.ts"))
        for (const m of readFileSync(p, "utf8").matchAll(
          /new CronJob\(\s*"([^"]+)",\s*\{([\s\S]*?)\n\}\)/g,
        )) {
          const title = m[2]!.match(/title:\s*"((?:[^"\\]|\\.)*)"/)?.[1] ?? "";
          const e = m[2]!.match(/(every|schedule):\s*"([^"]+)"/);
          out.push({
            name: m[1]!,
            title,
            schedule: e?.[1] === "every" ? `every ${e[2]}` : (e?.[2] ?? ""),
            service: serviceFolder(dirname(p)),
          });
        }
    }
  };
  walk(servicesDir);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

describe("cron catalogue (ACA-505)", () => {
  it("matches every CronJob in services/ — paste the printed rows into cron-catalogue.ts", () => {
    const found = scanCronJobs();
    expect(found.length).toBeGreaterThan(30);
    expect(CRON_CATALOGUE, JSON.stringify(found, null, 2)).toEqual(found);
  });
});

/*
 * ACA-505 Technical ops: operator only; a retry needs roster `support` and a reason. The kit
 * put-back retry (ACA-1912 follow-up) follows the same gate; people's own suite
 * (academy/people/crm/registration-kit-retry.test.ts) covers the re-queue, replay and isolation.
 */
describe("ops console technical ops (ops-jobs.ts)", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("supj");
  });

  it("academy members get not_found", async () => {
    const as = { authData: W.owner };
    await expect(support.operatorJobs(as)).rejects.toMatchObject({ code: "not_found" });
    await expect(
      support.operatorRetryDeadLetter(
        { id: "dlv_x", idempotencyKey: idem(), reason: "Provider outage is over" },
        as,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // The kit put-back retry (ACA-1912 follow-up) is an operator route too.
    await expect(
      support.operatorRetryKitPutBack(
        { registrationId: "rgn_x", idempotencyKey: idem(), reason: "Commerce is back up now" },
        as,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("an operator's kit put-back retry needs a reason and a registration with put-backs", async () => {
    const as = { authData: W.operator };
    await expect(
      support.operatorRetryKitPutBack(
        { registrationId: "rgn_x", idempotencyKey: idem(), reason: "short" },
        as,
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      support.operatorRetryKitPutBack(
        {
          registrationId: newPublicId("registration"),
          idempotencyKey: idem(),
          reason: "Commerce is back up now",
        },
        as,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("an operator sees the crons, jobs and dead letters; retry validates", async () => {
    const as = { authData: W.operator };
    const v = await support.operatorJobs(as);
    expect(v.crons).toEqual([...CRON_CATALOGUE]);
    expect(v.canRetry).toBe(true);
    expect(Array.isArray(v.deadLetters)).toBe(true);
    expect(Array.isArray(v.jobs)).toBe(true);
    await expect(
      support.operatorRetryDeadLetter({ id: "dlv_x", idempotencyKey: idem(), reason: "short" }, as),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      support.operatorRetryDeadLetter(
        { id: "dlv_x", idempotencyKey: idem(), reason: "Provider outage is over" },
        as,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
