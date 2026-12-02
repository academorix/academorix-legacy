/**
 * @file short-links-secret.test.ts
 * @description Purpose: which short-link targets make a code a capability (ACA-2952 trace leak f2,
 * the CTO's short-link policy): a code is a NAME only when its target is public and carries no
 * secret. Boundary: pure. Runtime: vitest. Governing contract: apps/academorix/docs/src/internal/standards/security.md.
 */
import { describe, expect, it } from "vitest";

import {
  SECURE_SHORT_CODE_LENGTH,
  secureCodeFromFragment,
  shortTargetCarriesSecret,
} from "../../ui/short-links";

describe("short links: a name or a capability (trace leak f2)", () => {
  it("a public page is a name", () => {
    for (const url of [
      "https://academorix.com/",
      "https://adam-fc.academorix.com/programmes/u10?utm_source=qr&utm_medium=print&utm_campaign=open-day",
      "https://academorix.com/app",
      "https://console.academorix.com/schedule/sessions/ses_01HZX",
      "https://adam-fc.academorix.com/events/evt_01JX3K9V8W7Q6R5S4T3U2V1W0X",
    ])
      expect(shortTargetCarriesSecret(url), url).toBe(false);
  });

  it("a target with a token, code, key, fragment, credential page or token-shaped segment is a capability", () => {
    for (const url of [
      "https://academorix.com/pay#token=abc",
      "https://academorix.com/pay/AbCdEf0123456789abcdef0123",
      "https://academorix.com/join#ten_1.secret",
      "https://academorix.com/s/abc",
      "https://auth.academorix.com/security/wasnt-me#token=x",
      "https://console.academorix.com/reset-password?token=x",
      "https://academorix.com/anything?code=123456",
      "https://academorix.com/anything?Token=x",
      "https://academorix.com/anything?apiKey=x",
      "https://academorix.com/x/Zx9q2LmN0pQ7rS8tU1vW3yA4",
      "not a url",
    ])
      expect(shortTargetCarriesSecret(url), url).toBe(true);
  });

  it("a secure code is read from the fragment only, at its full length", () => {
    const code = "AbCdEfGhIjKlMnOpQrStUv";
    expect(code).toHaveLength(SECURE_SHORT_CODE_LENGTH);
    expect(secureCodeFromFragment(`#c=${code}`)).toBe(code);
    expect(secureCodeFromFragment(`#${code}`)).toBe(code);
    expect(secureCodeFromFragment("#c=AbCdEfGhIj")).toBe("");
    expect(secureCodeFromFragment("")).toBe("");
    expect(secureCodeFromFragment("#c=<script>")).toBe("");
  });
});
