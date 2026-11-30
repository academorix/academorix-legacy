import { Check, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useRef } from "react";

import { isTypingTarget } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";
import { PIN_MAX_LENGTH, PIN_MIN_LENGTH } from "@/functions/kiosk-lock.function";
import { Mark } from "@/components/platform/mark";

/*
 * The station's on-screen keypad. It also takes the physical keyboard (unless a field has focus,
 * such as the idle picker's search), with one guard: a HID scanner types its digits in a burst,
 * and a scan that lands on the lock screen must not be read as PIN attempts. A key that follows
 * the last one by less than BURST_MS is scanner speed: the entry is cleared and the rest of the
 * burst ignored until the keyboard is quiet again.
 */
const BURST_MS = 40;
const QUIET_MS = 300;
const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

export function PinPad({
  value,
  onChange,
  onSubmit,
  disabled = false,
  maxLength = PIN_MAX_LENGTH,
}: {
  value: string;
  onChange: (next: string) => void;
  /** Enter, or the confirm key. Not called below the shortest PIN. */
  onSubmit: () => void;
  disabled?: boolean;
  maxLength?: number;
}) {
  const t = useT();
  const latest = useRef({ value, onChange, onSubmit, disabled, maxLength });
  useEffect(() => {
    latest.current = { value, onChange, onSubmit, disabled, maxLength };
  });

  useEffect(() => {
    let lastAt = 0;
    let swallowing = false;
    const onKey = (e: KeyboardEvent) => {
      const {
        value: v,
        onChange: change,
        onSubmit: submit,
        disabled: off,
        maxLength: max,
      } = latest.current;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || isTypingTarget(e.target)) return;
      const gap = e.timeStamp - lastAt;
      lastAt = e.timeStamp;
      if (gap > QUIET_MS) swallowing = false;
      else if (gap < BURST_MS && !swallowing) {
        swallowing = true;
        change("");
      }
      const isDigit = /^\d$/.test(e.key);
      if (!isDigit && e.key !== "Backspace" && e.key !== "Enter") return;
      // Enter on a focused keypad button presses that button.
      if (e.key === "Enter" && e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      if (swallowing || off) return;
      if (isDigit) {
        if (v.length < max) change(v + e.key);
      } else if (e.key === "Backspace") change(v.slice(0, -1));
      else if (v.length >= PIN_MIN_LENGTH) submit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const add = (d: string) => value.length < maxLength && onChange(value + d);

  return (
    <div className="mx-auto w-full max-w-xs space-y-5">
      <div
        aria-label={t("console.kiosk.lock.digitsEntered", { count: value.length })}
        className="flex min-h-6 items-center justify-center gap-3"
        role="img"
      >
        {Array.from({ length: Math.max(value.length, PIN_MIN_LENGTH) }, (_, i) => (
          <Mark
            key={i}
            className={
              i < value.length ? "size-4 bg-foreground" : "size-4 border-2 border-separator"
            }
          />
        ))}
      </div>
      {/* A keypad keeps 1 2 3 left to right in every language, like a phone's. */}
      <div
        aria-label={t("console.kiosk.lock.pad")}
        className="grid grid-cols-3 gap-3"
        dir="ltr"
        role="group"
      >
        {DIGITS.map((d) => (
          <Button
            key={d}
            className="type-h2 h-16"
            isDisabled={disabled}
            variant="secondary"
            onPress={() => add(d)}
          >
            {d}
          </Button>
        ))}
        <Button
          isIconOnly
          aria-label={t("console.kiosk.lock.backspace")}
          className="h-16"
          isDisabled={disabled || value.length === 0}
          variant="tertiary"
          onPress={() => onChange(value.slice(0, -1))}
        >
          <Xmark aria-hidden className="size-6" />
        </Button>
        <Button
          className="type-h2 h-16"
          isDisabled={disabled}
          variant="secondary"
          onPress={() => add("0")}
        >
          0
        </Button>
        <Button
          isIconOnly
          aria-label={t("console.kiosk.lock.submit")}
          className="h-16"
          isDisabled={disabled || value.length < PIN_MIN_LENGTH}
          variant="primary"
          onPress={onSubmit}
        >
          <Check aria-hidden className="size-6" />
        </Button>
      </div>
    </div>
  );
}
