/**
 * The press kit's sections (boards LandPressKitP1, P2), at `/press`:
 *
 * - `pressDownloads` — the files, last as the page's summary: the full kit leads as the inverse
 *   card, then each card is the link (a download, a page, the brand guide on this page) and says
 *   what it holds and its format; a ZIP's size and file count are read from the files
 *   (`press-files.ts`), never typed;
 * - `pressLogos` — the three marks on paper and night with their files, the clear space and the
 *   minimum size drawn to scale (LOGO.md), do and don't;
 * - `pressPictures` — product pictures, each in the frame of what it shows (browser, phone,
 *   tablet) on a pale tile, two wide and four small, the caption under each;
 * - `pressFacts` — the company in short, the paragraph about us (copy button, counted words), the
 *   same paragraph in English and Arabic verbatim for articles in another language, and the press
 *   contact.
 *
 * Server components (the copy button is the one client island); every word is content.
 */
import { ArrowDownToLine, CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import { LOCALE_META } from "@/src/functions/i18n/locale.function";
import { fill } from "@/src/constants/marketing/copy.constant";
import type {
  PressDownloadsSection,
  PressFactsSection,
  PressLogosSection,
  PressPicturesSection,
} from "@/src/constants/marketing/content";

import { LOGO_RULES } from "@/src/functions/marketing/brand-facts.function";
import type { PressMark } from "@/src/constants/marketing/content/schema/land/company.constant";
import { pressValues } from "@/src/functions/marketing/press-kit.function";

import { Pictogram } from "../../brand/pictogram";
import { Wordmark } from "../../brand/wordmark";
import { Head, MoreLabel, Section } from "../../kit/base";
import { Stagger } from "../../kit/motion";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { CopyButton } from "./copy-button";
import { CompanyPicto, Details, Flag, MailLink, NewTabMark } from "./parts";

/** A file to save: the quiet action link with the new-tab mark (it leaves the page). */
function FileLink({
  href,
  children,
  newTabLabel,
}: {
  href: string;
  children: ReactNode;
  newTabLabel: string;
}) {
  return (
    <a className="ld-more" download href={href}>
      {children}
      <NewTabMark label={newTabLabel} />
    </a>
  );
}

/**
 * The files, last on the page as its summary. The full kit leads as the one inverse card (night,
 * whatever the theme) across the row; the rest follow, each card the link.
 */
export function PressDownloads({ section, site }: SectionProps<PressDownloadsSection>) {
  const flat = section.items.length % 6 === 0;
  return (
    <Section section={section}>
      <Stagger as="ul" className="co-dl">
        {section.items.map((d) => {
          const values = pressValues(site.locale, d.file);
          const full = d.file === "full";
          return (
            <li
              key={d.title}
              className={cn(
                "flex min-w-0",
                full && "co-dl-full dark",
                // Six cards fill two and three columns evenly: the full kit takes one cell.
                full && flat && "sm:col-auto lg:row-auto",
              )}
            >
              <a className="co-dl-card" download={d.download || undefined} href={d.href}>
                <CompanyPicto icon={d.icon} size="sm" />
                <h3 className="ld-h4 m-0 font-semibold">{d.title}</h3>
                <p className="ld-small m-0 text-muted">{fill(d.body, values)}</p>
                <span className="co-dl-foot">
                  <span className="text-muted" dir="auto">
                    {fill(d.format, values)}
                  </span>
                  {d.download ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <ArrowDownToLine aria-hidden="true" className="size-4" />
                      {d.linkLabel}
                    </span>
                  ) : (
                    <MoreLabel>{d.linkLabel}</MoreLabel>
                  )}
                </span>
              </a>
            </li>
          );
        })}
      </Stagger>
    </Section>
  );
}

/** One mark on one ground: the wordmark, the Arabic wordmark or the symbol alone. */
function MarkArt({ mark, className }: { mark: PressMark; className?: string }) {
  if (mark === "symbol") return <Pictogram className={cn("text-mark", className)} name="symbol" />;
  return <Wordmark className={className} locale={mark === "wordmark-ar" ? "ar" : "en"} />;
}

export function PressLogos({ section, site }: SectionProps<PressLogosSection>) {
  const newTab = site.settings.labels.library.opensInNewTab;
  const grounds = [
    { ground: "light", caption: section.grounds.light },
    { ground: "dark", caption: section.grounds.dark },
  ] as const;
  const { minWidthPx, minWidthMm } = LOGO_RULES;
  // In Arabic the Arabic wordmark leads.
  const marks =
    site.locale === "ar"
      ? [...section.marks].sort(
          (a, b) => Number(b.mark === "wordmark-ar") - Number(a.mark === "wordmark-ar"),
        )
      : section.marks;
  return (
    <Section section={section} tone={section.tone ?? "muted"}>
      <Stagger as="ul" className="grid gap-6 md:grid-cols-3">
        {marks.map((m) => (
          <li key={m.mark} className="flex min-w-0 flex-col gap-3">
            <div
              aria-label={`${m.label}: ${grounds.map((g) => g.caption).join(", ")}`}
              className="co-mark"
              role="img"
            >
              {grounds.map((g) => (
                <span
                  key={g.ground}
                  className={cn("co-mark-ground", g.ground)}
                  data-theme={g.ground}
                >
                  <MarkArt
                    className={cn("co-mark-art", m.mark === "symbol" && "is-symbol")}
                    mark={m.mark}
                  />
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <h3 className="text-base font-semibold">{m.label}</h3>
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                {m.files?.map((f) => (
                  <FileLink key={f.href} href={f.href} newTabLabel={newTab}>
                    {f.label}
                  </FileLink>
                ))}
              </span>
            </div>
          </li>
        ))}
      </Stagger>
      <div className="mt-8 grid gap-6 min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="ld-feat gap-4!">
          <h3 className="ld-h4 font-semibold">{section.clearSpace.title}</h3>
          <div aria-hidden="true" className="co-clear">
            <div className="co-clear-word">
              <span className="co-clear-unit is-top">{section.clearSpace.slash}</span>
              <span className="co-clear-box">
                <Wordmark className="block h-auto w-full" locale="en" />
              </span>
            </div>
            <div className="co-clear-sym">
              <span className="co-clear-unit is-top">{section.clearSpace.x}</span>
              <span className="co-clear-box">
                <Pictogram className="block size-full text-mark" name="symbol" />
              </span>
            </div>
          </div>
          <p className="ld-small text-muted">
            {fill(section.clearSpace.body, {
              x: `${LOGO_RULES.symbolX.num}/${LOGO_RULES.symbolX.den}`,
            })}
          </p>
        </div>
        <div className="ld-feat gap-4!">
          <h3 className="ld-h4 font-semibold">{section.minSize.title}</h3>
          <div className="co-min">
            <span className="co-min-art" style={{ width: minWidthPx }}>
              <Wordmark className="block h-auto w-full" locale="en" />
            </span>
            <span className="co-min-value">
              {fill(section.minSize.value, { px: String(minWidthPx), mm: String(minWidthMm) })}
            </span>
          </div>
          <p className="ld-small text-muted">
            {fill(section.minSize.body, { px: String(minWidthPx), mm: String(minWidthMm) })}
          </p>
        </div>
      </div>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {[
          { list: section.dos, ok: true },
          { list: section.donts, ok: false },
        ].map(({ list, ok }) => (
          <div key={list.title} className="ld-feat gap-3!">
            <h3 className="inline-flex items-center gap-2 text-sm font-semibold">
              {ok ? (
                <CircleCheck aria-hidden="true" className="size-4 text-mark" />
              ) : (
                <CircleXmark aria-hidden="true" className="size-4 text-danger" />
              )}
              {list.title}
            </h3>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {list.items.map((i) => (
                <li key={i} className="ld-small flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-[5px] h-3 w-1 flex-none -skew-x-12 rounded-[1px]",
                      ok ? "bg-mark" : "bg-danger",
                    )}
                  />
                  {i}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}

/**
 * Product pictures, framed by what they show: a browser for the console and an academy website, a
 * phone for the family app, a tablet for Coach Studio (the shot's `frame`). Each sits on a pale tile
 * that cuts it at the bottom edge (220 px tall, a wide one 320 px), its caption under the tile. The first two lead, wide (two of four
 * columns on a desktop); one column on a phone. Boxes come from width and height (no layout shift).
 */
export function PressPictures({ section, site }: SectionProps<PressPicturesSection>) {
  return (
    <Section section={section}>
      <Stagger as="ul" className="co-pics">
        {section.items.map((s, i) => {
          const phone = s.frame === "phone" || s.frame === "android";
          const kind = phone ? "phone" : s.frame === "tablet" ? "tablet" : "screen";
          return (
            <li key={s.src} className={cn("co-pic", i < 2 && "is-big")}>
              <div className="co-pic-tile">
                <div className={`co-pic-${kind}`}>
                  <Shot
                    caption={false}
                    className="m-0"
                    crop={phone ? 0.55 : undefined}
                    flush={kind === "screen" ? ["b"] : undefined}
                    shot={{ ...s, bar: s.bar ?? (s.url ? "address" : "none") }}
                    sizes={
                      i < 2
                        ? "(max-width: 639px) 92vw, (max-width: 899px) 46vw, 560px"
                        : "(max-width: 639px) 92vw, (max-width: 899px) 46vw, 300px"
                    }
                    words={site.settings.land.status}
                  />
                </div>
              </div>
              {s.caption ? <p className="co-pic-cap">{s.caption}</p> : null}
            </li>
          );
        })}
      </Stagger>
    </Section>
  );
}

export function PressFacts({ section, site }: SectionProps<PressFactsSection>) {
  const id = section.anchor ?? section._key;
  const b = section.boilerplate;
  const words = b.text.trim().split(/\s+/).length;
  // The English and Arabic versions, minus the one this page already shows.
  const others = (b.languages ?? []).filter((v) => v.language !== site.locale);
  const pageLanguage = others.length > 0 ? LOCALE_META[site.locale].label : undefined;
  return (
    <Section head={false} section={section} tone={section.tone ?? "muted"}>
      <div className="grid gap-10 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] min-[900px]:gap-(--ld-col-gap)">
        <div className="flex min-w-0 flex-col gap-6">
          <Head
            className="mb-0!"
            eyebrow={section.eyebrow}
            id={section.title ? `${id}-heading` : undefined}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
          <Details
            rows={section.facts.map((f) => ({
              label: f.label,
              value: f.flag ? (
                <span className="inline-flex items-center gap-1.5">
                  <Flag code={f.flag} />
                  {f.value}
                </span>
              ) : (
                f.value
              ),
            }))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="ld-feat gap-4!">
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <h3 className="ld-h4 font-semibold">{b.heading.replace("{count}", String(words))}</h3>
              <CopyButton context={pageLanguage} copied={b.copied} copy={b.copy} text={b.text} />
            </div>
            <p className="ld-body text-foreground!">{b.text}</p>
          </div>
          {others.length > 0 && b.languagesHeading ? (
            <div className="ld-feat gap-5!">
              <h3 className="ld-h4 font-semibold">{b.languagesHeading}</h3>
              {others.map((v) => {
                const meta = LOCALE_META[v.language];
                return (
                  <div key={v.language} className="flex w-full min-w-0 flex-col gap-2">
                    <div className="flex w-full flex-wrap items-center justify-between gap-3">
                      <span className="text-sm font-semibold" dir={meta.dir} lang={meta.htmlLang}>
                        {meta.label}
                      </span>
                      <CopyButton
                        context={meta.label}
                        copied={b.copied}
                        copy={b.copy}
                        text={v.verbatim}
                      />
                    </div>
                    <p className="ld-body text-foreground!" dir={meta.dir} lang={meta.htmlLang}>
                      {v.verbatim}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : null}
          <div className="ld-feat gap-3!">
            <h3 className="ld-h4 font-semibold">{section.contact.heading}</h3>
            <p className="ld-small">{section.contact.body}</p>
            <MailLink
              email={section.contact.email}
              newTabLabel={site.settings.labels.library.opensInNewTab}
            />
          </div>
        </div>
      </div>
    </Section>
  );
}
