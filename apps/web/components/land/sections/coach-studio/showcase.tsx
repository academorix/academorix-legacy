import { cn } from "@heroui/styles";
import Image from "next/image";

import type {
  ProductShot,
  StudioShowcaseSection,
  StudioShowcaseTile,
} from "@/lib/marketing/content";
import { SHOT_THEMES } from "@/lib/marketing/shot-themes";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { Eyebrow, More, Status, Title } from "../../kit/base";
import { PhoneFrame } from "../../kit/frames";
import type { SectionProps } from "../types";
import { ShowcasePlayer } from "./showcase-play";
import { ShapeChooser } from "./showcase-shapes";
import { Ticks } from "./ticks";

const themeOf = (s: ProductShot) => s.theme ?? SHOT_THEMES[s.src];

/** A tile's picture: the image uploaded in Sanity, else the shot shipped with the site. */
function Pic({
  shot,
  sizes,
  className,
  decorative,
}: {
  shot: ProductShot;
  sizes: string;
  className?: string;
  decorative?: boolean;
}) {
  const sanity = shot.image?.asset ? urlFor(shot.image).url() : null;
  return (
    <Image
      alt={decorative ? "" : shot.image?.alt || shot.alt}
      aria-hidden={decorative || undefined}
      className={className}
      height={shot.height}
      loader={sanity ? sanityLoader : undefined}
      loading="lazy"
      sizes={sizes}
      src={sanity ?? shot.src}
      width={shot.width}
    />
  );
}

/** The drawing at the top of a tile, by its kind. */
function TileArt({ tile }: { tile: StudioShowcaseTile }) {
  const sizes = tile.wide
    ? "(max-width: 767px) 92vw, (max-width: 1099px) 92vw, 800px"
    : "(max-width: 767px) 92vw, (max-width: 1099px) 46vw, 400px";
  if (tile.kind === "formations" && tile.formations)
    return (
      <div className="cx-art dark cx-art-form">
        <ShapeChooser formations={tile.formations} />
      </div>
    );
  const shot = tile.shot;
  if (!shot) return null;
  if (shot.frame === "phone")
    return (
      <div className="cx-art cx-art-phone">
        <PhoneFrame className="w-full max-w-[250px]" theme={themeOf(shot)}>
          <Pic shot={shot} sizes="250px" />
        </PhoneFrame>
      </div>
    );
  // A picture in the page's own theme comes in two; one always dark (a pitch) comes once.
  if (tile.shotDark)
    return (
      <div className="cx-art cx-art-pic">
        <Pic className="dark:hidden" shot={shot} sizes={sizes} />
        <Pic className="hidden dark:block" decorative shot={tile.shotDark} sizes={sizes} />
      </div>
    );
  return (
    <div className={cn("cx-art cx-art-pic", themeOf(shot) === "dark" && "dark")}>
      <Pic shot={shot} sizes={sizes} />
    </div>
  );
}

/**
 * `studioShowcase` — Coach Studio at a glance (board LandCoachStudioShowcase): the head with two
 * quiet links; the editor in a browser frame playing a drill's three steps (`ShowcasePlayer`); then
 * the tiles, three columns on a wide screen (a `wide` tile takes two), one column on a phone. On the
 * Coach Studio page the section is the hero: its title is the h1 and the tiles' titles are h2.
 */
export function StudioShowcase({ section, site }: SectionProps<StudioShowcaseSection>) {
  const id = section.anchor ?? section._key;
  const tileHeading = section.hero ? "h2" : "h3";
  const caption = section.caption ? (
    <p className="cx-cap">
      <Ticks />
      {section.caption}
    </p>
  ) : null;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec cx-sec" id={id}>
      <div className="ld-wrap">
        <div className="cx-head">
          <div className="flex max-w-[760px] min-w-0 flex-col items-start gap-4">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title
              as={section.hero ? "h1" : "h2"}
              id={`${id}-heading`}
              mark={section.titleMark}
              size="h1"
            >
              {section.title}
            </Title>
            {section.lede ? <p className="ld-lead m-0 text-muted">{section.lede}</p> : null}
          </div>
          {section.links?.length ? (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              {section.links.map((l) => (
                <More key={l.href} href={l.href}>
                  {l.label}
                </More>
              ))}
            </div>
          ) : null}
        </div>
        <ShowcasePlayer caption={caption} editor={section.editor} playback={section.playback} />
        <ul className="cx-bento">
          {section.tiles.map((tile) => {
            const status = tile.status && tile.status !== "shipped" ? tile.status : null;
            const H = tileHeading;
            return (
              <li
                key={tile._key}
                className={cn("cx-tile", tile.wide && "s2")}
                data-kind={tile.kind}
              >
                <TileArt tile={tile} />
                <div className="cx-txt">
                  <span className="cx-kicker">
                    <Ticks />
                    {tile.kicker}
                    {status ? (
                      <Status kind={status}>{site.settings.land.status[status]}</Status>
                    ) : null}
                  </span>
                  <H className="ld-h3 m-0">{tile.title}</H>
                  <p className="ld-small m-0 text-muted">{tile.body}</p>
                  {tile.tags?.length ? (
                    <ul className="m-0 mt-1 flex list-none flex-wrap gap-2 p-0">
                      {tile.tags.map((t) => (
                        <li key={t} className="cx-tag">
                          {t}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
