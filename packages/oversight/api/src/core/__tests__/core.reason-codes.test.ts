import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ERROR_CODE_SHAPE, ERROR_CODES, isErrorCode } from "@academorix/domain";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  FAMILY_DEFAULT_CODES,
  OVERSIGHT_FAMILY_PROPOSED_CODES,
  OVERSIGHT_PROPOSED_CODES,
  OVERSIGHT_REASON_CODES,
  OVERSIGHT_REASON_FAMILIES,
  OVERSIGHT_REASONS,
  PLATFORM_REASON_CODES,
  SIGN_IN_SESSION_REASON_CODES,
  reasonCode,
  reasonOfCode,
} from "../reason-codes";

/*
 * Oversight's reasons on the platform's wire (core/reason-codes.ts): one stable code per reason,
 * the platform's where its catalogue has one, else a proposal for the build lane
 * (apps/academorix/docs/src/internal/specs/oversight-error-codes.md).
 */

const src = new URL("../../", import.meta.url).pathname;
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return name.endsWith(".ts") && !name.includes(".test.") ? [path] : [];
  });

/**
 * The reasons written as a string in `new ApiError(code, message, details, "<reason>")`.
 *
 * Cheap on purpose (item 32 of the red list: this scan timed out at 5 s on a loaded machine). It used
 * to parse every source file with parent links, though only the files that contain `new ApiError`
 * can hold a literal reason: a text test now skips the rest, and the parse keeps no parent links (the
 * node's text is read from its source file instead). Same result.
 */
function literalReasons(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of files(src)) {
    const text = readFileSync(file, "utf8");
    if (!/\bnew\s+ApiError\b/.test(text)) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
    const visit = (node: ts.Node) => {
      if (ts.isNewExpression(node) && node.expression.getText(source) === "ApiError") {
        const reason = node.arguments?.[3];
        if (reason && ts.isStringLiteral(reason)) found.set(reason.text, file);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

describe("the reasons", () => {
  it("include every reason the package writes as a literal", () => {
    const missing = [...literalReasons()].filter(([reason]) => !OVERSIGHT_REASONS.includes(reason));
    expect(missing.map(([reason, file]) => `${reason} (${file.slice(src.length)})`)).toEqual([]);
  });

  it("are sent under a known family each", () => {
    for (const [reason, families] of Object.entries(OVERSIGHT_REASON_FAMILIES)) {
      expect(families.length, reason).toBeGreaterThan(0);
      for (const f of families)
        expect(Object.keys(FAMILY_DEFAULT_CODES), `${reason}: ${f}`).toContain(f);
    }
  });
});

describe("a filter that would isolate a suppressed group", () => {
  it("is an answer with ways to widen, never an error, so there is no reason for it", () => {
    // The participation view draws the refusal (`refused`, contract.participation.test.ts); nothing
    // throws it, so `suppressed_group` is not registered and is in no table or document.
    expect(OVERSIGHT_REASONS).not.toContain("suppressed_group");
    expect(OVERSIGHT_REASON_CODES).not.toHaveProperty("suppressed_group");
    expect(reasonOfCode("oversight_suppressed_group")).toBe("suppressed_group");
    const doc = readFileSync(
      new URL(
        "../../../../../../apps/academorix/docs/src/internal/specs/oversight-error-codes.md",
        import.meta.url,
      ),
      "utf8",
    );
    expect(doc).not.toContain("oversight_suppressed_group");
  });
});

describe("the codes", () => {
  it("are a stable code of the platform's shape, one per reason, never two the same", () => {
    const codes = OVERSIGHT_REASONS.map((r) => OVERSIGHT_REASON_CODES[r]!);
    for (const code of codes) expect(code).toMatch(ERROR_CODE_SHAPE);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("turn back into the reason they came from", () => {
    for (const reason of OVERSIGHT_REASONS)
      expect(reasonOfCode(reasonCode(reason)), reason).toBe(reason);
  });

  it("are the platform's own where the catalogue has the meaning, and exist in it", () => {
    expect(PLATFORM_REASON_CODES.reauth_required).toBe("step_up_required");
    // The server throws the contract's word itself (services/platform/service-kit/step-up.ts, ACA-2630).
    expect(PLATFORM_REASON_CODES.sso_reauth_required).toBe("sso_reauth_required");
    for (const [reason, code] of Object.entries(PLATFORM_REASON_CODES)) {
      expect(isErrorCode(code), `${reason} -> ${code}`).toBe(true);
      expect(OVERSIGHT_REASON_CODES[reason]).toBe(code);
      expect(OVERSIGHT_PROPOSED_CODES).not.toContain(code);
    }
  });

  it("are a proposal, `oversight_<reason>`, for every other reason", () => {
    const proposed = OVERSIGHT_REASONS.filter(
      (reason) => !(reason in PLATFORM_REASON_CODES) && !(reason in SIGN_IN_SESSION_REASON_CODES),
    );
    for (const reason of proposed)
      expect(OVERSIGHT_REASON_CODES[reason]).toBe(`oversight_${reason}`);
    expect(OVERSIGHT_PROPOSED_CODES.length).toBe(
      OVERSIGHT_REASONS.length -
        Object.keys(PLATFORM_REASON_CODES).length -
        Object.keys(SIGN_IN_SESSION_REASON_CODES).length,
    );
  });

  it("are the sign-in session's own for the second factor and the two principal refusals", () => {
    expect(SIGN_IN_SESSION_REASON_CODES).toEqual({
      second_factor_required: "realm_second_factor_required",
      principal_not_allowed: "principal_not_allowed",
      authority_principal_required: "authority_principal_required",
    });
    for (const [reason, code] of Object.entries(SIGN_IN_SESSION_REASON_CODES)) {
      expect(OVERSIGHT_REASON_CODES[reason]).toBe(code);
      expect(code).toMatch(ERROR_CODE_SHAPE);
      expect(reasonOfCode(code)).toBe(reason);
      expect(OVERSIGHT_PROPOSED_CODES).not.toContain(code);
    }
    // The two principal refusals never say why: they are `not_found` under the platform's codes.
    expect(OVERSIGHT_REASON_FAMILIES["principal_not_allowed"]).toEqual(["not_found"]);
    expect(OVERSIGHT_REASON_FAMILIES["authority_principal_required"]).toEqual(["not_found"]);
    expect(OVERSIGHT_REASON_FAMILIES["second_factor_required"]).toEqual(["failed_precondition"]);
  });

  it("never take a proposed family default for a reason", () => {
    for (const reason of OVERSIGHT_REASONS)
      expect(OVERSIGHT_FAMILY_PROPOSED_CODES, reason).not.toContain(reasonCode(reason));
    for (const code of OVERSIGHT_FAMILY_PROPOSED_CODES)
      expect(reasonOfCode(code), code).toBeUndefined();
  });

  it("name a catalogue code for every family the platform has one for", () => {
    for (const [family, code] of Object.entries(FAMILY_DEFAULT_CODES)) {
      if (code === null || OVERSIGHT_FAMILY_PROPOSED_CODES.includes(code)) continue;
      expect(isErrorCode(code), `${family} -> ${code}`).toBe(true);
    }
  });
});

describe("the catalogue", () => {
  it("registers every Oversight code, and no other oversight_ code", () => {
    const ours = [...OVERSIGHT_PROPOSED_CODES, ...OVERSIGHT_FAMILY_PROPOSED_CODES].sort();
    expect(ours.length).toBe(217);
    for (const code of ours) expect(isErrorCode(code), code).toBe(true);
    // OVERSIGHT_ERROR_CODES (error-codes-oversight.ts) is the only source of oversight_ codes.
    expect(ERROR_CODES.filter((c) => c.startsWith("oversight_")).sort()).toEqual(ours);
  });

  it("holds every code a reason is sent as and every family default", () => {
    for (const reason of OVERSIGHT_REASONS)
      expect(isErrorCode(reasonCode(reason)), reason).toBe(true);
    for (const code of Object.values(FAMILY_DEFAULT_CODES))
      if (code !== null) expect(isErrorCode(code), code).toBe(true);
  });
});

describe("the proposal for the build lane", () => {
  const doc = readFileSync(
    new URL(
      "../../../../../../apps/academorix/docs/src/internal/specs/oversight-error-codes.md",
      import.meta.url,
    ),
    "utf8",
  );

  it("lists every proposed code and every platform mapping", () => {
    const missing = [...OVERSIGHT_PROPOSED_CODES, ...OVERSIGHT_FAMILY_PROPOSED_CODES].filter(
      (code) => !doc.includes(`\`${code}\``),
    );
    expect(missing).toEqual([]);
    for (const [reason, code] of Object.entries({
      ...PLATFORM_REASON_CODES,
      ...SIGN_IN_SESSION_REASON_CODES,
    }))
      expect(doc).toContain(`\`${reason}\` | \`${code}\``);
  });

  it("lists nothing that is not proposed", () => {
    const listed = [...doc.matchAll(/`(oversight_[a-z0-9_]+)`/g)].map((m) => m[1]!);
    const proposed = new Set([...OVERSIGHT_PROPOSED_CODES, ...OVERSIGHT_FAMILY_PROPOSED_CODES]);
    expect(listed.filter((c) => !proposed.has(c))).toEqual([]);
  });
});
