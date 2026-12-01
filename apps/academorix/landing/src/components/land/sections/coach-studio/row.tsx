import { cn } from "@heroui/styles";

import type {
  AnyDoc,
  StudioLayersHeroSection,
  StudioLayerRowSection,
  StudioSport,
} from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { ExamplePicture } from "#components/land/kit/example-picture";
import type { SectionProps } from "../types";
import { Block } from "./parts";
import { Stack, type Pose } from "./stack";

/** The lifted stack beside the words (board LandCoachStudioLayersP1–P3): 600 × 540. */
const DESK: Pose = {
  w: 600,
  h: 540,
  cx: 256,
  cy: 380,
  rx: 55,
  rz: -40,
  s: 0.66,
  gap: 64,
  liftBy: 100,
};
/** The phone's lifted still (board LandCoachStudioLayersPhoneP1–P3): 350 × 300. */
const PHONE: Pose = {
  w: 350,
  h: 300,
  cx: 190,
  cy: 212,
  rx: 55,
  rz: -40,
  s: 0.393,
  gap: 56,
  liftBy: 90,
};
/** The basketball half court stands taller: the boards draw it a little larger and lower. */
const TALL = { desk: { s: 0.683, cy: 382 }, phone: { s: 0.407, cy: 212 } };

/** The page's hero (its sports, stacks and layer words: one list for the whole page). */
function heroOf(doc: AnyDoc) {
  const sections = "sections" in doc && Array.isArray(doc.sections) ? doc.sections : [];
  return sections.find((s) => s._type === "studioLayersHero") as
    | StudioLayersHeroSection
    | undefined;
}

/** A sport of the hero's switch, by key. */
export function sportOf(doc: AnyDoc, key: string): StudioSport | undefined {
  return heroOf(doc)?.sports.find((s) => s.key === key);
}

/** The hero's layer state words. */
export function wordsOf(doc: AnyDoc) {
  return heroOf(doc)?.words;
}

/**
 * `studioLayerRow` — one layer lifted out of a sport's stack beside what it does. The kicker
 * carries the layer's number. On a wide screen the stack stands beside the words (`flip`: on the end
 * side); below 1024 px the words come first, then the stack, then the product pieces; on a phone
 * the stack is the phone board's still.
 *
 * The product pieces answer a press (ui.md "Frames"; `kit/example-picture`, `Block live`): a chip with
 * a state flips, the step chips switch, the card's buttons and plain chips show the example note; a
 * change goes back after 20 s untouched. The stack is a drawing of layers, not a screen.
 */
export function StudioLayerRow({ section, doc, site }: SectionProps<StudioLayerRowSection>) {
  const id = section.anchor ?? section._key;
  const sport = sportOf(doc, section.sport);
  const words = wordsOf(doc);
  const layers = sport?.layers ?? [];
  const at = layers.findIndex((l) => l.key === section.layer);
  const num = String(at + 1).padStart(2, "0");
  const tall = sport?.board === "basketball";
  const desk = tall ? { ...DESK, ...TALL.desk } : DESK;
  const phone = tall ? { ...PHONE, ...TALL.phone } : PHONE;

  const stage = sport ? (
    <div className="csl-stagecol" data-motion="rise">
      <div className="csl-desk-only">
        <Stack
          board={sport.board}
          label={section.stackLabel}
          labels="lift"
          layers={layers}
          lift={section.layer}
          pose={desk}
          tags
          uid={`${id}-d`}
          words={words}
        />
      </div>
      <div className="csl-phone-only">
        <Stack
          board={sport.board}
          label={section.stackLabel}
          labels="nums-lift"
          layers={layers}
          lift={section.layer}
          pose={phone}
          uid={`${id}-m`}
          words={words}
        />
      </div>
    </div>
  ) : null;

  return (
    <Section
      bare
      head={false}
      id={id}
      labelledBy={`${id}-heading`}
      tight
      tone={section.tone}
      wrapClassName={cn("csl-row", section.flip && "csl-flip")}
    >
      {stage}
      <div className="csl-copy">
        <p className="csl-kick">
          {at >= 0 ? (
            <b>
              <span>{num}</span>
            </b>
          ) : null}
          {section.eyebrow}
        </p>
        <h2 className="ld-h2 m-0" id={`${id}-heading`}>
          {section.title}
        </h2>
        {section.lede ? <p className="ld-lead m-0">{section.lede}</p> : null}
      </div>
      {section.blocks?.length || section.note ? (
        <ExamplePicture className="csl-extra" label={section.title}>
          {section.blocks?.map((b) => (
            <Block key={b._key} live block={b} locale={site.locale} words={words} />
          ))}
          {section.note ? <p className="ld-small m-0 text-muted">{section.note}</p> : null}
        </ExamplePicture>
      ) : null}
    </Section>
  );
}
