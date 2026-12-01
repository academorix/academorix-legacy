import { nextCells } from "@academorix/logic";
import { CircleCheck, CircleExclamation } from "@gravity-ui/icons";
import { InputOTP, Label } from "@heroui/react";
import { Fragment, useId, useState, type CSSProperties, type ReactNode } from "react";

import { codeGroups } from "@/functions/code.function";
import { useT } from "@/components/i18n/i18n";
import { motionMs } from "@/functions/motion.function";

/*
 * The one code field of the app (owner, 15 Nov, "motion all otp fields in all apps and all
 * screens"; brand system 05-motion). A code is a row of cells over ONE real input, so a pasted
 * code, a password manager and the platform's autofill work and a screen reader meets one field.
 *
 *   arrival   a code that comes in whole (pasted, filled in, shown) lands one cell at a time, 90 ms
 *             apart (the owner's number); a typed character lands at once
 *   caret     the cell that takes the next character shows the caret
 *   success   once the code is accepted the cells lift one after the other (a wave), then settle
 *             on the success mark
 *   wrong     one shake of the row when the code is refused, with the message in words
 *   reduced   under reduced motion every state shows settled, with no movement
 *
 * The cells follow the format the caller names (`NYSA-DEMO-7Q4K-41K`: groups of cells with the
 * separators the code is written with); `withSeparators` puts the code back together. Codes read
 * left to right in every language, so the row is isolated.
 */

/** The owner's own number (15 Nov): digits land 90 ms apart. Not a motion token on purpose. */
const GAP_MS = 90;

export type CodeState = "idle" | "success" | "wrong";

export function CodeField({
  format,
  value,
  onChange,
  label,
  description,
  errorMessage,
  state = "idle",
  attempt = 0,
  autoFocus,
  onComplete,
}: {
  /** What the code looks like, written as the code is (`NYSA-DEMO-•••• 41K`). */
  format: string;
  /** The cells the person has so far, with no separators. */
  value: string;
  onChange: (cells: string) => void;
  label: ReactNode;
  description?: ReactNode;
  /** The words under a refused code. */
  errorMessage?: ReactNode;
  state?: CodeState;
  /** Counts refusals: each new one shakes the row once more. */
  attempt?: number;
  autoFocus?: boolean;
  /** Every cell is filled. */
  onComplete?: (cells: string) => void;
}) {
  const t = useT();
  const id = useId();
  const groups = codeGroups(format);
  const size = groups.reduce((a, g) => a + g.length, 0);
  // Which cells arrived together: a pasted or filled-in code lands cell by cell, a typed one at once.
  const [arrival, setArrival] = useState({ from: 0, to: value.length, burst: value.length > 1 });

  const change = (raw: string) => {
    const next = nextCells(raw, size);
    if (next === null) return;
    setArrival({ from: value.length, to: next.length, burst: next.length - value.length > 1 });
    onChange(next);
  };

  // One shake per refusal: the row carries the flag until the animation ends, so the field keeps
  // its focus and the next refusal shakes it again.
  const [shaking, setShaking] = useState(false);
  const [seenAttempt, setSeenAttempt] = useState(0);
  if (seenAttempt !== attempt) {
    setSeenAttempt(attempt);
    if (attempt > 0) setShaking(true);
  }

  // The owner's 90 ms, except under reduced motion, where the motion tokens are 0 ms.
  const gap = motionMs("instant") === 0 ? 0 : GAP_MS;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div
        className="code-field w-fit max-w-full overflow-x-auto"
        data-shake={shaking && state === "wrong" ? "true" : undefined}
        data-state={state}
        dir="ltr"
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget) setShaking(false);
        }}
      >
        <InputOTP
          aria-describedby={description ? `${id}-hint` : undefined}
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          id={id}
          isInvalid={state === "wrong"}
          maxLength={size}
          value={value}
          onChange={change}
          onComplete={onComplete}
        >
          {groups.map((group, g) => {
            const start = groups.slice(0, g).reduce((a, x) => a + x.length, 0);
            return (
              <Fragment key={`${group}-${start}`}>
                {g > 0 ? <InputOTP.Separator /> : null}
                <InputOTP.Group>
                  {[...group].map((_, i) => {
                    const index = start + i;
                    const delay =
                      arrival.burst && index >= arrival.from && index < arrival.to
                        ? (index - arrival.from) * gap
                        : 0;
                    return (
                      <InputOTP.Slot
                        key={index}
                        index={index}
                        style={
                          {
                            "--code-delay": `${delay}ms`,
                            "--code-i": index,
                          } as CSSProperties
                        }
                      />
                    );
                  })}
                </InputOTP.Group>
              </Fragment>
            );
          })}
        </InputOTP>
      </div>
      {description ? (
        <p className="text-sm text-muted" id={`${id}-hint`}>
          {description}
        </p>
      ) : null}
      {state === "success" ? (
        <p className="flex items-center gap-1.5 text-sm font-medium text-success" role="status">
          <CircleCheck aria-hidden className="size-4 shrink-0" />
          {t("oversight.code.accepted")}
        </p>
      ) : state === "wrong" && errorMessage ? (
        <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
          <CircleExclamation aria-hidden className="size-4 shrink-0" />
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
