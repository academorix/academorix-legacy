"use client";

/**
 * The working parts of a drawn product moment (`Moment` in ./parts with `live`, ui.md "Frames": every
 * product picture on the landing answers a press; ACA-2302). Only where the moment is not inside a
 * link (the day's panels, a bento tile that is a card): a hero tile is one link, so its moment stays
 * drawn. LOCAL STATE ONLY, back to the first state after 20 s untouched (kit/example-region):
 *
 * - rows open their detail (the row's time and status);
 * - the stages of a flow are a radio group: a press or the arrow keys choose the stage shown;
 * - toggles are switches that flip; the site's button answers with the example note.
 *
 * The server draws the chips (`end`) and hands them in; the words are the moment's own, and the
 * labels for assistive technology are the frames' words (`useExampleWords`).
 */
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";
import { Radio, RadioGroup } from "react-aria-components";

import { useExampleWords } from "#components/land/kit/example-press";
import {
  ExampleDetail,
  ExampleRegion,
  ExampleSwitch,
  RegionPress,
  useExampleState,
} from "#components/land/kit/example-region";

/** The moment's box: a labelled region of the console example that holds the note and the reset. */
export function MomentRegion({ className, children }: { className?: string; children: ReactNode }) {
  const words = useExampleWords();
  return (
    <ExampleRegion className={className} label={words.console}>
      {children}
    </ExampleRegion>
  );
}

export interface LiveRow {
  key: string;
  time?: string;
  label: string;
  /** The row's end chip, drawn on the server. */
  end: ReactNode;
}

/** Rows that open their detail: the row's own time and status under its name. */
export function LiveRows({ rows }: { rows: readonly LiveRow[] }) {
  return (
    <>
      {rows.map((r) => (
        <ExampleDetail
          key={r.key}
          body={
            <span className="flex flex-wrap items-center gap-2">
              {r.time ? <span className="pf-time text-muted">{r.time}</span> : null}
              {r.end}
            </span>
          }
          className="pf-r w-full text-start"
          title={r.label}
        >
          {r.time ? <span className="pf-time text-muted">{r.time}</span> : null}
          <b className="flex-1">{r.label}</b>
          {r.end}
        </ExampleDetail>
      ))}
    </>
  );
}

export interface LiveStep {
  key: string;
  value: string;
  label: string;
}

/** A flow's stages as a radio group; the chosen one has the tint and a ring (never colour alone). */
export function LiveFlow({ steps, first }: { steps: readonly LiveStep[]; first: number }) {
  const words = useExampleWords();
  const [on, setOn] = useExampleState(first);
  return (
    <RadioGroup
      aria-label={words.options}
      className="pf-flow"
      orientation="horizontal"
      value={String(on)}
      onChange={(v) => setOn(Number(v))}
    >
      {steps.map((s, i) => (
        <span key={s.key} className="contents">
          {i ? <i aria-hidden="true" /> : null}
          <Radio
            className={({ isSelected }) =>
              cn(
                "ld-ex-press flex flex-1 flex-col gap-0.5 rounded-(--radius) p-3 text-[13px]",
                isSelected
                  ? "bg-(--accent-soft) text-(--accent-soft-foreground) shadow-[inset_0_0_0_2px_var(--accent)]"
                  : "bg-surface text-muted",
              ) ?? ""
            }
            value={String(i)}
          >
            <b>{s.value}</b>
            {s.label}
          </Radio>
        </span>
      ))}
    </RadioGroup>
  );
}

export interface LiveToggle {
  key: string;
  label: string;
  on: boolean;
}

/** Toggles that flip (the drawn track, `.pf-tog i`, its knob moving). */
export function LiveToggles({ toggles }: { toggles: readonly LiveToggle[] }) {
  return (
    <span className="pf-tog">
      {toggles.map((t) => (
        <ExampleSwitch
          key={t.key}
          className="flex items-center justify-between py-[5px] text-[13px] leading-none font-semibold"
          defaultOn={t.on}
        >
          {t.label}
        </ExampleSwitch>
      ))}
    </span>
  );
}

/** The academy site sketch: its button answers with the example note. */
export function LiveSite({ button }: { button: string }) {
  return (
    <span className="pf-site">
      <i aria-hidden="true" />
      <b aria-hidden="true" />
      <b aria-hidden="true" />
      <RegionPress className="pf-site-btn">{button}</RegionPress>
    </span>
  );
}
