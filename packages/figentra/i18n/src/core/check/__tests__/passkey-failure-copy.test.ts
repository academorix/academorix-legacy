import { readFileSync } from "node:fs";

import {
  PASSKEY_CEREMONIES,
  PASSKEY_ERROR_NAMES,
  PASSKEY_FAILURE_COPY_KEYS,
  passkeyFailure,
  passkeyFailureCopyKey,
  passkeyFailureLine,
  type PasskeyCeremony,
  type PasskeyErrorName,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * ACA-2765: the one shared map of passkey failures (`passkeyFailure`, @academorix/domain) answers a
 * copy key for every error name in every ceremony; each key is worded here, in all 15 languages,
 * with no error name, code or brackets; English says the issue's words; and no line offers
 * another way (or a code) to an account that has none.
 */

const LANGS = [
  "en",
  "ar",
  "ru",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "zh-Hans",
] as const;

const catalog = (lang: string): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(
    readFileSync(new URL(`../../../../assets/lang/${lang}.json`, import.meta.url), "utf8"),
  );
  return parsed !== null && typeof parsed === "object" ? { ...parsed } : {};
};

const dom = (name: string) => Object.assign(new Error("a detail the page never sends"), { name });
const ERROR_NAME = /\b[A-Z][a-z]+(?:[A-Z][a-z]+)*Error\b|[()（）]/;

describe("passkey failure words (ACA-2765)", () => {
  it("every error name maps to a copy key worded in all 15 languages", () => {
    for (const lang of LANGS) {
      const c = catalog(lang);
      for (const name of PASSKEY_ERROR_NAMES)
        for (const ceremony of PASSKEY_CEREMONIES)
          for (const otherWay of [true, false])
            for (const surface of ["browser", "app"] as const) {
              const key = passkeyFailureCopyKey(passkeyFailureLine(name, ceremony), {
                otherWay,
                surface,
              });
              const text = c[key];
              expect(typeof text === "string" && text.trim().length > 0, `${lang} ${key}`).toBe(
                true,
              );
              expect(String(text), `${lang} ${name} → ${key}`).not.toMatch(ERROR_NAME);
            }
      for (const key of PASSKEY_FAILURE_COPY_KEYS) expect(c[key], `${lang} ${key}`).toBeTruthy();
    }
  });

  it("each language words the lines apart (no line copied over another)", () => {
    for (const lang of LANGS) {
      const c = catalog(lang);
      const texts = PASSKEY_FAILURE_COPY_KEYS.map((k) => String(c[k]));
      expect(new Set(texts).size, lang).toBe(texts.length);
    }
  });

  it("says the issue's words in English", () => {
    const en = catalog("en");
    const words = (
      name: PasskeyErrorName,
      ceremony: PasskeyCeremony,
      otherWay = false,
      surface: "browser" | "app" = "browser",
    ) => en[passkeyFailure(dom(name), { ceremony, otherWay, surface }).copyKey];
    for (const n of ["NotAllowedError", "AbortError", "TimeoutError"] as const)
      expect(words(n, "step_up")).toBe("The passkey prompt was closed or timed out. Try again.");
    expect(words("TimeoutError", "sign_in", true)).toBe(
      "The passkey prompt was closed or timed out. Try again or use another way.",
    );
    expect(words("SecurityError", "sign_in")).toBe(
      "This passkey belongs to another Academorix address.",
    );
    expect(words("InvalidStateError", "register")).toBe(
      "This device already has a passkey for you.",
    );
    expect(words("NotSupportedError", "sign_in", true)).toBe(
      "This browser can't use passkeys. Use another way.",
    );
    expect(words("NotSupportedError", "register", false, "app")).toBe(
      "This device can't use passkeys.",
    );
    expect(words("NotFoundError", "step_up")).toBe("No passkey for this account on this device.");
    expect(words("InvalidStateError", "sign_in")).toBe(
      "No passkey for this account on this device.",
    );
    expect(words("UnknownError", "step_up", true)).toBe(
      "The passkey didn't work. Try again or use another way.",
    );
  });

  it("never offers another way or a code to an account without one (canUseCode)", () => {
    const en = catalog("en");
    for (const name of PASSKEY_ERROR_NAMES)
      for (const ceremony of PASSKEY_CEREMONIES)
        for (const surface of ["browser", "app"] as const) {
          const key = passkeyFailureCopyKey(passkeyFailureLine(name, ceremony), {
            otherWay: false,
            surface,
          });
          expect(String(en[key]), key).not.toMatch(/another way|code/i);
        }
  });

  it("Arabic and Russian are real translations, not English", () => {
    const en = catalog("en");
    for (const lang of ["ar", "ru"]) {
      const c = catalog(lang);
      for (const key of PASSKEY_FAILURE_COPY_KEYS)
        expect(c[key], `${lang} ${key}`).not.toBe(en[key]);
    }
  });
});
