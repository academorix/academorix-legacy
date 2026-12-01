"use client";

/**
 * The white-label pictures as working pictures (ui.md "Frames"; `kit/example-picture`, ACA-2302).
 *
 * - `WhiteStage`: the hero's sign-in band and the academy tabs along its foot, one example box. The
 *   tabs are a React Aria radio group: picking an academy stops the stage's loop on it (the band, the
 *   ground and the hero's own words take its look: `data-pick` on the hero, rules in
 *   src/styles/land/addons-white-label.css, the same under reduced motion). The chosen tab keeps its
 *   academy's fill and gets a full ring, so the colour is never the only signal. The band's field and
 *   button show the example note. The band draws one layer per academy for the wipes; only the layer
 *   on top answers the keyboard and assistive technology (the others are hidden from it and out of
 *   the tab order; a click lands on the layer that shows). Back to the loop after 20 s untouched.
 * - `WlPress`: a control of a wall surface that shows the note; `quiet` on the copy under the wipe.
 * - `WlChoice`: the booking widget's days or times as a choice, named in English, Arabic or Russian.
 *
 * Nothing starts on mount. LOCAL STATE ONLY: nothing is saved or sent.
 */
import { cn } from "@heroui/styles";
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { Button, Radio, RadioGroup } from "react-aria-components";

import { copyLocale, type CopyLocale } from "@/src/functions/i18n/locale.function";

import { useSiteCopyOptional } from "#components/site/site-copy";
import { ExampleChoice, type ChoiceOption } from "#components/land/kit/example-controls";
import { ExamplePicture, useExampleState, usePicture } from "#components/land/kit/example-picture";
import { AoCrest } from "../brand/crest";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** One layer of the band: its skin (v ours, e Elite, c Coral, n Northfield), its wipe and its name. */
export interface StageLayer {
  skin: string;
  wipe?: string;
  name: string;
}

/** One academy tab: its skin and what it shows. */
export interface StageTab {
  skin: string;
  name: string;
  look: string;
  swatches: string[];
}

/** A control of the picture that does nothing here; `quiet` keeps it out of the tab order. */
export function WlPress({
  className,
  quiet,
  children,
}: {
  className?: string;
  quiet?: boolean;
  children: ReactNode;
}) {
  const { note } = usePicture();
  return (
    <Button
      className={cn("ld-ex-press", className)}
      excludeFromTabOrder={quiet}
      onPress={() => note()}
    >
      {children}
    </Button>
  );
}

const WIDGET: Record<CopyLocale, { day: string; time: string }> = {
  en: { day: "Day", time: "Time" },
  ar: { day: "اليوم", time: "الوقت" },
  ru: { day: "День", time: "Время" },
};

/** The booking widget's days or times: one of a few, chosen as drawn on the second. */
export function WlChoice({ kind, items }: { kind: "day" | "time"; items: readonly string[] }) {
  const copy = useSiteCopyOptional();
  const words = WIDGET[copyLocale(copy?.locale)] ?? WIDGET.en;
  const options: ChoiceOption[] = items.map((d) => ({ id: d, content: d }));
  return (
    <ExampleChoice
      className="ao-wl-days"
      first={items[1] ?? items[0]}
      label={words[kind]}
      options={options}
    />
  );
}

/** The layer on top when an academy is picked (by its index in the band): Elite's first wipe, Coral, Northfield. */
const ON_TOP: Record<string, number> = { e: 1, c: 2, n: 3 };

function BandLayer({
  layer: l,
  signIn,
  live,
}: {
  layer: StageLayer;
  signIn: { line: string; field: string; button: string };
  /** The layer that answers the keyboard and assistive technology. */
  live: boolean;
}) {
  return (
    <span
      aria-hidden={live ? undefined : true}
      className={cn("ao-wl-L ao-wl-bl", `ao-wl-k-${l.skin}`, l.wipe && `ao-wl-${l.wipe}`)}
    >
      {l.skin === "v" ? (
        <span aria-hidden="true" className="ao-wl-ours" />
      ) : (
        <AoCrest className="ao-wl-bigc" size={124} />
      )}
      <span className="ao-wl-pname">{l.name}</span>
      <span className="ao-wl-bf">
        <span className="ao-wl-pline">{signIn.line}</span>
        <span className="ao-wl-brow">
          <WlPress className="ao-wl-pfld" quiet={!live}>
            {signIn.field}
          </WlPress>
          <WlPress className="ao-wl-pbtn" quiet={!live}>
            {signIn.button}
          </WlPress>
        </span>
      </span>
    </span>
  );
}

function StageParts({
  layers,
  signIn,
  tabs,
  tabsLabel,
}: {
  layers: StageLayer[];
  signIn: { line: string; field: string; button: string };
  tabs: StageTab[];
  tabsLabel: string;
}) {
  const band = useRef<HTMLDivElement>(null);
  // null: the stage plays its loop as drawn; a skin once a visitor picks an academy
  const [pick, setPick] = useExampleState<string | null>(null);
  useEffect(() => {
    const hero = band.current?.closest(".ao-wl-hero");
    if (!hero) return;
    if (pick) hero.setAttribute("data-pick", pick);
    else hero.removeAttribute("data-pick");
    return () => hero.removeAttribute("data-pick");
  }, [pick]);
  // without a pick the last layer is the one a keyboard reaches (the band holds it while focused)
  const live = pick ? (ON_TOP[pick] ?? layers.length - 1) : layers.length - 1;
  return (
    <>
      <div ref={band} className="ao-wl-band">
        <span className="ao-wl-bandin">
          {layers.map((l, i) => (
            <BandLayer
              key={`${l.skin}${l.wipe ?? ""}`}
              layer={l}
              live={i === live}
              signIn={signIn}
            />
          ))}
        </span>
      </div>
      <RadioGroup
        aria-label={tabsLabel}
        className="ao-wl-tabs"
        orientation="horizontal"
        value={pick}
        onChange={setPick}
      >
        {tabs.map((t, i) => (
          <Radio
            key={t.name}
            className={({ isSelected }) =>
              cn("ld-ex-opt ao-wl-tab", `ao-wl-k-${t.skin}`, isSelected && "on") ?? ""
            }
            style={{ "--i": i } as Vars}
            value={t.skin}
          >
            <AoCrest className="ao-wl-tc" size={34} />
            <span className="ao-wl-tt">
              <b>{t.name}</b>
              <small>{t.look}</small>
            </span>
            <span aria-hidden="true" className="ao-wl-dots">
              {t.swatches.map((c) => (
                <i key={c} style={{ background: c }} />
              ))}
            </span>
          </Radio>
        ))}
      </RadioGroup>
    </>
  );
}

/** The hero's band and tabs as one example box (`display: contents`: both keep their places in the hero). */
export function WhiteStage({
  label,
  tabsLabel,
  layers,
  signIn,
  tabs,
}: {
  label: string;
  tabsLabel: string;
  layers: StageLayer[];
  signIn: { line: string; field: string; button: string };
  tabs: StageTab[];
}) {
  return (
    <ExamplePicture className="contents" label={label}>
      <StageParts layers={layers} signIn={signIn} tabs={tabs} tabsLabel={tabsLabel} />
    </ExamplePicture>
  );
}
