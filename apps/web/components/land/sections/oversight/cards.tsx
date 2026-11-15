/**
 * Three framed crops with words (`ovsCards`, LandOversightP1–P2: "Know", "Act", "Four parts, one
 * set of figures"): the label and title beside a sentence, then three cards, each a part of a
 * screen in its pale tray, cut by the card's edge, with its title and sentence under it.
 */
import type { OvsCardsSection } from "@/lib/marketing/content";

import type { SectionProps } from "../types";
import { OvsLabelLine, OvsSec, TrayPicture, anchorOf } from "./parts";

export function OvsCards({ section, site }: SectionProps<OvsCardsSection>) {
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  return (
    <OvsSec id={id} labelledBy={headingId}>
      <div className="ov-ovh">
        <div className="ov-head">
          <OvsLabelLine label={section.label} />
          <h2 className="ld-h2" id={headingId}>
            {section.title}
          </h2>
        </div>
        {section.lede ? <p className="ov-lead">{section.lede}</p> : null}
      </div>
      <div className="ov-cards">
        {section.cards.map((card) => (
          <article key={card.title} className="ov-card" id={card.anchor}>
            <TrayPicture
              className="ov-mini"
              shot={card.shot}
              site={site}
              sizes="(max-width: 767px) 92vw, 390px"
            />
            <div className="ov-card-b">
              <h3>{card.title}</h3>
              <p>{card.body}</p>
            </div>
          </article>
        ))}
      </div>
    </OvsSec>
  );
}
