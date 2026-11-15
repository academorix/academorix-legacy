import type { PublicSocialSection } from "@academorix/domain";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section } from "../kit";
import { Illustration, SiteImg } from "../media";
import { OUTBOUND_REL } from "@/lib/v2-view";
import { blockWords, fill, serviceName, BlocksSheet } from "./blocks";

/*
 * Social post (canvas EditorEmbedBlocks "Social post: a link card to a post, with its picture
 * copied at publish"): the post's picture beside the academy's own words, as a card whose links
 * open the post on its service in a new tab. Nothing from the service loads on the page. When the
 * server says the post is gone (`gone`, board "When the post is gone") the card is replaced by one
 * quiet line, "This post is no longer available on <service>. We kept the title below.", and the
 * academy's title; no link, no picture.
 */
export function SocialSection({
  s,
  ctx,
}: {
  s: PublicSocialSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  if (!s.url) return null;
  const w = blockWords(ctx);
  const service = serviceName(s.service);
  const title = t(ctx, s.title);
  if (s.gone)
    return (
      <Section className="st-block" ctx={ctx} s={s}>
        <BlocksSheet />
        <FallbackLine ctx={ctx} s={s} />
        <div className="st-sec-h">
          <span className="st-eyebrow">{w.socialEyebrow}</span>
        </div>
        <div className="st-unavail">
          <Ic name="info" />
          <span>{fill(w.postGone, { service })}</span>
        </div>
        {title ? (
          <b className="st-h4 sx-gone-t">
            <W ctx={ctx} v={s.title} />
          </b>
        ) : null}
      </Section>
    );
  return (
    <Section className="st-block" ctx={ctx} s={s}>
      <BlocksSheet />
      <FallbackLine ctx={ctx} s={s} />
      <div className="st-sec-h">
        <span className="st-eyebrow">{w.socialEyebrow}</span>
      </div>
      <a
        aria-label={`${fill(w.postAria, { title: title || service, service })} ${ctx.v2.newTab}`}
        className="st-card sx-post"
        href={s.url}
        rel={OUTBOUND_REL}
        target="_blank"
      >
        <span className="sx-postpic">
          {s.image ? (
            <SiteImg
              alt={t(ctx, s.image.alt)}
              img={s.image}
              sizes="(max-width: 767px) 100vw, 560px"
            />
          ) : (
            <Illustration name="sports" />
          )}
        </span>
        <span className="col g2">
          <b className="st-h4">
            <W ctx={ctx} v={s.title} />
          </b>
          {t(ctx, s.caption) ? (
            <span className="st-small">
              <W ctx={ctx} v={s.caption} />
            </span>
          ) : null}
          <span className="st-meta st-outline">
            <Ic name="ext" size={14} />
            <span>{fill(w.opensOn, { service })}</span>
          </span>
        </span>
      </a>
    </Section>
  );
}
