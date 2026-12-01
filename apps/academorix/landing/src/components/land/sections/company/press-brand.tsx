/**
 * The press kit's brand guide (ACA-2340): the guide is this page's own sections, under
 * `#brand-guide`, so a journalist sees the brand without opening a file.
 *
 * - `pressColours` — each brand colour on its swatch with HEX, RGB and OKLCH (converted from the
 *   token by `src/functions/marketing/brand-palette.function.ts`, never typed) and a copy button; the lime scale; and
 *   text-on-ground pairs, each ratio computed and judged against WCAG AA in words and a mark;
 * - `pressType` — one specimen row per face, set in that face, with its families, weights, stack
 *   tokens and licence (`src/functions/marketing/brand-facts.function.ts`) and each family's Google Fonts page;
 * - `pressGuide` — the guide's head at `#brand-guide`: the jump bar (a client island), the title
 *   and the guide's parts numbered in reading order;
 * - `pressSlash` — the wordmark's own slash at the lean on a night stage (the slash field allowed
 *   there: a stage), wiped in once, and the four brand patterns, each with where it belongs;
 * - `pressDrawings` — brand drawings (theme-aware, drawn inline), pictograms and the AI mark.
 *
 * Server components (the copy buttons are the client islands); every word is content. Brand
 * colours are the brand's own fixed values (a swatch is the same in light and dark), drawn from the
 * token's OKLCH text.
 */
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { Fragment, type ReactNode } from "react";

import { ILLUSTRATION_NAMES } from "@academorix/brand/illustrations";

import { LEAN_DEG, TYPE_FACES } from "@/src/functions/marketing/brand-facts.function";
import {
  BRAND_OKLCH,
  pairContrast,
  paletteEntry,
  type BrandColour,
} from "@/src/functions/marketing/brand-palette.function";
import type {
  PressColoursSection,
  PressDrawingsSection,
  PressGuideSection,
  PressSlashSection,
  PressTypeSection,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { AiMark } from "#components/land/brand/ai-mark";
import { Pictogram } from "#components/land/brand/pictogram";
import { BrandIllustration } from "@/src/components/site/spot-illustration";
import { Head, Section } from "#components/land/kit/base";
import { Stagger, Wipe } from "#components/land/kit/motion";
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
                {/* words-ok: a type sample in the aria-hidden swatch, the same in every language */}
                Aa
              </span>
              <div className="co-sw-body">
                <h3 className="co-sw-name">
                  {s.name}
                  <code dir="ltr">{e.token}</code>
                </h3>
                <p className="ld-small text-muted">{s.role}</p>
                <dl className="co-sw-vals" dir="ltr">
                  {/* words-ok: a colour format's name, the same in every language */}
                  <dt>HEX</dt>
                  <dd>{e.hex}</dd>
                  {/* words-ok: a colour format's name, the same in every language */}
                  <dt>RGB</dt>
                  <dd>{e.rgb.join(" ")}</dd>
                  {/* words-ok: a colour format's name, the same in every language */}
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
                {/* words-ok: a type sample in the aria-hidden pair, the same in every language */}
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

/** The slash of the wordmark (`academorix-logo-*.svg`, viewBox 0 0 420 64), as the logo draws it. */
const SLASH_POINTS = "80,4 108.875,4 100.55,59 71.675,59";

export function PressSlash({ section }: SectionProps<PressSlashSection>) {
  return (
    <Section section={section}>
      <div className="co-slash-grid">
        <Wipe bg={BRAND_OKLCH.night} className="co-slash-stage">
          <span aria-hidden="true" className="co-slash-field dark brand-pattern-slash-field" />
          <svg aria-label={section.label} className="co-slash-art" role="img" viewBox="68 0 44 64">
            <polygon fill={BRAND_OKLCH.volt} points={SLASH_POINTS} />
          </svg>
          <span className="co-slash-angle" dir="ltr">
            {String(LEAN_DEG).replace("-", "\u2212")}°
            <br />
            {/* words-ok: the design token's name, code */}
            --lean
          </span>
        </Wipe>
        <Stagger as="ul" className="co-patterns">
          {section.patterns.map((p, i) => {
            const ground: BrandColour = i % 2 ? "night" : "paper";
            return (
              <li key={p.pattern} className="co-pat">
                <span
                  aria-hidden="true"
                  className={cn("co-pat-tile", ground === "night" ? "dark" : "light")}
                  style={{ background: BRAND_OKLCH[ground] }}
                >
                  <span className={cn("co-pat-ink", `brand-pattern-${p.pattern}`)} />
                </span>
                <h3 className="text-base font-semibold">{p.title}</h3>
                <p className="ld-small text-muted">{p.body}</p>
              </li>
            );
          })}
        </Stagger>
      </div>
    </Section>
  );
}

export function PressDrawings({ section }: SectionProps<PressDrawingsSection>) {
  return (
    <Section
      section={{
        ...section,
        lede: section.lede && fill(section.lede, { count: String(ILLUSTRATION_NAMES.length) }),
      }}
      tone={section.tone ?? "muted"}
    >
      <Stagger as="ul" className="co-illos">
        {section.drawings.map((d) => (
          <li key={d.name} className="co-illo">
            <span className="co-illo-art">
              <BrandIllustration name={d.name} />
            </span>
            <span className="ld-small">{d.label}</span>
          </li>
        ))}
      </Stagger>
      <div className="mt-6 grid gap-6 min-[900px]:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
        <div className="ld-feat gap-4!">
          <h3 className="ld-h4 font-semibold">{section.pictograms.title}</h3>
          <ul className="co-pictos">
            {section.pictograms.items.map((p) => (
              <li key={p.name}>
                <Pictogram name={p.name} size={32} />
                {p.label}
              </li>
            ))}
          </ul>
        </div>
        <div className="ld-feat gap-4!">
          <h3 className="ld-h4 font-semibold">{section.aiMark.title}</h3>
          <div className="flex items-center gap-4">
            <AiMark className="size-14 text-(--ai-ink)" />
            <p className="ld-small m-0">{section.aiMark.body}</p>
          </div>
        </div>
      </div>
    </Section>
  );
}
