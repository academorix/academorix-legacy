import type { WalletPass } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { handOffFor, latestPassFor, passFacts, passLocale, passStateOf } from "./pass-model";

const pass = (over: Partial<WalletPass>): WalletPass => ({
  id: "wp_1",
  kind: "membership",
  subjectId: "ath_1",
  status: "active",
  createdAt: "2026-11-01T10:00:00Z",
  revokedAt: null,
  ...over,
});

describe("passFacts", () => {
  it("carries exactly the five facts and never a surname, photo, birth date or medical", () => {
    const facts = passFacts({
      athlete: {
        id: "ath_1",
        firstName: "Omar",
        // a whole athlete may be passed in: only the chosen fields may come out
        ...({
          lastName: "Khalid",
          photoUrl: "https://x/p.jpg",
          dateOfBirth: "2015-01-01",
          medicalNotes: "asthma",
        } as object),
      },
      sportKey: "football",
      academyName: "Oryx",
      validUntil: "2027-06-30",
    });
    expect(Object.keys(facts).sort()).toEqual(
      [
        "academyName",
        "avatar",
        "firstName",
        "programme",
        "programmeKey",
        "seed",
        "sportKey",
        "validUntil",
      ].sort(),
    );
    expect(JSON.stringify(facts)).not.toMatch(/Khalid|photo|2015|asthma/);
    expect(facts.programme).toBe("team");
  });

  it("leaves valid-until and programme empty when unknown", () => {
    const facts = passFacts({ athlete: { id: "ath_1", firstName: "Omar" }, academyName: "Oryx" });
    expect(facts.validUntil).toBeNull();
    expect(facts.programme).toBeNull();
    expect(facts.programmeKey).toBeNull();
  });
});

describe("pass state", () => {
  it("picks the newest membership pass for the child", () => {
    const items = [
      pass({ id: "wp_3", subjectId: "ath_2" }),
      pass({ id: "wp_2", status: "revoked" }),
      pass({ id: "wp_1" }),
    ];
    expect(latestPassFor(items, "ath_1")?.id).toBe("wp_2");
    expect(latestPassFor(items, "ath_9")).toBeNull();
  });

  it("reads none, active and revoked", () => {
    expect(passStateOf(null)).toBe("none");
    expect(passStateOf(pass({}))).toBe("active");
    expect(passStateOf(pass({ status: "revoked" }))).toBe("revoked");
  });
});

describe("hand-off", () => {
  const both = { applePkpassBase64: "AAAA", googleSaveUrl: "https://pay.google.com/save/x" };
  it("prefers Apple on iOS and Google on Android", () => {
    expect(handOffFor(both, "ios")).toBe("apple");
    expect(handOffFor(both, "android")).toBe("google");
  });
  it("falls back to the Google link, then to the code in the app", () => {
    expect(handOffFor({ applePkpassBase64: null, googleSaveUrl: both.googleSaveUrl }, "ios")).toBe(
      "google",
    );
    expect(handOffFor({ applePkpassBase64: "AAAA", googleSaveUrl: null }, "android")).toBe(
      "in-app",
    );
    expect(handOffFor({ applePkpassBase64: null, googleSaveUrl: null }, "ios")).toBe("in-app");
    expect(handOffFor(both, "web")).toBe("in-app");
  });
});

describe("passLocale", () => {
  it("is en, ar or ru", () => {
    expect(passLocale("ar")).toBe("ar");
    expect(passLocale("ru")).toBe("ru");
    expect(passLocale("en")).toBe("en");
    expect(passLocale("pseudo")).toBe("en");
  });
});
