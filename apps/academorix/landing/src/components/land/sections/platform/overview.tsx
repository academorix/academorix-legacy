/**
 * The `/product` overview (LandProductOverview boards, canvas v43), under its own hero (`./hero`):
 *
 * - `platformSays`: the sample-data caption, then three statements in display type, each over a
 *   hairline.
 * - `platformGroup`: one group of capabilities: numbered label, the pain as the title, a lede on
 *   the far side, then a grid of cards, each a link to the capability's home page, and an
 *   optional capability across the whole row (the Shop).
 * - `platformChecklist`: rows of short points (what follows launch, what is built in everywhere), or
 *   with `layout: "proof"` the redesign's proof strip: three ruled columns, no cards.
 *
 * Every band is a `pf-sec`: a hairline above it and the page's two guide lines down the sides of
 * the content column (src/styles/land/platform.css). Server components.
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
} from "@/src/constants/marketing/content";

import { MoreLabel, Section } from "#components/land/kit/base";
import { motion } from "#components/land/kit/motion";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";
import { Chip, ShopStrip, Tile } from "./parts";

/** The numbered label over a group's title ("01 · Run the academy"), behind the lime slash. */
export function Label({ children }: { children: ReactNode }) {
  return (
    <p className="pf-label">
      <b>{children}</b>
    </p>
  );
}

/** The head of a band: label and title on the reading-start side, the lede on the far side. */
export function SplitHead({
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
    <Section
      bare
      className="pf-says-sec"
      head={false}
      id={id}
      kind="pf-sec"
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
    </Section>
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
    <Section bare head={false} id={id} kind="pf-sec" labelledBy={`${id}-heading`}>
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <ul className="pf-grid" {...motion("stagger")}>
        {section.cards.map((c) => (
          <Card key={c._key ?? c.title} card={c} more={section.moreLabel} />
        ))}
        {section.wide ? <Wide card={section.wide} more={section.moreLabel} /> : null}
      </ul>
    </Section>
  );
}

/* -------------------------------------------------------------------------------- checklist */

/**
 * The proof strip (`layout: "proof"`, ACA-2306): three columns between hairlines, each row's name in
 * display type over its points, no cards. The columns rise 60 ms apart once in view.
 */
function Proof({ section, id }: { section: PlatformChecklistSection; id: string }) {
  return (
    <Section bare head={false} id={id} kind="pf-sec" labelledBy={`${id}-heading`}>
      <header className="ld-head">
        {section.eyebrow ? <Label>{section.eyebrow}</Label> : null}
        <h2 className="ld-h2" id={`${id}-heading`}>
          {section.title}
        </h2>
      </header>
      <div className="pf-proof" {...motion("stagger")}>
        {section.groups.map((g) => (
          <div key={g._key ?? g.title} className="pf-proof-col">
            <h3>{g.title}</h3>
            <ul>
              {g.items.map((item) => (
                <li key={item}>
                  <Check aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}

export function PlatformChecklist({ section }: SectionProps<PlatformChecklistSection>) {
  const id = section.anchor ?? section._key;
  if (section.layout === "proof") return <Proof id={id} section={section} />;
  const Mark = section.mark === "coming" ? Clock : Check;
  return (
    <Section bare head={false} id={id} kind="pf-sec" labelledBy={`${id}-heading`}>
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
    </Section>
  );
}
