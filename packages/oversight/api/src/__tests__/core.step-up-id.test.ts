import { describe, expect, it } from "vitest";

import { STEP_UP_ID_PATTERN, stepUpIdFor } from "../core/step-up-id";
import { stepUpIdOf, type StepUpProof } from "../core/device-vault/index";

/*
 * The step-up id both sides make (ACA-2620): the device from the session's answer, the server
 * from its own step-up records. The two must agree to the digit, or no line is ever verified.
 */

const SESSION = "ses_7";
const UNTIL = "2026-11-16T09:10:00.000Z";

describe("the step-up id", () => {
  it("is the same whether the device or the server makes it", () => {
    const proof: StepUpProof = {
      authLevel: "elevated",
      stepUpUntil: UNTIL,
      serverNow: "2026-11-16T09:00:00.000Z",
      sessionId: SESSION,
    };
    expect(stepUpIdFor(SESSION, UNTIL)).toBe(stepUpIdOf(proof));
  });

  it("has the shape a device sends and never carries the session's handle", () => {
    const id = stepUpIdFor(SESSION, UNTIL);
    expect(id).toMatch(STEP_UP_ID_PATTERN);
    expect(id).not.toContain(SESSION);
  });

  it("names one window: another session or another end is another id", () => {
    const id = stepUpIdFor(SESSION, UNTIL);
    expect(stepUpIdFor("ses_8", UNTIL)).not.toBe(id);
    expect(stepUpIdFor(SESSION, "2026-11-16T09:20:00.000Z")).not.toBe(id);
    expect(stepUpIdFor(SESSION, UNTIL)).toBe(id);
  });

  it("is the SHA-256 of the session and the window's end, cut to 32 hex digits", () => {
    // A fixed vector, so a change of the derivation on either side is caught.
    expect(stepUpIdFor(SESSION, UNTIL)).toBe("stp_aeb62532cb94d3f793f4110243b6145c");
    // A proof with no handle or no window makes the id of empty values, as before.
    expect(stepUpIdOf({ authLevel: "standard", stepUpUntil: null, serverNow: UNTIL })).toBe(
      stepUpIdFor("", ""),
    );
  });
});
