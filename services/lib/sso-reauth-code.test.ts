import { readFileSync } from "node:fs";
import path from "node:path";

import { isErrorCode } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  OVERSIGHT_REASON_FAMILIES,
  PLATFORM_REASON_CODES,
  reasonCode,
  reasonOfCode,
} from "../../packages/academorix/oversight-api/src/core/reason-codes";
import { SSO_STEP_UP_REFUSAL_CODE } from "./step-up-window";

/*
 * The single sign-on step-up refusal (board AuthRealmStates F): the server and the Oversight
 * contract name it with one word (ACA-2630, CTO option A, 30 Nov 2026). The contract
 * (packages/academorix/oversight-api: routes.ts, src/core/reason-codes.ts) refuses a named record
 * with `permission_denied`, reason `sso_reauth_required`; the server's `requireFreshSsoStepUp`
 * (lib/step-up.ts) throws `SSO_STEP_UP_REFUSAL_CODE` (lib/step-up-window.ts). Both are imported
 * here, not copied, so a drift on either side fails.
 *
 * Plain Vitest, no Encore runtime: step-up-window.ts and reason-codes.ts are pure (their other
 * imports are types only). That `requireFreshSsoStepUp` throws the constant, and nothing else, is
 * read from its source here; sso-step-up.test.ts (an Encore suite) checks the thrown code at run
 * time.
 */

/** The contract's reason for a named record without a fresh single sign-on confirmation. */
const SSO_REASON = "sso_reauth_required";

/** The body of `requireFreshSsoStepUp` in lib/step-up.ts, up to its closing brace. */
function requireFreshSsoStepUpSource(): string {
  const src = readFileSync(path.join(import.meta.dirname, "step-up.ts"), "utf8");
  const from = src.indexOf("export function requireFreshSsoStepUp(");
  expect(from).toBeGreaterThanOrEqual(0);
  const to = src.indexOf("\n}\n", from);
  return src.slice(from, to === -1 ? src.length : to);
}

describe("the single sign-on step-up code: the server and the Oversight contract agree", () => {
  it("the server's code is the contract's code for the reason, and the reason word itself", () => {
    expect(SSO_STEP_UP_REFUSAL_CODE).toBe(PLATFORM_REASON_CODES.sso_reauth_required);
    expect(SSO_STEP_UP_REFUSAL_CODE).toBe(reasonCode(SSO_REASON));
    expect(SSO_STEP_UP_REFUSAL_CODE).toBe(SSO_REASON);
  });

  it("the contract's client reads the server's code back as that reason", () => {
    expect(reasonOfCode(SSO_STEP_UP_REFUSAL_CODE)).toBe(SSO_REASON);
  });

  it("the contract answers it as permission_denied, the family the server throws", () => {
    expect(OVERSIGHT_REASON_FAMILIES[SSO_REASON]).toEqual(["permission_denied"]);
    expect(requireFreshSsoStepUpSource()).toMatch(/\bcoded\.permissionDenied\(/);
  });

  it("requireFreshSsoStepUp throws the constant, never a code spelt out", () => {
    const body = requireFreshSsoStepUpSource();
    expect(body).toMatch(/\bcoded\.permissionDenied\(\s*SSO_STEP_UP_REFUSAL_CODE\s*,/);
    expect(body).not.toMatch(/\bcoded\.\w+\(\s*["'`]/);
  });

  it("is a registered code of the platform's catalogue", () => {
    expect(isErrorCode(SSO_STEP_UP_REFUSAL_CODE)).toBe(true);
  });
});
