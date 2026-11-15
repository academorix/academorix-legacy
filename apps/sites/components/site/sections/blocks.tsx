import type { PublicSiteImage, SiteText } from "@academorix/domain";
import type { ReactNode } from "react";

import { fill } from "@/lib/strings/frame";
import { KINDS } from "@/lib/strings/kinds";
import { OUTBOUND_REL } from "@/lib/v2-view";

import { W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Illustration, SiteImg } from "../media";

/*
 * What the link blocks share (canvas EditorEmbedBlocks "A video block on the site"): the head (an
 * eyebrow in the frame's words, the academy's title), the picture copied at publish as a link that
 * leaves in a new tab, and the line that says where it goes. Nothing from the service loads on the
 * page: the picture is the academy's own site picture (`/~img/…`), never a frame or a script.
 */

export const blockWords = (ctx: Pick<SiteCtx, "locale">) => KINDS[ctx.locale];

/** The services' own names (proper names, the same in every language). */
export const SERVICE_NAMES: Record<string, string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  instagram: "Instagram",
  facebook: "Facebook",
  x: "X",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  google: "Google Maps",
  apple: "Apple Maps",
  osm: "OpenStreetMap",
};

/** The head of a block: the eyebrow, then the title as the page's h1 or an h2. */
export function BlockHead({
  ctx,
  eyebrow,
  title,
  first,
  id,
}: {
  ctx: SiteCtx;
  eyebrow: string;
  title: SiteText | null | undefined;
  first: boolean;
  id?: string;
}) {
  const H = first ? "h1" : "h2";
  return (
    <div className="st-sec-h">
      <span className="st-eyebrow">{eyebrow}</span>
      {t(ctx, title) ? (
        <H className="st-h2" id={id}>
          <W ctx={ctx} v={title} />
        </H>
      ) : null}
    </div>
  );
}

/**
 * The copied picture as a link out (new tab, `noopener`): the picture or, without one, the brand
 * illustration; `play` adds the play mark of a video. The accessible name is the caller's.
 */
export function PictureLink({
  ctx,
  href,
  label,
  img,
  play,
}: {
  ctx: SiteCtx;
  href: string;
  label: string;
  img: PublicSiteImage | null | undefined;
  play?: boolean;
}) {
  return (
    <a
      aria-label={`${label} ${ctx.v2.newTab}`}
      className="st-shot"
      href={href}
      rel={OUTBOUND_REL}
      target="_blank"
    >
      {img ? (
        <SiteImg alt={t(ctx, img.alt)} img={img} sizes="(max-width: 767px) 100vw, 960px" />
      ) : (
        <Illustration name="sports" />
      )}
      {play ? (
        <span aria-hidden="true" className="st-shot-p">
          <Ic name="play" size={32} />
        </span>
      ) : null}
    </a>
  );
}

/** The line under a block: where the link goes, with the new-tab mark. */
export function OutLine({ children }: { children: ReactNode }) {
  return (
    <p className="st-meta st-outline">
      <Ic name="ext" size={14} />
      <span>{children}</span>
    </p>
  );
}

/** The blocks sheet (styles/v3/blocks; React puts it in the head once, however many ask). */
export function BlocksSheet() {
  return <link href="/v3/generated/blocks.css?v=1" precedence="default" rel="stylesheet" />;
}

/** "Plays on YouTube" words for a service key. */
export const serviceName = (key: string) => SERVICE_NAMES[key] ?? key;

export { fill };
