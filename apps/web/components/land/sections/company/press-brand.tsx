/**
 * The press kit's brand guide (ACA-2340): the guide is this page's own sections, under
 * `#brand-guide`, so a journalist sees the brand without opening a file.
 *
 * - `pressColours` — each brand colour on its swatch with HEX, RGB and OKLCH (converted from the
 *   token by `lib/marketing/brand-palette.ts`, never typed) and a copy button; the lime scale; and
 *   text-on-ground pairs, each ratio computed and judged against WCAG AA in words and a mark;
 * - `pressType` — one specimen row per face, set in that face, with its families, weights, stack
 *   tokens and licence (`lib/marketing/brand-facts.ts`) and each family's Google Fonts page;
 * - `pressGuide` — the guide's head at `#brand-guide`: the jump bar (a client island), the title
 *   and the guide's parts numbered in reading order.
 *
 * Server components (the copy buttons are the client islands); every word is content. Brand
 * colours are the brand's own fixed values (a swatch is the same in light and dark), drawn from the
 * token's OKLCH text.
 */
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { Fragment, type ReactNode } from "react";

import { TYPE_FACES } from "@/lib/marketing/brand-facts";
import {
  BRAND_OKLCH,
  pairContrast,
  paletteEntry,
  type BrandColour,
} from "@/lib/marketing/brand-palette";
import type {
  PressColoursSection,
  PressGuideSection,
  PressTypeSection,
} from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { Head, Section } from "../../kit/base";
import { Stagger } from "../../kit/motion";
import type { SectionProps } from "../types";
import { CopyButton } from "./copy-button";
import { NewTabMark } from "./parts";
import { PressJump } from "./press-jump";

/** The ink that reads best on a brand ground: graphite or chalk, whichever contrasts more. */
function inkOn(ground: BrandColour): BrandColour {
  return pairContrast("graphite", ground).ratio >= pairContrast("chalk", ground).ratio
    ? "graphite"
    : "chalk";
}

/** A brand ground and its ink, as inline colours (the token's own OKLCH text). */
const paint = (ground: BrandColour, ink: BrandColour = inkOn(ground)) => ({
  background: BRAND_OKLCH[ground],
  color: BRAND_OKLCH[ink],
});

export function PressColours({ section }: SectionProps<PressColoursSection>) {
  return (
    <Section section={section}>
      <Stagger as="ul" className="co-swatches">
        {section.swatches.map((s) => {
          const e = paletteEntry(s.colour);
          return (
            <li key={s.colour} className="co-sw">
              <span aria-hidden="true" className="co-sw-chip" style={paint(s.colour)}>
                Aa
              </span>
              <div className="co-sw-body">
                <h3 className="co-sw-name">
                  {s.name}
                  <code dir="ltr">{e.token}</code>
                </h3>
                <p className="ld-small text-muted">{s.role}</p>
                <dl className="co-sw-vals" dir="ltr">
                  <dt>HEX</dt>
                  <dd>{e.hex}</dd>
                  <dt>RGB</dt>
                  <dd>{e.rgb.join(" ")}</dd>
                  <dt>OKLCH</dt>
                  <dd>{e.oklchText}</dd>
                </dl>
                <CopyButton
                  context={s.name}
                  copied={section.copied}
                  copy={section.copy}
                  text={e.hex}
                />
              </div>
            </li>
          );
        })}
      </Stagger>
      <ol aria-label={section.scaleLabel} className="co-scale" dir="ltr">
        {section.scale.map((s) => (
          <li key={s.colour} style={paint(s.colour)}>
            <span>{s.label}</span>
            <span>{paletteEntry(s.colour).hex}</span>
          </li>
        ))}
      </ol>
      <ul className="co-pairs">
        {section.pairs.map((p) => {
          const { ratio, aa } = pairContrast(p.fg, p.bg);
          const Icon = aa ? CircleCheck : CircleXmark;
          return (
            <li key={`${p.fg}-${p.bg}`} className="co-pair">
              <span aria-hidden="true" className="co-pair-demo" style={paint(p.bg, p.fg)}>
                Aa
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <b className="font-semibold">{p.label}</b>
                <span className={cn("co-verdict", aa ? "is-ok" : "is-no")}>
                  <Icon aria-hidden="true" className="size-3.5 flex-none" />
                  <span dir="ltr">{ratio.toFixed(1)}:1</span>
                  <span>· {aa ? section.pass : section.fail}</span>
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** A reading-text sample: `**word**` is set bold. */
function sampleText(text: string): ReactNode {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <b key={i}>{part.slice(2, -2)}</b>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    );
}

/** The script each face's samples are written in (they stay in it in every language). */
const SAMPLE_LANG = {
  display: "en",
  sans: "en",
  endorse: "en",
  arabic: "ar",
  cyrillic: "ru",
} as const;

export function PressType({ section, site }: SectionProps<PressTypeSection>) {
  const newTab = site.settings.labels.library.opensInNewTab;
  // In Arabic the Arabic row leads; in Russian the Cyrillic one.
  const lead = site.locale === "ar" ? "arabic" : site.locale === "ru" ? "cyrillic" : undefined;
  const rows = lead
    ? [...section.rows].sort((a, b) => Number(b.face === lead) - Number(a.face === lead))
    : section.rows;
  return (
    <Section section={section} tone={section.tone ?? "muted"}>
      <Stagger as="ul" className="co-specs">
        {rows.map((r) => {
          const face = TYPE_FACES[r.face];
          const lang = SAMPLE_LANG[r.face];
          return (
            <li key={r.face} className="co-spec">
              <div
                className={cn("co-sample", `is-${r.face}`)}
                dir={lang === "ar" ? "rtl" : "ltr"}
                lang={lang}
              >
                <p className="co-sample-main">{sampleText(r.sample)}</p>
                {r.sampleBody ? <p className="co-sample-body">{sampleText(r.sampleBody)}</p> : null}
              </div>
              <div className="co-spec-meta">
                <h3 className="text-base font-semibold" dir="ltr" lang="en">
                  {face.families.join(" · ")}
                </h3>
                <p className="ld-small text-muted">{r.role}</p>
                <ul className="co-weights">
                  {face.weights.map((w) => (
                    <li key={w} dir="ltr">
                      {w}
                    </li>
                  ))}
                </ul>
                <code className="co-spec-code">
                  <bdi dir="ltr">{[...face.tokens, face.licence].join(" · ")}</bdi>
                </code>
                <span className="flex flex-col items-start gap-1">
                  {face.families.map((family, i) => (
                    <a
                      key={family}
                      className="ld-more"
                      href={face.links[i]}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      {fill(section.linkLabel, { family })}
                      <NewTabMark label={newTab} />
                    </a>
                  ))}
                </span>
              </div>
            </li>
          );
        })}
      </Stagger>
    </Section>
  );
}

/** The guide's head: the jump bar over the title, the lede and the guide's parts, numbered. */
export function PressGuide({ section }: SectionProps<PressGuideSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section
      before={<PressJump items={section.jump} label={section.jumpLabel} />}
      head={false}
      ownHead
      section={section}
      tight
    >
      <div className="co-guide">
        <Head
          className="mb-0!"
          eyebrow={section.eyebrow}
          id={section.title ? `${id}-heading` : undefined}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        />
        <ol className="co-toc">
          {section.parts.map((p, i) => (
            <li key={p.href}>
              <a className="co-toc-link" href={p.href}>
                <span aria-hidden="true" className="co-toc-n">
                  {i + 1}
                </span>
                {p.label}
              </a>
            </li>
          ))}
        </ol>
      </div>
    </Section>
  );
}
