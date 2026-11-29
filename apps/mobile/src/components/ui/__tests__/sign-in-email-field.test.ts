import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { formFieldKindProps, formFieldLtr } from "../form-field-model";

/*
 * X5 (lead wave 2 verdict, HIGH RISK sign-in): the sign-in email field still has no automatic capitals, the
 * email keyboard and left-to-right text. The call site passes none of the three; the shared field supplies
 * them for `kind="email"`, and nothing at the call site overrides them.
 */
const src = (p: string) => readFileSync(resolve(__dirname, p), "utf8");
const signIn = src("../../../../app/sign-in.tsx");
const field = src("../form-field.tsx");

describe("the sign-in email field", () => {
  it("is a FormField of kind email", () => {
    const at = signIn.indexOf('testID="signIn.email"');
    expect(at).toBeGreaterThan(0);
    const tag = signIn.slice(signIn.lastIndexOf("<FormField", at), at);
    expect(tag).toContain('kind="email"');
  });

  it("the shared field gives the email kind no capitals, the email keyboard and left-to-right text", () => {
    const k = formFieldKindProps("email");
    expect(k.autoCapitalize).toBe("none");
    expect(k.keyboardType).toBe("email-address");
    expect(k.ltr).toBe(true);
    expect(formFieldLtr("email")).toBe(true);
  });

  it("the field spreads the kind props and pins the input left to right", () => {
    expect(field).toContain("...kindProps");
    expect(field).toContain("formFieldLtr(kind, ltr) ? LTR_INPUT : undefined");
  });

  it("the call site does not override capitals, keyboard or direction", () => {
    const at = signIn.indexOf('testID="signIn.email"');
    const block = signIn.slice(at, signIn.indexOf("/>", at));
    expect(block).not.toMatch(/autoCapitalize|keyboardType|writingDirection|textAlign|direction/);
  });
});
