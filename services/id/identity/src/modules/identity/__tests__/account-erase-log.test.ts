import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ACCOUNT_ERASED_DEAD_LETTER_LOG } from "../../../../../../platform/service-kit/account-erased-policy";
import { ACCOUNT_ERASE_FAILED_LOG } from "../actions/account-erase-log";

/*
 * ACA-2557: a failed erase in the hourly sweep is a Better Stack log alert, in production and
 * staging, at error level, paging the same named on-call as the subscribers' dead-letter alert.
 */
const CONFIG = fileURLToPath(
  new URL("../../../../../../../infra/platform/config/betterstack.json", import.meta.url),
);
const field = (o: unknown, k: string): unknown =>
  typeof o === "object" && o !== null && k in o ? Reflect.get(o, k) : undefined;
const alerts: unknown[] = [field(JSON.parse(readFileSync(CONFIG, "utf8")), "logAlerts")].flat();
const on = (message: string) => alerts.filter((a) => field(a, "message") === message);
const byEnv = (message: string) =>
  on(message)
    .map((a) => `${String(field(a, "env"))}/${String(field(a, "level"))}`)
    .sort();
const onCall = (message: string, env: string) =>
  on(message)
    .filter((a) => field(a, "env") === env)
    .map((a) => field(a, "onCall"));

describe("the erase sweep's failure alert (ACA-2557)", () => {
  it("is a Better Stack log alert on the sweep's line, in production and staging, at error level", () => {
    expect(ACCOUNT_ERASE_FAILED_LOG).toBe("identity.account_erase_failed");
    expect(byEnv(ACCOUNT_ERASE_FAILED_LOG)).toEqual(["prod/error", "staging/error"]);
  });

  it("pages the same named on-call as the dead-letter alert, in each environment", () => {
    for (const env of ["prod", "staging"]) {
      const theirs = onCall(ACCOUNT_ERASED_DEAD_LETTER_LOG, env);
      expect(theirs).toHaveLength(1);
      expect(typeof theirs[0]).toBe("string");
      expect(String(theirs[0]).trim()).not.toBe("");
      expect(onCall(ACCOUNT_ERASE_FAILED_LOG, env)).toEqual(theirs);
    }
  });

  it("the sweep logs exactly this constant, not a copy of its text", () => {
    const job = readFileSync(
      fileURLToPath(new URL("../../account/actions/account-erase-job.action.ts", import.meta.url)),
      "utf8",
    );
    expect(job).toContain("error(ACCOUNT_ERASE_FAILED_LOG, {");
    expect(job).not.toContain(`"${ACCOUNT_ERASE_FAILED_LOG}"`);
    expect(job).not.toContain("failed to erase deleted account");
  });
});
