import { describe, expect, it } from "vitest";

import {
  formFieldAccessibilityLabel,
  formFieldBelow,
  formFieldHasText,
  formFieldInputStyle,
  formFieldInvalid,
  formFieldKindProps,
  formFieldLtr,
  formFieldUsesGroup,
} from "../form-field-model";

describe("formFieldHasText", () => {
  it("is true only for a non-empty string", () => {
    expect(formFieldHasText("Too short")).toBe(true);
    expect(formFieldHasText("")).toBe(false);
    expect(formFieldHasText(null)).toBe(false);
    expect(formFieldHasText(undefined)).toBe(false);
  });
});

describe("formFieldInvalid", () => {
  it("is invalid when there is an error text", () => {
    expect(formFieldInvalid("Enter an email")).toBe(true);
    expect(formFieldInvalid("")).toBe(false);
    expect(formFieldInvalid(null)).toBe(false);
    expect(formFieldInvalid(undefined)).toBe(false);
  });

  it("an explicit invalid wins over the error text, both ways", () => {
    expect(formFieldInvalid("Enter an email", false)).toBe(false);
    expect(formFieldInvalid(undefined, true)).toBe(true);
  });
});

describe("formFieldBelow", () => {
  it("shows the description and the error line together by default", () => {
    expect(formFieldBelow({ error: "Bad", description: "Hint" })).toEqual({
      description: true,
      error: true,
    });
  });

  it("shows nothing when there is neither", () => {
    expect(formFieldBelow({})).toEqual({ description: false, error: false });
    expect(formFieldBelow({ error: "", description: "" })).toEqual({
      description: false,
      error: false,
    });
  });

  it("renders the error text even before the field is invalid (the FieldError hides itself)", () => {
    expect(formFieldBelow({ error: "Reason too short", invalid: false }).error).toBe(true);
  });

  it("the error takes the description's place while invalid, when asked", () => {
    expect(formFieldBelow({ error: "Bad", description: "Hint", replaceDescription: true })).toEqual(
      { description: false, error: true },
    );
  });

  it("the description comes back when the field is valid again", () => {
    expect(
      formFieldBelow({
        error: "Bad",
        invalid: false,
        description: "Hint",
        replaceDescription: true,
      }),
    ).toEqual({ description: true, error: true });
    expect(formFieldBelow({ description: "Hint", replaceDescription: true }).description).toBe(
      true,
    );
  });
});

describe("formFieldAccessibilityLabel", () => {
  it("the screen's label wins", () => {
    expect(
      formFieldAccessibilityLabel({ label: "Amount", accessibilityLabel: "Amount in dirhams" }),
    ).toBe("Amount in dirhams");
  });

  it("a hidden label is read as the accessibility label", () => {
    expect(formFieldAccessibilityLabel({ label: "Search", hideLabel: true })).toBe("Search");
  });

  it("a visible label names the input itself, so nothing is set", () => {
    expect(formFieldAccessibilityLabel({ label: "Name" })).toBeUndefined();
  });
});

describe("formFieldKindProps", () => {
  it("an email asks for the email keyboard, no capital, autofill and left to right", () => {
    expect(formFieldKindProps("email")).toEqual({
      autoCapitalize: "none",
      autoComplete: "email",
      keyboardType: "email-address",
      textContentType: "emailAddress",
      ltr: true,
    });
  });

  it("a phone number asks for the phone pad, telephone autofill and left to right", () => {
    expect(formFieldKindProps("phone")).toEqual({
      autoComplete: "tel",
      keyboardType: "phone-pad",
      textContentType: "telephoneNumber",
      ltr: true,
    });
  });

  it("a link has no capital and no autocorrect, and is left to right", () => {
    expect(formFieldKindProps("url")).toEqual({
      autoCapitalize: "none",
      autoCorrect: false,
      keyboardType: "url",
      ltr: true,
    });
  });

  it("plain text sets nothing and follows the reading direction", () => {
    expect(formFieldKindProps("text")).toEqual({ ltr: false });
    expect(formFieldKindProps()).toEqual({ ltr: false });
  });
});

describe("formFieldLtr", () => {
  it("follows the kind unless the screen says otherwise", () => {
    expect(formFieldLtr("email")).toBe(true);
    expect(formFieldLtr("text")).toBe(false);
    expect(formFieldLtr(undefined)).toBe(false);
    expect(formFieldLtr("text", true)).toBe(true);
    expect(formFieldLtr("email", false)).toBe(false);
  });
});

describe("formFieldInputStyle", () => {
  const ltr: object = { direction: "ltr" };
  const own: object = { minHeight: 52 };

  it("is nothing when neither is set", () => {
    expect(formFieldInputStyle<object>(undefined, undefined)).toBeUndefined();
  });

  it("passes a single style through unchanged", () => {
    expect(formFieldInputStyle(ltr, undefined)).toBe(ltr);
    expect(formFieldInputStyle(undefined, own)).toBe(own);
  });

  it("puts the left-to-right pin first and the screen's style after it", () => {
    expect(formFieldInputStyle(ltr, own)).toEqual([ltr, own]);
  });
});

describe("formFieldUsesGroup", () => {
  it("a single line with a trailing element is grouped; a text area never is", () => {
    expect(formFieldUsesGroup(true, false)).toBe(true);
    expect(formFieldUsesGroup(true, true)).toBe(false);
    expect(formFieldUsesGroup(false, false)).toBe(false);
  });
});
