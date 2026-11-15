/**
 * Small parts of the capability template (board LandModuleTemplate / LandSectionCraft): the slashed
 * section label, a title with its marked words, the points with their chips, a picture captured
 * from the board, a figure with its caption and the hairline column guides. Server components.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";

import { LiveShot, liveShotKey } from "../../kit/live-shot";
import type { ReactNode } from "react";

import type {
  ModuleCheck,
  ModuleFigure,
  ModuleMarkStyle,
  ProductShot,
  SiteSettingsDoc,
} from "@/lib/marketing/content";

import { Status } from "../../kit/base";

/** The section's anchor id, offset under the sticky header and the product bar. */
export const ANCHOR_CLASS = "mod-anchor";

/** The small label over a title: a slanted bar, the words, and a muted note behind a dot. */
export function Label({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <p className="mod-label">
      <b>{children}</b>
      {note ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{note}</span>
        </>
      ) : null}
    </p>
  );
}

/** `title` with `mark` painted as mark-coloured letters (`ink`) or on the lime slab (`slab`). */
export function MarkTitle({
  title,
  mark,
  style = "ink",
}: {
  title: string;
  mark?: string;
  style?: ModuleMarkStyle;
}) {
  const i = mark ? title.indexOf(mark) : -1;
  if (!mark || i < 0) return title;
  return (
    <>
      {title.slice(0, i)}
      <span className={style === "slab" ? "ld-hl" : "text-mark"}>{mark}</span>
      {title.slice(i + mark.length)}
    </>
  );
}

/** A provider named on a point: its name on a neutral tile ("works with", never an endorsement). */
export function ProviderTile({ name }: { name: string }) {
  return <span className="mod-logo">{name}</span>;
}

/** One point: a slash (or a check), the words and their chips. */
export function CheckItem({
  item,
  settings,
  marker = "slash",
}: {
  item: ModuleCheck;
  settings: SiteSettingsDoc;
  marker?: "slash" | "check";
}) {
  return (
    <li className={cn(marker === "check" && "is-check")}>
      {marker === "check" ? <Check aria-hidden="true" className="mod-tick" /> : null}
      <span className="mod-check-t">
        <span>{item.text}</span>
        {item.logos?.map((l) => (
          <ProviderTile key={l} name={l} />
        ))}
        {item.plan ? <Status kind="module">{item.plan}</Status> : null}
        {item.status === "coming" ? (
          <Status kind="coming">{settings.land.status.coming}</Status>
        ) : null}
      </span>
    </li>
  );
}

export function CheckList({
  items,
  settings,
  marker,
  className,
}: {
  items: readonly ModuleCheck[];
  settings: SiteSettingsDoc;
  marker?: "slash" | "check";
  className?: string;
}) {
  return (
    <ul className={cn("mod-checks", className)}>
      {items.map((it) => (
        <CheckItem key={it.text} item={it} marker={marker} settings={settings} />
      ))}
    </ul>
  );
}

/**
 * A picture captured from the board (the screen as the board crops it, in its tray). The box is
 * reserved by the picture's own width and height, so nothing moves while it loads.
 */
export function Pic({
  shot,
  sizes,
  priority,
  className,
  fill,
}: {
  shot: ProductShot;
  sizes: string;
  priority?: boolean;
  className?: string;
  /** Cover a box the parent sizes (a case card's screen side). */
  fill?: boolean;
}) {
  // Drawn live (HTML) when the screen's markup was captured with it; the picture is the fallback.
  const live = fill ? null : liveShotKey(shot.src);
  if (live)
    return (
      <LiveShot alt={shot.alt} className={cn("w-full", className)} name={live} theme={shot.theme} />
    );
  return (
    <Image
      alt={shot.alt}
      className={cn(
        fill ? "size-full object-cover object-[0_0] rtl:object-[100%_0]" : "block h-auto w-full",
        className,
      )}
      height={shot.height}
      priority={priority}
      sizes={sizes}
      src={shot.src}
      width={shot.width}
    />
  );
}

/** A framed screen in its tray, with the caption under it. */
export function Figure({
  figure,
  settings,
  sizes,
}: {
  figure: ModuleFigure;
  settings: SiteSettingsDoc;
  sizes: string;
}) {
  const st = figure.status && figure.status !== "shipped" ? figure.status : null;
  return (
    <figure
      className={cn(
        "mod-figure",
        figure.anchor && ANCHOR_CLASS,
        figure.phoneHide && "max-md:hidden",
      )}
      id={figure.anchor}
    >
      <div className="mod-tray">
        <Pic shot={figure.shot} sizes={sizes} />
      </div>
      {figure.title || figure.body ? (
        <figcaption>
          {figure.title ? (
            <span className="mod-figure-t">
              <b>{figure.title}</b>
              {figure.plan ? <Status kind="module">{figure.plan}</Status> : null}
              {st ? <Status kind={st}>{settings.land.status[st]}</Status> : null}
            </span>
          ) : null}
          {figure.body ? <span className="mod-figure-b">{figure.body}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}

/** Hairline column guides behind a band: the wrap's edges and its thirds (or a 5 to 7 split). */
export function Guides({ split }: { split?: boolean }) {
  return (
    <span aria-hidden="true" className={cn("mod-guides", split && "is-split")}>
      <i />
      <i />
      {split ? null : <i />}
      <i />
    </span>
  );
}
