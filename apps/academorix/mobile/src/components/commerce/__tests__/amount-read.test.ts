import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * F58 (lead follow-up): the amount is shown as the phone read it, under the refund field and under the
 * wallet split field, before anything is sent. The text comes from the same integer minor units the
 * request carries, through formatMoney.
 */
const read = (p: string) => readFileSync(resolve(__dirname, "..", "..", "..", "..", p), "utf8");
const catalogue = (l: string) =>
  JSON.parse(
    readFileSync(
      resolve(
        __dirname,
        "..",
        "..",
        "..",
        "..",
        "..",
        "..",
        "..",
        "packages",
        "figentra",
        "i18n",
        "assets",
        "lang",
        `${l}.json`,
      ),
      "utf8",
    ),
  ) as Record<string, string>;

describe("the amount as read, before sending", () => {
  it("the refund field shows the parsed amount through formatMoney", () => {
    const src = read("src/app/refund/[orderId].tsx");
    expect(src).toContain(
      "const amountStr = amountMinor !== null ? formatMoney(money(amountMinor, o.currency))",
    );
    expect(src).toContain('t("mobile.refund.amountRead", { amount: amountStr })');
  });

  it("the wallet split field shows the amount the request will carry", () => {
    const src = read("src/app/pay-split.tsx");
    expect(src).toContain("const walletStr = formatMoney(money(fromWallet, currency))");
    expect(src).toContain('t("mobile.pay.split.walletRead", { amount: walletStr })');
    // the request sends the same fromWallet
    expect(src).toContain("walletMinor: fromWallet");
  });

  it("both lines exist with the amount in en, ar and ru", () => {
    for (const l of ["en", "ar", "ru"])
      for (const k of ["mobile.refund.amountRead", "mobile.pay.split.walletRead"])
        expect(catalogue(l)[k], `${l} ${k}`).toContain("{amount}");
  });
});

describe("the unit tests run in verify (F58)", () => {
  it("apps/academorix/mobile has a test script and the root verify runs turbo test", () => {
    // The root verify runs `academorix verify` since the tools move (ACA-2841); its default steps end with the turbo run.
    const pkg = JSON.parse(
      readFileSync(resolve(__dirname, "..", "..", "..", "..", "package.json"), "utf8"),
    ) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.test).toBe("vitest run");
    const root = JSON.parse(
      readFileSync(
        resolve(__dirname, "..", "..", "..", "..", "..", "..", "..", "package.json"),
        "utf8",
      ),
    ) as { scripts: Record<string, string> };
    expect(root.scripts.verify).toBe("pnpm academorix verify");
    const verify = readFileSync(
      resolve(
        __dirname,
        ...Array.from({ length: 7 }, () => ".."),
        "packages/academorix/cli/src/core/commands/verify/default.command.mjs",
      ),
      "utf8",
    );
    expect(verify).toContain('argv: ["turbo", "run", "lint", "typecheck", "test", "build"]');
  });
});
