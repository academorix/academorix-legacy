import { describe, expect, it } from "vitest";

import { trialReminderCopy } from "./trial";
import { localizedCopy, serverText } from "./server-text";

describe("notification copy in the recipient's language", () => {
  it("translates producers' sentences with their values (ru / ar), English as is", () => {
    const n = { title: "Invoice INV-0042", body: "AED 450.00 — due 2026-11-01." };
    expect(localizedCopy(n, "ru")).toEqual({
      title: "Счёт INV-0042",
      body: "AED 450.00 к оплате до 2026-11-01.",
    });
    expect(localizedCopy(n, "ar").title).toBe("الفاتورة INV-0042");
    expect(localizedCopy(n, "en")).toBe(n);
  });

  it("covers every trial-reminder variant", () => {
    for (const daysLeft of [1, 5]) {
      const c = localizedCopy(trialReminderCopy({ daysLeft }), "ru");
      expect(c.title).toMatch(/[А-Яа-яЁё]/);
      expect(c.body).toMatch(/[А-Яа-яЁё]/);
    }
  });

  it("sends an unknown sentence as written", () => {
    expect(serverText("A brand-new sentence nobody translated", "ru")).toBe(
      "A brand-new sentence nobody translated",
    );
  });
});
