import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { ERROR_CODES, errorCodeOf } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { describe, expect, it } from "vitest";

import { coded, withCode } from "../errors";

/*
 * Backlog K1: every 4xx thrown by the services below carries a stable code from the shared
 * catalogue (`@academorix/domain` error-codes). A bare `APIError.<4xx>(...)` in these folders, or a
 * code that is not in the catalogue, fails here, so the API sweep's "4xx without a stable code" count
 * cannot grow back. The platform services are covered by their own tests (audit, webhooks, wallet).
 */
const SERVICES = [
  // academy and care
  "academorix/attendance",
  "academorix/calendar-sync",
  "competitions/competition",
  "venue/facilities",
  "desk/front-desk",
  "academorix/people",
  "planner/planner",
  "academorix/scheduling",
  "academorix/structure",
  "workforce/workforce",
  "care/documents",
  "care/medical",
  "care/safety",
  // money, comms, coaching, insights
  "pay/commerce",
  "pay/finance",
  "academorix/marketing",
  "academorix/messaging",
  "academorix/development",
  "showcase/mediaday",
  "studio/studio",
  "studio/studio-sync",
  "academorix/wearables",
  "academorix/assistant",
  "academorix/reports",
  "comms/showcase",
  // oversight
  "oversight/oversight",
  "oversight/handshake",
];
const ROOT = resolve(__dirname, "../../..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sources(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [p] : [];
  });
}

const BARE =
  /APIError\.(invalidArgument|notFound|permissionDenied|failedPrecondition|alreadyExists|unauthenticated|aborted|resourceExhausted)\(/;
const CODED = /coded\.\w+\(\s*"([a-z0-9_]+)"/g;

/*
 * The code of `withCode(error, "code")` is its last argument. The error before it may carry
 * strings of its own (a message, `.withDetails({ code: "<money code>" })`), so the call is read to
 * its closing parenthesis and only a string literal in the last top-level argument counts.
 */
function withCodeCodes(src: string): string[] {
  const out: string[] = [];
  for (let at = src.indexOf("withCode("); at !== -1; at = src.indexOf("withCode(", at + 1)) {
    if (/[\w.]/.test(src[at - 1] ?? "") || /function\s+$/.test(src.slice(Math.max(0, at - 20), at)))
      continue;
    const args: string[] = [];
    let depth = 0;
    let from = at + "withCode(".length;
    for (let i = from - 1; i < src.length; i++) {
      const c = src[i]!;
      if (c === '"' || c === "'" || c === "`") {
        for (i++; i < src.length && src[i] !== c; i++) if (src[i] === "\\") i++;
      } else if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") {
        if (--depth === 0) {
          args.push(src.slice(from, i).trim());
          break;
        }
      } else if (c === "," && depth === 1) {
        args.push(src.slice(from, i).trim());
        from = i + 1;
      }
    }
    const code = args.filter(Boolean).at(-1);
    const lit = code && /^"([a-z0-9_]+)"$/.exec(code);
    out.push(lit ? lit[1]! : `<not a literal: ${code ?? "?"}>`);
  }
  return out;
}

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
    let seen = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const c of [...[...src.matchAll(CODED)].map((m) => m[1]!), ...withCodeCodes(src)]) {
        seen++;
        if (!known.has(c)) unknown.push(`${f.slice(ROOT.length)}: ${c}`);
      }
    }
    expect(seen).toBeGreaterThan(500);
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
