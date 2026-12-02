import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { ERROR_CODES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * Backlog K1, platform half: every 4xx the platform services (services/platform/**) and the shared
 * guards in services/platform/service-kit throw carries a stable code from the shared catalogue. A bare
 * `APIError.<4xx>(...)` here, or a code that is not in the catalogue, fails, so the API sweep's
 * "4xx without a stable error code" cannot grow back. Left out of the lib scan: errors.ts (the
 * helpers themselves). The error factories (plan-limits, read-only, rate-limit) are scanned too:
 * they keep their own machine field (`plan_limit`, `plan_status`, `retryAfter` …) and add a code.
 */
const ROOT = resolve(__dirname, "../../..");
const LIB_FACTORIES = new Set(["../errors.ts"]);

function sources(dir: string, top = false): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory())
      return ["node_modules", "encore.gen", "migrations"].includes(e.name) ? [] : sources(p);
    if (top && LIB_FACTORIES.has(e.name)) return [];
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts")
      ? [p]
      : [];
  });
}

const BARE =
  /(?<![\w.])APIError\.(invalidArgument|notFound|permissionDenied|failedPrecondition|alreadyExists|unauthenticated|aborted|resourceExhausted|outOfRange)\(/;
const CODED = /coded\.\w+\(\s*"([a-z0-9_]+)"/g;
const WITH_CODE =
  /withCode\(\s*APIError\.\w+\([\s\S]*?\)(?:\.withDetails\([\s\S]*?\))?,\s*"([a-z0-9_]+)"\s*,?\s*\)/g;

describe("stable error codes on every platform 4xx (K1)", () => {
  const files = [...sources(join(ROOT, "platform")), ...sources(join(ROOT, "lib"), true)];

  it("finds the platform and lib sources", () => {
    expect(files.length).toBeGreaterThan(150);
  });

  it("no platform or lib code throws a bare 4xx APIError", () => {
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
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of [...src.matchAll(CODED), ...src.matchAll(WITH_CODE)])
        if (!known.has(m[1]!)) unknown.push(`${f.slice(ROOT.length)}: ${m[1]}`);
    }
    expect(unknown).toEqual([]);
  });

  it("every error.code.* translation names a catalogued code and is in en, ar and ru", () => {
    const locale = (l: string) =>
      JSON.parse(
        readFileSync(
          join(ROOT, "../../..", "packages/figentra/i18n/assets/lang", `${l}.json`),
          "utf8",
        ),
      ) as Record<string, string>;
    const [en, ar, ru] = ["en", "ar", "ru"].map(locale) as [
      Record<string, string>,
      Record<string, string>,
      Record<string, string>,
    ];
    const known = new Set<string>(ERROR_CODES);
    const keys = Object.keys(en).filter((k) => k.startsWith("error.code."));
    expect(keys.length).toBeGreaterThan(90);
    expect(keys.filter((k) => !known.has(k.slice("error.code.".length)))).toEqual([]);
    expect(keys.filter((k) => !ar[k]?.trim() || !ru[k]?.trim())).toEqual([]);
  });

  it("the catalogue (platform codes included) has no repeats and is snake_case", () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const c of ERROR_CODES) expect(c).toMatch(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);
  });
});
