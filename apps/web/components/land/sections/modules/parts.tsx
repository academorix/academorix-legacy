/**
 * Small parts of the capability template (board LandModuleTemplate / LandSectionCraft): the slashed
 * section label, a title with its marked words, the points with their chips, a picture captured
 * from the board, a figure with its caption and the hairline column guides. Server components.
 *
 * Motion (PAGE-TYPES 8 and 13), built in here so every page of the template inherits it: a screen
 * (`Scene`, and so every `Figure`) wipes in behind the speed bars once and, when it is one of the
 * template's own screens (`/shots/modules/…`), plays its one live moment while it is the screen most
 * in view (`styles/land/modules.css`, one `.mm-<shot name>` rule set per captured screen).
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";

import { BrowserFrame } from "../../kit/frames";
import { Kanban } from "../../kit/kanban";
import { holoLayers, type ShotHolo } from "../../kit/holo-shot";
import { LiveShot, liveShotKey } from "../../kit/live-shot";
import { frameFloor, phoneFloor } from "../../kit/live-shot-fit";
import type { ReactNode } from "react";

import type {
  KanbanBoard,
  ModuleCheck,
  ModuleFigure,
  ModuleMarkStyle,
  ProductShot,
  SiteSettingsDoc,
} from "@/lib/marketing/content";

import { Status } from "../../kit/base";
import { providerMarkFor } from "../../kit/provider";
import { ProviderName } from "../trust/provider-name";
import { type MotionToken, Wipe } from "../../kit/motion";

/** The section's anchor id, offset under the sticky header and the product bar. */
export const ANCHOR_CLASS = "mod-anchor";

/**
 * The name of a screen's live moment: the picture's file name for a screen of the template's own
 * pages (`/shots/modules/schedule-hero.webp` -> `schedule-hero`), `null` for a screen of another
 * area (its own stylesheet writes its moment).
 */
export function momentName(src: string): string | null {
  const m = /^\/shots\/modules\/([a-z0-9-]+)\.(?:webp|png|jpe?g)$/.exec(src);
  return m ? m[1] : null;
}

/** The class that scopes a screen's moment rules: `mm-schedule-hero`. */
export const momentClass = (src: string): string | undefined => {
  const n = momentName(src);
  return n ? `mm-${n}` : undefined;
};

/**
 * A screen of the template: a captured picture (drawn live) that wipes in behind the speed bars
 * once and then plays its one live moment while it is the screen most in view. `bg` is the colour
 * behind the screen (the wipe's tail); by default the band's own (`--mod-ground`). The box and the
 * picture inside are `Pic`'s, so nothing moves around it.
 */
export function Scene({
  shot,
  sizes,
  priority,
  className,
  bg = "var(--mod-ground, var(--background))",
  delay,
  live = true,
  fill,
  holo,
  theme,
  cropped,
}: {
  shot: ProductShot;
  sizes: string;
  priority?: boolean;
  className?: string;
  bg?: string;
  /** Start the wipe after this many milliseconds. */
  delay?: number;
  /** Take part in the one-live-moment-at-a-time rule (default: a screen of the template's own pages). */
  live?: boolean;
  fill?: boolean;
  /** Holo cards in place of the screen's flat cards (`Pic`). */
  holo?: ShotHolo;
  /** The screen's theme, over the one it was captured in (`Pic`). */
  theme?: FrameTheme;
  /** Re-cropped, never shrunk past the frame floor (`Pic`). */
  cropped?: boolean;
}) {
  const mm = momentClass(shot.src);
  const also: MotionToken[] = live && mm ? ["live"] : [];
  return (
    <Wipe also={also} bg={bg} className={cn(className, live && mm)} delay={delay}>
      <Pic
        cropped={cropped}
        fill={fill}
        holo={holo}
        priority={priority}
        shot={shot}
        sizes={sizes}
        theme={theme}
      />
    </Wipe>
  );
}

/** A frame's theme where it differs from the band around it. */
export type FrameTheme = "light" | "dark";

/**
 * The theme of a frame in a band of `tone`: on the page's inverse stage (Night on a light page, Paper
 * on a dark one) a product frame stays light (PAGE-TYPES 18, "Product frames stay light in both
 * themes"); elsewhere it keeps its own.
 */
export const frameThemeFor = (tone: string | undefined): FrameTheme | undefined =>
  tone === "night" ? "light" : undefined;

/**
 * A screen drawn as the console's kanban (kit/kanban.tsx): the same wipe-in as a captured screen,
 * the board's own glide after it. `uid` keeps the board's ids unique on the page.
 */
export function BoardScene({
  board,
  uid,
  className,
  bg = "var(--mod-ground, var(--background))",
  delay,
  variant = "tray",
}: {
  board: KanbanBoard;
  uid: string;
  className?: string;
  bg?: string;
  delay?: number;
  variant?: "scene" | "tray";
}) {
  return (
    <Wipe bg={bg} className={className} delay={delay}>
      {variant === "scene" ? (
        // the page's own screen: the console's window, cut by the hero's bottom edge
        <BrowserFrame flush="b" tray>
          <Kanban board={board} uid={uid} variant="scene" />
        </BrowserFrame>
      ) : (
        <Kanban board={board} uid={uid} variant="tray" />
      )}
    </Wipe>
  );
}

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
  look = "ink",
}: {
  title: string;
  mark?: string;
  look?: ModuleMarkStyle;
}) {
  const i = mark ? title.indexOf(mark) : -1;
  if (!mark || i < 0) return title;
  return (
    <>
      {title.slice(0, i)}
      <span className={look === "slab" ? "ld-hl" : "text-mark"}>{mark}</span>
      {title.slice(i + mark.length)}
    </>
  );
}

/**
 * A provider named on a point ("works with", never an endorsement). Its official mark and name on
 * a neutral tile where the approved set has one (kit/provider-marks.ts); where it has none the
 * name is plain text in the body face, never a typed word posing as a logo.
 */
export function ProviderTile({ name }: { name: string }) {
  if (providerMarkFor(name)) return <ProviderName name={name} small />;
  return <span className="mod-logo-t">{name}</span>;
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
 * reserved by the picture's own width and height, so nothing moves while it loads. With `holo` a live
 * screen whose flat cards have spots (kit/holo-shot) shows the app's holo cards in their place.
 */
export function Pic({
  shot,
  sizes,
  priority,
  className,
  fill,
  holo,
  theme,
  cropped,
}: {
  shot: ProductShot;
  sizes: string;
  priority?: boolean;
  className?: string;
  /** Cover a box the parent sizes (a case card's screen side). */
  fill?: boolean;
  /** Holo cards in place of the screen's flat cards (kit/holo-shot). */
  holo?: ShotHolo;
  /** The screen's theme, over the document's and the capture's (a light frame on the inverse stage). */
  theme?: FrameTheme;
  /**
   * Re-cropped, never shrunk (PAGE-TYPES 7.2 and 7.6): the screen keeps the frame floor's scale
   * (kit/live-shot-fit `frameFloor`) and its box cuts it at the inline end and the foot; a screen
   * that stands whole in its panel shrinks whole on a tablet or desktop and keeps its phone floor on
   * a phone, where its box scrolls sideways (`phoneFloor`, round 7c).
   */
  cropped?: boolean;
}) {
  // Drawn live (HTML) when the screen's markup was captured with it; the picture is the fallback.
  const live = fill ? null : liveShotKey(shot.src);
  if (live)
    return (
      <LiveShot
        alt={shot.alt}
        className={cn("w-full", className)}
        floor={cropped ? frameFloor(live) : undefined}
        layers={holo ? holoLayers(live, holo) : undefined}
        name={live}
        phoneFloor={cropped ? phoneFloor(live) : undefined}
        theme={theme ?? shot.theme}
      />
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

/**
 * A figure card (PAGE-TYPES 21.1): the framed screen in the card's picture area, standing on the card
 * body, and the caption inside the card under it (styles/land/modules.css, "figure cards"). The
 * screen is re-cropped, never shrunk past the frame floor (`Pic`); on the inverse stage it stays light
 * (`theme`).
 */
export function Figure({
  figure,
  settings,
  sizes,
  delay,
  uid,
  theme,
}: {
  figure: ModuleFigure;
  /** Unique id prefix of the figure on its page (the board's ids). */
  uid?: string;
  settings: SiteSettingsDoc;
  sizes: string;
  /** Start the screen's wipe after this many milliseconds (figures of one row arrive 80 ms apart). */
  delay?: number;
  /** The screen's theme where the band asks for one (`frameThemeFor`). */
  theme?: FrameTheme;
}) {
  const st = figure.status && figure.status !== "shipped" ? figure.status : null;
  return (
    <figure
      // every figure shows on phones too (ACA-2291: a phone loses nothing); `phoneHide` is not read
      className={cn(
        "mod-figure",
        (figure.title || figure.body) && "has-cap",
        figure.anchor && ANCHOR_CLASS,
      )}
      id={figure.anchor}
    >
      {figure.board ? (
        // the board adapts to the phone itself (one column at a time): no second crop
        <BoardScene
          board={figure.board}
          className="mod-tray"
          delay={delay}
          uid={uid ?? figure.anchor ?? "kb"}
        />
      ) : (
        <Scene
          className={cn("mod-tray", figure.phoneShot && "max-md:hidden")}
          cropped
          delay={delay}
          shot={figure.shot}
          sizes={sizes}
          theme={theme}
        />
      )}
      {figure.phoneShot && !figure.board ? (
        <Scene
          className="mod-tray md:hidden"
          cropped
          delay={delay}
          shot={figure.phoneShot}
          sizes="94vw"
          theme={theme}
        />
      ) : null}
      {figure.title || figure.body ? (
        <figcaption>
          {figure.title ? (
            <span className="mod-figure-t">
              <b>{figure.title}</b>
              {figure.plan ? <Status kind="module">{figure.plan}</Status> : null}
              {st ? (
                <Status kind={st}>{figure.statusLabel ?? settings.land.status[st]}</Status>
              ) : null}
            </span>
          ) : null}
          {figure.body ? <span className="mod-figure-b">{figure.body}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}

/**
 * Hairline column guides behind a band. The capability template no longer draws them (PAGE-TYPES
 * 17 and 20: no rule lines down a page); the tours area still imports this.
 */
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
