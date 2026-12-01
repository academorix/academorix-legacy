/**
 * Three framed crops with words (`ovsCards`, LandOversightP1: "Know", "Act", "Four parts, one set
 * of figures"): each card is a part of a screen in its window on the pale panel, cut by the
 * panel's edges, with its title and sentence. The page's sections change shape (PAGE-TYPES 20), so
 * the section has three, chosen by `shape` in the document:
 *
 * - `row` (default)  a centred head over three cards;
 * - `shelf`          the head beside its sentence, then a full-bleed shelf that starts at the
 *                    column and runs to the window's end edge (a region the visitor can scroll);
 * - `stack`          the head on the start side (sticky) and the cards stacked on the end side;
 * - `stage`          the page's one inverse stage (PAGE-TYPES 18, the kit's `InverseStage`): Night
 *                    on a light page, Paper on a dark page, the words and a list on the start
 *                    side, one frame (the command centre with its lifted scorecard) on the end side.
 *
 * The `shelf` runs in the kit's `Rail` (fade mask, arrows that dim at the ends, one nudge).
 */
import { cn } from "@heroui/styles";

import { InverseStage } from "#components/land/kit/inverse-stage";
import { Rail } from "#components/land/kit/rail";
import { Shot } from "#components/land/kit/shot";
import type { OvsCardsSection } from "@/src/constants/marketing/content";

import type { SectionProps, SiteContext } from "../types";
import { OvsIcon, OvsLabelLine, OvsPanel, OvsSec, anchorOf } from "./parts";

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

  if (shape === "stage") {
    // The kit's inverse stage: a panel (land.css 0d) in the opposite tone of the page; not an
    // `ov-sec`, which is the page's ground.
    return (
      <InverseStage aria-labelledby={headingId} className="ov-stage" id={id}>
        <div className="ld-wrap ov-stage-g">
          <div className="ov-stage-words">
            {head}
            {section.lede ? <p className="ov-lead">{section.lede}</p> : null}
            <ul className="ov-feats">
              {section.cards.map((card) => (
                <li key={card.title}>
                  <span className="ov-feat-i">
                    {card.icon ? <OvsIcon name={card.icon} /> : null}
                  </span>
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                </li>
              ))}
            </ul>
          </div>
          {section.stageShot ? (
            <div className="ov-stage-shot">
              <Shot
                caption={false}
                shot={section.stageShot}
                sizes="(max-width: 767px) 92vw, 700px"
              />
            </div>
          ) : null}
        </div>
      </InverseStage>
    );
  }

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
    const cards = section.cards.map((card) => (
      <Card key={card.title} card={card} site={site} sizes="(max-width: 767px) 82vw, 460px" />
    ));
    return (
      <OvsSec id={id} labelledBy={headingId}>
        <div className="ov-ovh">
          {head}
          {section.lede ? <p className="ov-lead">{section.lede}</p> : null}
        </div>
        {section.rail ? (
          <Rail
            bleed
            className="ov-rail"
            gap={16}
            itemClassName="ov-rail-item"
            labels={section.rail}
          >
            {cards}
          </Rail>
        ) : (
          /* a region that scrolls sideways: focusable so the keyboard can reach the cards beyond the edge */
          <div aria-labelledby={headingId} className={cn("ov-shelf")} role="region" tabIndex={0}>
            {cards}
          </div>
        )}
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
