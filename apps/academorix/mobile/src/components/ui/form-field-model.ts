/*
 * The pure rules of `FormField` (src/components/ui/form-field.tsx), kept out of the component so they are
 * tested without rendering. No React, no native imports (the left-to-right style arrives already
 * resolved from `LTR_INPUT`, so this file stays plain).
 *
 * What the rules protect (apps/academorix/docs/src/internal/standards/ui.md): a message is shown as words under the field (colour
 * is never the only signal: the invalid border always comes with a `FieldError` text where the screen
 * has one); the screen reader reads the label the screen gave it and nothing more; the piece never
 * invents input behaviour, so the keyboard props of a `kind` are exactly what the sign-in, phone and
 * link fields set today.
 */

/** A text value that is not empty: an error or a description is shown only then. */
export function formFieldHasText(value: string | null | undefined): value is string {
  return typeof value === "string" && value !== "";
}

/**
 * Whether the field is in its invalid state (red border, `FieldError` visible). An explicit `invalid`
 * wins (a screen that shows its error text only after the first submit); otherwise a non-empty error
 * makes the field invalid.
 */
export function formFieldInvalid(error: string | null | undefined, invalid?: boolean): boolean {
  return invalid ?? formFieldHasText(error);
}

export type FormFieldBelowInput = {
  error?: string | null;
  invalid?: boolean;
  description?: string;
  /** The error takes the place of the description while the field is invalid. Default: both show. */
  replaceDescription?: boolean;
};

/**
 * Which line(s) sit under the input. The description is shown when the screen gave one; the error is
 * rendered when it is non-empty text (the `FieldError` itself stays hidden until the field is
 * invalid). With `replaceDescription` the description gives way while an error is showing.
 */
export function formFieldBelow({
  error,
  invalid,
  description,
  replaceDescription = false,
}: FormFieldBelowInput): { description: boolean; error: boolean } {
  const hasError = formFieldHasText(error);
  const showsError = hasError && formFieldInvalid(error, invalid);
  return {
    description: formFieldHasText(description) && !(replaceDescription && showsError),
    error: hasError,
  };
}

/**
 * What a screen reader says for the input itself. The screen's own label wins; a field whose label is
 * hidden reads the label as its accessibility label; otherwise nothing is set and the visible label
 * names the input (as the HeroUI field does today).
 */
export function formFieldAccessibilityLabel(input: {
  label: string;
  accessibilityLabel?: string;
  hideLabel?: boolean;
}): string | undefined {
  return input.accessibilityLabel ?? (input.hideLabel ? input.label : undefined);
}

export type FormFieldKind = "text" | "email" | "phone" | "url";

export type FormFieldKindProps = {
  autoCapitalize?: "none";
  autoCorrect?: false;
  autoComplete?: "email" | "tel";
  keyboardType?: "email-address" | "phone-pad" | "url";
  textContentType?: "emailAddress" | "telephoneNumber";
  /** Emails, numbers and links are typed left to right whatever the app's language. */
  ltr: boolean;
};

/** The keyboard props a kind sets, as the forgot-password, phone sign-in and link fields set them. */
export function formFieldKindProps(kind: FormFieldKind = "text"): FormFieldKindProps {
  switch (kind) {
    case "email":
      return {
        autoCapitalize: "none",
        autoComplete: "email",
        keyboardType: "email-address",
        textContentType: "emailAddress",
        ltr: true,
      };
    case "phone":
      return {
        autoComplete: "tel",
        keyboardType: "phone-pad",
        textContentType: "telephoneNumber",
        ltr: true,
      };
    case "url":
      return { autoCapitalize: "none", autoCorrect: false, keyboardType: "url", ltr: true };
    case "text":
      return { ltr: false };
  }
}

/** Whether the input is pinned left to right: the screen's `ltr` wins, then the kind's default. */
export function formFieldLtr(kind: FormFieldKind | undefined, ltr?: boolean): boolean {
  return ltr ?? formFieldKindProps(kind).ltr;
}

/**
 * The input's style: the left-to-right pin first, then the screen's own style (a min height, tabular
 * numbers). Nothing when neither is set, so a plain field renders exactly as before.
 */
export function formFieldInputStyle<S>(
  ltrStyle: S | undefined,
  style: S | undefined,
): S | S[] | undefined {
  if (ltrStyle !== undefined && style !== undefined) return [ltrStyle, style];
  return ltrStyle ?? style;
}

/** A trailing element (a show / hide toggle) needs the input group; a text area has none. */
export function formFieldUsesGroup(hasTrailing: boolean, multiline: boolean): boolean {
  return hasTrailing && !multiline;
}
