import { InputOTP, Label } from "@heroui/react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useT } from "@/components/i18n/i18n";
import {
  CODE_BEAT_MS,
  CODE_CELL_MS,
  SHAKE_STEPS_PX,
  arrivals,
  effectFor,
  normaliseCode,
  waveDelay,
  type CodeStatus,
} from "./code-field-model";

/*
 * The one code field (owner, 15 Nov night: "every code moves"). HeroUI `InputOTP` over one real
 * input, so paste and autofill (`one-time-code`) work. Digits that arrive together (paste,
 * autofill) land 90 ms apart; HeroUI's own caret sits in the next cell; a verified code plays a
 * success wave across the cells; a wrong code shakes the row exactly once; a code that is only
 * shown (`display`) arrives once, when it scrolls into view. Reduced motion shows the settled
 * state. Digits are Latin in every language and the cells stay left to right inside Arabic.
 * No input `pattern`: a Latin-only pattern would refuse an Arabic-Indic or Persian digit before
 * `normaliseCode` (the shared `digitCells`) can fold it to Latin (FS-1).
 * The status is also written out, never colour alone.
 */

export interface CodeFieldProps {
  /** Number of cells; default 6. */
  length?: number;
  value: string;
  onChange?: (value: string) => void;
  /** Every cell is filled (typed, pasted or autofilled). */
  onComplete?: (value: string) => void;
  status?: CodeStatus;
  label?: ReactNode;
  errorMessage?: string | null;
  /** Show a code read-only (a code the person reads out, a recovery code), arriving once in view. */
  display?: boolean;
  autoFocus?: boolean;
  isDisabled?: boolean;
  name?: string;
  /** Required when there is no visible `label`. */
  "aria-label"?: string;
}

const reduced = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const slotsOf = (root: HTMLElement | null): HTMLElement[] =>
  root ? Array.from(root.querySelectorAll<HTMLElement>("[data-slot='input-otp-slot']")) : [];

const valueOf = (slot: HTMLElement | undefined): HTMLElement | null =>
  slot?.querySelector<HTMLElement>("[data-slot='input-otp-slot-value']") ?? null;

export function CodeField({
  length = 6,
  value,
  onChange,
  onComplete,
  status = "idle",
  label,
  errorMessage,
  display = false,
  autoFocus,
  isDisabled,
  name = "code",
  "aria-label": ariaLabel,
}: CodeFieldProps) {
  const t = useT();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const prevValue = useRef(display ? "" : value);
  const prevStatus = useRef<CodeStatus>(status);
  const shown = useRef(false);

  // Digits that arrive together land one beat apart.
  useEffect(() => {
    const before = prevValue.current;
    prevValue.current = value;
    if (display || reduced()) return;
    const slots = slotsOf(root.current);
    for (const { index, delay } of arrivals(before, value))
      valueOf(slots[index])?.animate(
        [
          { opacity: 0, transform: "translateY(0.5rem)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: CODE_CELL_MS, delay, easing: "ease-out", fill: "backwards" },
      );
  }, [value, display]);

  // The success wave and the single shake, once per status change.
  useEffect(() => {
    const effect = effectFor(prevStatus.current, status);
    prevStatus.current = status;
    if (!effect || reduced() || !root.current) return;
    if (effect === "shake")
      root.current.animate(
        SHAKE_STEPS_PX.map((x) => ({ transform: `translateX(${x}px)` })),
        { duration: CODE_BEAT_MS * (SHAKE_STEPS_PX.length - 1), easing: "ease-in-out" },
      );
    else
      slotsOf(root.current).forEach((slot, i) =>
        slot.animate(
          [{ transform: "none" }, { transform: "translateY(-0.25rem)" }, { transform: "none" }],
          { duration: CODE_CELL_MS * 2, delay: waveDelay(i), easing: "ease-out" },
        ),
      );
  }, [status]);

  // A shown code arrives once, when it first scrolls into view.
  useEffect(() => {
    const el = root.current;
    if (!display || !el || shown.current) return;
    if (reduced() || typeof IntersectionObserver === "undefined") {
      shown.current = true;
      return;
    }
    const slots = slotsOf(el);
    slots.forEach((s) => {
      const v = valueOf(s);
      if (v) v.style.opacity = "0";
    });
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting) || shown.current) return;
      shown.current = true;
      io.disconnect();
      slots.forEach((s, i) => {
        const v = valueOf(s);
        if (!v) return;
        v.style.opacity = "";
        v.animate(
          [
            { opacity: 0, transform: "translateY(0.5rem)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: CODE_CELL_MS, delay: waveDelay(i), easing: "ease-out", fill: "backwards" },
        );
      });
    });
    io.observe(el);
    return () => io.disconnect();
  }, [display]);

  const half = Math.ceil(length / 2);
  const cells = Array.from({ length }, (_, i) => i);
  const invalid = status === "invalid" || Boolean(errorMessage);
  const message =
    errorMessage ??
    (status === "invalid"
      ? t("console.parts.code.invalid")
      : status === "valid"
        ? t("console.parts.code.valid")
        : status === "verifying"
          ? t("console.parts.code.verifying")
          : null);

  return (
    <div className="space-y-2">
      {label ? <Label htmlFor={`${id}-code`}>{label}</Label> : null}
      <div ref={root} dir="ltr" className="w-fit">
        <InputOTP
          aria-label={label ? undefined : ariaLabel}
          autoComplete="one-time-code"
          autoFocus={autoFocus && !display}
          id={`${id}-code`}
          inputMode="numeric"
          isDisabled={isDisabled}
          isInvalid={invalid}
          maxLength={length}
          name={name}
          readOnly={display}
          value={value}
          onChange={(v) => onChange?.(normaliseCode(v, length))}
          onComplete={(v) => onComplete?.(normaliseCode(v, length))}
        >
          <InputOTP.Group>
            {cells.slice(0, half).map((i) => (
              <InputOTP.Slot key={i} index={i} />
            ))}
          </InputOTP.Group>
          {length > 3 ? <InputOTP.Separator /> : null}
          <InputOTP.Group>
            {cells.slice(half).map((i) => (
              <InputOTP.Slot key={i} index={i} />
            ))}
          </InputOTP.Group>
        </InputOTP>
      </div>
      {message ? (
        <p
          className={`type-small ${invalid ? "text-danger" : status === "valid" ? "text-success" : "text-muted"}`}
          role={invalid ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
