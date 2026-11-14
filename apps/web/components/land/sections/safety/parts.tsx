import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type {
  ProductShot,
  SafetyPoint,
  SectionBase,
  SiteSettingsDoc,
} from "@/lib/marketing/content";

import { Eyebrow, Picto, Section, Title, type TitleSize } from "../../kit/base";
import { Shot } from "../../kit/shot";

/**
 * Proof points of a safety section (the board's `lr-pts`): an icon on its pale tile spanning two
 * lines, the point's title (an h3 under the section's h2) and one or two sentences.
 */
export function Points({
  items,
  className,
}: {
  items: readonly SafetyPoint[];
  className?: string;
}) {
  if (!items.length) return null;
  return (
    <ul className={cn("flex flex-col gap-5 self-stretch", className)}>
      {items.map((p) => (
        <li
          key={p.title}
          className="grid grid-cols-[40px_minmax(0,1fr)] items-start gap-x-3.5 gap-y-1"
        >
          <Picto className="row-span-2 size-10!" icon={p.icon} size="sm" />
          <h3 className="ld-h4">{p.title}</h3>
          <p className="ld-small text-muted">{p.body}</p>
        </li>
      ))}
    </ul>
  );
}

/**
 * A shot drawn no wider than the board drew it: a cropped detail at half its 2x capture, a phone
 * at the board's 300 px; centred in its column.
 */
export function SafetyShot({
  shot,
  settings,
  priority,
  className,
}: {
  shot: ProductShot;
  settings: SiteSettingsDoc;
  priority?: boolean;
  className?: string;
}) {
  const phone = shot.frame === "phone" || shot.frame === "android";
  const max = phone ? 300 : Math.round(shot.width / 2);
  return (
    <div className={cn("mx-auto w-full min-w-0", className)} style={{ maxWidth: `${max}px` }}>
      <Shot
        priority={priority}
        shot={shot}
        sizes={phone ? "300px" : `(max-width: 899px) 92vw, ${max}px`}
        words={settings.land.status}
      />
    </div>
  );
}

/**
 * One feature section of the safety page: eyebrow, title (its marked word on the lime slab), lede
 * and points beside a shot or a coded panel (`aside`). `flip` puts the picture on the reading-start
 * side on wide screens (the rows alternate down the page); on a phone the words always come first.
 */
export function SafetyRow({
  section,
  settings,
  shot,
  aside,
  flip,
  points,
  titleSize = "h2",
  children,
}: {
  section: SectionBase & { title?: string };
  settings: SiteSettingsDoc;
  shot?: ProductShot;
  /** A coded panel instead of a shot (the ratio rules). */
  aside?: ReactNode;
  flip?: boolean;
  points: readonly SafetyPoint[];
  titleSize?: TitleSize;
  /** More under the points (the concern steps). */
  children?: ReactNode;
}) {
  const id = section.anchor ?? section._key;
  const media = shot ? <SafetyShot settings={settings} shot={shot} /> : (aside ?? null);
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div className={cn(media ? "ld-frow" : "ld-narrow", media && flip && "flip")}>
        <div className="ld-ftext gap-5!">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          {section.title ? (
            <Title id={`${id}-heading`} mark={section.titleMark} size={titleSize}>
              {section.title}
            </Title>
          ) : null}
          {section.lede ? <p className="ld-body text-muted">{section.lede}</p> : null}
          <Points items={points} />
          {children}
        </div>
        {media ? <div className="flex min-w-0 justify-center">{media}</div> : null}
      </div>
    </Section>
  );
}
