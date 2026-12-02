import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { readSource } from "@/src/components/pilot-states/contract";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "..");
const LOCALES = join(ROOT, "..", "..", "..", "packages", "figentra", "i18n", "assets", "lang");
const KEYS = ["mobile.security.noPassword.body", "mobile.security.noPassword.setPassword"];

describe("two-step screen for an account without a password", () => {
  const src = readSource("src/app/security/two-factor.tsx");

  it("reads hasPassword from the security status and treats only an explicit false as no password", () => {
    expect(src).toMatch(/hasPassword\?: boolean/);
    expect(src).toMatch(/\?\.hasPassword === false/);
  });

  it("shows the notice with Add a passkey and Set a password instead of Turn on", () => {
    expect(src).toContain('testID="twoFactor.noPassword"');
    expect(src).toContain("mobile.security.noPassword.body");
    expect(src).toContain('router.push("/security/add-passkey")');
    expect(src).toContain('router.push("/forgot-password")');
    // The branch comes before the on and off buttons, so Turn on is not offered without a password.
    expect(src.indexOf("{noPassword ? (")).toBeLessThan(src.indexOf('testID="twoFactor.turnOn"'));
    expect(src).toContain('t("auth.security.addPasskey")');
  });

  it("uses library controls only (heroui-native Button, the app Notice), no hand-made pressable", () => {
    expect(src).toMatch(/from "heroui-native"/);
    expect(src).not.toMatch(/<Pressable\b/);
  });

  for (const lang of ["en", "ar", "ru"])
    it(`${lang} has both strings`, () => {
      const cat = JSON.parse(readFileSync(join(LOCALES, `${lang}.json`), "utf8")) as Record<
        string,
        string
      >;
      for (const k of KEYS) expect(cat[k], k).toBeTypeOf("string");
    });
});
