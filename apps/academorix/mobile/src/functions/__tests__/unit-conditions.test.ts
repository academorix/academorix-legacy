/**
 * Source-level guards for the owner-approved conditions of the mobile-x unit (lead ruling 20 Nov):
 * the wallet pass promises no scanner, the module gate covers the pass route, the two contrast fixes
 * and the session device line in the PII table.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ROUTE_MODULES } from "../route-modules.function";

const app = fileURLToPath(new URL("../../..", import.meta.url));
const repo = join(app, "..", "..", "..");
const read = (p: string) => readFileSync(join(app, p), "utf8");
const catalogue = (lang: string): Record<string, string> =>
  JSON.parse(
    readFileSync(join(repo, "packages/figentra/i18n/assets/lang", `${lang}.json`), "utf8"),
  );

describe("B1: the wallet pass promises no scanner", () => {
  it.each(["en", "ar", "ru"])(
    "the %s pass and ticket-back words make no gate or scan claim",
    (lang) => {
      const c = catalogue(lang);
      for (const key of Object.keys(c).filter(
        (k) => k.startsWith("mobile.walletPass.") || k.startsWith("mobile.walletTicket.back."),
      )) {
        expect(c[key]).not.toMatch(
          /gate pass|check-in pass|one scan|scan admits|show this code to the team/i,
        );
      }
      expect(c["mobile.walletTicket.back.how"]).toBeUndefined();
    },
  );

  it("the two titles are Membership pass and Wallet pass", () => {
    const en = catalogue("en");
    expect(en["mobile.walletPass.checkin.gateTitle"]).toBe("Membership pass");
    expect(en["mobile.walletPass.checkin.title"]).toBe("Wallet pass");
  });

  it("the check-in pass header comment no longer says a reader scans the pass", () => {
    expect(read("src/components/wallet/check-in-pass.tsx")).not.toMatch(
      /reader at the gate scans/i,
    );
  });
});

describe("B7: the pass route is module-gated", () => {
  it("has its own ROUTE_MODULES entry and the safety hub's row follows it", () => {
    expect(ROUTE_MODULES.some(([prefix]) => prefix === "/wallet-pass")).toBe(true);
    expect(read("src/app/safety/index.tsx")).toContain('useRouteOn("/wallet-pass")');
    expect(read("src/app/safety/index.tsx")).toContain("walletPassOn ?");
  });

  it("a loading pass row is a skeleton, never the words for no pass", () => {
    const rows = read("src/components/wallet/check-in-pass.tsx");
    expect(rows).toContain('state === "loading" ? (');
    expect(rows).toContain("<Skeleton");
  });
});

describe("B9: contrast", () => {
  it("a sold-out product card keeps its full contrast (no whole-card opacity)", () => {
    expect(read("src/components/shop/product-card.tsx")).not.toContain("opacity-80");
  });

  it("the released tick takes the soft foreground ink", () => {
    expect(read("src/app/safety/verify/[eventId].tsx")).toContain(
      'useThemeColor("success-soft-foreground")',
    );
  });
});

describe("B12: the session device line is in the PII table", () => {
  it("names the phone model and app version", () => {
    const agents = readFileSync(join(repo, "AGENTS.md"), "utf8");
    const row = agents.split("\n").find((l) => l.startsWith("| Session device line")) ?? "";
    expect(row).toContain("the phone model");
    expect(row).toContain("the app's name and version");
  });
});
