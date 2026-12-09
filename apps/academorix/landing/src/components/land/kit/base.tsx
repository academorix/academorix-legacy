/**
 * The marketing kit: the parts every public page is made of, drawn with the `ld-*` classes of
 * `src/styles/land.css` (the design canvas's `land.css`, made responsive). Server components: no state.
 *
 * - `Section` is the frame of one page-builder section (anchor, tone, head).
 * - `Head` is eyebrow + title + lede; `Marked` paints the title's one highlighted word on a lime slab.
 * - `Bars`, `Slab`, `Rule` are the brand's lean: speed bars and slanted blocks behind a hero.
 * - `Checks`, `Picto`, `Status`, `Chip`, `More`, `Cap` are the small parts.
 *
 * Buttons are `Cta` (./cta), shots `Shot` (./shot), photos `Photo` (./photo), questions `Faq` (./faq).
 */
import {
  ArrowRight,
  CircleCheck,
  CircleXmark,
  Clock,
  Flask,
  Hourglass,
  Lock,
  Pause,
  Play,
} from "@gravity-ui/icons";
import type { PictogramName } from "@academorix/brand/pictograms";
import { cn } from "@heroui/styles";
import type { ComponentType, ElementType, ReactNode, SVGProps } from "react";

import type { IconKey, SectionBase, Tone } from "@/src/constants/marketing/content";

import { Icon } from "../brand/icon";
import { Pictogram } from "../brand/pictogram";
import { isExternal } from "./link-host";
import { ExternalMark, SiteLink } from "./link";
import { splitMark } from "@/src/functions/marketing/mark-split.function";

/* ------------------------------------------------------------------------------------- type */

/** `title` with its `mark` word on the lime slab (`.ld-hl`). The mark must be a substring. */
export function Marked({ title, mark }: { title: string; mark?: string }) {
  // an Arabic mark that starts or ends inside a word takes the whole word (ACA-2822)
  const m = splitMark(title, mark);
  if (!m) return title;
  return (
    <>
      {m.before}
      <span className="ld-hl">{m.mark}</span>
      {m.after}
    </>
  );
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("ld-eyebrow", className)}>{children}</p>;
}

/** Which step of the display scale a title takes. `hero` is used once per page. */
export type TitleSize = "hero" | "display" | "h1" | "h2" | "h3";
const TITLE_CLASS: Record<TitleSize, string> = {
  hero: "ld-hero-t",
  display: "ld-display",
  h1: "ld-h1",
  h2: "ld-h2",
  h3: "ld-h3",
};

export function Title({
  as: Tag = "h2",
  size = "h2",
  mark,
  children,
  className,
  id,
}: {
  as?: "h1" | "h2" | "h3" | "h4" | "p";
  size?: TitleSize;
  /** The one word painted on the lime slab; `children` must then be the plain title string. */
  mark?: string;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  // a title with its marked word sweeps the lime slab in once it comes into view, on every page
  // (ACA-2302, the marker sweep of kit/motion); a hero's first window shows it settled
  const marked = typeof children === "string" && !!mark && children.includes(mark);
  return (
    <Tag
      className={cn(TITLE_CLASS[size], className)}
      data-motion={marked ? "mark" : undefined}
      id={id}
    >
      {typeof children === "string" ? <Marked mark={mark} title={children} /> : children}
    </Tag>
  );
}

/** Eyebrow, title and lede of a section. */
export function Head({
  eyebrow,
  title,
  mark,
  lede,
  size = "h2",
  as = "h2",
  id,
  center,
  className,
  children,
}: {
  eyebrow?: string;
  title?: string;
  mark?: string;
  lede?: string;
  size?: TitleSize;
  as?: "h1" | "h2" | "h3";
  /** id of the heading (the section's `aria-labelledby`). */
  id?: string;
  center?: boolean;
  className?: string;
  /** Extra lines under the lede (a note, a chip). */
  children?: ReactNode;
}) {
  if (!title && !eyebrow && !lede && !children) return null;
  return (
    <header className={cn("ld-head", center && "center", className)}>
      {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
      {title ? (
        <Title as={as} id={id} mark={mark} size={size}>
          {title}
        </Title>
      ) : null}
      {lede ? <p className="ld-lead text-muted">{lede}</p> : null}
      {children}
    </header>
  );
}

/* ---------------------------------------------------------------------------------- section */

const TONE_CLASS: Record<Tone, string> = {
  default: "",
  muted: "alt",
  night: "dark ld-band",
};

/**
 * The frame of one section: anchor, tone, gutter, the 1200 wrap and (when the section has a
 * title) its head. `section` is the Sanity section's shared fields; pass `head={false}` to draw
 * the head yourself.
 */
export function Section({
  section,
  id,
  tone,
  tight,
  flushTop,
  narrow,
  stage,
  head = true,
  headSize,
  headCenter,
  headAside,
  kind,
  label,
  labelledBy,
  ownHead,
  bare,
  before,
  nightFrame,
  className,
  wrapClassName,
  wrapKind,
  children,
}: {
  section?: SectionBase;
  /** Anchor when there is no `section` (or to override it). */
  id?: string;
  tone?: Tone;
  /** A section that follows a related one: less space above and below. */
  tight?: boolean;
  flushTop?: boolean;
  /** 960 wide instead of 1200 (forms, questions). */
  narrow?: boolean;
  /** Marks the section as the page's picture band (PAGE-TYPES 18): `data-ld-stage="picture"`. */
  stage?: "picture";
  head?: boolean;
  headSize?: TitleSize;
  headCenter?: boolean;
  /** Sits on the far side of the head on wide screens (a toggle, a "see all" button). */
  headAside?: ReactNode;
  /** Template classes that sit right after `ld-sec`, before the tone (`mod-sec mod-anchor`). */
  kind?: string;
  /** `aria-label` of a section with no visible title; with `ownHead` only when `section.title` is empty. */
  label?: string;
  /** `aria-labelledby` as it is (the caller draws a heading with that id), for a section drawn with `head={false}`. */
  labelledBy?: string;
  /**
   * The caller draws the title itself (`head={false}`) with the id `<anchor>-heading`: the section is
   * named by it when `section.title` is set, by `label` otherwise.
   */
  ownHead?: boolean;
  /**
   * The children are the wrap's only child: no head slot beside them (a section drawn with
   * `head={false}`; the element tree, which the page also sends to the browser, stays that of a
   * plain wrap).
   */
  bare?: boolean;
  /** Drawn first inside the section, before the wrap (a strip of guides). */
  before?: ReactNode;
  /** The frame a night section is drawn in instead of the tone classes (the page's inverse stage). */
  nightFrame?: ElementType;
  className?: string;
  wrapClassName?: string;
  /** Template classes that sit right after the wrap's `ld-wrap` / `ld-narrow` (`relative`). */
  wrapKind?: string;
  children?: ReactNode;
}) {
  const anchor = id ?? section?.anchor ?? section?._key;
  const headingId = anchor ? `${anchor}-heading` : undefined;
  const hasHead = head && Boolean(section?.title || section?.eyebrow || section?.lede);
  const headEl = hasHead ? (
    <Head
      center={headCenter}
      eyebrow={section?.eyebrow}
      id={section?.title ? headingId : undefined}
      lede={section?.lede}
      mark={section?.titleMark}
      size={headSize}
      title={section?.title}
    />
  ) : null;
  const toneKey = tone ?? section?.tone ?? "default";
  const Frame: ElementType = nightFrame && toneKey === "night" ? nightFrame : "section";
  const titled = Boolean(section?.title);
  const wrapClass = cn(narrow ? "ld-narrow" : "ld-wrap", wrapKind, wrapClassName);
  const wrap = bare ? (
    <div className={wrapClass}>{children}</div>
  ) : (
    <div className={wrapClass}>
      {headEl && headAside ? (
        <div className="ld-head-row">
          {headEl}
          {headAside}
        </div>
      ) : (
        headEl
      )}
      {children}
    </div>
  );
  return (
    <Frame
      aria-label={ownHead && titled ? undefined : label}
      aria-labelledby={
        labelledBy ??
        (ownHead
          ? titled
            ? headingId
            : undefined
          : hasHead && section?.title
            ? headingId
            : undefined)
      }
      className={cn(
        "ld-sec",
        kind,
        tight && "tight",
        flushTop && "flush-top",
        Frame === "section" ? TONE_CLASS[toneKey] : undefined,
        className,
      )}
      {...(Frame === "section" ? { "data-ld-stage": stage } : {})}
      // the tone the top stack's glass reads over this section (shell/top-stack.tsx)
      data-tone={Frame === "section" && toneKey === "night" ? "dark" : undefined}
      id={anchor}
    >
      {before ? (
        <>
          {before}
          {wrap}
        </>
      ) : (
        wrap
      )}
    </Frame>
  );
}

/* ------------------------------------------------------------------------------- brand lean */

/** The three speed bars of the mark. Decorative. */
export function Bars({ size, className }: { size?: "sm" | "lg"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "ld-bars",
        size === "lg" && "ld-bars-lg",
        size === "sm" && "ld-bars-sm",
        className,
      )}
    >
      <i />
      <i />
      <i />
    </span>
  );
}

/** A slanted block behind a hero's shot: `soft` (pale lime), `lime` (the brand slab) or neutral. */
export function Slab({ tone, className }: { tone?: "soft" | "lime"; className?: string }) {
  return <span aria-hidden="true" className={cn("ld-slab", tone, className)} />;
}

export function Rule({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("ld-rule", className)} />;
}

/* ------------------------------------------------------------------------------ small parts */

/** A list of short points, each behind a slanted lime tick. */
export function Checks({ items, className }: { items: readonly string[]; className?: string }) {
  if (!items.length) return null;
  return (
    <ul className={cn("ld-checks", className)}>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** A brand pictogram (or a content icon) on its pale-lime tile. Decorative. */
export function Picto({
  pictogram,
  icon,
  size,
  className,
  children,
}: {
  pictogram?: PictogramName;
  icon?: IconKey;
  size?: "sm" | "lg";
  className?: string;
  /** A custom glyph (an svg) instead of a pictogram or icon. */
  children?: ReactNode;
}) {
  const px = size === "lg" ? 32 : size === "sm" ? 20 : 26;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "ld-picto",
        size === "lg" && "ld-picto-lg",
        size === "sm" && "ld-picto-sm",
        className,
      )}
    >
      {children ??
        (pictogram ? <Pictogram name={pictogram} size={px} /> : icon ? <Icon name={icon} /> : null)}
    </span>
  );
}

/** What a status chip says about a part of the product. Always an icon and a word. */
export type StatusKind =
  | "coming"
  /** A hosting location paused due to current circumstances (ACA-3137): a word, never a date. */
  | "paused"
  /** Handed to a store and waiting for its review (the Android app): a word, never a link. */
  | "review"
  | "beta"
  | "invitation"
  | "new"
  | "ok"
  | "bad"
  | "module"
  | "sample";

const STATUS_ICON: Record<StatusKind, ComponentType<SVGProps<SVGSVGElement>>> = {
  coming: Clock,
  paused: Pause,
  review: Hourglass,
  beta: Flask,
  invitation: Lock,
  new: CircleCheck,
  ok: CircleCheck,
  bad: CircleXmark,
  module: Play,
  sample: CircleCheck,
};
const STATUS_TONE: Record<StatusKind, string> = {
  coming: "coming",
  paused: "warn",
  review: "warn",
  beta: "new",
  invitation: "new",
  new: "new",
  ok: "ok",
  bad: "bad",
  module: "",
  sample: "",
};

/** A status chip: `children` is the word(s) in the page's language ("Coming", "Beta · by invitation"). */
export function Status({
  kind,
  children,
  className,
}: {
  kind: StatusKind;
  children: ReactNode;
  className?: string;
}) {
  const I = STATUS_ICON[kind];
  return (
    <span className={cn("ld-st", STATUS_TONE[kind], className)}>
      <I aria-hidden="true" />
      {children}
    </span>
  );
}

/**
 * An arrow link (PAGE-TYPES section 22): words, then an arrow centred on the words' x-height with
 * an 8 px gap. On hover and focus only the arrow moves, 4 px in the reading direction (mirrored in
 * right-to-left); the words never move and take no underline (`.ld-more`, src/styles/land/kit-rules.css).
 * A link that leaves the site carries the external mark in the arrow's place and opens in a new tab.
 */
export function More({
  href,
  children,
  className,
  track,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  /** Analytics id for the click (`data-cta`). */
  track?: string;
}) {
  const external = isExternal(href);
  return (
    <SiteLink
      className={cn("ld-more", external && "is-ext", className)}
      data-cta={track}
      href={href}
      mark={false}
    >
      {children}
      {/* rtl-physical: the arrow is mirrored in kit-rules.css ([dir="rtl"] .ld-more svg) */}
      {external ? <ExternalMark /> : <ArrowRight aria-hidden="true" />}
    </SiteLink>
  );
}

/**
 * The look of `More` for words inside a card that is itself the link (no nested link). The arrow
 * moves when the card is hovered or focused. `external`: the card's link leaves the site, so the
 * external mark stands in the arrow's place (the card's own link carries the new-tab note).
 */
export function MoreLabel({
  children,
  className,
  external,
}: {
  children: ReactNode;
  className?: string;
  external?: boolean;
}) {
  return (
    <span className={cn("ld-more", external && "is-ext", className)}>
      {children}
      {/* rtl-physical: the arrow is mirrored in kit-rules.css ([dir="rtl"] .ld-more svg) */}
      {external ? <ExternalMark /> : <ArrowRight aria-hidden="true" />}
    </span>
  );
}

/**
 * A fact chip: an optional 14 px icon and a few words, 28 px high, 13 px text (PAGE-TYPES section
 * 22; the same box as `Status`, `.ld-chip` in src/styles/land/kit-rules.css). Chips in a row share it.
 */
export function Chip({
  icon: I,
  children,
  className,
}: {
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("ld-chip", className)}>
      {I ? <I aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

/** The caption under a shot or a photo. */
export function Cap({ children, className }: { children: ReactNode; className?: string }) {
  return <figcaption className={cn("ld-cap", className)}>{children}</figcaption>;
}
