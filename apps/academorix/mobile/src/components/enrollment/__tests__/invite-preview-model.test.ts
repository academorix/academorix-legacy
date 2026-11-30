import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ApiError, NotAvailableError } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { acceptPlan, invitePreviewFailure } from "../invite-preview-model";

describe("invite preview failure (F13)", () => {
  it("says not valid only when the server says so", () => {
    expect(invitePreviewFailure(new ApiError("not_found", "x"), true)).toBe("invalid");
    expect(invitePreviewFailure(new ApiError("invalid_argument", "x"), true)).toBe("invalid");
    expect(invitePreviewFailure(new ApiError("permission_denied", "x"), true)).toBe("invalid");
  });

  it("says try again for a timeout, a server error, no connection or a service that is off", () => {
    expect(invitePreviewFailure(new ApiError("unavailable", "timeout"), true)).toBe("retry");
    expect(invitePreviewFailure(new ApiError("resource_exhausted", "slow down"), true)).toBe(
      "retry",
    );
    expect(invitePreviewFailure(new Error("Network request failed"), true)).toBe("retry");
    expect(invitePreviewFailure(new NotAvailableError("Invites"), true)).toBe("retry");
    // Offline: whatever the error, it is not a verdict on the link.
    expect(invitePreviewFailure(new ApiError("not_found", "x"), false)).toBe("retry");
  });
});

describe("accept plan (F14)", () => {
  it("asks an adult athlete's invitation for the date of birth before it can be accepted", () => {
    expect(acceptPlan("athlete_self", null)).toEqual({
      needsDateOfBirth: true,
      canAccept: false,
      extra: {},
    });
    expect(acceptPlan("athlete_self", "not a date").canAccept).toBe(false);
  });

  it("sends the chosen date of birth with the accept", () => {
    expect(acceptPlan("athlete_self", "1998-03-14")).toEqual({
      needsDateOfBirth: true,
      canAccept: true,
      extra: { dateOfBirth: "1998-03-14" },
    });
  });

  it("never asks a guardian's invitation for one", () => {
    expect(acceptPlan("guardian", "1998-03-14")).toEqual({
      needsDateOfBirth: false,
      canAccept: true,
      extra: {},
    });
  });
});

describe("join screen source", () => {
  const src = readFileSync(
    join(__dirname, "..", "..", "..", "src", "app", "join", "[token].tsx"),
    "utf8",
  );

  it("uses the two decisions", () => {
    expect(src).toMatch(/invitePreviewFailure\(q\.error, online\)/);
    expect(src).toMatch(/acceptPlan\(inv\.kind, dateOfBirth\)/);
    expect(src).toMatch(/onAccept\(inv\.inviteId, plan\.extra\)/);
  });
});

describe("join screen: the date of birth is the person's own answer (98, 99, 100)", () => {
  const src = readFileSync(
    join(__dirname, "..", "..", "..", "src", "app", "join", "[token].tsx"),
    "utf8",
  );

  it("the Choose button only opens the calendar, it never writes a date", () => {
    expect(src).not.toContain('onChange("2000-01-01")');
    expect(src).toContain("onPress={() => setOpen(true)}");
  });

  it("a refused accept on an adult athlete's invitation says the date may not match", () => {
    expect(src).toContain("mobile.join.dobFailed");
  });
});
