import { FieldError, Input, Label, TextField } from "@heroui/react";
import type { ReactNode, RefObject } from "react";

/*
 * A one-time code field (spec 044, Requirement 10.3): one input (not six boxes) so pasting and
 * password-manager / platform autofill (`autocomplete="one-time-code"`) just work; digits only
 * for a TOTP, letters and dashes allowed for a backup code. No cognitive test (WCAG 3.3.8): the
 * code can be pasted.
 */
export function OtpField({
  label,
  value,
  onChange,
  kind,
  errorMessage,
  inputRef,
  autoFocus,
}: {
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  /** `totp`: 6 digits; `backup`: a backup code as printed. */
  kind: "totp" | "backup";
  errorMessage?: string | null;
  inputRef?: RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
}) {
  const totp = kind === "totp";
  return (
    <TextField
      fullWidth
      isInvalid={Boolean(errorMessage)}
      isRequired
      name={totp ? "code" : "backupCode"}
      value={value}
      onChange={(v) => onChange(totp ? v.replace(/\D/g, "").slice(0, 6) : v.slice(0, 32))}
    >
      <Label>{label}</Label>
      <Input
        ref={inputRef}
        autoCapitalize="off"
        autoComplete="one-time-code"
        autoCorrect="off"
        autoFocus={autoFocus}
        className="font-mono tracking-[0.2em]"
        dir="ltr"
        inputMode={totp ? "numeric" : "text"}
        maxLength={totp ? 6 : 32}
        spellCheck={false}
      />
      <FieldError>{errorMessage}</FieldError>
    </TextField>
  );
}
