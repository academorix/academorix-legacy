import type { PublicSocialSection } from "@academorix/domain";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section } from "../kit";
import { OUTBOUND_REL } from "@/lib/v2-view";
import {
  BlockHead,
  blockWords,
  fill,
  OutLine,
  PictureLink,
  serviceName,
  BlocksSheet,
} from "./blocks";

/*
 * Social post (canvas EditorEmbedBlocks "Social post: a link card to a post, with its picture
 * copied at publish"): the post's picture beside the academy's own words, as a card whose links
 * open the post on its service in a new tab. Nothing from the service loads on the page.
 */
export function SocialSection({
  s,
  ctx,
  first,
}: {
  s: PublicSocialSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  if (!s.url) return null;
  const w = blockWords(ctx);
  const service = serviceName(s.service);
  const open = fill(w.openPost, { service });
  return (
    <Section className="st-block" ctx={ctx} s={s}>
      <BlocksSheet />
      <FallbackLine ctx={ctx} s={s} />
      <BlockHead
        ctx={ctx}
        eyebrow={fill(w.socialEyebrow, { service })}
        first={first}
        title={s.title}
      />
      <div className="st-post">
        <PictureLink ctx={ctx} href={s.url} img={s.image} label={open} />
        <div className="st-stack">
          {t(ctx, s.caption) ? (
            <p className="st-body">
              <W ctx={ctx} v={s.caption} />
            </p>
          ) : null}
          <a className="st-link" href={s.url} rel={OUTBOUND_REL} target="_blank">
            <Ic name="send" size={16} />
            {open}
            <span className="sr"> {ctx.v2.newTab}</span>
          </a>
          <OutLine>{fill(w.opensOn, { service })}</OutLine>
        </div>
      </div>
    </Section>
  );
}
