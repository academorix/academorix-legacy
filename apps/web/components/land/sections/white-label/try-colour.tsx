"use client";

import { contrastRatio, parseColor } from "@academorix/theming";
import { Check, CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useEffect, useId, useState } from "react";

import type { WlColour, WlMockSite, WlTrySection } from "@/lib/marketing/content";

import { Cap } from "../../kit/base";
import { BrowserFrame } from "../../kit/frames";
import { MiniSite } from "./mock";

/** WCAG 2.2 AA for text: the bar the theming package's contrast gate holds every text pair to. */
const AA_TEXT = 4.5;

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
 * Try your colour: a radio group of academy colours, the contrast check for the one picked, and the
 * academy site in that colour with the text colour the check chose. Saves nothing.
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
  const name = useId();
  const [picked, setPicked] = useState<WlColour>(initial);
  const [ratios, setRatios] = useState<Ratios | null>(null);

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
    <div className="grid items-start gap-(--ld-col-gap) min-[1000px]:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <fieldset className="m-0 flex flex-col border-0 p-0">
          <legend className="ld-label mb-3 text-muted">{legend}</legend>
          <div className="grid grid-cols-3 gap-1.5 max-[420px]:grid-cols-2">
            {colours.map((c) => {
              const on = c.key === picked;
              return (
                <label
                  key={c.key}
                  className={cn(
                    `wl-c-${c.key}`,
                    "flex flex-col gap-2 rounded-(--radius-lg) bg-surface p-1.5 pb-2 text-sm shadow-(--surface-shadow) transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus",
                    on
                      ? "font-semibold ring-2 ring-foreground"
                      : "hover:bg-surface-secondary active:bg-surface-tertiary",
                  )}
                >
                  <input
                    checked={on}
                    className="sr-only"
                    name={name}
                    type="radio"
                    value={c.key}
                    onChange={() => setPicked(c.key)}
                  />
                  <span aria-hidden="true" className="h-8 rounded-(--radius) bg-(--wl-c)" />
                  <span className="flex items-center justify-between gap-1 px-1">
                    {c.label}
                    {on ? <Check aria-hidden="true" className="size-3.5" /> : null}
                  </span>
                </label>
              );
            })}
          </div>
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
        <div aria-label={alt} role="img">
          <BrowserFrame url={site.url}>
            <div
              className={cn(
                `wl-c-${picked}`,
                white === null ? null : white ? "wl-on-white" : "wl-on-dark",
              )}
            >
              <MiniSite site={site} />
            </div>
          </BrowserFrame>
        </div>
        {caption ? <Cap>{caption}</Cap> : null}
      </figure>
    </div>
  );
}
