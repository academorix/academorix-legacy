import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type {
  JobTourSection,
  ProductShot,
  RoleArt,
  RoleRowSection,
  ShipStatus,
  SiteSettingsDoc,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { Cap, Checks, Eyebrow, Section, Title } from "#components/land/kit/base";
import { ShipChip } from "../land-core";
import type { SectionProps } from "../types";
import { Art, Framed } from "./art";
import { withFacts } from "./facts";

/**
 * The picture side of a row. A composition (`art`) is drawn as the board composes it. A framed
 * screen with a cut edge (`flush`) bleeds past the column to the section's edge on that side, at
 * the board's width (782 px); one that stands alone keeps the board's width, or its column's.
 */
function Picture({
  shot,
  art,
  width,
  settings,
}: {
  shot?: ProductShot;
  art?: RoleArt;
  width?: number;
  settings: SiteSettingsDoc;
}) {
  if (art) return <Art art={art} className="mx-auto w-full" />;
  if (!shot) return null;
  const end = shot.flush?.includes("r");
  const start = shot.flush?.includes("l");
  const bleed = end || start;
  const status = shot.status && shot.status !== "shipped" ? shot.status : null;
  return (
    <figure
      className={cn("ld-shot ro-pic", bleed && "ro-bleed", end && "is-end", start && "is-start")}
      style={width ? { ["--ro-pic-w" as string]: `${width}px` } : undefined}
    >
      <div className="ro-pic-frame relative">
        <Framed shot={shot} sizes={bleed ? "782px" : "(max-width: 899px) 92vw, 662px"} />
        {status ? (
          <span className="ld-corner">
            <ShipChip settings={settings} status={status} />
          </span>
        ) : null}
      </div>
      {shot.caption ? <Cap>{shot.caption}</Cap> : null}
    </figure>
  );
}

/** One row: the words on one side, the picture on the other; `flip` swaps the sides. */
function Row({
  id,
  flip,
  lead,
  heading,
  title,
  mark,
  body,
  bullets,
  bulletStatus,
  noteStatus,
  shot,
  art,
  width,
  settings,
}: {
  id: string;
  flip: boolean;
  /** The line above the title (the counter or an eyebrow) and any chip. */
  lead: ReactNode;
  heading: "h2" | "h3";
  title: string;
  mark?: string;
  body: string;
  bullets: readonly string[];
  /** Points not on general sale yet carry their chip after their words. */
  bulletStatus?: readonly { text: string; status: ShipStatus }[];
  /** A chip under the points. */
  noteStatus?: ShipStatus;
  shot?: ProductShot;
  art?: RoleArt;
  width?: number;
  settings: SiteSettingsDoc;
}) {
  const statusOf = (text: string) => bulletStatus?.find((b) => b.text === text)?.status;
  return (
    <div className={cn("ld-frow ro-row", flip && "flip")}>
      <div className="ld-ftext">
        {lead}
        <Title as={heading} id={id} mark={mark} size="h2">
          {title}
        </Title>
        <p className="ld-body text-muted">{withFacts(body)}</p>
        {bulletStatus?.length ? (
          <ul className="ld-checks">
            {bullets.map((b) => (
              <li key={b}>
                {withFacts(b)}
                <ShipChip
                  className="ms-1.5 align-middle"
                  settings={settings}
                  status={statusOf(b)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <Checks items={bullets.map(withFacts)} />
        )}
        {noteStatus ? <ShipChip settings={settings} status={noteStatus} /> : null}
      </div>
      <div className="ro-side min-w-0">
        <Picture art={art} settings={settings} shot={shot} width={width} />
      </div>
    </div>
  );
}

/**
 * `jobTour` — the person's top jobs (`#what-you-use` on the role pages), one row each: "Job 1 of
 * 4", the job, a sentence, its points and the screen it happens in, as the board composes it (a
 * console screen cut by the section's edge, or the zoomed phone with one card lifted in front).
 * Rows alternate sides.
 */
export function JobTour({ section, site }: SectionProps<JobTourSection>) {
  const id = section.anchor ?? section._key;
  const total = section.items.length;
  return (
    <Section className="ro-clip" section={section} tight>
      <ol className="flex flex-col gap-(--ld-sec-tight)">
        {section.items.map((job, i) => (
          <li key={job.title}>
            <Row
              art={job.art}
              body={job.body}
              bulletStatus={job.bulletStatus}
              bullets={job.bullets}
              flip={i % 2 === 1}
              heading="h3"
              id={`${id}-${i + 1}`}
              lead={
                section.counter || job.status ? (
                  <div className="flex flex-wrap items-center gap-3">
                    {section.counter ? (
                      <Eyebrow>{fill(section.counter, { n: i + 1, total })}</Eyebrow>
                    ) : null}
                    <ShipChip settings={site.settings} status={job.status} />
                  </div>
                ) : null
              }
              noteStatus={job.noteStatus}
              settings={site.settings}
              shot={job.art ? undefined : job.shot}
              title={job.title}
              width={job.shotWidth}
            />
          </li>
        ))}
      </ol>
    </Section>
  );
}

/**
 * `roleRow` — one feature on its own row ("Who viewed my child's data", "Consent centre", the
 * desk's pickup check on a dark band): eyebrow, title, a sentence and its points beside the
 * composed picture or the framed screen.
 */
export function RoleRow({ section, site }: SectionProps<RoleRowSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section className="ro-clip" head={false} id={id} section={section} tight>
      <Row
        art={section.art}
        body={section.body}
        bulletStatus={section.bulletStatus}
        bullets={section.bullets}
        flip={Boolean(section.flip)}
        heading="h2"
        id={`${id}-heading`}
        lead={section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
        mark={section.titleMark}
        settings={site.settings}
        shot={section.shot}
        title={section.title ?? ""}
      />
    </Section>
  );
}
