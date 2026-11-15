/**
 * "What groups get" (`entLevel`, LandEnterpriseP1–P2): the organization level and the rules under
 * it, as cards. Each card's top is the stage: a fragment of the product captured from the board
 * (the fictional sample group's names and photos), then a title, a status chip where the board
 * has one, and a sentence.
 */
import Image from "next/image";

import { Status } from "../../kit/base";
import type { EntLevelSection } from "@/lib/marketing/content";

import type { SectionProps } from "../types";
import { EntLabel, EntSec } from "./parts";

export function EntLevel({ section, site }: SectionProps<EntLevelSection>) {
  const words = site.settings.land.status;
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  return (
    <EntSec id={id} labelledBy={headingId}>
      <div className="ld-head en-head">
        <EntLabel label={section.label} />
        <h2 className="ld-h2" id={headingId}>
          {section.title}
        </h2>
        {section.lede ? <p className="ld-lead en-lead">{section.lede}</p> : null}
      </div>
      <ul className="en-cards">
        {section.cards.map((card) => (
          <li key={card.title} className="en-card">
            <div className="en-mini">
              <Image
                alt={card.shot.alt}
                height={card.shot.height}
                sizes="(max-width: 639px) 92vw, (max-width: 1023px) 46vw, 390px"
                src={card.shot.src}
                width={card.shot.width}
              />
            </div>
            <div className="en-card-b">
              <div className="en-card-t">
                <h3 className="ld-h4">{card.title}</h3>
                {card.status ? <Status kind={card.status}>{words[card.status]}</Status> : null}
              </div>
              <p>{card.body}</p>
            </div>
          </li>
        ))}
      </ul>
      {section.caption ? <p className="ld-cap en-level-cap">{section.caption}</p> : null}
    </EntSec>
  );
}
