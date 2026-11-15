/**
 * Small parts the "tours-grow" sections share, built on the capability template's own parts and
 * classes (`../modules/parts`, styles/land/modules.css) so the pages read as one family: the band
 * with its anchor offset, the head (label, chip, title, lede), a status chip in the page's words
 * and a provider tile. Server components.
 */
import { cn } from "@heroui/styles";
import type { ComponentProps, ReactNode } from "react";

import type { GrowTile, SectionBase, ShipStatus, SiteSettingsDoc } from "@/lib/marketing/content";

import { Status } from "../../kit/base";
import { LiveMoment } from "../../kit/motion";
import { PROVIDER_MARKS } from "../integrations/marks";
import { ProviderTile } from "../integrations/provider-mark";
import { ANCHOR_CLASS, MarkTitle, Pic } from "../modules/parts";

const TONE: Record<string, string> = { default: "", muted: "alt", night: "dark ld-band" };

/** A chip in the page's words, or nothing for a shipped part. */
export function Chip({
  status,
  settings,
  className,
}: {
  status?: ShipStatus;
  settings: SiteSettingsDoc;
  className?: string;
}) {
  if (!status || status === "shipped") return null;
  return (
    <Status className={className} kind={status}>
      {settings.land.status[status]}
    </Status>
  );
}

/** The section's id: its product-bar anchor, or its key. */
export const sectionId = (section: SectionBase) => section.anchor ?? section._key;

/** The template's band: anchor offset under the header and the product bar, tone, hairline above. */
export function Band({
  section,
  className,
  wrapClassName,
  label,
  children,
}: {
  section: SectionBase;
  className?: string;
  wrapClassName?: string;
  /** Accessible name when the section has no title. */
  label?: string;
  children: ReactNode;
}) {
  const id = sectionId(section);
  return (
    <section
      aria-label={section.title ? undefined : label}
      aria-labelledby={section.title ? `${id}-heading` : undefined}
      className={cn(
        "ld-sec mod-sec tg-sec",
        ANCHOR_CLASS,
        TONE[section.tone ?? "default"],
        className,
      )}
      id={id}
    >
      <div className={cn("ld-wrap relative", wrapClassName)}>{children}</div>
    </section>
  );
}

/** The slashed label, with a chip after it when the part is not shipped. */
export function GrowLabel({
  children,
  note,
  status,
  settings,
}: {
  children?: ReactNode;
  note?: string;
  status?: ShipStatus;
  settings: SiteSettingsDoc;
}) {
  if (!children) return null;
  return (
    <p className="mod-label">
      <b>{children}</b>
      {note ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{note}</span>
        </>
      ) : null}
      <Chip settings={settings} status={status} />
    </p>
  );
}

/** The section's h2 with its marked words. */
export function GrowH2({ section, className }: { section: SectionBase; className?: string }) {
  if (!section.title) return null;
  return (
    <h2 className={cn("ld-h2", className)} id={`${sectionId(section)}-heading`}>
      <MarkTitle mark={section.titleMark} title={section.title} />
    </h2>
  );
}

/** Label, title and lede stacked (`stack`), or the lede on the far side (`split`). */
export function GrowHead({
  section,
  settings,
  layout = "stack",
  status,
  after,
  className,
}: {
  section: SectionBase;
  settings: SiteSettingsDoc;
  layout?: "split" | "stack";
  status?: ShipStatus;
  after?: ReactNode;
  className?: string;
}) {
  const label = (
    <GrowLabel settings={settings} status={status}>
      {section.eyebrow}
    </GrowLabel>
  );
  if (layout === "split")
    return (
      <header className={cn("mod-head is-split", className)}>
        <div className="flex flex-col gap-4">
          {label}
          <GrowH2 section={section} />
        </div>
        {section.lede || after ? (
          <div className="flex flex-col gap-4">
            {section.lede ? <p className="mod-lede text-muted">{section.lede}</p> : null}
            {after}
          </div>
        ) : null}
      </header>
    );
  return (
    <header className={cn("mod-head is-stack", className)}>
      {label}
      <GrowH2 section={section} />
      {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
      {after}
    </header>
  );
}

/** A provider's name → its slug in the shared mark set (integrations/marks.ts). */
const markOf = (name: string) =>
  PROVIDER_MARKS[name.toLowerCase().replaceAll(" ", "-")] ?? undefined;

/**
 * A provider named by the product: its mark (the integrations directory's open-licensed set; a
 * name's first letter where no approved mark exists) and its name, "works with", never an
 * endorsement. `size="sm"` is the round chip of a works-with row.
 */
export function Tile({
  tile,
  settings,
  size = "md",
}: {
  tile: GrowTile;
  settings: SiteSettingsDoc;
  size?: "sm" | "md";
}) {
  return (
    <span className={cn("tg-tile", size === "sm" && "is-sm", tile.coming && "is-coming")}>
      <ProviderTile
        className="tg-tile-i"
        entry={{ name: tile.name, mark: markOf(tile.name) }}
        size="xs"
      />
      <span className="tg-tile-n">{tile.name}</span>
      {tile.coming ? <Chip settings={settings} status="coming" /> : null}
    </span>
  );
}

/**
 * A captured screen with its one live moment: the loop (4 to 6 s) plays only while this is the
 * screen most in view and the tab is visible; `styles/land/tours-grow.css` writes the moment as
 * `[data-live] .axl .<board class>` rules. The box and the picture inside are the template's `Pic`,
 * so nothing moves around it.
 */
export function LivePic({
  shot,
  sizes,
  priority,
  duration,
  className,
}: {
  shot: ComponentProps<typeof Pic>["shot"];
  sizes: string;
  priority?: boolean;
  duration?: number;
  className?: string;
}) {
  return (
    <LiveMoment className={className} duration={duration}>
      <Pic priority={priority} shot={shot} sizes={sizes} />
    </LiveMoment>
  );
}
