import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("safety follow-ups (35, 36, 38, 41, 42, 39, 40, 48)", () => {
  it("an incident photo's failure belongs to one link, and a paused read is loading", () => {
    const s = read("../incident-photos.tsx");
    expect(s).toContain("failedUrl === q.data.url");
    expect(s).toContain('q.fetchStatus !== "idle"');
  });

  it("a roll call with nobody reached says so instead of 100% answered", () => {
    const s = read("../roll-call-summary.tsx");
    expect(s).toContain("rc.total === 0");
    expect(s).toContain("mobile.safety.rollCall.noRecipients");
  });

  it("safety writes are never retried by the library under a fresh idempotency key", () => {
    const s = read("../../../../../../../packages/academorix/api/src/core/react/safety.tsx");
    // The key and the call are the shared idempotent write's (ACA-1813): the safety write sets
    // "always" and no retry on it, and the shared write makes the key inside its mutationFn.
    expect(s).toMatch(
      /function useSafetyWrite[\s\S]*?useIdempotentWrite\(method, \{[\s\S]*?networkMode: "always",[\s\S]*?retry: false,/,
    );
    const shared = read(
      "../../../../../../../packages/academorix/api/src/core/react/idempotent-write.ts",
    );
    expect(shared).toMatch(
      /mutationFn: \(input: WriteInput<K>\)[\s\S]*?idempotencyKey: input\.idempotencyKey \?\? newIdempotencyKey\(\)/,
    );
  });

  it("the profile's medical card says when it was read, not when it was updated", () => {
    expect(read("../../../app/medical/[athleteId].tsx")).toContain("updatedKnown={false}");
    expect(read("../medical-card-view.tsx")).toContain("mobile.safety.medicalCardView.readOn");
  });

  it("the report button's name is its visible word, with the longer line as a hint", () => {
    const s = read("../../messages/report-panel.tsx");
    expect(s).toContain('accessibilityLabel={tr("mobile.messages.report")}');
    expect(s).toContain('accessibilityHint={tr("mobile.messages.reportToLead")}');
  });
});

describe("safety follow-ups, second part (96, 108, 114, 115, 117, 119, 120)", () => {
  it("one consent confirmation at a time", () => {
    const s = read("../../../app/safety/consents/[athleteId].tsx");
    expect(s).toContain("if (asking.current) return;");
    expect(s).toContain("onDismiss");
  });

  it("the session roster's child photo stays in memory, never the disk cache", () => {
    expect(read("../../../app/safety/session/[eventId].tsx")).toContain(
      'photoCachePolicy="memory"',
    );
  });

  it("a help request's payer is never drawn as academy staff", () => {
    expect(read("../case-message.tsx")).toContain('kind={fromFamily ? "household" : "staff"}');
    expect(read("../../../app/cases/[id].tsx")).toContain("fromFamily: true");
  });

  it("a retried incident carries the same idempotency key while the report is unchanged", () => {
    const s = read("../../../app/safety/report-incident.tsx");
    expect(s).toContain("sendKey.current = attemptKey(sendKey.current, sig)");
    expect(s).toContain("idempotencyKey: sendKey.current.key");
  });

  it("the released tick takes the success soft foreground ink (contrast, B9)", () => {
    expect(read("../../../app/safety/verify/[eventId].tsx")).toContain(
      'useThemeColor("success-soft-foreground")',
    );
  });

  it("only a refusal of the code reads 'That code is not right' at the desk", () => {
    const s = read("../../../app/staff/(desk)/pickup.tsx");
    expect(s).toContain('isApiError(e, "not_found") || isApiError(e, "invalid_argument")');
    expect(s).not.toContain("setCodeError");
  });
});

describe("pickup code follow-up (110)", () => {
  it("a spent code's tick is muted, so it reads done and not verified", () => {
    const s = read("../../../app/safety/code.tsx");
    expect(s).toContain('useThemeColor("muted")');
    expect(s).toContain("<UsedTick");
  });
});

describe("desk pickup release (R6, F40)", () => {
  it("the desk's pickup release is tried at once, never paused and sent later", () => {
    const s = read("../../../../../../../packages/academorix/api/src/core/react/front-desk.tsx");
    expect(s).toMatch(
      /useDeskVerifyPickup = \(\) =>\s+useDeskWrite\("deskVerifyPickup", \["safety"\], 0, \{ networkMode: "always" \}\)/,
    );
    // The shared idempotent write takes the mode (ACA-1813); the desk turns the retry off with it.
    expect(s).toContain("...(networkMode ? { networkMode } : {})");
    expect(s).toContain("...(networkMode ? { retry: false as const } : {})");
  });
});
