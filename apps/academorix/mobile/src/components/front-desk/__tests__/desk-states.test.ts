/**
 * The phone staff desk's state frames (board MobileStaffDesk, ACA-3912): the quiet desk home, the
 * till and saved-card error frames on Take payment, and the register screen's no-access frame. Read
 * from the screen sources, like the pickup offline-notice test.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../..", import.meta.url));
const read = (file: string) =>
  readFileSync(join(root, "src", "app", "staff", "(desk)", file), "utf8");
const home = read("index.tsx");
const payment = read("payment.tsx");
const register = read("register.tsx");

describe("desk home, quiet frame", () => {
  it("shows a calm empty state, not a bare line, when no session can be checked in", () => {
    const quiet = home.slice(home.indexOf('testID="desk.quiet"') - 200);
    expect(home).toContain('testID="desk.quiet"');
    expect(quiet).toContain("<Empty");
    expect(quiet).toContain("calm");
    expect(quiet).toContain('t("mobile.frontDesk.emptyTitle")');
    expect(quiet).toContain('t("mobile.frontDesk.emptyDescription")');
  });
});

describe("take payment, error frames", () => {
  it("shows the till's load failure with the shared error copy instead of hiding the till", () => {
    expect(payment).not.toMatch(/if \(!state\.data\) return null;/);
    const till = payment.slice(payment.indexOf("function TillStrip"));
    expect(till).toContain("state.isError ?");
    expect(till).toContain('testID="desk.payment.till.error"');
  });

  it("offers Try again when the saved cards fail to load", () => {
    const cards = payment.slice(payment.indexOf("if (cards.isError)"));
    expect(cards.slice(0, 900)).toContain('testID="desk.payment.cards.retry"');
    expect(cards.slice(0, 900)).toContain("cards.refetch()");
    expect(cards.slice(0, 900)).toContain('accessibilityLabel={t("mobile.queryState.retry")}');
  });
});

describe("register, no-access frame", () => {
  it("fills the screen on the app background with a test id", () => {
    const frame = register.slice(register.indexOf("if (!allowed)"));
    expect(frame.slice(0, 500)).toContain('<View className="flex-1 bg-background">');
    expect(frame.slice(0, 500)).toContain('testID="desk.register.noAccess"');
  });
});
