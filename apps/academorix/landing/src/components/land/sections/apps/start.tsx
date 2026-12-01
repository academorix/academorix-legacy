/**
 * `downloadStart` and `downloadTour` (boards LandDownload and LandDownloadStates): what the desktop
 * app adds beside the first launch step by step, and the install and first-launch screens two by
 * two, each in its frame with its caption. A Linux first-launch step shows only once the newest
 * release carries a Linux file.
 */
import type { DownloadStartSection, DownloadTourSection } from "@/src/constants/marketing/content";

import { Checks, Head, Section } from "#components/land/kit/base";
import { Shot } from "#components/land/kit/shot";
import type { SectionProps } from "../types";
import { getReleaseInfo } from "./release";

export async function DownloadStart({ section }: SectionProps<DownloadStartSection>) {
  const id = section.anchor ?? section._key;
  const release = await getReleaseInfo();
  const linux = Boolean(release?.installers.some((f) => f.os === "linux"));
  const steps = section.steps.filter((s) => s.platform !== "linux" || linux);
  return (
    <Section head={false} id={id} tight>
      <div className="grid items-start gap-12 min-[900px]:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Head
            className="mb-0!"
            eyebrow={section.benefitsEyebrow}
            id={`${id}-heading`}
            title={section.benefitsTitle}
          />
          <Checks items={section.benefits} />
        </div>
        <div className="flex flex-col gap-6">
          <Head className="mb-0!" eyebrow={section.stepsEyebrow} title={section.stepsTitle} />
          <ol className="ld-next">
            {steps.map((s) => (
              <li key={s._key ?? s.lead}>
                <span>
                  <b>{s.lead}</b> {s.text}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Section>
  );
}

export function DownloadTour({ section, site }: SectionProps<DownloadTourSection>) {
  return (
    <Section section={section}>
      <div className="grid gap-x-8 gap-y-12 min-[900px]:grid-cols-2">
        {section.shots.map((shot) => (
          <Shot
            key={shot.src}
            shot={shot}
            sizes="(max-width: 899px) 92vw, 584px"
            words={site.settings.land.status}
          />
        ))}
      </div>
    </Section>
  );
}
