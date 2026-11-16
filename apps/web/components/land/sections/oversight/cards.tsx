/**
 * Three framed crops with words (`ovsCards`, LandOversightP1: "Know", "Act", "Four parts, one set
 * of figures"): each card is a part of a screen in its window on the pale panel, cut by the
 * panel's edges, with its title and sentence. The page's sections change shape (PAGE-TYPES 20), so
 * the section has three, chosen by `shape` in the document:
 *
 * - `row` (default)  a centred head over three cards;
 * - `shelf`          the head beside its sentence, then a full-bleed shelf that starts at the
 *                    column and runs to the window's end edge (a region the visitor can scroll);
 * - `stack`          the head on the start side (sticky) and the cards stacked on the end side.
 */
import type { OvsCardsSection } from "@/lib/marketing/content";

import type { SectionProps, SiteContext } from "../types";
import { OvsLabelLine, OvsPanel, OvsSec, anchorOf } from "./parts";

function Card({
  card,
  site,
  sizes,
}: {
  card: OvsCardsSection["cards"][number];
  site: SiteContext;
  sizes: string;
}) {
  return (
    <article className="ov-card">
      <OvsPanel className="ov-mini" shot={card.shot} site={site} sizes={sizes} />
      <div className="ov-card-b">
        <h3>{card.title}</h3>
        <p>{card.body}</p>
      </div>
    </article>
  );
}

export function OvsCards({ section, site }: SectionProps<OvsCardsSection>) {
  const id = anchorOf(section);
  const headingId = `${id}-heading`;
  const shape = section.shape ?? "row";
  const head = (
    <div className="ov-head">
      <OvsLabelLine label={section.label} />
      <h2 className="ld-h2" id={headingId}>
        {section.title}
      </h2>
      {shape === "stack" && section.lede ? <p className="ov-lead">{section.lede}</p> : null}
    </div>
  );

  if (shape === "stack") {
    return (
      <OvsSec id={id} labelledBy={headingId} wrapClassName="ov-act">
        <div className="ov-act-head">{head}</div>
        <div className="ov-act-list">
          {section.cards.map((card) => (
            <Card key={card.title} card={card} site={site} sizes="(max-width: 767px) 92vw, 330px" />
          ))}
        </div>
      </OvsSec>
    );
  }

  if (shape === "shelf") {
    return (
      <OvsSec id={id} labelledBy={headingId}>
        <div className="ov-ovh">
          {head}
          {section.lede ? <p className="ov-lead">{section.lede}</p> : null}
        </div>
        {/* a region that scrolls sideways: focusable so the keyboard can reach the cards beyond the edge */}
        <div aria-labelledby={headingId} className="ov-shelf" role="region" tabIndex={0}>
          {section.cards.map((card) => (
            <Card key={card.title} card={card} site={site} sizes="(max-width: 767px) 82vw, 460px" />
          ))}
        </div>
      </OvsSec>
    );
  }

  return (
    <OvsSec id={id} labelledBy={headingId}>
      <div className="ov-ovh ov-ovh-centre">
        {head}
        {section.lede ? <p className="ov-lead">{section.lede}</p> : null}
      </div>
      <div className="ov-cards">
        {section.cards.map((card) => (
          <Card key={card.title} card={card} site={site} sizes="(max-width: 767px) 92vw, 390px" />
        ))}
      </div>
    </OvsSec>
  );
}
