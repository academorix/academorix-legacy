import { cn } from "@heroui/styles";

import type { StudioKindsSection } from "@/lib/marketing/content";

import { Eyebrow } from "../../kit/base";
import { LiveMoment } from "../../kit/motion";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";

const TONE = { default: "", muted: "alt", night: "dark ld-band" } as const;

/**
 * `studioKinds` — "Three kinds of board, one for every sport" (board LandCoachStudioLayersP3): the
 * field board's surface picker, the swim set builder and the technique sequence side by side, each
 * a light cropped frame of the console in its tray, under its name and who it is for.
 */
export function StudioKinds({ section }: SectionProps<StudioKindsSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-sec tight csl-kinds-sec", TONE[section.tone ?? "default"])}
      id={id}
    >
      <div className="ld-wrap flex flex-col gap-12 max-[899px]:gap-8">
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
                "ld-lead m-0 max-w-[500px] text-muted",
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
        <ul className="csl-kinds">
          {section.kinds.map((k) => (
            <li key={k.title} className="csl-kind">
              <div className="kh">
                <h3 className="m-0">{k.title}</h3>
                <p className="m-0">{k.body}</p>
              </div>
              <LiveMoment>
                <Shot caption={false} shot={k.shot} sizes="(max-width: 899px) 92vw, 384px" tray />
              </LiveMoment>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
