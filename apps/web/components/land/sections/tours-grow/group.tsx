import { cn } from "@heroui/styles";

import type { GrowGroupSection, GrowRow, GrowShotSpan } from "@/lib/marketing/content";

import { Checks, Eyebrow, More, Section, Title } from "../../kit/base";
import { Shot } from "../../kit/shot";
import { MediaBlock, ShipChip } from "../land-core";
import type { SectionProps, SiteContext } from "../types";
import { Footnote, Notice } from "./parts";

/** How wide a shot sits in the strip: a 6-column grid on a wide screen, full width below 900. */
const SPAN: Record<GrowShotSpan, string> = {
  third: "min-[900px]:col-span-2",
  half: "min-[900px]:col-span-3",
  twoThirds: "min-[900px]:col-span-4",
  full: "min-[900px]:col-span-6",
};

/** The drawn width of a shot in the strip, for `next/image`. */
const SIZES: Record<GrowShotSpan, string> = {
  third: "(max-width: 899px) 92vw, 400px",
  half: "(max-width: 899px) 92vw, 600px",
  twoThirds: "(max-width: 899px) 92vw, 800px",
  full: "(max-width: 1279px) 92vw, 1200px",
};

/** One row of a part: words on one side, the picture on the other (`flip` swaps them). */
function Row({ row, site, headingId }: { row: GrowRow; site: SiteContext; headingId: string }) {
  const hasMedia = Boolean(row.shot || row.photo);
  return (
    <div
      className={cn(
        "scroll-mt-(--ld-header-h)",
        hasMedia ? "ld-frow" : "max-w-3xl",
        hasMedia && row.flip && "flip",
      )}
      id={row.anchor}
    >
      <div className="ld-ftext">
        {row.eyebrow || row.status ? (
          <div className="flex flex-wrap items-center gap-3">
            {row.eyebrow ? <Eyebrow>{row.eyebrow}</Eyebrow> : null}
            <ShipChip settings={site.settings} status={row.status} />
          </div>
        ) : null}
        <Title as="h3" id={headingId} mark={row.titleMark} size="h2">
          {row.title}
        </Title>
        {row.body ? <p className="ld-body text-muted">{row.body}</p> : null}
        {row.checks?.length ? <Checks className="ld-small" items={row.checks} /> : null}
        <Notice notice={row.notice} />
        {row.link ? <More href={row.link.href}>{row.link.label}</More> : null}
      </div>
      {hasMedia ? (
        <MediaBlock
          className={cn(
            // A tall detail (a panel, an answer) is drawn at its own width, not the column's.
            row.shot?.frame === "detail" &&
              !row.photo &&
              row.shot.height > row.shot.width &&
              "mx-auto w-full max-w-[560px]",
          )}
          locale={site.locale}
          media={row}
          settings={site.settings}
        />
      ) : null}
    </div>
  );
}

/**
 * `growGroup` — one part of a tour: a head (a status chip above the title for a part that is not
 * shipped), rows of words beside a shot, a strip of shots and a footnote.
 */
export function GrowGroup({ section, site }: SectionProps<GrowGroupSection>) {
  const id = section.anchor ?? section._key;
  const hasHead = Boolean(section.title || section.eyebrow || section.lede || section.status);
  return (
    <section
      aria-labelledby={section.title ? `${id}-heading` : undefined}
      className={cn(
        "ld-sec",
        section.tone === "muted" && "alt",
        section.tone === "night" && "dark ld-band",
      )}
      id={id}
    >
      <div className="ld-wrap">
        {hasHead ? (
          <header className="ld-head">
            {section.status || section.eyebrow ? (
              <div className="flex flex-wrap items-center gap-3">
                <ShipChip settings={site.settings} status={section.status} />
                {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
              </div>
            ) : null}
            {section.title ? (
              <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
                {section.title}
              </Title>
            ) : null}
            {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          </header>
        ) : null}
        {section.rows?.length ? (
          <div className="flex flex-col gap-(--ld-sec)">
            {section.rows.map((r, i) => (
              <Row key={r.title} headingId={`${id}-row-${i}`} row={r} site={site} />
            ))}
          </div>
        ) : null}
        {section.shots?.length ? (
          <div
            className={cn(
              "grid grid-cols-1 gap-6 min-[900px]:grid-cols-6",
              section.rows?.length && "mt-(--ld-sec)",
            )}
          >
            {section.shots.map((s) => (
              <div key={s.shot.src} className={cn("min-w-0", SPAN[s.variant ?? "full"])}>
                <Shot
                  shot={s.shot}
                  sizes={SIZES[s.variant ?? "full"]}
                  words={site.settings.land.status}
                />
              </div>
            ))}
          </div>
        ) : null}
        <Footnote className="mt-8">{section.note}</Footnote>
        {section.link ? (
          <More className="mt-6" href={section.link.href}>
            {section.link.label}
          </More>
        ) : null}
      </div>
    </section>
  );
}
