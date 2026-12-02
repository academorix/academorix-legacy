import { CREST_REACTION } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  crestReactionOn,
  crestReactionWire,
  requireCrestReactionAdd,
  requireCrestReactionOn,
} from "../crest-reaction";

/*
 * The shared crest-reaction rules (L4, ACA-1840): only a flag-store "on" opens it (fail closed),
 * the crest is only asked for once the flag is on, and the wire view. Needs the Encore runtime
 * (the refusals are coded API errors).
 */

const store = (on: boolean) => async () => ({ on, source: "store" as const });

const codeOf = async (p: Promise<unknown>): Promise<string | null> => {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : "thrown";
  }
};

const crest = {
  fileId: "fil_a",
  url: "https://signed.example.test/a",
  expiresAt: "2026-11-29T10:05:00Z",
};

describe("crestReactionOn", () => {
  it("opens only on a store answer that says on", async () => {
    expect(await crestReactionOn(store(true))).toBe(true);
    expect(await crestReactionOn(store(false))).toBe(false);
    expect(await crestReactionOn(async () => ({ on: true, source: "defaults" as const }))).toBe(
      false,
    );
    expect(
      await crestReactionOn(async () => {
        throw new Error("config down");
      }),
    ).toBe(false);
  });

  it("refuses with failed_precondition while off", async () => {
    expect(await codeOf(requireCrestReactionOn(store(false)))).toBe("failed_precondition");
    expect(await codeOf(requireCrestReactionOn(store(true)))).toBeNull();
  });
});

describe("requireCrestReactionAdd", () => {
  it("never asks for the crest while the flag is off", async () => {
    const ask = vi.fn(async () => crest);
    expect(await codeOf(requireCrestReactionAdd(store(false), ask))).toBe("failed_precondition");
    expect(ask).not.toHaveBeenCalled();
  });

  it("refuses when the academy has no crest, passes when it has one", async () => {
    expect(await codeOf(requireCrestReactionAdd(store(true), async () => null))).toBe(
      "failed_precondition",
    );
    expect(await codeOf(requireCrestReactionAdd(store(true), async () => crest))).toBeNull();
  });
});

describe("crestReactionWire", () => {
  it("carries the token, availability and the signed image only", () => {
    expect(crestReactionWire("community", crest)).toEqual({
      surface: "community",
      token: CREST_REACTION,
      available: true,
      crest,
    });
    expect(crestReactionWire("messaging", null)).toEqual({
      surface: "messaging",
      token: CREST_REACTION,
      available: false,
      crest: null,
    });
  });
});
