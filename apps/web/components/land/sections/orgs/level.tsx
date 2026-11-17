/**
 * "What groups get" (`entLevel`, anchor `organizations`; LandEnterprise v2 P1–P2 / PhoneP2–P3): the
 * organization level and the rules under it, as cards. Each card's top holds a part of a screen at
 * real size, cut by the card (the sample group's names and staff photos), then a title, a status
 * chip where the board has one, and a sentence.
 */
import type { EntLevelSection } from "@/lib/marketing/content";

import type { SectionProps } from "../types";
import { EntChip, EntLabel, EntPart, EntSec } from "./parts";

export function EntLevel({ section, site }: SectionProps<EntLevelSection>) {
  const words = site.settings.land.status;
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  return (
    <EntSec id={id} labelledBy={headingId} noTop>
      <div className="en-level">
        <div className="en-head en-head-gap en-level-head">
          <EntLabel label={section.label} />
          <h2 className="ld-h2" id={headingId}>
            {section.title}
          </h2>
          {section.lede ? <p className="en-lead">{section.lede}</p> : null}
        </div>
        <ul className="en-cards">
          {section.cards.map((card) => (
            <li key={card.title} className="en-card">
              <div className="en-mini">
                <EntPart crop={card.crop} shot={card.shot} />
              </div>
              <div className="en-card-b">
                <div className="en-card-t">
                  <h3 className="ld-h4">{card.title}</h3>
                  {card.status ? <EntChip kind={card.status} words={words} /> : null}
                </div>
                <p>{card.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      {section.caption ? <p className="ld-cap en-level-cap">{section.caption}</p> : null}
    </EntSec>
  );
}
