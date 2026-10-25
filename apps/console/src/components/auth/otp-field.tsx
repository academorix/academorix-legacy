import { FieldError, Input, InputOTP, Label, REGEXP_ONLY_DIGITS, TextField } from "@heroui/react";
import type { ReactNode, RefObject } from "react";

/*
 * A one-time code field (spec 044, Requirement 10.3). A TOTP is six HeroUI `InputOTP` slots over
 * ONE real input, so pasting a code, password-manager and platform autofill
 * (`autocomplete="one-time-code"`) just work, and it submits itself on the sixth digit through
 * the form's Enter. A backup code stays a single text input (letters and dashes as printed).
 * No cognitive test (WCAG 3.3.8): the code can be pasted.
 */
export function OtpField({
  label,
  value,
  onChange,
  kind,
  errorMessage,
  inputRef,
  autoFocus,
  onComplete,
}: {
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  /** `totp`: 6 digits; `backup`: a backup code as printed. */
  kind: "totp" | "backup";
  errorMessage?: string | null;
  inputRef?: RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
  /** A full TOTP was typed or pasted. */
  onComplete?: (code: string) => void;
}) {
  if (kind === "totp")
    return (
      <div className="space-y-2">
        <Label htmlFor="otp-code">{label}</Label>
        <InputOTP
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          id="otp-code"
          inputMode="numeric"
          isInvalid={Boolean(errorMessage)}
          maxLength={6}
          name="code"
          pattern={REGEXP_ONLY_DIGITS}
          ref={inputRef}
          value={value}
          onChange={(v) => onChange(v.replace(/\D/g, "").slice(0, 6))}
          onComplete={onComplete}
        >
          <InputOTP.Group dir="ltr">
            {[0, 1, 2].map((i) => (
              <InputOTP.Slot key={i} index={i} />
            ))}
          </InputOTP.Group>
          <InputOTP.Separator />
          <InputOTP.Group dir="ltr">
            {[3, 4, 5].map((i) => (
              <InputOTP.Slot key={i} index={i} />
            ))}
          </InputOTP.Group>
        </InputOTP>
        {errorMessage ? (
          <p className="type-small text-danger" role="alert">
            {errorMessage}
          </p>
        ) : null}
      </div>
    );
  return (
    <TextField
      fullWidth
      isInvalid={Boolean(errorMessage)}
      isRequired
      name="backupCode"
      value={value}
      onChange={(v) => onChange(v.slice(0, 32))}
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
        maxLength={32}
        spellCheck={false}
      />
      <FieldError>{errorMessage}</FieldError>
    </TextField>
  );
}
