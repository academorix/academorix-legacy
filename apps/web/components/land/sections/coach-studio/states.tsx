import Image from "next/image";
import type { CSSProperties } from "react";

import type { StudioScrollStatesSection } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { Eyebrow } from "../../kit/base";
import { WindowFrame } from "../../kit/frames";
import type { SectionProps } from "../types";
import { layersOf } from "./row";
import { settleOn, Stack, type Pose } from "./stack";

/** The three state cards (board LandCoachStudioLayersP1): 384 × 300 each. */
const W = 384;
const H = 300;
const APART: Pose = { w: W, h: H, cx: 150, cy: 196, rx: 55, rz: -40, s: 0.42, gap: 64 };
const HALF: Pose = { w: W, h: H, cx: 192, cy: 166, rx: 26, rz: -14, s: 0.6, gap: 22 };
const FLAT = settleOn(W, H, 16, 352);
const DOWN: Pose = {
  w: W,
  h: H,
  cx: FLAT.settle.x,
  cy: FLAT.settle.y,
  rx: 0,
  rz: 0,
  s: FLAT.settle.s,
  gap: 0,
};

const pct = (n: number) => `${Math.round((n * 1000) / W) / 10}%`;
const cqw = (n: number) => `${Math.round((n * 1000) / W) / 10}cqw`;

/**
 * `studioScrollStates` — the hero's three states side by side under a rail from 0 to 100 %
 * (board LandCoachStudioLayersP1): fully apart, halfway with the editor's frame showing faintly,
 * and the flat editor. Stills; the phone boards leave this section out, so phones do too.
 */
export function StudioScrollStates({ section, doc }: SectionProps<StudioScrollStatesSection>) {
  const id = section.anchor ?? section._key;
  const { layers } = layersOf(doc);
  const editor = section.editor;
  const sanity = editor.image?.asset ? urlFor(editor.image).url() : null;

  const frame = (faint: boolean) => (
    <div
      className="csl-editor"
      style={
        {
          insetInlineStart: pct(FLAT.frame.left),
          width: pct(FLAT.frame.width),
          top: `calc(${cqw(FLAT.frame.top)} - 18px)`,
          opacity: faint ? 0.3 : 1,
        } as CSSProperties
      }
    >
      <WindowFrame theme={editor.theme ?? "dark"}>
        <Image
          alt={faint ? "" : editor.image?.alt || editor.alt}
          height={editor.height}
          loader={sanity ? sanityLoader : undefined}
          sizes="352px"
          src={sanity ?? editor.src}
          width={editor.width}
        />
      </WindowFrame>
    </div>
  );

  const stages = [
    <Stack
      key="a"
      label={section.states[0]?.label ?? ""}
      layers={layers}
      pose={APART}
      uid={`${id}-1`}
    />,
    <Stack
      key="b"
      label={section.states[1]?.label ?? ""}
      layers={layers}
      pose={HALF}
      uid={`${id}-2`}
      under={frame(true)}
    />,
    <div key="c" className="csl-settled">
      <Stack
        label={section.states[2]?.label ?? ""}
        layers={layers}
        pose={DOWN}
        settle={FLAT.settle}
        uid={`${id}-3`}
        under={frame(false)}
      />
    </div>,
  ];

  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="ld-sec tight csl-states-sec max-[899px]:hidden"
      id={id}
    >
      <div className="ld-wrap flex flex-col gap-8">
        <div className="csl-states-head">
          <div className="flex max-w-[640px] flex-col gap-4">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <h2 className="ld-h2 m-0" id={`${id}-heading`}>
              {section.title}
            </h2>
          </div>
          {section.lede ? (
            <p className="ld-small m-0 max-w-[440px] text-muted">{section.lede}</p>
          ) : null}
        </div>
        <div aria-hidden="true" className="csl-rail">
          {section.rail.map((r, i) => (
            <span key={r} className={i < 2 ? "on" : undefined}>
              {r}
            </span>
          ))}
        </div>
        <ol className="csl-states">
          {section.states.map((s, i) => (
            <li key={s.title}>
              <figure className="csl-state">
                {stages[i]}
                <figcaption className="flex flex-col gap-2">
                  <span className="csl-sn">
                    <b>{i + 1}</b>
                    <span>{s.title}</span>
                  </span>
                  <span className="ld-small text-muted">{s.body}</span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
