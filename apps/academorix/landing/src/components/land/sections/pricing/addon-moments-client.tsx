"use client";

/**
 * The parts of an add-on's moment strip (./addon-moments) that answer a press (ui.md "Frames"), inside
 * the strip's `kit/example-picture` box:
 *
 * - `MomentCheck`: a task whose box ticks and unticks (a React Aria checkbox; the tick shows, so the
 *   colour is never the only signal). It goes back to its first state after 20 s untouched.
 * - `MomentPlay`: the stream's play disc; a press shows the example note.
 *
 * LOCAL STATE ONLY: nothing here is fetched, saved or sent.
 */
import { Check, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";
import { Checkbox } from "react-aria-components";

import { copyLocale, type CopyLocale } from "@/src/functions/i18n/locale.function";

import { useSiteCopyOptional } from "#components/site/site-copy";
import { PicturePress, useExampleState } from "#components/land/kit/example-picture";

/** The play disc's name (no visible word): the copy languages, the others read English. */
const PLAY: Record<CopyLocale, string> = {
  en: "Play the stream",
  ar: "شغّل البث",
  ru: "Включить трансляцию",
};

export function MomentCheck({ first, children }: { first: boolean; children: ReactNode }) {
  const [on, setOn] = useExampleState(first);
  return (
    <Checkbox className="ld-ex-press am-r am-tk" isSelected={on} onChange={setOn}>
      <span aria-hidden="true" className={cn("am-box", on && "on")}>
        {on ? <Check /> : null}
      </span>
      {children}
    </Checkbox>
  );
}

export function MomentPlay() {
  const copy = useSiteCopyOptional();
  return (
    <PicturePress className="am-play" label={PLAY[copyLocale(copy?.locale)]}>
      <Play aria-hidden="true" />
    </PicturePress>
  );
}
