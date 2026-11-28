"use client";

import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import type { HomeThreadSection } from "@/lib/marketing/content";

import { useDemoInView, useLoop } from "../../kit/in-view";
import { useRowEdges } from "../../kit/row-edges";

/** The runner moves to the next stop every 4 s (PAGE-TYPES 13); the first move comes 1.2 s after it starts. */
const STEP_MS = 4000;

const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

/**
 * The day thread's player, a looped timeline demo on the kit's in-view rule (`useDemoInView` with
 * `whole`, ui.md 5g.11 "In view" and "Loop"): it holds at the first stop until the player is wholly
 * on screen (owner, 28 Nov: it used to start with only the top of the stops showing, so a visitor
 * met it part way, at 17:05, clipped at the window's edge); then the line draws, the runner moves
 * to the next stop 1.2 s later and then every 4 s (the stop's square turns lime and its sentence
 * changes), and after the last stop it starts again at the first. It waits while the pointer or
 * focus is inside, part of the thread is off screen or the tab is hidden; coming back into view
 * starts the round again at the first stop. A line already on screen when the page loads is
 * settled by the first-view pass (`data-ld-settle`), never hidden and drawn again. It stops for good when the visitor presses a stop, Previous or
 * Next. Under reduced motion it never moves and shows the first stop with the line drawn. The
 * sentence sits in an `aria-live` region.
 *
 * The row never widens the page (ui.md 5g.2 "Timeline row", owner 28 Nov: 19:40 and the card were cut
 * off on the right). From 768 to 1099 px it is its own sideways scroller with scroll snap, starting at
 * the first stop (the inline start in every direction), with the kit rail's edge fade on a side that
 * has more (`data-more-start` / `data-more-end`, from the kit's `useRowEdges`: never a layout read in a
 * scroll handler). It scrolls by itself only to bring a stop the visitor
 * chose into view (nearest edge, never centred, never during the automatic loop) and never moves the
 * page. The whole player is one surface (one edge, no shadow) with the note under a hairline.
 */
export function ThreadPlayer({
  stops,
  labels,
  groupLabel,
}: {
  stops: HomeThreadSection["stops"];
  labels: HomeThreadSection["labels"];
  groupLabel: string;
}) {
  const last = stops.length - 1;
  const [open, setOpen] = useState(0);
  /** False once the visitor chose a stop: the runner then never moves by itself again. */
  const [auto, setAuto] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  /** Which ends of the row have more to see (the edge fades); both false while the row fits. */
  const more = useRowEdges(scroller, ".h3t-stop");
  const demo = useDemoInView(box, { whole: true });
  const { reduced, round } = demo;
  // The line draws the first time the whole player is in view (not when its top edge peeks in).
  const [drawn, setDrawn] = useState(false);
  if (demo.entered && demo.whole && !drawn) setDrawn(true);
  // A new round (the thread came back into view) starts again at the first stop.
  const [roundShown, setRoundShown] = useState(round);
  if (round !== roundShown) {
    setRoundShown(round);
    if (auto) setOpen(0);
  }
  const playing = auto && !reduced && last > 0;

  useLoop(demo, {
    every: STEP_MS,
    steps: playing ? undefined : 0,
    onStep: () => setOpen((o) => (o >= last ? 0 : o + 1)),
  });

  // Only after the visitor chose a stop (never during the automatic loop): bring it into the row's
  // view at the nearest edge, without moving the page. The row starts at the first stop.
  useEffect(() => {
    if (auto) return;
    const sc = scroller.current;
    const btn = sc?.querySelectorAll<HTMLElement>(".h3t-stop")[open];
    if (!sc || !btn || sc.scrollWidth <= sc.clientWidth + 1) return;
    const row = sc.getBoundingClientRect();
    const it = btn.getBoundingClientRect();
    const by =
      it.left < row.left ? it.left - row.left : it.right > row.right ? it.right - row.right : 0;
    if (by) sc.scrollBy({ left: by, behavior: reduced ? "auto" : "smooth" });
  }, [auto, open, reduced]);

  const go = (i: number) => {
    setAuto(false);
    setOpen(Math.min(Math.max(i, 0), last));
  };
  const stop = stops[open];
  if (!stop) return null;
  const prev = stops[open - 1];
  const next = stops[open + 1];
  const p = last > 0 ? open / last : 0;

  return (
    <div
      ref={box}
      aria-label={groupLabel}
      className="h3t"
      data-ld-settle=""
      data-play={playing && drawn ? "" : undefined}
      data-seen={drawn ? "" : undefined}
      role="group"
      style={{ "--p": p, "--n": stops.length } as CSSProperties}
    >
      <div
        ref={scroller}
        className="h3t-scroll"
        data-more-end={more.end ? "" : undefined}
        data-more-start={more.start ? "" : undefined}
      >
        <div className="h3t-inner">
          <div aria-hidden="true" className="h3t-line">
            <span className="h3t-track" />
            <span className="h3t-fill" />
            <span className="h3t-runner">
              <span className="h3t-rg">
                <i />
                <i />
                <b />
              </span>
            </span>
          </div>
          <ol aria-label={labels.list} className="h3t-stops">
            {stops.map((s, i) => (
              <li key={s.key} className={cn("h3t-stop", i <= open && "done", i === open && "open")}>
                <button
                  aria-current={i === open ? "step" : undefined}
                  className="h3t-b ld-press"
                  type="button"
                  onClick={() => go(i)}
                >
                  <span aria-hidden="true" className="h3t-dot" />
                  <b className="h3t-t" dir="ltr">
                    {s.time}
                  </b>
                  <span className="h3t-n">{s.title}</span>
                  <span className="h3t-w">{s.who}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="h3t-note">
        <div aria-live="polite" className="h3t-say">
          <span key={stop.key} className="h3t-say-in flex min-w-0 flex-col gap-1.5">
            <span className="ld-label text-muted">
              <span dir="ltr">{stop.time}</span> · {stop.label}
            </span>
            <p className="ld-body">{stop.body}</p>
          </span>
        </div>
        <span className="h3t-pn">
          <Button
            aria-label={prev ? fill(labels.previousStop, { name: prev.title }) : labels.previous}
            isDisabled={!prev}
            size="sm"
            variant="ghost"
            onPress={() => go(open - 1)}
          >
            <ArrowLeft aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
            {labels.previous}
          </Button>
          <span className="text-[13px] text-muted tabular-nums">
            {fill(labels.count, { n: open + 1, total: stops.length })}
          </span>
          <Button
            aria-label={next ? fill(labels.nextStop, { name: next.title }) : labels.next}
            isDisabled={!next}
            size="sm"
            variant="ghost"
            onPress={() => go(open + 1)}
          >
            {labels.next}
            <ArrowRight aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
          </Button>
        </span>
      </div>
    </div>
  );
}
