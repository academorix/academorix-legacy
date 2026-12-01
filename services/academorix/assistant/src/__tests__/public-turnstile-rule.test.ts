import { describe, expect, it } from "vitest";

import {
  enforcementFrom,
  isPublicAiHost,
  judgeVerdict,
  precheck,
  presentKey,
  publicSiteKey,
  publicStatus,
  PUBLIC_AI_HOSTS,
  PUBLIC_TURNSTILE_ACTIONS,
  PUBLIC_TURNSTILE_FLAG,
  PUBLIC_TURNSTILE_TOKEN_MAX,
  UNSET_SECRET,
  verdictCodes,
  verifyBody,
} from "../modules/ai_consent/functions/public-turnstile-rule";

/*
 * Cloudflare Turnstile on the public AI (ACA-2952 wave f1), the pure rules: inert while the flag is
 * off, fail closed while it is on, keys by name with "unset" read as missing. Plain vitest, no
 * Encore.
 */

const SITE = "0x4AAAAAAAtestSiteKey00"; // shape only: not a real key
const SECRET = "test-secret-not-real";

describe("the switch", () => {
  it("is the global flag ai.publicHelp.turnstile", () => {
    expect(PUBLIC_TURNSTILE_FLAG).toBe("ai.publicHelp.turnstile");
  });

  it("follows the flag, and counts as ON when it cannot be read (fail closed)", () => {
    expect(enforcementFrom({ on: false })).toBe(false);
    expect(enforcementFrom({ on: true })).toBe(true);
    expect(enforcementFrom("unreadable")).toBe(true);
  });
});

describe("keys by name: the unset rule (ACA-2736)", () => {
  it("reads none, empty and the exact 'unset' as missing", () => {
    expect(UNSET_SECRET).toBe("unset");
    expect(presentKey(undefined)).toBeUndefined();
    expect(presentKey(null)).toBeUndefined();
    expect(presentKey("")).toBeUndefined();
    expect(presentKey("unset")).toBeUndefined();
  });

  it("matches exactly: no trim, no case folding", () => {
    expect(presentKey("Unset")).toBe("Unset");
    expect(presentKey(" unset")).toBe(" unset");
    expect(presentKey(SECRET)).toBe(SECRET);
  });

  it("hands the website a site key only in Cloudflare's shape", () => {
    expect(publicSiteKey(SITE)).toBe(SITE);
    expect(publicSiteKey("unset")).toBeNull();
    expect(publicSiteKey("short")).toBeNull();
    expect(publicSiteKey('"><script>')).toBeNull();
    expect(publicSiteKey(undefined)).toBeNull();
  });
});

describe("the status the website reads", () => {
  it("is off while the AI is off, whatever the check", () => {
    expect(publicStatus({ aiOn: false, enforce: true, siteKey: SITE, secret: SECRET })).toEqual({
      enabled: false,
    });
  });

  it("is inert while the check is off: no site key is sent", () => {
    expect(publicStatus({ aiOn: true, enforce: false, siteKey: SITE, secret: SECRET })).toEqual({
      enabled: true,
    });
    expect(
      publicStatus({ aiOn: true, enforce: false, siteKey: undefined, secret: undefined }),
    ).toEqual({ enabled: true });
  });

  it("hides the AI while the check is on and a key is missing (never a form that can only fail)", () => {
    expect(publicStatus({ aiOn: true, enforce: true, siteKey: undefined, secret: SECRET })).toEqual(
      {
        enabled: false,
      },
    );
    expect(publicStatus({ aiOn: true, enforce: true, siteKey: SITE, secret: "unset" })).toEqual({
      enabled: false,
    });
    expect(publicStatus({ aiOn: true, enforce: true, siteKey: "unset", secret: SECRET })).toEqual({
      enabled: false,
    });
  });

  it("sends the site key while the check is on and both keys are set", () => {
    expect(publicStatus({ aiOn: true, enforce: true, siteKey: SITE, secret: SECRET })).toEqual({
      enabled: true,
      turnstileSiteKey: SITE,
    });
  });
});

describe("before Cloudflare is asked", () => {
  it("refuses as unavailable with no secret, whatever the visitor sent", () => {
    expect(precheck({ token: "t", secret: undefined })).toEqual({ refusal: "unavailable" });
    expect(precheck({ token: "t", secret: "unset" })).toEqual({ refusal: "unavailable" });
    expect(precheck({ token: undefined, secret: "" })).toEqual({ refusal: "unavailable" });
  });

  it("asks for a token when there is none", () => {
    for (const token of [undefined, null, "", "   ", 42, {}])
      expect(precheck({ token, secret: SECRET })).toEqual({ refusal: "required" });
  });

  it("refuses a token longer than Cloudflare issues", () => {
    expect(precheck({ token: "x".repeat(PUBLIC_TURNSTILE_TOKEN_MAX + 1), secret: SECRET })).toEqual(
      { refusal: "failed" },
    );
  });

  it("sends a trimmed token with the secret", () => {
    expect(precheck({ token: "  tok  ", secret: SECRET })).toEqual({
      token: "tok",
      secret: SECRET,
    });
  });
});

describe("Cloudflare's answer", () => {
  const pass = { success: true, action: "public-help", hostname: "academorix.com" };

  it("passes only a success for this form on one of our hosts", () => {
    expect(judgeVerdict(pass, PUBLIC_TURNSTILE_ACTIONS.publicHelp)).toBeNull();
    expect(
      judgeVerdict(
        { success: true, action: "docs-help", hostname: "help.academorix.com" },
        PUBLIC_TURNSTILE_ACTIONS.docsHelp,
      ),
    ).toBeNull();
  });

  it("fails closed on anything else", () => {
    const act = PUBLIC_TURNSTILE_ACTIONS.publicHelp;
    expect(judgeVerdict(null, act)).toBe("failed");
    expect(judgeVerdict(undefined, act)).toBe("failed");
    expect(judgeVerdict({ ...pass, success: false }, act)).toBe("failed");
    expect(judgeVerdict({ ...pass, success: "true" }, act)).toBe("failed");
    // Another form's token (the sign-up widget's) is not a pass here.
    expect(judgeVerdict({ ...pass, action: "signup" }, act)).toBe("failed");
    expect(judgeVerdict({ ...pass, action: undefined }, act)).toBe("failed");
    // Another site, an academy website, the console, or no host at all.
    expect(judgeVerdict({ ...pass, hostname: "evil.example" }, act)).toBe("failed");
    expect(judgeVerdict({ ...pass, hostname: "oryx.academorix.com" }, act)).toBe("failed");
    expect(judgeVerdict({ ...pass, hostname: "app.academorix.com" }, act)).toBe("failed");
    expect(judgeVerdict({ ...pass, hostname: undefined }, act)).toBe("failed");
  });

  it("takes bare localhost only on a local run", () => {
    const local = { ...pass, hostname: "localhost" };
    expect(judgeVerdict(local, PUBLIC_TURNSTILE_ACTIONS.publicHelp)).toBe("failed");
    expect(judgeVerdict(local, PUBLIC_TURNSTILE_ACTIONS.publicHelp, true)).toBeNull();
  });

  it("knows the landing and Help Centre hosts of every environment, case-insensitively", () => {
    for (const h of PUBLIC_AI_HOSTS) expect(isPublicAiHost(h)).toBe(true);
    expect(isPublicAiHost("WWW.Academorix.com")).toBe(true);
    expect(isPublicAiHost("academorix.com.evil.example")).toBe(false);
    expect(isPublicAiHost(42)).toBe(false);
  });

  it("logs at most five code-shaped error codes, never anything else", () => {
    expect(
      verdictCodes({
        "error-codes": ["timeout-or-duplicate", "a", "b", "c", "d", "e", "<script>"],
      }),
    ).toEqual(["timeout-or-duplicate", "a", "b", "c", "d"]);
    expect(verdictCodes({ "error-codes": "nope" })).toEqual([]);
    expect(verdictCodes(null)).toEqual([]);
  });
});

describe("the siteverify body", () => {
  it("carries the secret and the token, and never remoteip (data minimisation, ACA-2952)", () => {
    const body = verifyBody({ secret: SECRET, token: "tok" });
    expect([...body.keys()]).toEqual(["secret", "response"]);
    expect(body.get("secret")).toBe(SECRET);
    expect(body.get("response")).toBe("tok");
    expect(body.has("remoteip")).toBe(false);
  });

  it("drops an address even when a caller passes one along", () => {
    const withIp = { secret: SECRET, token: "tok", remoteIp: "198.51.100.7" };
    const body = verifyBody(withIp);
    expect(body.has("remoteip")).toBe(false);
    expect(body.toString()).not.toContain("198.51.100.7");
  });
});
