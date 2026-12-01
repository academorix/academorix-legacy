import { describe, expect, it, vi } from "vitest";

import type { PresenceSignOutcome } from "@/modules/presence-key";

import {
  PRESENCE_FAILURE_KEY,
  presenceFailureFromCode,
  provePresence,
  type PresenceFailure,
  type PresenceProofSteps,
} from "../../app-error-screen/workforce/presence-proof";

const T0 = Date.parse("2026-11-27T10:00:00.000Z");
const SIGNATURE = "MEUCIQDx3k1Yb2Vq_Sig-NaTuRe0123456789abcdef";

class CodedError extends Error {
  constructor(readonly errorCode: string) {
    super(errorCode);
  }
}

function steps(over: Partial<PresenceProofSteps> = {}): PresenceProofSteps {
  return {
    requestChallenge: vi.fn(async () => ({
      id: "wpc_1",
      text: "academorix-presence:v1:clock_in::ten_1:abc",
      expiresAt: new Date(T0 + 60_000).toISOString(),
    })),
    submitProof: vi.fn(async () => ({ id: "wpp_1", verified: true })),
    sign: vi.fn(async (): Promise<PresenceSignOutcome> => ({
      status: "signed",
      signature: SIGNATURE,
    })),
    codeOf: (e) => (e instanceof CodedError ? e.errorCode : undefined),
    now: () => T0 + 5_000,
    ...over,
  };
}

describe("provePresence", () => {
  it("asks, signs the server's exact text, sends the signature and answers the proof id", async () => {
    const s = steps();
    const r = await provePresence(s, "clock_in");
    expect(r).toEqual({ kind: "proved", proofId: "wpp_1" });
    expect(s.requestChallenge).toHaveBeenCalledWith({ purpose: "clock_in" });
    expect(s.sign).toHaveBeenCalledWith("academorix-presence:v1:clock_in::ten_1:abc");
    expect(s.submitProof).toHaveBeenCalledWith({ challengeId: "wpc_1", signature: SIGNATURE });
  });

  it("passes a subject only when there is one", async () => {
    const s = steps();
    await provePresence(s, "inspection_visit", "hsk_9");
    expect(s.requestChallenge).toHaveBeenCalledWith({
      purpose: "inspection_visit",
      subject: "hsk_9",
    });
  });

  it("a cancelled Face ID sheet is not a failure and sends nothing", async () => {
    const s = steps({
      sign: vi.fn(async (): Promise<PresenceSignOutcome> => ({ status: "cancelled" })),
    });
    expect(await provePresence(s, "clock_out")).toEqual({ kind: "cancelled" });
    expect(s.submitProof).not.toHaveBeenCalled();
  });

  it.each<[PresenceSignOutcome, PresenceFailure]>([
    [{ status: "no_key" }, "no_key"],
    [{ status: "locked_out" }, "locked_out"],
    [{ status: "unavailable" }, "unavailable"],
    [{ status: "not_recognised" }, "not_recognised"],
  ])("the key answering %o is that failure, nothing sent", async (outcome, reason) => {
    const s = steps({ sign: vi.fn(async () => outcome) });
    expect(await provePresence(s, "clock_in")).toEqual({ kind: "failed", reason });
    expect(s.submitProof).not.toHaveBeenCalled();
  });

  it("a signature that is not base64url is never sent", async () => {
    const s = steps({
      sign: vi.fn(async (): Promise<PresenceSignOutcome> => ({
        status: "signed",
        signature: "not base64 at all",
      })),
    });
    expect(await provePresence(s, "clock_in")).toEqual({ kind: "failed", reason: "error" });
    expect(s.submitProof).not.toHaveBeenCalled();
  });

  it("a challenge that ran out while the sheet was open is not sent", async () => {
    const s = steps({ now: () => T0 + 60_000 });
    expect(await provePresence(s, "clock_in")).toEqual({ kind: "failed", reason: "expired" });
    expect(s.submitProof).not.toHaveBeenCalled();
  });

  it("a proof the server checked and refused is not_verified", async () => {
    const s = steps({ submitProof: vi.fn(async () => ({ id: "wpp_2", verified: false })) });
    expect(await provePresence(s, "clock_in")).toEqual({ kind: "failed", reason: "not_verified" });
  });

  it("a person with no approved phone is told so, before any OS check", async () => {
    const s = steps({
      requestChallenge: vi.fn(async () => {
        throw new CodedError("workforce_presence_no_device");
      }),
    });
    expect(await provePresence(s, "clock_in")).toEqual({ kind: "failed", reason: "no_phone" });
    expect(s.sign).not.toHaveBeenCalled();
  });

  it("a challenge spent or expired on the server reads as expired", async () => {
    const s = steps({
      submitProof: vi.fn(async () => {
        throw new CodedError("workforce_presence_challenge_used");
      }),
    });
    expect(await provePresence(s, "clock_in")).toEqual({ kind: "failed", reason: "expired" });
  });

  it("a key that throws is an error, never a proof", async () => {
    const s = steps({
      sign: vi.fn(async () => {
        throw new Error("keystore");
      }),
    });
    expect(await provePresence(s, "clock_in")).toEqual({ kind: "failed", reason: "error" });
    expect(s.submitProof).not.toHaveBeenCalled();
  });
});

describe("presenceFailureFromCode", () => {
  it("maps the server's refusals and falls back to error", () => {
    expect(presenceFailureFromCode("workforce_presence_too_many")).toBe("too_many");
    expect(presenceFailureFromCode("workforce_presence_signature_invalid")).toBe("not_verified");
    expect(presenceFailureFromCode("workforce_presence_challenge_expired")).toBe("expired");
    expect(presenceFailureFromCode(undefined)).toBe("error");
    expect(presenceFailureFromCode("rate_limited")).toBe("error");
  });

  it("every failure has its sentence", () => {
    for (const key of Object.values(PRESENCE_FAILURE_KEY))
      expect(key).toMatch(/^mobile\.workforce\.presence\./);
  });
});
