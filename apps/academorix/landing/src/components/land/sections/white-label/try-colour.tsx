"use client";

import { contrastRatio, parseColor } from "@academorix/theming";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { ColorSwatchPicker } from "@heroui/react";
import { parseColor as parseSwatch, type Color } from "react-aria-components";
import { cn } from "@heroui/styles";
import { useCallback, useEffect, useRef, useState } from "react";

import type { WlColour, WlMockSite, WlTrySection } from "@/src/constants/marketing/content";

import { Cap } from "#components/land/kit/base";
import { ExamplePicture } from "#components/land/kit/example-picture";
import { useIdleReset } from "#components/land/kit/example-press";
import { BrowserFrame } from "#components/land/kit/frames";
import { MiniSite } from "./mock";

/** WCAG 2.2 AA for text: the bar the theming package's contrast gate holds every text pair to. */
const AA_TEXT = 4.5;

/**
 * The swatches' own colours (an invented academy's skin, the white-label page's one allowed colour
 * literal). They are DATA, not styling: the colours a visitor tries on a sample academy, so they
 * are not theme tokens and nothing else reads them. The picker's colour type reads hex, and the
 * programme tokens are oklch. Each is its
 * token converted to sRGB (`scripts/__tests__/try-colour.test.mjs` holds them within one step of the tokens);
 * the preview below still paints from the tokens (`--wl-c`).
 */
const SWATCH: Record<WlColour, string> = {
  team: "#019f68",
  aquatic: "#2e97ca",
  individual: "#e6803a",
  academic: "#4d57b7",
  combat: "#b6303e",
  elite: "#2d2f29",
};

/**
 * The colour key of a swatch the picker reports. The picker's colour prints its hex in capitals and
 * `SWATCH` is written in lower case, so both sides go through the same parser before they are compared.
 */
function swatchKey(picked: Color, colours: readonly { key: WlColour }[]): WlColour | undefined {
  const hex = picked.toString("hex");
  return colours.find((k) => parseSwatch(SWATCH[k.key]).toString("hex") === hex)?.key;
}

type Ratios = Partial<Record<WlColour, { white: number; dark: number }>>;

/**
 * Reads the colour tokens the page is drawn with and measures white and dark text on each academy
 * colour with the theming package's contrast maths (the same as its contrast gate).
 */
function measure(colours: readonly WlColour[]): Ratios {
  const css = getComputedStyle(document.documentElement);
  // The stylesheet may serialise a token in a space the package does not parse (lab()): the
  // browser paints it on a one-pixel canvas and the sRGB pixel is read back as hex.
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const viaCanvas = (value: string) => {
    if (!ctx) return null;
    const sentinel = "#010203";
    ctx.fillStyle = sentinel;
    ctx.fillStyle = value;
    if (ctx.fillStyle === sentinel) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return parseColor(`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`);
  };
  const read = (name: string) => {
    const value = css.getPropertyValue(name).trim();
    return value ? (parseColor(value) ?? viaCanvas(value)) : null;
  };
  const white = read("--white");
  const ink = read("--ink");
  const out: Ratios = {};
  if (!white || !ink) return out;
  for (const key of colours) {
    const bg = read(`--programme-${key}`);
    if (bg) out[key] = { white: contrastRatio(white, bg), dark: contrastRatio(ink, bg) };
  }
  return out;
}

/** "We put <b>dark text</b> on your colour …": `mark` in bold. */
function Bold({ text, mark }: { text: string; mark: string }) {
  const i = mark ? text.indexOf(mark) : -1;
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <b className="font-semibold">{mark}</b>
      {text.slice(i + mark.length)}
    </>
  );
}

/**
 * Try your colour: a library colour swatch picker of academy colours, the contrast check for the one picked, and the
 * academy site in that colour with the text colour the check chose. Saves nothing.
 *
 * The site answers a press (ui.md "Frames"; `kit/example-picture`): its buttons, menu and the cards'
 * links show the example note. A colour a visitor picked goes back to the first one after 20 s
 * untouched (`useIdleReset`; never while the pointer or the focus is on the picker or the site).
 */
export function TryColour({
  colours,
  initial,
  legend,
  check,
  note,
  caption,
  alt,
  site,
}: {
  colours: WlTrySection["colours"];
  initial: WlColour;
  legend: string;
  check: WlTrySection["check"];
  note?: string;
  caption?: string;
  alt: string;
  site: WlMockSite;
}) {
  const [picked, setPicked] = useState<WlColour>(initial);
  const [ratios, setRatios] = useState<Ratios | null>(null);
  // the idle reset: the pointer or the focus on the block holds it, every pick restarts its clock
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const [beat, setBeat] = useState(0);
  const back = useCallback(() => setPicked(initial), [initial]);
  useIdleReset(picked !== initial, held, beat, back);

  // Measured once the page's stylesheet has painted (the tokens live there).
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setRatios(measure(colours.map((c) => c.key))));
    return () => window.cancelAnimationFrame(frame);
  }, [colours]);

  const label = colours.find((c) => c.key === picked)?.label ?? "";
  const r = ratios?.[picked];
  const white = r ? r.white > r.dark : null;
  const fmt = (n: number) => `${(Math.floor(n * 10) / 10).toFixed(1)} : 1`;

  return (
    <div
      ref={box}
      className="grid items-start gap-(--ld-col-gap) min-[1000px]:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]"
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget)))
          setHeld(false);
      }}
      onFocus={() => setHeld(true)}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHeld(true);
      }}
      onPointerLeave={() => {
        if (!box.current?.contains(document.activeElement)) setHeld(false);
      }}
    >
      <div className="flex min-w-0 flex-col gap-5">
        <fieldset className="m-0 flex flex-col border-0 p-0">
          <legend className="ld-label mb-3 text-muted">{legend}</legend>
          <ColorSwatchPicker
            aria-label={legend}
            className="gap-3"
            size="xl"
            value={SWATCH[picked]}
            onChange={(c) => {
              const key = swatchKey(c, colours);
              if (key) {
                setPicked(key);
                setBeat((b) => b + 1);
              }
            }}
          >
            {colours.map((c) => (
              <ColorSwatchPicker.Item key={c.key} color={SWATCH[c.key]}>
                <ColorSwatchPicker.Swatch aria-label={c.label} />
                <ColorSwatchPicker.Indicator />
              </ColorSwatchPicker.Item>
            ))}
          </ColorSwatchPicker>
        </fieldset>

        <div
          aria-live="polite"
          className={cn(
            `wl-c-${picked}`,
            "flex flex-col gap-3 rounded-(--radius-lg) bg-surface p-4 shadow-(--surface-shadow)",
          )}
        >
          <p className="ld-label text-muted">
            {check.title} · {label}
          </p>
          {(["white", "dark"] as const).map((kind) => {
            const value = r?.[kind];
            const pass = value !== undefined && value >= AA_TEXT;
            return (
              <div key={kind} className="flex flex-wrap items-center gap-3 text-sm">
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid h-7 w-9 place-items-center rounded-(--radius) bg-(--wl-c) text-xs font-semibold",
                    kind === "white" ? "text-(--white)" : "text-(--ink)",
                  )}
                >
                  {check.sample}
                </span>
                <span className="flex-1">
                  {kind === "white" ? check.white : check.dark}{" "}
                  {value !== undefined ? (
                    <b className="font-semibold tabular-nums">{fmt(value)}</b>
                  ) : null}
                </span>
                {value !== undefined ? (
                  <span className={cn("ld-st", pass ? "ok" : "bad")}>
                    {pass ? <CircleCheck aria-hidden="true" /> : <CircleXmark aria-hidden="true" />}
                    {pass ? check.pass : check.fail}
                  </span>
                ) : null}
              </div>
            );
          })}
          <p className="ld-small">
            {white === null ? (
              check.measuring
            ) : white ? (
              <Bold mark={check.usesWhiteMark} text={check.usesWhite} />
            ) : (
              <Bold mark={check.usesDarkMark} text={check.usesDark} />
            )}
          </p>
        </div>
        {note ? <p className="ld-fine">{note}</p> : null}
      </div>

      <figure className="ld-shot min-w-0">
        <ExamplePicture label={alt}>
          <BrowserFrame url={site.url}>
            <div
              className={cn(
                `wl-c-${picked}`,
                white === null ? null : white ? "wl-on-white" : "wl-on-dark",
              )}
            >
              <MiniSite live site={site} />
            </div>
          </BrowserFrame>
        </ExamplePicture>
        {caption ? <Cap>{caption}</Cap> : null}
      </figure>
    </div>
  );
}
