import { Meter } from "@heroui/react";
import { clsx } from "clsx";

/*
 * FillMeter — the one "how full is it" bar (apps/academorix/docs/src/internal/standards/ui.md; component map §1d): roster fill,
 * capacity, registrations, roll-call acknowledgements. HeroUI Meter (role="meter", value text for
 * screen readers) with a thin track; the visible numbers stay beside it in the caller. Screens use
 * this, never a div with `style={{ width: … }}`, so the implementation changes in this one file.
 */
export type FillMeterTone = "accent" | "mark" | "success" | "warning" | "danger";

export function FillMeter({
  value,
  max,
  label,
  valueText,
  tone = "accent",
  className,
}: {
  value: number;
  /** The full amount (capacity, total). 0 or less shows an empty bar. */
  max: number;
  /** Names the meter for screen readers ("Roster of U12 Blue"). */
  label: string;
  /** What a screen reader says for the value ("12 of 20 acknowledged"). */
  valueText?: string;
  /** `mark` is the academy's mark colour; the others are status colours. */
  tone?: FillMeterTone;
  className?: string;
}) {
  const total = max > 0 ? max : 1;
  const shown = max > 0 ? Math.min(Math.max(value, 0), total) : 0;
  return (
    <Meter
      aria-label={label}
      className={clsx("w-full gap-0", className)}
      color={tone === "mark" ? "default" : tone}
      maxValue={total}
      minValue={0}
      size="sm"
      value={shown}
      valueLabel={valueText}
    >
      <Meter.Track>
        <Meter.Fill className={tone === "mark" ? "bg-(--mark)" : undefined} />
      </Meter.Track>
    </Meter>
  );
}
