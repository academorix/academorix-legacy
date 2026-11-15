/**
 * The press kit's sections (boards LandPressKitP1, P2), at `/press`:
 *
 * - `pressDownloads` — the files: each card says what it holds, its format and how to get it (a
 *   download with the new-tab mark, a page, or a Coming chip while it does not exist yet);
 * - `pressLogos` — the wordmark on the grounds the brand allows, the files for each, do and don't;
 * - `pressPictures` — product pictures in their frames, each with its caption;
 * - `pressFacts` — the company in short, the paragraph about us (copy button, counted words) and
 *   the press contact.
 *
 * Server components (the copy button is the one client island); every word is content.
 */
import { CircleCheck, CircleXmark, Picture } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type {
  PressDownloadsSection,
  PressFactsSection,
  PressLogosSection,
  PressPicturesSection,
  ProductShot,
} from "@/lib/marketing/content";

import { Wordmark } from "../../brand/wordmark";
import { Head, More, Picto, Section, Status } from "../../kit/base";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { CopyButton } from "./copy-button";
import { Details, Flag, MailLink, NewTabMark } from "./parts";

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
  const newTab = site.settings.labels.library.opensInNewTab;
  return (
    <Section section={section}>
      <ul className="ld-fgrid c4">
        {section.items.map((d) => {
          const coming = d.status === "coming" || !d.href;
          return (
            <li key={d.title} className="ld-feat gap-3!">
              {d.icon ? <Picto icon={d.icon} size="sm" /> : null}
              <h3 className="ld-h3">{d.title}</h3>
              <p className="ld-small">{d.body}</p>
              <div className="mt-auto flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-2">
                <span className="ld-small text-muted">{d.format}</span>
                {coming ? (
                  <Status kind="coming">{site.settings.land.status.coming}</Status>
                ) : d.download ? (
                  <FileLink href={d.href!} newTabLabel={newTab}>
                    {d.linkLabel}
                  </FileLink>
                ) : (
                  <More href={d.href!}>{d.linkLabel}</More>
                )}
              </div>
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
          <li key={g.ground} className="flex min-w-0 flex-col gap-3">
            <div
              className={cn(
                "grid aspect-[16/7] place-items-center rounded-(--radius-lg) text-foreground shadow-[0_0_0_1px_var(--separator)]",
                g.ground === "dark" ? "dark bg-background" : "light bg-surface",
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
                {g.files.map((f) => (
                  <FileLink key={f.href} href={f.href} newTabLabel={newTab}>
                    {f.label}
                  </FileLink>
                ))}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {[
          { list: section.dos, ok: true },
          { list: section.donts, ok: false },
        ].map(({ list, ok }) => (
          <div key={list.title} className="ld-feat gap-3!">
            <h3 className="ld-h4 inline-flex items-center gap-2 font-semibold">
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
 * How wide a framed picture sits in its tile: screens across; a phone at a share of the tile's
 * width that keeps it inside the tile's fixed 16:11 height at every width.
 */
function tileWidth(frame: ProductShot["frame"]) {
  return frame === "phone" || frame === "android" ? "w-[26%]" : "w-full";
}

export function PressPictures({ section, site }: SectionProps<PressPicturesSection>) {
  return (
    <Section section={section}>
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {section.items.map((s) => (
          <li key={s.src} className="flex min-w-0 flex-col gap-3">
            <div className="grid aspect-[16/11] place-items-center overflow-hidden rounded-(--radius-lg) bg-surface-secondary p-5">
              <Shot
                caption={false}
                className={cn("m-0", tileWidth(s.frame))}
                shot={s}
                sizes="(max-width: 639px) 92vw, 400px"
                words={site.settings.land.status}
              />
            </div>
            {s.caption ? (
              <p className="ld-small inline-flex items-start gap-2 text-muted">
                <Picture aria-hidden="true" className="mt-0.5 size-4 flex-none" />
                {s.caption}
              </p>
            ) : null}
          </li>
        ))}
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
