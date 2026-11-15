/**
 * The press kit's sections (boards LandPressKitP1, P2), at `/press`:
 *
 * - `pressDownloads` — the files: each card is the link (a download, a page) and says what it
 *   holds and its format; a file that does not exist yet keeps a plain card with a Coming chip;
 * - `pressLogos` — the wordmark on the grounds the brand allows, the files for each, do and don't;
 * - `pressPictures` — product pictures: a part of each screen on a pale tile, captioned on a chip;
 * - `pressFacts` — the company in short, the paragraph about us (copy button, counted words) and
 *   the press contact.
 *
 * Server components (the copy button is the one client island); every word is content.
 */
import { ArrowDownToLine, CircleCheck, CircleXmark, Picture } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type {
  PressDownloadsSection,
  PressFactsSection,
  PressLogosSection,
  PressPicturesSection,
} from "@/lib/marketing/content";

import { Wordmark } from "../../brand/wordmark";
import { Head, MoreLabel, Section, Status } from "../../kit/base";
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

export function PressDownloads({ section, site }: SectionProps<PressDownloadsSection>) {
  return (
    <Section section={section} tight>
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {section.items.map((d) => {
          const coming = d.status === "coming" || !d.href;
          const inner = (
            <>
              <CompanyPicto icon={d.icon} size="sm" />
              <h3 className="ld-h4 font-semibold">{d.title}</h3>
              <p className="ld-small min-h-12 text-muted">{d.body}</p>
              <span className="mt-auto flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm">
                <span className="text-muted">{d.format}</span>
                {coming ? (
                  <Status kind="coming">{site.settings.land.status.coming}</Status>
                ) : d.download ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <ArrowDownToLine aria-hidden="true" className="size-4" />
                    {d.linkLabel}
                  </span>
                ) : (
                  <MoreLabel>{d.linkLabel}</MoreLabel>
                )}
              </span>
            </>
          );
          return (
            <li key={d.title} className="flex min-w-0">
              {coming ? (
                <div className="ld-feat w-full gap-3!">{inner}</div>
              ) : (
                <a
                  className="ld-feat w-full gap-3! text-foreground no-underline"
                  download={d.download || undefined}
                  href={d.href}
                >
                  {inner}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function PressLogos({ section, site }: SectionProps<PressLogosSection>) {
  const newTab = site.settings.labels.library.opensInNewTab;
  return (
    <Section section={section} tone={section.tone ?? "muted"}>
      <ul className="grid gap-6 md:grid-cols-2">
        {section.grounds.map((g) => (
          <li key={g.ground} className="flex min-w-0 flex-col gap-2">
            <div
              className={cn(
                "grid h-[200px] place-items-center rounded-(--radius-lg) text-foreground",
                g.ground === "dark" ? "dark bg-background" : "light bg-surface-secondary",
              )}
            >
              <Wordmark
                className="h-auto w-[56%] max-w-[300px] min-w-[120px]"
                locale={site.locale}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <p className="ld-small text-muted">{g.caption}</p>
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                {g.files?.map((f) => (
                  <FileLink key={f.href} href={f.href} newTabLabel={newTab}>
                    {f.label}
                  </FileLink>
                ))}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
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
 * One product picture as the board draws it: a pale tile with a part of the screen at real size,
 * the frame cut by the tile's bottom edge (a phone zoomed and cut the same way), and the caption
 * on a chip in the tile's corner.
 */
export function PressPictures({ section, site }: SectionProps<PressPicturesSection>) {
  return (
    <Section section={section} tight>
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {section.items.map((s) => {
          const phone = s.frame === "phone" || s.frame === "android";
          return (
            <li key={s.src} className="co-pic">
              <div className={phone ? "co-pic-phone" : "co-pic-frame"}>
                <Shot
                  caption={false}
                  className="m-0"
                  crop={phone ? 0.4 : undefined}
                  flush={phone ? undefined : ["b"]}
                  shot={{ ...s, bar: s.bar ?? (s.url ? "address" : "none") }}
                  sizes="(max-width: 639px) 92vw, 344px"
                  words={site.settings.land.status}
                />
              </div>
              {s.caption ? (
                <p className="co-pic-cap">
                  <Picture aria-hidden="true" className="size-3.5 flex-none" />
                  {s.caption}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function PressFacts({ section, site }: SectionProps<PressFactsSection>) {
  const id = section.anchor ?? section._key;
  const b = section.boilerplate;
  const words = b.text.trim().split(/\s+/).length;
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
              <CopyButton copied={b.copied} copy={b.copy} text={b.text} />
            </div>
            <p className="ld-body text-foreground!">{b.text}</p>
          </div>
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
