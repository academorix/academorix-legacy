"use client";

/**
 * The product pieces beside a lifted layer, as controls (ui.md "Frames"; inside a
 * `kit/example-picture` box, ./row): a chip with a state flips (a toggle button: on shows its mark
 * and the tint, off the struck eye, muted), a plain chip and the card's buttons show the example
 * note, the playback's step chips switch the step (the track follows) and its play button shows the
 * note. Every change goes back after 20 s untouched. Local state only.
 */
import { Check, Eye, EyeSlash, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";
import { ToggleButton } from "react-aria-components";

import { copyLocale } from "@/src/functions/i18n/locale.function";
import type { StudioChip, StudioLayerWords } from "@/src/constants/marketing/content";

import { PictureChoice, PicturePress, useExampleState } from "#components/land/kit/example-picture";
import { useExampleWords } from "#components/land/kit/example-press";
import { useSiteCopyOptional } from "#components/site/site-copy";

/** The play button's name (the hand-written copy languages; the others read English). */
const PLAY = { en: "Play the steps", ar: "شغّل الخطوات", ru: "Воспроизвести шаги" } as const;

/** One chip of a row. */
export function ChipLive({
  chip,
  icon,
  words,
}: {
  chip: StudioChip;
  icon: "check" | "eye";
  words?: StudioLayerWords;
}) {
  const [on, setOn] = useExampleState(chip.state === "on");
  if (!chip.state) {
    return (
      <li>
        <PicturePress className="csl-lchip">{chip.label}</PicturePress>
      </li>
    );
  }
  const Mark = on ? (icon === "eye" ? Eye : Check) : EyeSlash;
  const said = icon === "eye" && words ? (on ? words.shown : words.hidden) : null;
  return (
    <li>
      <ToggleButton
        className={cn("ld-ex-opt csl-lchip", on ? "on" : "csl-off") ?? ""}
        isSelected={on}
        onChange={setOn}
      >
        <Mark aria-hidden="true" />
        {chip.label}
        {said ? <span className="sr-only">: {said}</span> : null}
      </ToggleButton>
    </li>
  );
}

/** A card's drawn button. */
export function ActionLive({ text, main }: { text: string; main: boolean }) {
  return <PicturePress className={cn("csl-mbtn", main && "csl-mbtn-main")}>{text}</PicturePress>;
}

/** A playback: the play button, the step chips (a segment) and the track. */
export function StepsLive({
  steps,
  step,
  label,
}: {
  steps: readonly string[];
  step: number;
  label: string;
}) {
  const locale = copyLocale(useSiteCopyOptional()?.locale);
  const words = useExampleWords();
  const [at, setAt] = useExampleState(String(step));
  const n = Number(at);
  return (
    <div className="csl-tl">
      <PicturePress className="csl-playb" label={PLAY[locale]}>
        <Play aria-hidden="true" />
      </PicturePress>
      <PictureChoice
        className="csl-stepchips"
        itemClassName="csl-step"
        items={steps.map((s, i) => ({ id: String(i), label: s }))}
        label={label || words.options}
        value={at}
        onChange={setAt}
      />
      <span aria-hidden="true" className="csl-track">
        <span className="csl-fill" style={{ "--f": (n + 0.5) / steps.length } as CSSProperties} />
      </span>
    </div>
  );
}
