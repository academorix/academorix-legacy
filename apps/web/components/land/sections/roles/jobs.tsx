import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type {
  JobTourSection,
  JobsSection,
  ProductShot,
  SiteSettingsDoc,
} from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { Checks, Eyebrow, Section, Status } from "../../kit/base";
import { Shot } from "../../kit/shot";
import { ShipChip } from "../land-core";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";
import { mockupShot } from "./mockups";

/** One job: the words on one side, its screen on the other; every second row is flipped. */
function JobRow({
  id,
  flip,
  lead,
  title,
  body,
  bullets,
  shot,
  settings,
}: {
  id: string;
  flip: boolean;
  /** The counter line and any chip above the title. */
  lead: ReactNode;
  title: string;
  body: string;
  bullets: readonly string[];
  shot: ProductShot;
  settings: SiteSettingsDoc;
}) {
  const phone = shot.frame === "phone" || shot.frame === "android";
  return (
    <li className={cn("ld-frow", flip && "flip")}>
      <div className="ld-ftext">
        {lead}
        <h3 className="ld-h2" id={id}>
          {title}
        </h3>
        <p className="ld-body text-muted">{withFacts(body)}</p>
        <Checks items={bullets.map(withFacts)} />
      </div>
      <div className={cn("min-w-0", phone && "mx-auto w-full max-w-[20rem]")}>
        <Shot
          shot={shot}
          sizes={phone ? "320px" : "(max-width: 899px) 92vw, 640px"}
          words={settings.land.status}
        />
      </div>
    </li>
  );
}

/**
 * `jobTour` — the person's top jobs, one row each: "Job 1 of 4", the job, a sentence, three
 * points and the captured screen it happens in (with its caption). Rows alternate sides.
 */
export function JobTour({ section, site }: SectionProps<JobTourSection>) {
  const id = section.anchor ?? section._key;
  const total = section.items.length;
  return (
    <Section section={section} tight>
      <ol className="flex flex-col gap-(--ld-sec-tight)">
        {section.items.map((job, i) => (
          <JobRow
            key={job.title}
            body={job.body}
            bullets={job.bullets}
            flip={i % 2 === 1}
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
            settings={site.settings}
            shot={job.shot}
            title={job.title}
          />
        ))}
      </ol>
    </Section>
  );
}

/**
 * `jobs` — the earlier type: the same rows, each with the captured screen of its coded mockup
 * (`./mockups`) and a number in place of the counter line.
 */
export function Jobs({ section, site }: SectionProps<JobsSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section section={section} tight>
      <ol className="flex flex-col gap-(--ld-sec-tight)">
        {section.items.map((job, i) => (
          <JobRow
            key={job.title}
            body={job.body}
            bullets={job.bullets}
            flip={i % 2 === 1}
            id={`${id}-${i + 1}`}
            lead={
              <div className="flex flex-wrap items-center gap-3">
                <span aria-hidden="true" className="ld-stat-v text-[40px]! text-mark">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {job.badge ? <Status kind="new">{job.badge}</Status> : null}
              </div>
            }
            settings={site.settings}
            shot={mockupShot(job.mockup, job.mockupLabel)}
            title={job.title}
          />
        ))}
      </ol>
    </Section>
  );
}
