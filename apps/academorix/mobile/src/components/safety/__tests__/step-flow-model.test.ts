import { describe, expect, it } from "vitest";

import { readSource } from "#components/pilot-states/contract";
import { createSubmitGate, nextStep, previousStep, stepForSubmitIssue } from "../step-flow-model";

describe("nextStep", () => {
  it("goes on when this step has no problem", () => {
    expect(nextStep(1, 3, null)).toEqual({ step: 2, blocked: false });
    expect(nextStep(2, 3, 3)).toEqual({ step: 3, blocked: false });
  });
  it("stays and says so when this step has a problem", () => {
    expect(nextStep(1, 3, 1)).toEqual({ step: 1, blocked: true });
    expect(nextStep(3, 4, 3)).toEqual({ step: 3, blocked: true });
  });
  it("never goes past the last step", () => {
    expect(nextStep(3, 3, null)).toEqual({ step: 3, blocked: false });
  });
});

describe("previousStep", () => {
  it("goes back one step, never before the first", () => {
    expect(previousStep(3)).toBe(2);
    expect(previousStep(1)).toBe(1);
  });
});

describe("stepForSubmitIssue", () => {
  it("takes the person to the step the problem is on, else the first", () => {
    expect(stepForSubmitIssue(3)).toBe(3);
    expect(stepForSubmitIssue(null)).toBe(1);
    expect(stepForSubmitIssue(undefined)).toBe(1);
  });
});

describe("createSubmitGate (one submission only)", () => {
  it("lets the first press through and ignores the rest until it ends", () => {
    const gate = createSubmitGate();
    expect(gate.begin()).toBe(true);
    expect(gate.begin()).toBe(false);
    expect(gate.begin()).toBe(false);
    expect(gate.isBusy()).toBe(true);
  });
  it("allows a retry after the send ended (a failure is retried, never lost)", () => {
    const gate = createSubmitGate();
    expect(gate.begin()).toBe(true);
    gate.end();
    expect(gate.isBusy()).toBe(false);
    expect(gate.begin()).toBe(true);
  });
  it("a double press while an upload is pending sends once", async () => {
    const gate = createSubmitGate();
    let sent = 0;
    const send = async () => {
      if (!gate.begin()) return;
      try {
        await Promise.resolve();
        sent += 1;
      } finally {
        gate.end();
      }
    };
    await Promise.all([send(), send(), send()]);
    expect(sent).toBe(1);
  });
});

/*
 * The screens are not rendered here (node tests, no React Native renderer), so these read their source:
 * going next or back only moves the step, the send is behind the one-submission gate, and the incident
 * report finds a problem's step by a code, never by matching an English sentence.
 */
const FORMS = ["src/app/safety/concern.tsx", "src/app/safety/report-incident.tsx"] as const;

/** The text of `const <name> = ... ;` up to the next top-level `const` of the screen. */
const block = (src: string, name: string, until: string): string => {
  const a = src.indexOf(`const ${name} = `);
  const b = src.indexOf(`const ${until} = `, a + 1);
  expect(a).toBeGreaterThan(-1);
  expect(b).toBeGreaterThan(a);
  return src.slice(a, b);
};

describe("the multi-step safety forms", () => {
  for (const f of FORMS) {
    const src = readSource(f);

    it(`${f}: next and back only move the step, never the typed text`, () => {
      const nav = block(src, "next", "submit");
      expect(nav).toMatch(/nextStep\(/);
      expect(nav).toMatch(/previousStep\(/);
      // Only step and message state is touched: no field setter, no reset.
      const setters = [...nav.matchAll(/\bset([A-Z]\w*)\(/g)].map((m) => m[1]);
      expect(setters.filter((s) => s !== "Step" && s !== "ShownStep")).toEqual([]);
    });

    it(`${f}: every field's state lives above the steps, so a step change keeps it`, () => {
      const stepJsx = src.indexOf("{step === 1 ?");
      expect(stepJsx).toBeGreaterThan(-1);
      expect(src.slice(stepJsx)).not.toMatch(/\buseState\(/);
    });

    it(`${f}: the send is taken through the one-submission gate and released in finally`, () => {
      const submit = src.slice(src.indexOf("const submit = async"));
      expect(submit).toMatch(/if \(!gate\.begin\(\)\) return;/);
      expect(submit).toMatch(/finally \{\s*gate\.end\(\);/);
      // The gate is taken after the checks, before the upload and the request.
      expect(submit.indexOf("gate.begin()")).toBeLessThan(submit.indexOf("mutateAsync"));
    });

    it(`${f}: the final button is disabled only while a send is pending`, () => {
      expect(src).toMatch(/pending=\{pending\}/);
    });
  }

  it("the incident report model never matches an English sentence to find a step", () => {
    const model = readSource("src/components/safety/incident-report-model.ts");
    expect(model).not.toMatch(/\.startsWith\(/);
    expect(model).not.toMatch(/sentence\.(includes|match|startsWith|indexOf)/);
    expect(model).toMatch(/INCIDENT_FIELD_STEP\[field\]/);
  });

  it("the incident screen does not branch on the domain's sentence either", () => {
    const src = readSource("src/app/safety/report-incident.tsx");
    expect(src).not.toMatch(/sentence\.(startsWith|includes|match|indexOf)/);
    expect(src).not.toMatch(/\.startsWith\(\s*["'](Describe|Record)/);
  });
});
