"use client";

import { useState, type CSSProperties } from "react";

import { codeDigits } from "@/src/functions/code-digits.function";

/*
 * The one code field of the academy sites (owner rule 2, 15 Nov 2026: every code moves, on every
 * surface): one real input (`autocomplete="one-time-code"`, a pasted code is taken whole) over
 * drawn cells that read left to right in every language. Digits arrive 90 ms apart, each rising
 * 10 px; the next empty cell shows a caret; a right code turns the cells to the success colour in
 * a quick wave; a wrong code shakes once and takes the danger edge. Reduced motion shows the
 * settled state (public/v3/generated/code.css, styles/v3/code). `scripts/check-external-links.mjs`
 * (the lint) fails when a code input is written anywhere else.
 */

/** The code sheet (styles/v3/code; React puts it in the head once, however many ask). */
export function CodeSheet() {
  return <link href="/v3/generated/code.css?v=1" precedence="default" rel="stylesheet" />;
}

/** How far apart the digits of a pasted or filled-in code arrive (ms). */
export const DIGIT_STEP = 90;

export function CodeField({
  value,
  onChange,
  length = 6,
  name = "code",
  label,
  invalid,
  success,
  shake = 0,
  describedBy,
  disabled,
  autoFocus,
}: {
  value: string;
  onChange: (digits: string) => void;
  length?: number;
  name?: string;
  /** The input's accessible name. */
  label: string;
  /** A wrong or expired code: danger edge, one shake per `shake` change. */
  invalid?: boolean;
  /** The right code: the cells turn to success in a wave. */
  success?: boolean;
  /** A counter the parent bumps on every answer, so a repeated wrong code shakes again. */
  shake?: number;
  describedBy?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  // Where the digits that just arrived start: they come in 90 ms apart from there, the earlier
  // ones stay where they are (set in the change handler, never in an effect).
  const [from, setFrom] = useState(0);
  const at = Math.min(value.length, length - 1);
  const cls = ["otp", invalid ? "bad" : null, success ? "ok" : null].filter(Boolean).join(" ");
  return (
    <span className={cls} dir="ltr">
      <CodeSheet />
      <input
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-label={label}
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        className="bf-code"
        disabled={disabled || success}
        inputMode="numeric"
        name={name}
        onChange={(e) => {
          const next = codeDigits(e.target.value, length);
          setFrom(Math.min(value.length, next.length));
          onChange(next);
        }}
        pattern="[0-9]*"
        value={value}
      />
      <span className="otp-row" key={shake}>
        {Array.from({ length }, (_, i) => {
          const c = value[i] ?? "";
          const style = {
            "--i": i,
            "--d": `${Math.max(0, i - from) * DIGIT_STEP}ms`,
          } as CSSProperties;
          return (
            <span
              aria-hidden="true"
              className={[c ? "f" : null, i === at ? "on" : null].filter(Boolean).join(" ")}
              key={i}
              style={style}
            >
              {c ? <em key={c}>{c}</em> : null}
            </span>
          );
        })}
      </span>
    </span>
  );
}
