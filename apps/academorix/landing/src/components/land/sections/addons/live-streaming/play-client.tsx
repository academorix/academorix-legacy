"use client";

/**
 * The play button of the Live streaming hero's player (./index, `LiveHero`) as a control of the
 * example (ui.md "Frames"; inside the stage's `kit/example-picture` box): a React Aria toggle button
 * named "Play" whose pressed state shows (`aria-pressed`, and its icon turns from play to pause, so
 * the colour is never the only signal). Back to paused after 20 s untouched. Its name is in English,
 * Arabic or Russian (the hand-written copy languages; the other twelve read English).
 * LOCAL STATE ONLY: nothing plays, loads or is sent.
 */
import { Pause, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { ToggleButton } from "react-aria-components";

import { copyLocale, type CopyLocale } from "@/src/functions/i18n/locale.function";

import { useSiteCopyOptional } from "#components/site/site-copy";
import { useExampleState } from "#components/land/kit/example-picture";

const PLAY: Record<CopyLocale, string> = {
  en: "Play",
  ar: "تشغيل",
  ru: "Воспроизвести",
};

export function LivePlay({ className }: { className?: string }) {
  const copy = useSiteCopyOptional();
  const [on, setOn] = useExampleState(false);
  return (
    <ToggleButton
      aria-label={PLAY[copyLocale(copy?.locale)] ?? PLAY.en}
      className={cn("ld-ex-press", className)}
      isSelected={on}
      onChange={setOn}
    >
      {on ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
    </ToggleButton>
  );
}
