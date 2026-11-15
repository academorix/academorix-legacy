import Image from "next/image";

import type { StudioLayersHeroSection } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { Bars, Eyebrow, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { WindowFrame } from "../../kit/frames";
import { AiMark } from "../../brand/ai-mark";
import type { SectionProps } from "../types";
import { HeroStates } from "./hero-states";
import { LayerChips } from "./parts";
import { settleOn, Stack, type Pose } from "./stack";

/** The desktop hero stage (board LandCoachStudioLayersP1): 1200 × 820, every layer named. */
const DESK: Pose = { w: 1200, h: 820, cx: 462, cy: 610, rx: 55, rz: -40, s: 1, gap: 80 };
/** The editor the layers settle into: 48 px in, 1104 px wide. */
const FLAT = settleOn(DESK.w, DESK.h, 48, 1104);
/** The phone hero stage (board LandCoachStudioLayersPhoneP1): a still, numbered. */
const PHONE: Pose = { w: 350, h: 420, cx: 200, cy: 282, rx: 55, rz: -40, s: 0.46, gap: 64 };

const pct = (n: number, of: number) => `${Math.round((n * 1000) / of) / 10}%`;
const cqw = (n: number, of: number) => `${Math.round((n * 1000) / of) / 10}cqw`;

/**
 * `studioLayersHero` — the page's top (boards LandCoachStudioLayersP1 and PhoneP1): the head, the
 * three state chips and the board pulled apart into its seven layers. On a wide screen the chips
 * show the stack apart, halfway or lying flat on the editor (./hero-states, an instant switch: the
 * scroll-linked motion comes later); under reduced motion the flat editor stands still with its layer
 * chips; on a phone the stack is a still with the layers listed under it, top to bottom.
 */
export function StudioLayersHero({ section }: SectionProps<StudioLayersHeroSection>) {
  const id = section.anchor ?? section._key;
  const editor = section.editor;
  const sanity = editor.image?.asset ? urlFor(editor.image).url() : null;
  const top = [...section.layers].reverse();
  const n = (key: string) =>
    String(section.layers.findIndex((l) => l.key === key) + 1).padStart(2, "0");

  /** The editor frame under the stack, faded in as the layers land on its empty board. */
  const frame = (
    <div
      className="csl-editor"
      style={{
        insetInlineStart: pct(FLAT.frame.left, DESK.w),
        width: pct(FLAT.frame.width, DESK.w),
        top: `calc(${cqw(FLAT.frame.top, DESK.w)} - 18px)`,
      }}
    >
      <WindowFrame theme={editor.theme ?? "dark"}>
        <Image
          alt={editor.image?.alt || editor.alt}
          height={editor.height}
          loader={sanity ? sanityLoader : undefined}
          sizes="(max-width: 1279px) 86vw, 1104px"
          src={sanity ?? editor.src}
          width={editor.width}
        />
      </WindowFrame>
    </div>
  );

  const note = section.note ? (
    <div
      aria-hidden="true"
      className="csl-brk"
      style={{ insetInlineStart: pct(846, DESK.w), top: pct(650, DESK.h), width: pct(330, DESK.w) }}
    >
      <span className="k1" />
      <span className="k2" />
      <span className="kk">
        <Bars size="sm" />
        {section.note.label}
      </span>
      <p>{section.note.body}</p>
    </div>
  ) : null;

  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec dark ld-band csl-hero" id={id}>
      <span aria-hidden="true" className="csl-guides" />
      <div className="ld-wrap csl-hero-wrap">
        <header className="csl-hero-head">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
            {section.title}
          </Title>
          {section.lede ? (
            <p className={section.ledeShort ? "ld-lead max-md:hidden" : "ld-lead"}>
              {section.lede}
            </p>
          ) : null}
          {section.ledeShort ? <p className="ld-lead md:hidden">{section.ledeShort}</p> : null}
          {section.ctas?.length ? (
            <Actions className="csl-hero-actions">
              {section.ctas.map((c) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={c.variant === "primary" ? "primary" : "outline"}
                >
                  {c.label}
                </Cta>
              ))}
            </Actions>
          ) : null}
        </header>

        <div className="csl-hero-desk">
          <HeroStates steps={section.steps} stepsLabel={section.stepsLabel}>
            <Stack
              label={section.stackLabel}
              labels="all"
              layers={section.layers}
              over={note}
              pose={DESK}
              settle={FLAT.settle}
              tags
              uid={`${id}-d`}
              under={frame}
              words={section.words}
            />
          </HeroStates>
          <LayerChips
            chips={section.flatChips}
            className="csl-flatchips"
            icon="eye"
            label={section.flatChipsLabel}
            words={section.words}
          />
        </div>

        <div className="csl-hero-phone">
          <Stack
            label={section.stackLabel}
            labels="nums"
            layers={section.layers}
            pose={PHONE}
            uid={`${id}-m`}
          />
          <ul aria-label={section.legendLabel} className="csl-legend">
            {top.map((l) => (
              <li key={l.key}>
                <b aria-hidden="true" className="csl-n">
                  {n(l.key)}
                </b>
                <b className="csl-t">
                  {l.key === "ai" ? <AiMark className="size-4 text-(--ai-ink)" /> : null}
                  {l.title}
                </b>
                <small>{l.note}</small>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
