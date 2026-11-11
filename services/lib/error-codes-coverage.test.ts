import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { ERROR_CODES, errorCodeOf } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { describe, expect, it } from "vitest";

import { coded, withCode } from "./errors";

/*
 * Backlog K1: every 4xx thrown by the services below carries a stable code from the shared
 * catalogue (`@academorix/domain` error-codes). A bare `APIError.<4xx>(...)` in these folders, or a
 * code that is not in the catalogue, fails here, so the API sweep's "4xx without a stable code" count
 * cannot grow back. The platform services are covered by their own tests (audit, webhooks, wallet).
 */
const SERVICES = [
  // academy and care
  "academy/attendance",
  "academy/calendar-sync",
  "academy/competition",
  "academy/facilities",
  "academy/front-desk",
  "academy/people",
  "academy/scheduling",
  "academy/structure",
  "care/documents",
  "care/medical",
  "care/safety",
  // money, comms, coaching, insights
  "money/commerce",
  "money/finance",
  "comms/marketing",
  "comms/messaging",
  "coaching/development",
  "coaching/studio",
  "coaching/studio-sync",
  "coaching/wearables",
  "insights/assistant",
  "insights/reports",
];
const ROOT = resolve(__dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sources(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [p] : [];
  });
}

const BARE =
  /APIError\.(invalidArgument|notFound|permissionDenied|failedPrecondition|alreadyExists|unauthenticated|aborted|resourceExhausted)\(/;
const CODED = /(?:coded\.\w+\(|withCode\([^"]*?)\s*"([a-z0-9_]+)"/gs;

describe("stable error codes on every 4xx (K1)", () => {
  const files = SERVICES.flatMap((s) => sources(join(ROOT, s)));

  it("finds the service sources", () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it("no service code throws a bare 4xx APIError", () => {
    const bare = files.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .flatMap((l, i, all) =>
          // withCode(APIError.x(...).withDetails(...), code) is the one allowed shape.
          BARE.test(l) && !/withCode\(\s*$/.test(all[i - 1] ?? "") && !/withCode\(/.test(l)
            ? [`${f.slice(ROOT.length)}:${i + 1}`]
            : [],
        ),
    );
    expect(bare).toEqual([]);
  });

  it("every code thrown is in the catalogue", () => {
    const known = new Set<string>(ERROR_CODES);
    const unknown: string[] = [];
    for (const f of files)
      for (const m of readFileSync(f, "utf8").matchAll(CODED))
        if (!known.has(m[1]!)) unknown.push(`${f.slice(ROOT.length)}: ${m[1]}`);
    expect(unknown).toEqual([]);
  });

  it("the catalogue has no repeats and every code is snake_case", () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const c of ERROR_CODES) expect(c).toMatch(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);
  });

  it("the helpers keep status and message and add the code, also over other details", () => {
    const e = coded.aborted("marketing_site_invalid_input", "The website changed");
    expect(e.code).toBe("aborted");
    expect(e.message).toBe("The website changed");
    expect(errorCodeOf(e.details)).toBe("marketing_site_invalid_input");
    const limit = coded.resourceExhausted("people_failed_precondition", "Too many");
    expect(limit.code).toBe("resource_exhausted");
    const withFields = withCode(
      APIError.invalidArgument("bad").withDetails({ fields: [{ field: "a", message: "x" }] }),
      "development_results_invalid_input",
    );
    // The code rides as one more pseudo field next to the real field errors, which stay.
    expect((withFields.details as { fields: unknown[] }).fields).toContainEqual({
      field: "a",
      message: "x",
    });
    expect(errorCodeOf(withFields.details)).toBe("development_results_invalid_input");
  });
});
