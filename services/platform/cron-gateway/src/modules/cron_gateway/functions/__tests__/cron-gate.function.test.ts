// Academorix file contract:
// Purpose: unit tests of the cron gateway's gate (ACA-3137): not_found without the self-host marker (before any key check), fail closed with no configured key, constant-time key comparison, unknown names refused, one audit line per call with the cron name and outcome only.
// Boundary: pure: a fake dispatch table, a fake audit sink and a fake clock; no Encore runtime, no secret, no environment read, no real cron endpoint.
// Runtime: node (vitest)
// Governing contract: services/platform/cron-gateway/AGENTS.md
import * as crypto from "node:crypto";

import { isSelfhostMarker } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  type CronAuditLine,
  type CronGateDeps,
  keysMatch,
  MAX_KEY_LENGTH,
  runCronGate,
  UNCHECKED_CRON,
} from "../cron-gate.function";

vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof crypto>();
  return { ...real, timingSafeEqual: vi.fn(real.timingSafeEqual) };
});

const KEY = "k".repeat(48);

/**
 * A gate world: two crons with spies, an audit sink that keeps its lines, a fixed clock. Self-hosted
 * (the ACADEMORIX_SELFHOST=1 marker) unless an override says otherwise.
 */
function world(configuredKey: string | undefined, overrides: Partial<CronGateDeps> = {}) {
  const lines: CronAuditLine[] = [];
  const ocrSweep = vi.fn(async () => undefined);
  const broken = vi.fn(async () => {
    throw new Error("provider said: guardian jane@example.com");
  });
  let t = 1_000;
  const deps: CronGateDeps = {
    selfHost: true,
    configuredKey,
    table: { "ocr-sweep": ocrSweep, "broken-cron": broken },
    audit: (line) => lines.push(line),
    now: () => (t += 25),
    ...overrides,
  };
  return { deps, lines, ocrSweep, broken };
}

describe("cron gateway: the self-host marker (CTO ruling 2 Dec, option 1)", () => {
  it("answers no_selfhost_marker (not_found) for the correct key without the marker, and never dispatches", async () => {
    const w = world(KEY, { selfHost: false });
    const r = await runCronGate({ name: "ocr-sweep", key: KEY }, w.deps);
    expect(r).toEqual({ outcome: "no_selfhost_marker" });
    expect(w.ocrSweep).not.toHaveBeenCalled();
    expect(w.lines).toEqual([{ cron: UNCHECKED_CRON, outcome: "no_selfhost_marker" }]);
  });

  it("dispatches for the correct key with the marker", async () => {
    const w = world(KEY, { selfHost: true });
    const r = await runCronGate({ name: "ocr-sweep", key: KEY }, w.deps);
    expect(r).toEqual({ outcome: "ran", cron: "ocr-sweep", ms: 25 });
    expect(w.ocrSweep).toHaveBeenCalledTimes(1);
    expect(w.lines).toEqual([{ cron: "ocr-sweep", outcome: "ran" }]);
  });

  it("refuses a wrong key with the marker", async () => {
    const w = world(KEY, { selfHost: true });
    const r = await runCronGate({ name: "ocr-sweep", key: "x".repeat(48) }, w.deps);
    expect(r).toEqual({ outcome: "denied" });
    expect(w.ocrSweep).not.toHaveBeenCalled();
  });

  it.each([undefined, ""])(
    "refuses every call with the marker when the key is %j",
    async (configured) => {
      const w = world(configured, { selfHost: true });
      const r = await runCronGate({ name: "ocr-sweep", key: KEY }, w.deps);
      expect(r).toEqual({ outcome: "disabled" });
      expect(w.ocrSweep).not.toHaveBeenCalled();
    },
  );

  it("without the marker answers the same for every key and name, before comparing any key", async () => {
    const spy = vi.mocked(crypto.timingSafeEqual);
    spy.mockClear();
    for (const configured of [KEY, undefined, ""]) {
      const w = world(configured, { selfHost: false });
      for (const key of [KEY, "wrong", "", undefined]) {
        for (const name of ["ocr-sweep", "no-such-cron", "__proto__"]) {
          expect(await runCronGate({ name, key }, w.deps)).toEqual({
            outcome: "no_selfhost_marker",
          });
        }
      }
      expect(w.ocrSweep).not.toHaveBeenCalled();
      expect(w.broken).not.toHaveBeenCalled();
      expect(w.lines).toHaveLength(12);
      for (const line of w.lines)
        expect(line).toEqual({ cron: UNCHECKED_CRON, outcome: "no_selfhost_marker" });
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it.each([
    ["1", true],
    [undefined, false],
    ["", false],
    ["0", false],
    ["true", false],
    ["yes", false],
    [" 1", false],
    ["1 ", false],
    ["01", false],
  ])(
    "isSelfhostMarker(%j) is %s: only the exact value 1 counts (the shared helper)",
    (value, expected) => {
      expect(isSelfhostMarker(value)).toBe(expected);
    },
  );
});

describe("cron gateway: no configured key", () => {
  it.each([undefined, ""])(
    "refuses every call when the key is %j, and never dispatches",
    async (configured) => {
      const w = world(configured);
      for (const key of [undefined, "", KEY, "anything"]) {
        const r = await runCronGate({ name: "ocr-sweep", key }, w.deps);
        expect(r).toEqual({ outcome: "disabled" });
      }
      expect(w.ocrSweep).not.toHaveBeenCalled();
      expect(w.lines).toEqual(
        Array.from({ length: 4 }, () => ({ cron: UNCHECKED_CRON, outcome: "disabled" })),
      );
    },
  );
});

describe("cron gateway: the key", () => {
  it("runs a known cron with the right key", async () => {
    const w = world(KEY);
    const r = await runCronGate({ name: "ocr-sweep", key: KEY }, w.deps);
    expect(r).toEqual({ outcome: "ran", cron: "ocr-sweep", ms: 25 });
    expect(w.ocrSweep).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["wrong, same length", "x".repeat(48)],
    ["a prefix", KEY.slice(0, 47)],
    ["longer", `${KEY}k`],
    ["oversized", "k".repeat(MAX_KEY_LENGTH + 1)],
  ])("denies a %s key and never dispatches", async (_label, key) => {
    const w = world(KEY);
    const r = await runCronGate({ name: "ocr-sweep", key }, w.deps);
    expect(r).toEqual({ outcome: "denied" });
    expect(w.ocrSweep).not.toHaveBeenCalled();
    expect(w.lines).toEqual([{ cron: UNCHECKED_CRON, outcome: "denied" }]);
  });

  it("checks the key before the name: a wrong key with an unknown name is denied, not not-found", async () => {
    const w = world(KEY);
    const r = await runCronGate({ name: "no-such-cron", key: "wrong" }, w.deps);
    expect(r).toEqual({ outcome: "denied" });
  });
});

describe("cron gateway: constant-time comparison (keysMatch)", () => {
  it("compares with timingSafeEqual on two equal-length digests, whatever the key lengths", () => {
    const spy = vi.mocked(crypto.timingSafeEqual);
    spy.mockClear();
    for (const given of [KEY, "short", "", "k".repeat(500)]) keysMatch(KEY, given);
    expect(spy).toHaveBeenCalledTimes(4);
    for (const [a, b] of spy.mock.calls) {
      expect((a as Buffer).length).toBe(32);
      expect((b as Buffer).length).toBe(32);
    }
  });

  it("is true only for the same key; a length mismatch is false without throwing", () => {
    expect(keysMatch(KEY, KEY)).toBe(true);
    expect(keysMatch(KEY, KEY.slice(1))).toBe(false);
    expect(keysMatch(KEY, `${KEY}x`)).toBe(false);
    expect(keysMatch(KEY, "")).toBe(false);
    expect(keysMatch("é", "e")).toBe(false);
  });
});

describe("cron gateway: unknown cron names", () => {
  it.each(["no-such-cron", "", "__proto__", "constructor", "toString", "OCR-SWEEP"])(
    "refuses %j with the right key, dispatches nothing",
    async (name) => {
      const w = world(KEY);
      const r = await runCronGate({ name, key: KEY }, w.deps);
      expect(r).toEqual({ outcome: "unknown" });
      expect(w.ocrSweep).not.toHaveBeenCalled();
      expect(w.broken).not.toHaveBeenCalled();
      // the caller's free text never reaches the audit line
      expect(w.lines).toEqual([{ cron: UNCHECKED_CRON, outcome: "unknown" }]);
    },
  );
});

describe("cron gateway: one audit line per call, cron name and outcome only", () => {
  it("writes exactly one line per call, with only the cron and outcome fields", async () => {
    const w = world(KEY);
    await runCronGate({ name: "ocr-sweep", key: KEY }, w.deps);
    await runCronGate({ name: "broken-cron", key: KEY }, w.deps);
    await runCronGate({ name: "ocr-sweep", key: "wrong" }, w.deps);
    await runCronGate({ name: "nope", key: KEY }, w.deps);
    expect(w.lines).toEqual([
      { cron: "ocr-sweep", outcome: "ran" },
      { cron: "broken-cron", outcome: "failed" },
      { cron: UNCHECKED_CRON, outcome: "denied" },
      { cron: UNCHECKED_CRON, outcome: "unknown" },
    ]);
    for (const line of w.lines) expect(Object.keys(line).sort()).toEqual(["cron", "outcome"]);
  });

  it("never puts the key, the request or a cron's error in the line", async () => {
    const w = world(KEY);
    const r = await runCronGate({ name: "broken-cron", key: KEY }, w.deps);
    expect(r).toEqual({ outcome: "failed", cron: "broken-cron" });
    const text = JSON.stringify(w.lines);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain("jane@example.com");
    expect(text).not.toContain("provider said");
  });
});
