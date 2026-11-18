import { FieldError, Input, Label, TextField } from "@heroui/react";
import type { ReactNode } from "react";

import { CodeField } from "@/components/platform/code-field";
import type { CodeStatus } from "@/components/platform/code-field-model";

/*
 * A one-time code field (spec 044, Requirement 10.3), now a thin wrapper of the shared
 * `CodeField` (owner, 15 Nov night: "every code moves"). A TOTP is the shared six-cell code field:
 * paste and autofill (`one-time-code`) work, digits arrive one beat apart, a wrong code shakes the
 * row once. A backup code stays a single text input (letters and dashes as printed): it is not a
 * code of cells. No cognitive test (WCAG 3.3.8): the code can be pasted.
 */
export function OtpField({
  label,
  value,
  onChange,
  kind,
  errorMessage,
  status,
  autoFocus,
  onComplete,
}: {
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  /** `totp`: 6 digits; `backup`: a backup code as printed. */
  kind: "totp" | "backup";
  errorMessage?: string | null;
  /** Totp only: the check in progress or its result (the shared field's motion). */
  status?: CodeStatus;
  autoFocus?: boolean;
  /** A full TOTP was typed or pasted. */
  onComplete?: (code: string) => void;
}) {
  if (kind === "totp")
    return (
      <CodeField
        autoFocus={autoFocus}
        errorMessage={errorMessage}
        label={label}
        status={status}
        value={value}
        onChange={onChange}
        onComplete={onComplete}
      />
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
