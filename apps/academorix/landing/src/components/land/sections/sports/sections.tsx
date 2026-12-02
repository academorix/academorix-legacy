/**
 * The body of the sports pages (canvas v43: LandSports v2 and the LandSport* boards). Every sport
 * page has one anatomy: the topic rows (the product bar's topics and the sport's own feature), the
 * sport's words, what is measured, questions, the previous / next sports and the closing band.
 * Everything that describes a sport (its words, its name, its capabilities) is read from the sport
 * registry in `@academorix/domain`; the sections carry the marketing words and the screens captured
 * from the boards. Server components.
 */
import { REGISTRY_SPORTS, sport, TERMINOLOGY_KEYS } from "@academorix/domain";
import { CircleCheck } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import type { ReactNode } from "react";

import { localePath } from "@/src/functions/i18n/locale.function";
import type {
  ProductShot,
  SportAttributesSection,
  SportCardRowSection,
  SportDirectorySection,
  SportFaqSection,
  SportNextSection,
  SportPoint,
  SportSplitSection,
  SportTerminologySection,
  SportTopicSection,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { siteTerminology } from "@/src/functions/marketing/sport-terms.function";

import { More, MoreLabel, Status, Title } from "../../kit/base";
import { Faq } from "../../kit/faq";
import { LiveShot, liveShotKey } from "../../kit/live-shot";
import { PhoneCrop } from "../../kit/frames";
import { PROVIDER_MARKS, ProviderTile, type ProviderMark } from "../../kit/provider";
import { Shot, type StatusWords } from "../../kit/shot";
import { RelatedFor } from "../../util/related-products";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";

/* ------------------------------------------------------------------------------- small parts */

/** A section of the sports pages: the hairline guide above it, one dark band where the board has it. */
function SpSection({
  id,
  dark,
  labelledBy,
  children,
}: {
  id: string;
  dark?: boolean;
  labelledBy?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={cn("sp-sec", dark && "dark ld-band")}
      // the tone the top stack's glass reads over this section (shell/top-stack.tsx)
      data-tone={dark ? "dark" : undefined}
      id={id}
    >
      <div className="ld-wrap">{children}</div>
    </section>
  );
}

/** The slashed label over a title, with its status chip. */
function Label({
  children,
  status,
  words,
}: {
  children: ReactNode;
  status?: SportPoint["status"];
  words: StatusWords;
}) {
  return (
    <p className="sp-label">
      <b>{children}</b>
      {status && status !== "shipped" ? <Status kind={status}>{words[status]}</Status> : null}
    </p>
  );
}

/** Short points behind the slanted tick; a part that is not shipped carries its status chip. */
function Points({ items, words }: { items: readonly SportPoint[]; words: StatusWords }) {
  if (!items.length) return null;
  return (
    <ul className="ld-checks">
      {items.map((p) => (
        <li key={p.text}>
          <span>
            {p.text}
            {p.status && p.status !== "shipped" ? (
              <Status className="ms-2 align-middle" kind={p.status}>
                {words[p.status]}
              </Status>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A screen captured from the board in its crop, with its own phone-width crop when there is one. */
function Crop({
  shot,
  phone,
  words,
}: {
  shot: ProductShot;
  phone?: ProductShot;
  words: StatusWords;
}) {
  return (
    <>
      <div className={cn("sp-crop", phone && "max-md:hidden")}>
        <Shot caption={false} shot={shot} sizes="(max-width: 899px) 92vw, 680px" words={words} />
      </div>
      {phone ? (
        <div className="sp-crop md:hidden">
          <Shot caption={false} shot={phone} sizes="100vw" words={words} />
        </div>
      ) : null}
    </>
  );
}

/** A phone's screen alone (inside the kit's phone): drawn live when its markup exists, else the picture. */
function Screen({ shot }: { shot: ProductShot }) {
  const live = liveShotKey(shot.src);
  if (live) return <LiveShot alt={shot.alt} name={live} theme={shot.theme} />;
  return (
    <Image
      alt={shot.alt}
      className="block h-auto w-full"
      height={shot.height}
      sizes="340px"
      src={shot.src}
      width={shot.width}
    />
  );
}

/* ---------------------------------------------------------------------------- a sport page */

/**
 * `sportTopic` — one row: the slashed label (with its status), the title, a lead, the points and a
 * "Works with" line, beside the board's screen. With `lift`: the zoomed phone cut by its card, with
 * the lifted element in front of it. `tone: "night"` draws the row as the page's one dark band.
 */
export function SportTopic({ section, site }: SectionProps<SportTopicSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  const lift = section.lift;
  return (
    <SpSection dark={section.tone === "night"} id={id} labelledBy={`${id}-heading`}>
      <div className={cn("sp-row", section.flip && "flip")}>
        <div className="sp-txt">
          <Label status={section.labelStatus} words={words}>
            {section.label}
          </Label>
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title}
          </Title>
          <p>{section.body}</p>
          <Points items={section.points ?? []} words={words} />
          {section.worksWith?.providers.length ? (
            <div className="sp-logos">
              <span className="sp-logos-l">{section.worksWith.label}</span>
              {section.worksWith.providers.map((p) => (
                <span key={p.key} className="sp-logo">
                  <ProviderTile
                    entry={{
                      name: p.name,
                      mark: (PROVIDER_MARKS as Record<string, ProviderMark | undefined>)[p.key],
                    }}
                    size="xs"
                  />
                  {p.name}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <div className="sp-vis">
          {lift ? (
            <figure className="sp-phone">
              <PhoneCrop show={0.67} theme={section.shot.theme} width={340}>
                <Screen shot={section.shot} />
              </PhoneCrop>
              <div className="lk-lift">
                <span className="sp-lift-head">
                  <CircleCheck aria-hidden="true" />
                  <span>
                    {lift.lead} <b>{lift.value}</b>
                  </span>
                </span>
                {lift.note ? <small>{lift.note}</small> : null}
              </div>
            </figure>
          ) : (
            <Crop phone={section.shotPhone} shot={section.shot} words={words} />
          )}
        </div>
      </div>
    </SpSection>
  );
}

/**
 * `sportTerminology` — the sport's words: the label, the title, a lead and how a reminder reads,
 * beside the table of the general word and the sport's own, read from the registry.
 */
export function SportTerminology({ section, doc, site }: SectionProps<SportTerminologySection>) {
  const id = section.anchor ?? section._key;
  const t = site.settings.labels.sports;
  const words = siteTerminology(section.sport, site.locale);
  const name = doc._type === "sport" ? doc.title : (site.sportNames[section.sport] ?? "");
  const rows = section.rows?.length ? section.rows : TERMINOLOGY_KEYS;
  return (
    <SpSection id={id} labelledBy={`${id}-heading`}>
      <div className="sp-words">
        <div className="sp-txt">
          {section.eyebrow ? (
            <Label words={site.settings.land.status}>{section.eyebrow}</Label>
          ) : null}
          {section.title ? (
            <Title id={`${id}-heading`} mark={section.titleMark}>
              {section.title}
            </Title>
          ) : null}
          {section.lede ? <p>{section.lede}</p> : null}
          <figure className="sp-quote">
            <blockquote>{section.example}</blockquote>
            {section.exampleCaption ? <figcaption>{section.exampleCaption}</figcaption> : null}
          </figure>
        </div>
        <table className="sp-wt">
          <caption className="sr-only">{fill(t.termCaption, { sport: name })}</caption>
          <thead>
            <tr>
              <th scope="col">{section.generalLabel ?? t.genericTerm}</th>
              <th scope="col">{section.columnLabel ?? name}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => (
              <tr key={k}>
                <th className="text-muted" scope="row">
                  {section.terms?.[k] ?? t.terms[k]}
                </th>
                <td>{words[k]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SpSection>
  );
}

/** `sportAttributes` — what is measured: the label, the title and three facts on cards. */
export function SportAttributes({ section, site }: SectionProps<SportAttributesSection>) {
  const id = section.anchor ?? section._key;
  return (
    <SpSection id={id} labelledBy={section.title ? `${id}-heading` : undefined}>
      <div className="mb-10 flex flex-col gap-4">
        {section.eyebrow ? (
          <Label words={site.settings.land.status}>{section.eyebrow}</Label>
        ) : null}
        {section.title ? (
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title}
          </Title>
        ) : null}
      </div>
      <ul className="sp-ph3">
        {(section.cards ?? []).map((c) => (
          <li key={c.title} className="sp-fact">
            <h3 className="ld-h3">{c.title}</h3>
            <p>{c.body}</p>
          </li>
        ))}
      </ul>
    </SpSection>
  );
}

/** `sportFaq` — the head on the reading-start side, the questions beside it. */
export function SportFaq({ section, site }: SectionProps<SportFaqSection>) {
  const id = section.anchor ?? section._key;
  const json = section.structuredData
    ? JSON.stringify({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: section.items.map((i) => ({
          "@type": "Question",
          name: i.q,
          acceptedAnswer: { "@type": "Answer", text: i.a },
        })),
      })
    : null;
  return (
    <SpSection id={id} labelledBy={`${id}-heading`}>
      <div className="sp-faq">
        <div className="flex flex-col gap-4">
          {section.eyebrow ? (
            <Label words={site.settings.land.status}>{section.eyebrow}</Label>
          ) : null}
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title ?? ""}
          </Title>
        </div>
        <Faq group={`${id}-q`} items={section.items} openFirst />
      </div>
      {json ? (
        <script
          // Safe: repo-owned words serialised as JSON (no markup inside).
          dangerouslySetInnerHTML={{ __html: json.replace(/</g, "\\u003c") }}
          type="application/ld+json"
        />
      ) : null}
    </SpSection>
  );
}

/** `sportNext` — the previous and next sports with their briefs, from the product bar's data. */
export async function SportNext({ section, doc, site }: SectionProps<SportNextSection>) {
  const path = doc._type === "sport" ? `/sports/${doc.slug}` : "/sports";
  return <RelatedFor id={section.anchor ?? section._key} locale={site.locale} path={path} />;
}

/* -------------------------------------------------------------------------------- the index */

/**
 * `sportDirectory` — every registry sport as a link card: its surface drawing, its name (the sport
 * page's title in the page's language, the registry's English name only when there is none:
 * ACA-2822) and four main words (from the registry), the line about its card, its chips and the
 * link words. The universal profile closes the grid.
 */
export function SportDirectory({ section, site }: SectionProps<SportDirectorySection>) {
  const id = section.anchor ?? section._key;
  const fourWords = (k: string | null) => {
    const w = siteTerminology(k, site.locale);
    return [w.event, w.training, w.venue, w.squad].join(" · ");
  };
  return (
    <SpSection id={id} labelledBy={section.title ? `${id}-heading` : undefined}>
      <div className="mb-10 flex max-w-[640px] flex-col gap-4">
        {section.eyebrow ? (
          <Label words={site.settings.land.status}>{section.eyebrow}</Label>
        ) : null}
        {section.title ? (
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title}
          </Title>
        ) : null}
        {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
      </div>
      <ul className="sp-grid">
        {section.items
          .filter((it) => (REGISTRY_SPORTS as readonly string[]).includes(it.sport))
          .map((it) => (
            <li key={it.sport}>
              <SmartLink
                className="sp-sc"
                href={localePath(`/sports/${it.sport}`, site.locale)}
                icon={false}
              >
                <span className="sp-sv">
                  {it.shot ? (
                    <Shot caption={false} shot={it.shot} sizes="(max-width: 899px) 92vw, 384px" />
                  ) : null}
                </span>
                <span className="sp-sb">
                  <h3 className="ld-h3">{site.sportNames[it.sport] ?? sport(it.sport).name}</h3>
                  <span className="sp-w">{fourWords(it.sport)}</span>
                  <span className="sp-k">{it.card}</span>
                  <Tags tags={it.tags} />
                  <MoreLabel className="mt-auto">{it.linkLabel}</MoreLabel>
                </span>
              </SmartLink>
            </li>
          ))}
        {section.other ? (
          <li>
            <SmartLink className="sp-sc" href={section.other.link.href} icon={false}>
              <span className="sp-sv">
                <span className="sp-sv-words">
                  <span>{fourWords(null)}</span>
                </span>
              </span>
              <span className="sp-sb">
                <h3 className="ld-h3">{section.other.title}</h3>
                <span className="sp-w">{fourWords(null)}</span>
                <span className="sp-k">{section.other.body}</span>
                <Tags tags={section.other.tags ?? []} />
                <MoreLabel className="mt-auto">{section.other.link.label}</MoreLabel>
              </span>
            </SmartLink>
          </li>
        ) : null}
      </ul>
    </SpSection>
  );
}

function Tags({ tags }: { tags: readonly string[] }) {
  if (!tags.length) return null;
  return (
    <span className="sp-tags">
      {tags.map((t) => (
        <span key={t} className="sp-tag">
          {t}
        </span>
      ))}
    </span>
  );
}

/** `sportCardRow` — the cards of several sports side by side under a head, then short points (night). */
export function SportCardRow({ section, site }: SectionProps<SportCardRowSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  return (
    <SpSection dark={section.tone === "night"} id={id} labelledBy={`${id}-heading`}>
      <div className="mb-10 flex max-w-[640px] flex-col gap-4">
        {section.eyebrow ? <Label words={words}>{section.eyebrow}</Label> : null}
        <Title id={`${id}-heading`} mark={section.titleMark}>
          {section.title ?? ""}
        </Title>
        {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
      </div>
      <Shot
        caption={false}
        className={section.shotPhone ? "max-md:hidden" : undefined}
        shot={section.shot}
        sizes="(max-width: 1240px) 92vw, 1200px"
        words={words}
      />
      {section.shotPhone ? (
        <Shot
          caption={false}
          className="md:hidden"
          shot={section.shotPhone}
          sizes="92vw"
          words={words}
        />
      ) : null}
      {section.points.length ? (
        <ul className="ld-checks mt-10">
          {section.points.map((p) => (
            <li key={p}>
              <span>{p}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </SpSection>
  );
}

/** `sportSplit` — the label and title on one side; a lead, chips and one quiet link on the other. */
export function SportSplit({ section, site }: SectionProps<SportSplitSection>) {
  const id = section.anchor ?? section._key;
  return (
    <SpSection id={id} labelledBy={`${id}-heading`}>
      <div className="sp-words">
        <div className="sp-txt">
          {section.eyebrow ? (
            <Label words={site.settings.land.status}>{section.eyebrow}</Label>
          ) : null}
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title ?? ""}
          </Title>
        </div>
        <div className="sp-txt">
          <p>{section.body}</p>
          {section.chips?.length ? <Tags tags={section.chips} /> : null}
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </div>
      </div>
    </SpSection>
  );
}
