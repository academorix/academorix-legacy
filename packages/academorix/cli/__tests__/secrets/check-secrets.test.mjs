// check-secrets.sh's format rule for FootbarWebhookPathToken (ACA-2981 F2): hex only, 32+ characters, or a
// `<new>,<old>` rotation pair of two such values; a base64 value (whose "/" breaks the webhook URL path) is WRONG.
// Runs the real script with a fake `infisical` on PATH and generated test values only (never a real token), and
// checks that no value is ever printed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..", "..", "..");
const dir = mkdtempSync(join(tmpdir(), "check-secrets-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const bin = join(dir, "bin");
mkdirSync(bin);

// `infisical secrets … -o json` lists one name; `infisical secrets get FootbarWebhookPathToken …` prints $FAKE_VALUE.
writeFileSync(
  join(bin, "infisical"),
  `#!/usr/bin/env bash
if [[ "$2" == get ]]; then
  [[ "$3" == FootbarWebhookPathToken ]] && { printf '%s' "$FAKE_VALUE"; exit 0; }
  exit 1
fi
printf '%s' '[{"secretKey":"FootbarWebhookPathToken"}]'
`,
);
chmodSync(join(bin, "infisical"), 0o755);

/** The checker's line for FootbarWebhookPathToken with `value` stored. */
function lineFor(value) {
  const r = spawnSync(
    "bash",
    [join(HERE, "../../src/core/scripts/secrets/check-secrets.sh"), "staging"],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        HOME: dir,
        INFISICAL_PROJECT_ID: "fake-project",
        FAKE_VALUE: value,
      },
    },
  );
  const out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 0, out);
  if (value) assert.equal(out.includes(value), false, "check-secrets.sh printed a value");
  const line = out.split("\n").find((l) => /\sFootbarWebhookPathToken(\s|$)/.test(l));
  assert.ok(line, out);
  return line;
}

const hex = (n, seed = "ab") => seed.repeat(Math.ceil(n / seed.length)).slice(0, n);

test("hex of 32+ characters is OK, lower or upper case", () => {
  assert.match(lineFor(hex(64)), /^OK\s/);
  assert.match(lineFor(hex(32, "0f")), /^OK\s/);
  assert.match(lineFor(hex(40, "C3")), /^OK\s/);
});

test("a rotation pair <new>,<old> of two hex values is OK", () => {
  assert.match(lineFor(`${hex(64, "1e")},${hex(64, "d4")}`), /^OK\s/);
});

test("base64 (a '/' or '+' breaks the URL path) is WRONG, with the hex advice", () => {
  const b64 = `${hex(20, "Ab")}/${hex(20, "x9")}+${hex(4, "Q")}=`;
  const line = lineFor(b64);
  assert.match(line, /^WRONG\s/);
  assert.match(line, /openssl rand -hex 32/);
  // Even a long base64 value with no "/" in it: not hex, still WRONG.
  assert.match(lineFor(hex(44, "Zz")), /^WRONG\s/);
});

test("shorter than 32 hex characters is WRONG", () => {
  assert.match(lineFor(hex(31)), /^WRONG\s/);
});

test("a pair with a short or non-hex half, or a third value, is WRONG", () => {
  assert.match(lineFor(`${hex(64)},${hex(16)}`), /^WRONG\s/);
  assert.match(lineFor(`${hex(64)},${hex(40, "g1")}`), /^WRONG\s/);
  assert.match(lineFor(`${hex(64)},${hex(64)},${hex(64)}`), /^WRONG\s/);
  assert.match(lineFor(`${hex(64)},`), /^WRONG\s/);
});

test("an empty value is EMPTY, not checked", () => {
  assert.match(lineFor(""), /^EMPTY\s/);
});
