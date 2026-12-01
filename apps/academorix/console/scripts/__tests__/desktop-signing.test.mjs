import assert from "node:assert/strict";
import { test } from "node:test";
import { blocksProduction, planSigning, REQUIRED } from "../desktop-signing.mjs";

const all = (os) =>
  Object.fromEntries([...REQUIRED[os], "ACADEMORIX_UPDATER_PUBKEY"].map((n) => [n, `x-${n}`]));

test("nothing set: unsigned, every name reported, no overlay", () => {
  for (const os of ["macos", "windows", "linux"]) {
    const plan = planSigning(os, {});
    assert.equal(plan.signed, false);
    assert.equal(plan.overlay, null);
    assert.ok(plan.missing.includes("ACADEMORIX_UPDATER_PUBKEY"));
    for (const n of REQUIRED[os]) assert.ok(plan.missing.includes(n));
  }
});

test("blank values count as missing", () => {
  const plan = planSigning("macos", { ...all("macos"), APPLE_PASSWORD: "  " });
  assert.equal(plan.signed, false);
  assert.deepEqual(plan.missing, ["APPLE_PASSWORD"]);
});

test("windows fully set: Trusted Signing sign command from the variables", () => {
  const plan = planSigning("windows", all("windows"));
  assert.equal(plan.signed, true);
  assert.deepEqual(plan.missing, []);
  const sign = plan.overlay.bundle.windows.signCommand;
  assert.equal(sign.cmd, "trusted-signing-cli");
  assert.equal(sign.args.at(-1), "%1");
  assert.ok(sign.args.includes("x-AZURE_TRUSTED_SIGNING_PROFILE"));
  // secrets stay in the environment, never in the written overlay
  assert.doesNotMatch(JSON.stringify(plan.overlay), /AZURE_CLIENT_SECRET/);
});

test("signed without the updater key still reports the key", () => {
  const env = all("linux");
  delete env.ACADEMORIX_UPDATER_PUBKEY;
  const plan = planSigning("linux", env);
  assert.equal(plan.signed, true);
  assert.deepEqual(plan.missing, ["ACADEMORIX_UPDATER_PUBKEY"]);
});

test("unknown OS throws", () => {
  assert.throws(() => planSigning("ios", {}));
});

test("production stops for an unsigned Mac or a missing updater key, not for unsigned Windows", () => {
  assert.equal(blocksProduction("macos", planSigning("macos", {}).missing), true);
  assert.equal(blocksProduction("macos", ["APPLE_PASSWORD"]), true);
  assert.equal(blocksProduction("macos", []), false);
  // Windows ships unsigned at launch: its own values may be absent…
  assert.equal(blocksProduction("windows", REQUIRED.windows), false);
  // …but never the updater key.
  assert.equal(blocksProduction("windows", ["ACADEMORIX_UPDATER_PUBKEY"]), true);
  // Linux is never published unsigned (ACA-1225): the workflow skips the Linux build in
  // production while LinuxReleaseGpgKey is absent, and stops if it gets here without it.
  assert.equal(blocksProduction("linux", ["LinuxReleaseGpgKey"]), true);
  assert.deepEqual(REQUIRED.linux, ["LinuxReleaseGpgKey"]);
});
