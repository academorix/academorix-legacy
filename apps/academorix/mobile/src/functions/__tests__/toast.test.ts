import { describe, expect, it, vi } from "vitest";

vi.mock("heroui-native", () => ({ useToast: () => ({}) }));
vi.mock("react-native", () => ({ AccessibilityInfo: { announceForAccessibility: vi.fn() } }));

import { toastAnnouncement } from "../toast.function";

describe("toastAnnouncement", () => {
  it("reads a string toast as is", () => {
    expect(toastAnnouncement("Saved")).toBe("Saved");
  });

  it("joins label and description", () => {
    expect(toastAnnouncement({ label: "Payment failed", description: "Card declined" })).toBe(
      "Payment failed. Card declined",
    );
    expect(toastAnnouncement({ label: "Saved" })).toBe("Saved");
  });

  it("announces nothing for an empty or custom-rendered toast", () => {
    expect(toastAnnouncement({})).toBeNull();
    expect(toastAnnouncement("")).toBeNull();
    expect(toastAnnouncement({ component: (() => null) as never })).toBeNull();
  });
});
