import Image from "next/image";
import type { CSSProperties } from "react";

import type { StudioSurfacesSection } from "@/lib/marketing/content";

import { Checks, Eyebrow, Section, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { LoopFrames, PauseSwitch } from "./loop";

/**
 * `studioSurfaces` — every sport's surface (LandCoachStudioP1): words and checks beside the board,
 * which turns from pitch to court, pool, tennis court and mat in turn. The surface names below it
 * are a real radio group: picking one stops the turn and shows that surface (CSS `:has`, no
 * script). Under the two, a tile per surface with the sports drawn on it.
 */
export function StudioSurfaces({ section }: SectionProps<StudioSurfacesSection>) {
  const id = section.anchor ?? section._key;
  const seconds = section.seconds ?? 3;
  const n = section.surfaces.length;
  return (
    <Section head={false} id={id} tone={section.tone}>
      <div className="ld-frow">
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title ?? ""}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          {section.checks?.length ? <Checks items={section.checks} /> : null}
        </div>
        <div className="cs-loop flex min-w-0 flex-col gap-4">
          <LoopFrames
            className="cs-stage"
            frames={section.surfaces.map((s) => s.shot)}
            seconds={seconds}
            sizes="(max-width: 899px) 92vw, 600px"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <fieldset className="cs-tabs">
              <legend className="sr-only">{section.pickerLabel}</legend>
              {section.surfaces.map((s, i) => {
                const style = {
                  "--cs-t": `${n * seconds}s`,
                  "--cs-d": `${-((n - i) % n) * seconds}s`,
                } as CSSProperties;
                return (
                  <label key={s.key} className="cs-tab" data-i={i} data-n={n} style={style}>
                    <input
                      className="sr-only"
                      data-pick={i}
                      name={`${id}-surface`}
                      type="radio"
                      value={s.key}
                    />
                    {s.title}
                  </label>
                );
              })}
            </fieldset>
            <PauseSwitch pause={section.pauseLabel} play={section.playLabel} />
          </div>
        </div>
      </div>
      <ul className="cs-tiles mt-(--ld-head-gap)">
        {section.surfaces.map((s) => (
          <li key={s.key}>
            <figure className="flex flex-col gap-2.5">
              <span className="cs-tile-pic">
                {/* The caption names the surface; the picture repeats the board above. */}
                <Image
                  alt=""
                  height={s.shot.height}
                  sizes="(max-width: 767px) 46vw, 230px"
                  src={s.shot.src}
                  width={s.shot.width}
                />
              </span>
              <figcaption className="flex flex-col gap-0.5">
                <b className="text-sm font-semibold">{s.title}</b>
                <span className="text-[13px] text-muted">{s.body}</span>
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </Section>
  );
}
