import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * X6 (lead wave 2 verdict, HIGH RISK safeguarding): the review step must not show less than is sent. A body
 * part typed for an injury is cleared when the coach changes the kind, and is never sent for another kind
 * even if some state were left behind: what is sent about a child is what the coach saw.
 */
const src = readFileSync(
  resolve(__dirname, "..", "..", "..", "src", "app", "safety", "report-incident.tsx"),
  "utf8",
);

describe("incident kind change (X6)", () => {
  it("clears the body part and the concussion flag when the kind changes away from an injury", () => {
    const at = src.indexOf("setKind(k);");
    expect(at).toBeGreaterThan(0);
    const block = src.slice(at, at + 400);
    expect(block).toContain('if (k !== "injury")');
    expect(block).toContain('setBodyPart("")');
    expect(block).toContain("setConcussion(false)");
  });

  it("builds the draft with an injury's body part and concussion flag only for an injury", () => {
    expect(src).toContain('bodyPart: kind === "injury" ? bodyPart : ""');
    expect(src).toContain('concussion: kind === "injury" && concussion');
  });

  it("the review step shows the body part only for an injury, the same rule as what is sent", () => {
    expect(src).toContain('kind === "injury" && bodyPart.trim()');
  });
});
