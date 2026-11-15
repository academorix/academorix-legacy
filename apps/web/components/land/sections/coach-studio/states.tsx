import { cn } from "@heroui/styles";

import type { StudioScrollStatesSection } from "@/lib/marketing/content";

import { Eyebrow } from "../../kit/base";
import { LiveMoment } from "../../kit/motion";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { sportOf } from "./row";
import { Stack, type Pose } from "./stack";

/** The two stack states (board LandCoachStudioLayersP1): 384 × 300 each. */
const W = 384;
const H = 300;
const APART: Pose = { w: W, h: H, cx: 192, cy: 214, rx: 55, rz: -40, s: 0.431, gap: 60 };
const TOGETHER: Pose = { w: W, h: H, cx: 192, cy: 167, rx: 30, rz: -16, s: 0.56, gap: 20 };

/**
 * `studioScrollStates` — "From layers to the board you use" (board LandCoachStudioLayersP1): the
 * stack apart, the layers closed up, and the drill as one flat board in Coach Studio (a light
 * cropped frame in its tray). Stills; a state marked `phone: false` is left out on a phone, and the
 * numbers follow what is shown.
 */
export function StudioScrollStates({ section, doc }: SectionProps<StudioScrollStatesSection>) {
  const id = section.anchor ?? section._key;
  const sport = sportOf(doc, section.sport);
  const poses = [APART, TOGETHER];

  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec tight csl-states-sec" id={id}>
      <div className="ld-wrap flex flex-col gap-10 max-[899px]:gap-6">
        <div className="csl-states-head">
          <div className="flex max-w-[640px] flex-col gap-4">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <h2 className="ld-h2 m-0" id={`${id}-heading`}>
              {section.title}
            </h2>
          </div>
          {section.lede ? (
            <p
              className={cn(
                "ld-lead m-0 max-w-[470px] text-muted",
                section.ledeShort && "max-[899px]:hidden",
              )}
            >
              {section.lede}
            </p>
          ) : null}
          {section.ledeShort ? (
            <p className="ld-lead m-0 text-muted min-[900px]:hidden">{section.ledeShort}</p>
          ) : null}
        </div>
        <ol className="csl-states">
          {section.states.map((s, i) => (
            <li key={s.title} className={s.phone === false ? "max-[899px]:hidden" : undefined}>
              <figure className="csl-state">
                {i < 2 && sport ? (
                  <Stack
                    board={sport.board}
                    label={s.label}
                    layers={sport.layers}
                    pose={poses[i]!}
                    uid={`${id}-${i}`}
                  />
                ) : (
                  <LiveMoment className="csl-flatfr">
                    <Shot caption={false} shot={section.shot} sizes="384px" tray />
                  </LiveMoment>
                )}
                <figcaption className="flex flex-col gap-2">
                  <span className="csl-sn">
                    <b aria-hidden="true" />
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
