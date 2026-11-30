import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { readAppSecret } from "../secrets";

/* Tests never call real providers: local secrets are ignored under `encore test`. */

const servicesDir = join(dirname(fileURLToPath(import.meta.url)), "../../..");

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === "encore.gen" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n.endsWith(".ts") && !n.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

describe("readAppSecret", () => {
  it("returns undefined under encore test, even when a value is set", () => {
    expect(readAppSecret(() => "sk_test_set_locally")).toBeUndefined();
    expect(
      readAppSecret(() => {
        throw new Error("unset");
      }),
    ).toBeUndefined();
  });

  it("is the only reader of a declared secret() in services/", () => {
    const offenders: string[] = [];
    let declared = 0;
    for (const f of walk(servicesDir)) {
      const src = readFileSync(f, "utf8");
      const rel = relative(servicesDir, f);
      // Every secret("…") is bound to a const, so the sweep below can follow its uses.
      const all = [...src.matchAll(/secret\("[A-Za-z0-9]+"\)/g)].length;
      const bound = [...src.matchAll(/const (\w+) = secret\("[A-Za-z0-9]+"\);/g)].map((m) => m[1]!);
      declared += all;
      if (bound.length !== all) offenders.push(`${rel}: secret() not bound to a const`);
      for (const name of bound)
        if (new RegExp(`\\b${name}\\(`).test(src))
          offenders.push(`${rel}: ${name}() read directly — use readAppSecret(${name})`);
      // A service declares its secrets in src/infra/secrets.ts: a file that imports one reads it under its own name.
      for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"[^"]*infra\/secrets";/g))
        for (const part of m[1]!.split(",")) {
          const local = part
            .trim()
            .split(/\s+as\s+/)
            .pop();
          if (local && new RegExp(`\\b${local}\\(`).test(src))
            offenders.push(`${rel}: ${local}() read directly — use readAppSecret(${local})`);
        }
    }
    expect(declared).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });
});
