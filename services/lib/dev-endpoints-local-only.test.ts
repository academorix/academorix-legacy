import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { describe, expect, it } from "vitest";

import { openDevSeedAllowed } from "./seed/policy";

/*
 * ACA-2189: every `/dev/` endpoint is local-only. A `/dev/` path is a developer shortcut (a session
 * without a password, an open seed, a code read back, a trial expired by hand); outside Encore's
 * local cloud it must answer `not_found`, as if the path did not exist. This test reads every
 * service source, finds each `api(...)` declaring a `/dev/` path and requires that its handler's
 * first check, before anything is awaited, is one of the local-only guards below followed by a
 * `not_found` throw. A new `/dev/` endpoint without that guard, or with a guard that is not one of
 * these, fails here. The guards themselves are checked against the environments they must refuse.
 */

/** The guards that admit exactly a local run (`encore run` / `encore test`). */
const LOCAL_GUARDS = ["localDevOnly", "devSignInAllowed", "openDevSeedAllowed"] as const;

const ROOT = resolve(__dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name === ".encore" ? [] : sources(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts")
      ? [p]
      : [];
  });
}

/**
 * The text of the call opened by the `(` at `open`, up to its matching `)` (strings and comments
 * skipped, so an apostrophe in a comment can't run the call on to the end of the file).
 */
function callText(src: string, open: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "/" && src[i + 1] === "/") i = src.indexOf("\n", i) - 1;
    else if (c === "/" && src[i + 1] === "*") i = src.indexOf("*/", i + 2) + 1;
    else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

interface DevEndpoint {
  file: string;
  path: string;
  body: string;
}

function devEndpoints(): DevEndpoint[] {
  const found: DevEndpoint[] = [];
  for (const file of sources(ROOT)) {
    const src = readFileSync(file, "utf8");
    if (!src.includes('"/dev/')) continue;
    const re = /\bapi\s*\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const text = callText(src, m.index + m[0].length - 1);
      const path = /path:\s*"(\/dev\/[^"]*)"/.exec(text)?.[1];
      if (path) found.push({ file: relative(ROOT, file), path, body: text });
    }
  }
  return found;
}

/** Whether the handler's first check is a local-only guard that throws `not_found`. */
function guardedFirst(body: string): boolean {
  const guard = new RegExp(
    `if\\s*\\(\\s*!\\s*(?:${LOCAL_GUARDS.join("|")})\\s*\\((?:[^()]|\\([^()]*\\))*\\)\\s*\\)\\s*(?:\\{\\s*)?throw\\s+coded\\.notFound\\(`,
  );
  const at = guard.exec(body)?.index;
  if (at === undefined) return false;
  return !/\bawait\b/.test(body.slice(0, at));
}

describe("every /dev/ endpoint is local-only (ACA-2189)", () => {
  const endpoints = devEndpoints();

  it("finds the /dev/ endpoints", () => {
    // The scan must see the known ones, so a parsing slip can't make the check pass empty.
    expect(endpoints.map((e) => e.path)).toEqual(
      expect.arrayContaining(["/dev/sign-in", "/dev/seed", "/dev/expire-trial"]),
    );
  });

  it("guards each one before anything else runs, with a not_found refusal", () => {
    const unguarded = endpoints
      .filter((e) => !guardedFirst(e.body))
      .map((e) => `${e.path} (${e.file})`);
    expect(unguarded).toEqual([]);
  });

  it("the guards admit a local run and refuse every cloud environment", () => {
    const local = [
      { name: "local", type: "development", cloud: "local" },
      { name: "local", type: "test", cloud: "local" },
    ];
    const refused = [
      { name: "production", type: "production", cloud: "aws" },
      { name: "staging-aws", type: "production", cloud: "aws" },
      { name: "staging-gcp", type: "development", cloud: "gcp" },
      { name: "dev", type: "development", cloud: "aws" },
      { name: "pr-12", type: "ephemeral", cloud: "aws" },
      { name: "local", type: "production", cloud: "local" },
    ];
    for (const env of local) {
      expect(localDevOnly(env)).toBe(true);
      expect(openDevSeedAllowed(env)).toBe(true);
    }
    for (const env of refused) {
      expect(localDevOnly(env)).toBe(false);
      expect(openDevSeedAllowed(env)).toBe(false);
    }
  });
});
