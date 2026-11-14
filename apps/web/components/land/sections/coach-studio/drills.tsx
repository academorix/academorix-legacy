import { Layers, Person, Persons } from "@gravity-ui/icons";
import type { ComponentType, SVGProps } from "react";

import type { StudioDrillKind, StudioDrillsSection } from "@/lib/marketing/content";

import { Section } from "../../kit/base";
import type { SectionProps } from "../types";
import { ProgTag, ShotImage } from "./parts";

/** Where a drill comes from, as an icon beside the word. */
const KIND_ICON: Record<StudioDrillKind, ComponentType<SVGProps<SVGSVGElement>>> = {
  mine: Person,
  academy: Persons,
  starter: Layers,
};

/**
 * `studioDrills` — the drill wall (LandCoachStudioP3): a card per drill, its picture drawn from the
 * drill's own board, then the title, the kind and length, the sport tag (its name from the sport's
 * page) and where the drill comes from. Three columns, two on a tablet, one on a phone.
 */
export function StudioDrills({ section, site }: SectionProps<StudioDrillsSection>) {
  return (
    <Section section={section} headSize="h1">
      <ul className="cs-wall">
        {section.items.map((d) => {
          const K = KIND_ICON[d.kind];
          return (
            <li key={d.title} className="cs-drill">
              <ShotImage
                shot={d.shot}
                sizes="(max-width: 767px) 92vw, (max-width: 1099px) 46vw, 380px"
              />
              <div className="flex flex-col gap-2 px-5 pt-[18px] pb-5">
                <h3 className="ld-h4 m-0">{d.title}</h3>
                <p className="m-0 text-[13px] text-muted">{d.meta}</p>
                <p className="m-0 flex flex-wrap items-center gap-2">
                  <ProgTag programme={d.programme}>{site.sportNames[d.sport] ?? d.sport}</ProgTag>
                  <span className="ld-st">
                    <K aria-hidden="true" />
                    {section.kinds[d.kind]}
                  </span>
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {section.note ? <p className="ld-fine mt-5 text-muted">{section.note}</p> : null}
    </Section>
  );
}
