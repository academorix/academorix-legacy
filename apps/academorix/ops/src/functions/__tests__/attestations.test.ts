import assert from "node:assert/strict";
import { test } from "node:test";

import {
  attestationPayload,
  attestationStatusKey,
  attestationTone,
  needsConfirmation,
  staleAttestations,
} from "../attestations.ts";

const att = (status: "current" | "legacy" | "stale" | "off", version = "2026-11-26") => ({
  version,
  status,
});

test("each status has its own tone and words (never colour alone)", () => {
  assert.equal(attestationTone("current"), "success");
  assert.equal(attestationTone("legacy"), "warning");
  assert.equal(attestationTone("stale"), "danger");
  assert.equal(attestationTone("off"), "default");
  const keys = (["current", "legacy", "stale", "off"] as const).map(attestationStatusKey);
  assert.equal(new Set(keys).size, 4);
});

test("only switched-on attestations whose statement changed are listed to confirm again", () => {
  const flags = [
    { key: "a", attestation: att("stale") },
    { key: "b", attestation: att("current") },
    { key: "c", attestation: null },
    { key: "d", attestation: att("legacy") },
    { key: "e", attestation: att("stale") },
  ];
  assert.deepEqual(
    staleAttestations(flags).map((f) => f.key),
    ["a", "e"],
  );
});

test("confirmation is asked only when an attestation flag is switched on", () => {
  const flag = { key: "video.privacy.assessmentSigned", attestation: att("off") };
  assert.equal(needsConfirmation(flag, "on"), true);
  assert.equal(needsConfirmation(flag, "off"), false);
  assert.equal(needsConfirmation(flag, "default"), false);
  assert.equal(needsConfirmation(flag, null), false);
  assert.equal(needsConfirmation({ key: "ai.engine", attestation: null }, "on"), false);
  assert.equal(needsConfirmation(null, "on"), false);
});

test("the write carries the version shown, only once the statement is confirmed", () => {
  const flag = { key: "k", attestation: att("stale", "2027-01-05") };
  assert.deepEqual(attestationPayload(flag, "on", false), { kind: "blocked" });
  assert.deepEqual(attestationPayload(flag, "on", true), {
    kind: "attest",
    attestedVersion: "2027-01-05",
  });
  assert.deepEqual(attestationPayload(flag, "off", false), { kind: "none" });
  assert.deepEqual(attestationPayload({ key: "x", attestation: null }, "on", false), {
    kind: "none",
  });
});
