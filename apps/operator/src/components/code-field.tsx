import { InputOTP, REGEXP_ONLY_DIGITS } from "@heroui/react";
import { useState, type CSSProperties, type RefObject } from "react";

import "./code-field.css";

/*
 * The Ops console's one code field (owner rule, 15 Nov night). Six HeroUI `InputOTP` cells over ONE
 * real input, so a pasted code and password-manager or platform autofill
 * (`autocomplete="one-time-code"`) just work. What it adds is the motion the owner asked for on
 * every code in every app: digits arrive 90 ms apart when several come at once, the caret sits in
 * the next cell, a success wave runs across the cells and one shake answers a wrong code.
 * Reduced motion shows the settled state (code-field.css).
 *
 * `invalid` and `success` come from the server's answer; this component decides nothing.
 * "Wrong" is told in words by the caller (a role="alert" line), never by the shake alone.
 */

/** Milliseconds between two digits that arrive together. */
export const CODE_ARRIVE_MS = 90;

/** The delay of the digit in cell `index` when `count` cells were filled and `before` were before. */
export function arriveDelay(index: number, before: number, count: number): number {
  if (count - before < 2 || index < before || index >= count) return 0;
  return (index - before) * CODE_ARRIVE_MS;
}

export function CodeField({
  value,
  onChange,
  onComplete,
  length = 6,
  grouped = false,
  invalid = false,
  success = false,
  disabled = false,
  autoFocus,
  id,
  name = "code",
  label,
  inputRef,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  /** A full code was typed or pasted. */
  onComplete?: (code: string) => void;
  length?: number;
  /** Two groups of three with a short bar between (the sign-in look); false: one row. */
  grouped?: boolean;
  invalid?: boolean;
  /** The server accepted the code: the wave runs once and the cells stay settled. */
  success?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  id?: string;
  name?: string;
  /** The accessible name when no visible label points at the field by `id`. */
  label?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  className?: string;
}) {
  // How many cells were filled before this change: digits that arrive together are delayed in
  // turn. Derived during render (the documented "adjust state on change" pattern), no ref.
  const [seen, setSeen] = useState({ length: 0, before: 0 });
  if (seen.length !== value.length) setSeen({ length: value.length, before: seen.length });
  const delayFrom = seen.before;

  const cell = (i: number) => (
    <InputOTP.Slot
      key={i}
      index={i}
      style={
        {
          "--code-slot": i,
          "--code-arrive": `${arriveDelay(i, delayFrom, value.length)}ms`,
        } as CSSProperties
      }
    />
  );
  const all = Array.from({ length }, (_, i) => i);
  const half = Math.ceil(length / 2);

  return (
    <div
      className={["code-field", className].filter(Boolean).join(" ")}
      data-shake={invalid ? "true" : undefined}
      data-success={success ? "true" : undefined}
    >
      <InputOTP
        aria-label={label}
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        id={id}
        inputMode="numeric"
        isDisabled={disabled}
        isInvalid={invalid}
        maxLength={length}
        name={name}
        pattern={REGEXP_ONLY_DIGITS}
        ref={inputRef}
        value={value}
        onChange={(v) => onChange(v.replace(/\D/g, "").slice(0, length))}
        onComplete={onComplete}
      >
        {grouped ? (
          <>
            <InputOTP.Group dir="ltr">{all.slice(0, half).map(cell)}</InputOTP.Group>
            <InputOTP.Separator />
            <InputOTP.Group dir="ltr">{all.slice(half).map(cell)}</InputOTP.Group>
          </>
        ) : (
          <InputOTP.Group className="gap-2" dir="ltr">
            {all.map(cell)}
          </InputOTP.Group>
        )}
      </InputOTP>
    </div>
  );
}
