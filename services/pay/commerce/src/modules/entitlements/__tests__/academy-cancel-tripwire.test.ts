import { readFileSync } from "node:fs";
import { join } from "node:path";

import { paygMoneyOnCancel } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * ACA-2201 tripwire, tied to consumption.ts:796 (as of ACA-2201):
 *
 *     if (f.source === "payg") await settlePaygOnCancel(tx, f.booking_id, "academy", "release");
 *
 * When the academy calls a session off, PAYG money goes back whatever the booking's policy says
 * (spec 058 brief 5.4). That holds only because this call is unconditional on the policy and
 * always says `academy` / `release`. If someone gates it on `academyCancel` (the removed "refund"
 * option's idea), changes the outcome to a forfeit, or adds another academy-side cancel path
 * without it, a family loses or keeps money by policy again. This test reads the source so that
 * change fails here, in words, before it fails in a family's wallet.
 */

const src = readFileSync(join(__dirname, "../listeners/consumption.listener.ts"), "utf8");
const lines = src.split("\n");

const CALL = /settlePaygOnCancel\(\s*tx,\s*f\.booking_id,\s*"(\w+)",\s*"(\w+)"\s*\)/;

/** Every `settlePaygOnCancel` call in the file with its 1-based line and the guard on that line. */
const calls = lines
  .map((text, i) => ({ text, line: i + 1, m: CALL.exec(text) }))
  .filter((c) => c.m)
  .map((c) => ({ line: c.line, text: c.text.trim(), kind: c.m![1], outcome: c.m![2] }));

/** The function a line belongs to: the nearest `export async function` above it. */
const fnAt = (line: number) => {
  for (let i = line - 1; i >= 0; i--) {
    const m = /^export async function (\w+)/.exec(lines[i]!);
    if (m) return m[1];
  }
  return null;
};

describe("an academy cancel gives PAYG money back whatever the policy says (tripwire, consumption.ts:796)", () => {
  const academy = calls.filter((c) => c.kind === "academy");

  it("the academy-side calls are exactly the session cancel and the suspension release", () => {
    expect(academy.map((c) => fnAt(c.line)).sort()).toEqual([
      "applySessionCancelled",
      "applySuspensionRelease",
    ]);
  });

  it("each says `release` and is guarded by the funding's source alone, never by the policy", () => {
    for (const c of academy) {
      expect({ line: c.line, outcome: c.outcome }).toEqual({ line: c.line, outcome: "release" });
      expect(c.text).toBe(
        `if (f.source === "payg") await settlePaygOnCancel(tx, f.booking_id, "academy", "release");`,
      );
    }
  });

  it("applySessionCancelled settles the money before it reads the policy", () => {
    const start = lines.findIndex((l) =>
      l.startsWith("export async function applySessionCancelled"),
    );
    const call = academy.find((c) => fnAt(c.line) === "applySessionCancelled")!;
    // From the function's start to the call, the policy (`policyOf`, `academyCancel`) is not read.
    const before = lines.slice(start, call.line - 1).join("\n");
    expect(before).not.toMatch(/policyOf|academyCancel/);
  });

  it("only a family's own forfeit keeps the money; the rule the call relies on", () => {
    expect(paygMoneyOnCancel("academy", "release")).toBe("refund");
    expect(paygMoneyOnCancel("academy", "forfeit")).toBe("refund");
    expect(paygMoneyOnCancel("family", "forfeit")).toBe("keep");
  });
});
