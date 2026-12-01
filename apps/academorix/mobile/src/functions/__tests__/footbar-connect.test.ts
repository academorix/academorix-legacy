import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  FOOTBAR_FAMILY_CONSENT_ERROR,
  footbarConnectOutcome,
  footbarReturnedError,
} from "../footbar-connect.function";

describe("Footbar connect outcome (what the sheet's toast says)", () => {
  it("says connected only when no error came back and the server says connected", () => {
    expect(footbarConnectOutcome({ returnedError: null, status: "connected" })).toBe("connected");
  });

  it("a family consent refusal from the callback is never a success", () => {
    expect(footbarConnectOutcome({ returnedError: "family_consent_required", status: null })).toBe(
      "family_consent",
    );
    // Even when an older link still stands, the refused attempt says so.
    expect(
      footbarConnectOutcome({ returnedError: "family_consent_required", status: "connected" }),
    ).toBe("family_consent");
  });

  it("any other returned error, or a server answer that is not connected, is a failure", () => {
    expect(footbarConnectOutcome({ returnedError: "connect_failed", status: null })).toBe("failed");
    expect(footbarConnectOutcome({ returnedError: "cancelled", status: "connected" })).toBe(
      "failed",
    );
    expect(footbarConnectOutcome({ returnedError: null, status: null })).toBe("failed");
    expect(footbarConnectOutcome({ returnedError: null, status: undefined })).toBe("failed");
    expect(footbarConnectOutcome({ returnedError: null, status: "needs_reconnect" })).toBe(
      "failed",
    );
    expect(footbarConnectOutcome({ returnedError: null, status: "revoked" })).toBe("failed");
  });

  it("reads the error from the return URL's query", () => {
    expect(footbarReturnedError({ state: "s", error: "family_consent_required" })).toBe(
      "family_consent_required",
    );
    expect(footbarReturnedError({ state: "s", error: ["", "connect_failed"] })).toBe(
      "connect_failed",
    );
    expect(footbarReturnedError({ state: "s", error: "" })).toBeNull();
    expect(footbarReturnedError({ state: "s" })).toBeNull();
    expect(footbarReturnedError(null)).toBeNull();
    expect(footbarReturnedError(undefined)).toBeNull();
  });

  it("matches the error the wearables callback sends", () => {
    const connect = readFileSync(
      fileURLToPath(
        new URL(
          "../../../../../../services/academorix/coaching/wearables/src/modules/wearables/actions/connect.action.ts",
          import.meta.url,
        ),
      ),
      "utf8",
    );
    expect(connect).toContain(
      `export const FAMILY_CONSENT_CALLBACK_ERROR = "${FOOTBAR_FAMILY_CONSENT_ERROR}";`,
    );
  });
});
