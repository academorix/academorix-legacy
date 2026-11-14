import { cn } from "@heroui/styles";

import type { TourRowSection } from "@/lib/marketing/content";

import { Eyebrow, More, Section, Title } from "../../kit/base";
import { MediaBlock, ShipChip } from "../land-core";
import type { SectionProps } from "../types";

/**
 * `tourRow` — a part of a product tour: words beside one picture, rows alternating down the page
 * (`flip` puts the picture on the reading-start side). A point that is not shipped carries its own
 * chip. A `sub` row belongs to the row above it: an h3 title in the card size, less space.
 *
 * A cropped detail is drawn no wider than the board drew it (half the 2x capture), so a tall
 * detail (the pickup check) does not fill the whole column; a browser fills the column.
 */
export function TourRow({ section, site }: SectionProps<TourRowSection>) {
  const id = section.anchor ?? section._key;
  const hasMedia = Boolean(section.shot || section.photo);
  const detail = section.shot && !section.photo && section.shot.frame === "detail";
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div className={cn(hasMedia ? "ld-frow" : "ld-narrow", hasMedia && section.flip && "flip")}>
        <div className="ld-ftext">
          {section.eyebrow || section.status ? (
            <div className="flex flex-wrap items-center gap-3">
              {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
              <ShipChip settings={site.settings} status={section.status} />
            </div>
          ) : null}
          {section.sub ? (
            <h3 className="ld-h3" id={`${id}-heading`}>
              {section.title}
            </h3>
          ) : (
            <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
              {section.title}
            </Title>
          )}
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          {section.body ? <p className="ld-body text-muted">{section.body}</p> : null}
          {section.points?.length ? (
            <ul className="ld-checks">
              {section.points.map((p) => (
                <li key={p.text}>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {p.text}
                    <ShipChip settings={site.settings} status={p.status} />
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </div>
        {hasMedia ? (
          <div
            className="mx-auto w-full min-w-0"
            style={detail && section.shot ? { maxWidth: `${section.shot.width / 2}px` } : undefined}
          >
            <MediaBlock locale={site.locale} media={section} settings={site.settings} />
          </div>
        ) : null}
      </div>
    </Section>
  );
}
