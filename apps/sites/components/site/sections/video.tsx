import type { PublicVideoSection } from "@academorix/domain";

import { FallbackLine } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Section } from "../kit";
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
 * Video (canvas EditorEmbedBlocks "A video block on the site"): the eyebrow "Video", the academy's
 * title, the video's picture (copied into the academy's own pictures at publish) with the play
 * mark, as a link that plays it on YouTube or Vimeo in a new tab, and the line "Plays on YouTube,
 * in a new tab. Nothing loads from YouTube until you press it." No frame, no player script.
 */
export function VideoSection({
  s,
  ctx,
  first,
}: {
  s: PublicVideoSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  if (!s.url) return null;
  const w = blockWords(ctx);
  const service = serviceName(s.service);
  const title = t(ctx, s.title);
  return (
    <Section className="st-block" ctx={ctx} s={s}>
      <BlocksSheet />
      <FallbackLine ctx={ctx} s={s} />
      <BlockHead ctx={ctx} eyebrow={w.video} first={first} title={s.title} />
      <PictureLink
        ctx={ctx}
        href={s.url}
        img={s.image}
        label={fill(w.playOn, { title: title || w.video, service }, ctx.locale)}
        play
      />
      <OutLine>{fill(w.playsOn, { service }, ctx.locale)}</OutLine>
    </Section>
  );
}
