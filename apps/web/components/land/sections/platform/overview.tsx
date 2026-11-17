/**
 * The `/product` overview (LandProductOverview boards, canvas v43), under its own hero (`./hero`):
 *
 * - `platformSays`: the sample-data caption, then three statements in display type, each over a
 *   hairline.
 * - `platformGroup`: one group of capabilities: numbered label, the pain as the title, a lede on
 *   the far side, then a grid of cards, each a link to the capability's home page, and an
 *   optional capability across the whole row (the Shop).
 * - `platformChecklist`: rows of short points (what follows launch, what is built in everywhere).
 *
 * Every band is a `pf-sec`: a hairline above it and the page's two guide lines down the sides of
 * the content column (styles/land/platform.css). Server components.
 */
import { Check, Clock } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type {
  PlatformCard,
  PlatformChecklistSection,
  PlatformGroupSection,
  PlatformSaysSection,
  PlatformWideCard,
} from "@/lib/marketing/content";

import { MoreLabel } from "../../kit/base";
import { MotionRuntime, motion } from "../../kit/motion";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";
import { Chip, ShopStrip, Tile } from "./parts";

/** The band every overview section sits in. */
function Band({
  id,
  label,
  tight,
  className,
  children,
}: {
  id: string;
  label?: string;
  tight?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      aria-labelledby={label ? undefined : `${id}-heading`}
      className={cn("ld-sec pf-sec", tight && "tight", className)}
      id={id}
    >
      <div className="ld-wrap">{children}</div>
    </section>
  );
}

/** The numbered label over a group's title ("01 · Run the academy"), behind the lime slash. */
function Label({ children }: { children: ReactNode }) {
  return (
    <p className="pf-label">
      <b>{children}</b>
    </p>
  );
}

/** The head of a band: label and title on the reading-start side, the lede on the far side. */
function SplitHead({
  id,
  eyebrow,
  title,
  lede,
}: {
  id: string;
  eyebrow?: string;
  title: string;
  lede?: string;
}) {
  return (
    <header className="pf-split">
      <div className="flex min-w-0 flex-col items-start gap-4">
        {eyebrow ? <Label>{eyebrow}</Label> : null}
        <h2 className="ld-h2" id={`${id}-heading`}>
          {title}
        </h2>
      </div>
      {lede ? <p className="pf-lead">{lede}</p> : null}
    </header>
  );
}

/* ------------------------------------------------------------------------------- statements */

export function PlatformSays({ section }: SectionProps<PlatformSaysSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Band
      className="pf-says-sec"
      id={id}
      label={section.title ?? section.items.map((i) => i.title).join(", ")}
      tight
    >
      {section.note ? <p className="ld-cap pf-note">{section.note}</p> : null}
      <ul className="pf-says" {...motion("stagger")}>
        {section.items.map((s) => (
          <li key={s._key ?? s.title}>
            <b>{s.title}</b>
            <span>{s.body}</span>
          </li>
        ))}
      </ul>
    </Band>
  );
}

/* ----------------------------------------------------------------------------------- groups */

function Card({ card, more }: { card: PlatformCard; more: string }) {
  return (
    <li className="pf-tli">
      <SmartLink className="ld-feat pf-card" href={card.href} icon={false}>
        <span className="pf-top">
          <Tile icon={card.icon} />
          {card.chip ? <Chip chip={card.chip} /> : null}
        </span>
        <h3 className="pf-t">{card.title}</h3>
        <p className="pf-p">{card.body}</p>
        <MoreLabel className="pf-more">{more}</MoreLabel>
      </SmartLink>
    </li>
  );
}

/** A capability across the whole row (the Shop): words on one side, its articles on the other. */
function Wide({ card, more }: { card: PlatformWideCard; more: string }) {
  const inner = (
    <>
      <span className="flex min-w-0 flex-1 flex-col items-start gap-2.5">
        <span className="flex items-center gap-3">
          <Tile icon={card.icon} />
          {card.chip ? <Chip chip={card.chip} /> : null}
        </span>
        <h3 className="pf-t">{card.title}</h3>
        <p className="pf-p pf-wide-p">{card.body}</p>
        {card.href ? <MoreLabel className="pf-more">{more}</MoreLabel> : null}
      </span>
      <ShopStrip className="pf-wide-shop" items={card.items} />
    </>
  );
  return (
    <li className="pf-tli pf-tli-wide">
      {card.href ? (
        <SmartLink className="ld-feat pf-card pf-wide" href={card.href} icon={false}>
          {inner}
        </SmartLink>
      ) : (
        <div className="ld-feat pf-card pf-wide">{inner}</div>
      )}
    </li>
  );
}

export function PlatformGroup({ section }: SectionProps<PlatformGroupSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Band id={id}>
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <ul className="pf-grid" {...motion("stagger")}>
        {section.cards.map((c) => (
          <Card key={c._key ?? c.title} card={c} more={section.moreLabel} />
        ))}
        {section.wide ? <Wide card={section.wide} more={section.moreLabel} /> : null}
      </ul>
    </Band>
  );
}

/* -------------------------------------------------------------------------------- checklist */

export function PlatformChecklist({ section }: SectionProps<PlatformChecklistSection>) {
  const id = section.anchor ?? section._key;
  const Mark = section.mark === "coming" ? Clock : Check;
  return (
    <Band id={id}>
      {section.lede ? (
        <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      ) : (
        <header className="ld-head">
          {section.eyebrow ? <Label>{section.eyebrow}</Label> : null}
          <h2 className="ld-h2" id={`${id}-heading`}>
            {section.title}
          </h2>
        </header>
      )}
      <div {...motion("stagger")}>
        {section.groups.map((g) => (
          <div key={g._key ?? g.title} className="pf-checks">
            <h3>{g.title}</h3>
            <ul>
              {g.items.map((item) => (
                <li key={item}>
                  <Mark
                    aria-hidden="true"
                    className={cn(section.mark === "coming" && "pf-clock")}
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Band>
  );
}
