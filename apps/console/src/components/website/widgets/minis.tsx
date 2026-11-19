import { type Calendar, CircleQuestion, Cup, GeoPin, LayoutCells, Person } from "@gravity-ui/icons";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import type { WidgetId, WidgetLook, WidgetMode } from "./widgets-model";

/*
 * The small drawn previews on the picture cards (canvas EmbedSetup `.w6-mini`): bars and blocks
 * from the theme tokens, the accent for the part that matters. Decorative: the card's radio and
 * name carry the choice, so every preview is `aria-hidden` by its card.
 */

/** The mini's ground: a page-coloured box with a hairline edge, 84 px tall. */
function Mini({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        "relative flex h-[84px] w-full flex-col gap-[5px] overflow-hidden rounded-control bg-background p-2 ring-1 ring-border ring-inset",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A text line (`t` title, `s` short, plain long). */
function Line({ kind }: { kind?: "t" | "s" | "k" }) {
  return (
    <i
      className={clsx(
        "block shrink-0 rounded-control",
        kind === "t" && "h-1 w-[46%] bg-muted opacity-55",
        kind === "s" && "h-1 w-[60%] bg-surface-tertiary",
        kind === "k" && "h-2.5 w-[38%] bg-accent",
        !kind && "h-1 w-full bg-surface-tertiary",
      )}
    />
  );
}

/** A framed card inside the mini (the Card look). */
function Framed({ children }: { children: ReactNode }) {
  return (
    <span className="flex min-h-0 flex-auto flex-col gap-1 rounded-control bg-surface p-1.5 ring-1 ring-border ring-inset">
      {children}
    </span>
  );
}

function Cells({ cols, cells }: { cols: number; cells: ("on" | "k" | "")[] }) {
  return (
    <span className="grid shrink-0 gap-1" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
      {cells.map((c, i) => (
        <b
          key={i}
          className={clsx(
            "block h-[11px] rounded-control",
            c === "k" ? "bg-accent" : "bg-surface ring-1 ring-inset",
            c === "on" ? "ring-[1.5px] ring-mark" : c === "" && "ring-border",
          )}
        />
      ))}
    </span>
  );
}

/** One icon row (the boards draw the later widgets as an icon and a line). */
function IconMini({ icon: I }: { icon: typeof Calendar }) {
  return (
    <Mini className="justify-center">
      <span className="flex items-center gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground">
          <I className="size-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <Line kind="t" />
          <Line kind="s" />
        </span>
      </span>
    </Mini>
  );
}

/** Step 1: what each widget looks like. */
export function WidgetMini({ widget }: { widget: WidgetId }) {
  switch (widget) {
    case "trial":
      return (
        <Mini>
          <Line kind="t" />
          <Cells cells={["on", "", "", ""]} cols={4} />
          <Cells cells={["", "on", ""]} cols={3} />
          <Line kind="k" />
        </Mini>
      );
    case "timetable":
      return (
        <Mini>
          <Line kind="t" />
          <Cells cells={["k", "", "k", "", "k", "", "", "", "k", "", "k", "", "k", ""]} cols={7} />
          <Line kind="s" />
          <Line />
        </Mini>
      );
    case "open-day":
      return (
        <Mini>
          <Line kind="t" />
          <span className="flex flex-auto items-center gap-1.5 rounded-control bg-accent-soft p-1.5">
            <b className="block h-[18px] w-4 shrink-0 rounded-control bg-surface" />
            <span className="flex flex-auto flex-col gap-1">
              <Line kind="t" />
              <Line />
            </span>
            <Line kind="k" />
          </span>
        </Mini>
      );
    case "branches":
      return <IconMini icon={GeoPin} />;
    case "programmes":
      return <IconMini icon={LayoutCells} />;
    case "register":
      return <IconMini icon={Person} />;
    case "enquiry":
      return <IconMini icon={CircleQuestion} />;
    case "results":
      return <IconMini icon={Cup} />;
  }
}

/** Step 2: Card, Plain or Compact. */
export function LookMini({ look }: { look: WidgetLook }) {
  if (look === "plain")
    return (
      <Mini>
        <Line kind="t" />
        <Line />
        <Line kind="s" />
        <Cells cells={["", ""]} cols={2} />
        <Line kind="k" />
      </Mini>
    );
  return (
    <Mini className={look === "compact" ? "px-[30%]" : undefined}>
      <Framed>
        <Line kind="t" />
        <Line />
        <Line kind="s" />
        {look === "card" ? <Cells cells={["", ""]} cols={2} /> : <Line />}
        <Line kind="k" />
      </Framed>
    </Mini>
  );
}

/** Step 2: on the page, or a button that opens it over the page. */
export function ModeMini({ mode }: { mode: WidgetMode }) {
  if (mode === "inline")
    return (
      <Mini>
        <Line kind="s" />
        <Line />
        <Framed>
          <Line kind="t" />
          <Line kind="k" />
        </Framed>
        <Line />
        <Line kind="s" />
      </Mini>
    );
  return (
    <Mini>
      <Line kind="s" />
      <Line />
      <Line kind="k" />
      <Line />
      <Line kind="s" />
      <span className="absolute inset-0 bg-foreground opacity-25" />
      <span className="absolute inset-x-[18%] inset-y-3 flex flex-col gap-1 rounded-control bg-surface p-1.5 shadow-overlay ring-1 ring-border ring-inset">
        <Line kind="t" />
        <Line />
        <Line kind="k" />
      </span>
    </Mini>
  );
}
