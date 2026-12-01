import { describe, expect, it } from "vitest";

import { accessCredentialMoves } from "../gate-credentials";

describe("accessCredentialMoves", () => {
  it("offers lost + revoke while the band is live", () => {
    expect(accessCredentialMoves("issued")).toEqual(["reportLost", "revoke"]);
    expect(accessCredentialMoves("active")).toEqual(["reportLost", "revoke"]);
  });
  it("offers only revoke for a lost band", () => {
    expect(accessCredentialMoves("lost")).toEqual(["revoke"]);
  });
  it("offers nothing once revoked or replaced", () => {
    expect(accessCredentialMoves("revoked")).toEqual([]);
    expect(accessCredentialMoves("replaced")).toEqual([]);
  });
});
