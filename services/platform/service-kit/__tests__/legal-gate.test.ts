import { describe, expect, it } from "vitest";

import { legalGateReader as reader, type GateRefusal } from "../legal-gate";

class Refused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
const refuse: GateRefusal = (c) => new Refused(c);
const legalGateReader = (
  read: Parameters<typeof reader>[0],
  env: Parameters<typeof reader>[1],
  log: Parameters<typeof reader>[2],
) => reader(read, env, log, refuse);

/*
 * Legal v2.2 product gates (platform/service-kit/legal-gate.ts): the reader services ask before the gated act. Pure:
 * the platform values and the environment's name are passed in.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

describe("the legal gate reader", () => {
  it("follows the environment by default: closed in production, open elsewhere", async () => {
    const prod = legalGateReader(
      async () => ({}),
      () => "production-gcp",
      () => undefined,
    );
    const staging = legalGateReader(
      async () => ({}),
      () => "staging",
      () => undefined,
    );
    expect(await prod("legal.gates.clinicalNotes")).toBe(false);
    expect(await prod("legal.gates.under13Accounts")).toBe(false);
    expect(await staging("legal.gates.clinicalNotes")).toBe(true);
  });

  it("an operator's on opens a gate in production, off closes it anywhere", async () => {
    const values = { "legal.gates.clinicalNotes": "on", "legal.gates.under13Accounts": "off" };
    const r = legalGateReader(
      async () => values,
      () => "production",
      () => undefined,
    );
    expect(await r("legal.gates.clinicalNotes")).toBe(true);
    const s = legalGateReader(
      async () => values,
      () => "staging",
      () => undefined,
    );
    expect(await s("legal.gates.under13Accounts")).toBe(false);
  });

  it("a closed gate refuses with its own failed_precondition code", async () => {
    const r = legalGateReader(
      async () => ({}),
      () => "production",
      () => undefined,
    );
    expect(await code(r.require("legal.gates.clinicalNotes"))).toBe(
      "medical_clinical_notes_paused",
    );
    expect(await code(r.require("legal.gates.under13Accounts"))).toBe("people_under_13_paused");
    const open = legalGateReader(
      async () => ({}),
      () => "dev",
      () => undefined,
    );
    expect(await code(open.require("legal.gates.under13Accounts"))).toBe("ok");
  });

  it("a settings outage never opens a gate in production (last good value, else closed)", async () => {
    let calls = 0;
    const logged: string[] = [];
    const r = legalGateReader(
      async () => {
        calls += 1;
        throw new Error("settings down");
      },
      () => "production",
      (m) => logged.push(m),
    );
    expect(await r("legal.gates.clinicalNotes")).toBe(false);
    expect(logged).toHaveLength(1);
    // Cached for a minute: one read, not one per call.
    await r("legal.gates.clinicalNotes");
    expect(calls).toBe(1);
  });

  it("tests can pin the values", async () => {
    const r = legalGateReader(
      async () => ({}),
      () => "production",
      () => undefined,
    );
    r.setForTest({ "legal.gates.clinicalNotes": "on" });
    expect(await r("legal.gates.clinicalNotes")).toBe(true);
    r.setForTest(null);
    expect(await r("legal.gates.clinicalNotes")).toBe(false);
  });
});
