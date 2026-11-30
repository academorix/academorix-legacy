/**
 * Purpose: proves this module holds no Stripe secret or restricted key, and no publishable key or account id either:
 *          no file under `src/`, `ios/`, `android/` or the config plugin holds a string shaped like `sk_live_…`,
 *          `sk_test_…`, `rk_…`, `pk_…` or `acct_…`. The app holds no key; tokens come from our server.
 * Boundary: test only; reads the module's own files with node:fs and skips this file.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h5 (no secrets in files; the app holds no key); ADR 0052 (copied from Stackra
 *                     native-card-terminal `src/native/__tests__/no-secret-key.test.ts`, widened, see NOTICE).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const KEY = /\b(?:[srp]k_(?:live|test)_[A-Za-z0-9]{8,}|acct_[A-Za-z0-9]{8,})/;

/** Every file below `dir`. */
function filesOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesOf(path) : [path];
  });
}

describe("no Stripe key in the card terminal module", () => {
  it("finds no secret, restricted or publishable key and no account id in the sources", () => {
    const files = [
      ...["src", "ios", "android"].flatMap((dir) => filesOf(join(ROOT, dir))),
      join(ROOT, "app.plugin.js"),
    ];
    expect(files.length).toBeGreaterThan(20);
    const leaking = files.filter((file) => file !== SELF && KEY.test(readFileSync(file, "utf8")));
    expect(leaking).toEqual([]);
  });
});
