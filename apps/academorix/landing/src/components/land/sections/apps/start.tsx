/**
 * `downloadStart` and `downloadTour` (boards LandDownload and LandDownloadStates): what the desktop
 * app adds beside the first launch step by step, and the install and first-launch screens two by
 * two, each in its frame with its caption. A first-launch step shows only for a platform that
 * has an installer today (a Linux step once the newest release carries a Linux file), and the steps
 * show only once one does: "Installed in a minute" never sits beside "Coming soon" (ACA-2818).
 */
import type { DownloadStartSection, DownloadTourSection } from "@/src/constants/marketing/content";

import { getDownloadLinks } from "@/src/functions/marketing/desktop-release.function";

import { Checks, Head, Section } from "../../kit/base";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { getReleaseInfo } from "./release";

export async function DownloadStart({ section }: SectionProps<DownloadStartSection>) {
  const id = section.anchor ?? section._key;
  const [release, links] = await Promise.all([getReleaseInfo(), getDownloadLinks()]);
  const has: Record<string, boolean> = {
    mac: Boolean(links.mac),
    windows: Boolean(links.windows),
    linux: Boolean(release?.installers.some((f) => f.os === "linux")),
  };
  const steps = section.steps.filter((s) => !s.platform || has[s.platform]);
  const installable = has.mac || has.windows || has.linux;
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
        {installable ? (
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
        ) : null}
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
