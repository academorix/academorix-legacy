import { cn } from "@heroui/styles";

import type {
  AnyDoc,
  StudioLayersHeroSection,
  StudioLayerRowSection,
} from "@/lib/marketing/content";

import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { Block } from "./parts";
import { Stack, type Pose } from "./stack";

/** The lifted stack beside the words (board LandCoachStudioLayersP1–P3): 600 × 540. */
const DESK: Pose = {
  w: 600,
  h: 540,
  cx: 256,
  cy: 401,
  rx: 55,
  rz: -40,
  s: 0.66,
  gap: 64,
  liftBy: 100,
};
/** The stack beside the tablet ("Live on the pitch tablet"): 552 × 560. */
const WIDE: Pose = {
  w: 552,
  h: 560,
  cx: 290,
  cy: 394,
  rx: 55,
  rz: -40,
  s: 0.44,
  gap: 76,
  liftBy: 100,
};
/** The phone's lifted still (board LandCoachStudioLayersPhoneP1–P3): 350 × 300. */
const PHONE: Pose = {
  w: 350,
  h: 300,
  cx: 190,
  cy: 223,
  rx: 55,
  rz: -40,
  s: 0.42,
  gap: 56,
  liftBy: 90,
};

const TONE = { default: "", muted: "alt", night: "dark ld-band" } as const;

/** The layers and their state words, from the page's hero (one list for the whole page). */
export function layersOf(doc: AnyDoc) {
  const sections = "sections" in doc && Array.isArray(doc.sections) ? doc.sections : [];
  const hero = sections.find((s) => s._type === "studioLayersHero") as
    | StudioLayersHeroSection
    | undefined;
  return { layers: hero?.layers ?? [], words: hero?.words };
}

/**
 * `studioLayerRow` — one layer lifted out of the stack beside what it does. The eyebrow carries the
 * layer's number from the hero's list. On a wide screen the stack stands beside the words (`flip`:
 * on the end side) with its layer lifted; below 1024 px the words
 * come first, then the stack, then the product pieces; on a phone the stack is the phone board's still.
 * `wide`: the head on one line, then the stack beside the tablet in Present mode.
 */
export function StudioLayerRow({ section, doc, site }: SectionProps<StudioLayerRowSection>) {
  const id = section.anchor ?? section._key;
  const { layers, words } = layersOf(doc);
  const at = layers.findIndex((l) => l.key === section.layer);
  const num = String(at + 1).padStart(2, "0");
  const wide = section.layout === "wide";
  const common = {
    label: section.stackLabel,
    layers,
    words,
    lift: section.layer,
    hidden: section.hidden,
    liftNote: section.liftNote,
  };

  const stage = (
    <div className="csl-stagecol">
      <div className="csl-desk-only">
        <Stack {...common} labels="lift" pose={wide ? WIDE : DESK} tags uid={`${id}-d`} />
      </div>
      <div className="csl-phone-only">
        <Stack {...common} labels="nums-lift" pose={PHONE} uid={`${id}-m`} />
      </div>
    </div>
  );

  const kicker = (
    <p className="csl-kick">
      {at >= 0 ? (
        <b>
          <span>{num}</span>
        </b>
      ) : null}
      {section.eyebrow}
    </p>
  );
  const title = (
    <h2 className="ld-h2 m-0" id={`${id}-heading`}>
      {section.title}
    </h2>
  );
  const lede = (
    <>
      {section.lede ? (
        <p className={cn("ld-lead m-0", section.ledeShort && "max-md:hidden")}>{section.lede}</p>
      ) : null}
      {section.ledeShort ? <p className="ld-lead m-0 md:hidden">{section.ledeShort}</p> : null}
    </>
  );
  const blocks = section.blocks?.length ? (
    <div className="csl-blocks">
      {section.blocks.map((b) => (
        <Block key={b._key} block={b} locale={site.locale} words={words} />
      ))}
    </div>
  ) : null;
  const note = section.note ? <p className="ld-small m-0 text-muted">{section.note}</p> : null;

  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-sec tight", TONE[section.tone ?? "default"])}
      id={id}
    >
      {wide ? (
        <div className="ld-wrap csl-wide">
          <div className="csl-wide-head">
            <div className="flex max-w-[640px] flex-col gap-4">
              {kicker}
              {title}
            </div>
            <div className="max-w-[500px]">{lede}</div>
          </div>
          <div className="csl-wide-row">
            {stage}
            {section.shot ? (
              <div className="csl-wide-shot csl-desk-only">
                <Shot shot={section.shot} sizes="(max-width: 1279px) 50vw, 616px" />
              </div>
            ) : null}
          </div>
          {blocks}
          {note}
        </div>
      ) : (
        <div className={cn("ld-wrap csl-row", section.flip && "csl-flip")}>
          {stage}
          <div className="csl-copy">
            {kicker}
            {title}
            {lede}
          </div>
          {blocks || note ? (
            <div className="csl-extra">
              {blocks}
              {note}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
