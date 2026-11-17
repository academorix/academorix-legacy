import { cn } from "@heroui/styles";

import type { StudioSessionPlansSection } from "@/lib/marketing/content";

import { Eyebrow } from "../../kit/base";
import type { SectionProps } from "../types";
import { Block } from "./parts";
import { wordsOf } from "./row";

const TONE = { default: "", muted: "alt", night: "dark ld-band" } as const;

/**
 * `studioSessionPlans` — "Plan the whole session, not one drill" (board LandCoachStudioLayersP3):
 * the words beside the plan cards (Thursday's plan with its attached board, and the week's other
 * groups with their set, sequence and board). The cards are pictures of the product in words.
 */
export function StudioSessionPlans({
  section,
  doc,
  site,
}: SectionProps<StudioSessionPlansSection>) {
  const id = section.anchor ?? section._key;
  const words = wordsOf(doc);
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-sec tight", TONE[section.tone ?? "default"])}
      id={id}
    >
      <div className="ld-wrap csl-cmp">
        <div className="flex flex-col gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <h2 className="ld-h2 m-0" id={`${id}-heading`}>
            {section.title}
          </h2>
          {section.lede ? (
            <p className={cn("ld-lead m-0 text-muted", section.ledeShort && "max-[899px]:hidden")}>
              {section.lede}
            </p>
          ) : null}
          {section.ledeShort ? (
            <p className="ld-lead m-0 text-muted min-[900px]:hidden">{section.ledeShort}</p>
          ) : null}
        </div>
        <div className="csl-blocks csl-plan">
          {section.blocks.map((b) => (
            <Block key={b._key} block={b} locale={site.locale} words={words} />
          ))}
        </div>
      </div>
    </section>
  );
}
