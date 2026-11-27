import type { PublicTextSection } from "@academorix/domain";

import { ContactLink, contactPath } from "../authored/links";
import { Body, FallbackLine, shownIn, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Section } from "../kit";
import { SiteImg } from "../media";
import { SiteNavLink } from "../nav-link";

/*
 * A text section (canvas SiteSectionsText "Text", SiteAbout "Our story", SiteLegal). With a title
 * the heading sits beside the words (title at the start, prose at the end); without one the prose
 * stands alone; with a picture the words and their heading sit beside it, on the side the academy
 * chose. A blank line in the body starts a paragraph; lines starting "- " make a list.
 *
 * A page of text only, two sections or more, is a document (a policy, terms): the first section
 * opens it with the page's title and a side contents list made from the sections' titles, and each
 * section's words run in the column beside it, one under the other.
 */
export function TextSection({
  s,
  ctx,
  first,
}: {
  s: PublicTextSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  if (isDocument(ctx)) return <DocumentPart ctx={ctx} first={first} s={s} />;

  const titled = !!t(ctx, s.title);
  if (s.image) {
    // Text with a picture (canvas SiteSectionsText "Text, with an image"): the words with their
    // heading beside the picture, on the side the academy chose (the board's default: the end;
    // start = left in English, and the sides mirror in Arabic). The frame is a fixed 4:3 (the
    // picture is cropped around its focus), so the words never float beside a tall picture.
    const H = first ? "h1" : "h2";
    const picture = (
      <div className="st-ph">
        <SiteImg alt={t(ctx, s.image.alt)} img={s.image} sizes="(max-width: 767px) 100vw, 50vw" />
      </div>
    );
    return (
      <Section ctx={ctx} s={s}>
        <FallbackLine ctx={ctx} s={s} />
        <div className="st-split st-timg">
          {s.imageSide === "start" ? picture : null}
          <div className="st-prose">
            {titled ? (
              <H className="st-h2">
                <W ctx={ctx} v={s.title} />
              </H>
            ) : null}
            <Body ctx={ctx} v={s.body} />
          </div>
          {s.imageSide === "start" ? null : picture}
        </div>
      </Section>
    );
  }
  const prose = (
    <div className="st-prose">
      <Body ctx={ctx} v={s.body} />
    </div>
  );
  return (
    <Section ctx={ctx} s={s}>
      <FallbackLine ctx={ctx} s={s} />
      {titled ? (
        <div className="st-split st-narrow st-top">
          <Heading ctx={ctx} first={first} s={s} />
          {prose}
        </div>
      ) : (
        prose
      )}
    </Section>
  );
}

function Heading({ s, ctx, first }: { s: PublicTextSection; ctx: SiteCtx; first: boolean }) {
  const H = first ? "h1" : "h2";
  return (
    <div className="st-sec-h">
      <H className="st-h2">
        <W ctx={ctx} v={s.title} />
      </H>
    </div>
  );
}

/** The page's text sections, when the page is a document: text only, two or more with a title. */
function documentParts(ctx: SiteCtx): PublicTextSection[] | null {
  const all = ctx.page.sections;
  if (all.length < 2 || !all.every((x) => x.kind === "text")) return null;
  const parts = all as PublicTextSection[];
  return parts.filter((x) => shownIn(ctx, x.title)).length >= 2 ? parts : null;
}

const isDocument = (ctx: SiteCtx) => documentParts(ctx) !== null;

/** The anchor of a document section's heading (the contents list links to it). */
const headingId = (s: PublicTextSection) => `t-${s.id}`;

function DocumentPart({ s, ctx, first }: { s: PublicTextSection; ctx: SiteCtx; first: boolean }) {
  const parts = documentParts(ctx) ?? [];
  const lead = parts[0]?.id === s.id;
  const titled = parts.filter((x) => shownIn(ctx, x.title));
  const words = ctx.words.sections;
  // The first section names the page when it has a title (page.tsx passes `first`): the page's
  // title is the h1 and every section's own title a heading inside the document.
  const own = shownIn(ctx, s.title) ? (
    <h2 className="st-h3" id={headingId(s)}>
      <W ctx={ctx} v={s.title} />
    </h2>
  ) : null;
  return (
    <Section className={lead ? "st-doc-sec" : "st-doc-sec st-doc-next"} ctx={ctx} s={s}>
      {lead ? (
        <>
          <FallbackLine ctx={ctx} page s={s} />
          {first ? (
            <div className="st-sec-h">
              <h1 className="st-h1 st-doc-h">
                <W ctx={ctx} v={ctx.page.title} />
              </h1>
            </div>
          ) : null}
        </>
      ) : null}
      <div className="st-doc">
        {lead ? (
          <nav aria-label={words.onThisPage} className="st-doc-side">
            <span className="st-eyebrow">{words.onThisPage}</span>
            <ul className="st-toc">
              {titled.map((x) => (
                <li key={x.id}>
                  <SiteNavLink plain href={`#${headingId(x)}`}>
                    <W ctx={ctx} v={x.title} />
                  </SiteNavLink>
                </li>
              ))}
            </ul>
            <ContactCard ctx={ctx} />
          </nav>
        ) : null}
        <div className="st-prose">
          {own}
          <Body ctx={ctx} v={s.body} />
        </div>
      </div>
    </Section>
  );
}

/** "A question about this page? Write to us", when another page has the contact details. */
function ContactCard({ ctx }: { ctx: SiteCtx }) {
  if (!contactPath(ctx)) return null;
  return (
    <div className="st-card st-doc-card">
      <b className="st-h4">{ctx.words.sections.aQuestion}</b>
      <ContactLink ctx={ctx}>{ctx.words.sections.writeToUs}</ContactLink>
    </div>
  );
}
