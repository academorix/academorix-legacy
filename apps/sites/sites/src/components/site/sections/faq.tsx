import type { SiteFaqSection } from "@academorix/domain";

import { Head } from "../authored/head";
import { ContactLink } from "../authored/links";
import { Body, FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Section } from "../kit";

/*
 * Questions (canvas SiteSectionsText "Questions", SiteHome "Questions parents ask"). Each row is a
 * native <details>, so it opens without script; the first is open. With a title the head sits at
 * the start with "Contact us" (when another page has the academy's contact details) and the
 * questions at the end. The FAQPage data for search is built from the same items by the page
 * (src/components/site/page.tsx).
 */
export function FaqSection({ s, ctx, first }: { s: SiteFaqSection; ctx: SiteCtx; first: boolean }) {
  const items = s.items.filter((i) => t(ctx, i.question));
  const list = (
    <div className="st-faq">
      {items.map((it, i) => (
        <details className="st-q" key={i} open={i === 0}>
          <summary>
            <W ctx={ctx} v={it.question} />
            <Ic className="st-q-more" name="plus" size={18} />
            <Ic className="st-q-less" name="minus" size={18} />
          </summary>
          <div>
            <Body ctx={ctx} v={it.answer} />
          </div>
        </details>
      ))}
    </div>
  );
  return (
    <Section ctx={ctx} s={s}>
      <FallbackLine ctx={ctx} s={s} />
      {t(ctx, s.title) ? (
        <div className="st-split st-narrow st-top">
          <Head ctx={ctx} first={first} title={s.title}>
            <ContactLink ctx={ctx} />
          </Head>
          {list}
        </div>
      ) : (
        <div className="st-faq-solo">{list}</div>
      )}
    </Section>
  );
}
