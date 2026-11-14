/**
 * `moduleTour` on the platform page (`/features`), as the LandPlatform boards draw it: the number,
 * eyebrow and status, the title, one sentence, who uses it and its tour on one side, one or two
 * shots on the other, then the part's features in a row of four underneath. Bands alternate:
 * `flip` puts the shots on the reading-start side. Server component.
 */
import { cn } from "@heroui/styles";

import type { ModuleTourSection } from "@/lib/marketing/content";

import { Eyebrow, More, Section, Title } from "../../kit/base";
import { Photo } from "../../kit/photo";
import { Shot } from "../../kit/shot";
import { ShipChip } from "../land-core";
import type { SectionProps } from "../types";

/** "Used by" from site settings once the shell carries it (`siteSettings.land.usedBy`). */
function usedByLabel(land: object): string | undefined {
  const v = (land as { usedBy?: unknown }).usedBy;
  return typeof v === "string" && v ? v : undefined;
}

export function ModuleBand({ section, site }: SectionProps<ModuleTourSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  const usedBy = usedByLabel(site.settings.land);
  const hasMedia = section.shots.length > 0 || Boolean(section.photo);
  return (
    <Section tight head={false} id={id} tone={section.tone}>
      <div className={cn(hasMedia ? "ld-frow" : "ld-narrow", hasMedia && section.flip && "flip")}>
        <div className="ld-ftext">
          <div className="flex flex-wrap items-center gap-3">
            <span aria-hidden="true" className="pf-num">
              {section.number}
            </span>
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <ShipChip settings={site.settings} status={section.status} />
          </div>
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-body text-muted">{section.lede}</p> : null}
          {section.who.length ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {usedBy ? <span className="ld-label me-1 text-muted">{usedBy}</span> : null}
              <ul aria-label={usedBy} className="flex flex-wrap gap-1.5">
                {section.who.map((r) => (
                  <li key={r} className="ld-chip">
                    {site.settings.land.roles[r]}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {section.tourLink ? (
            <More href={section.tourLink.href}>{section.tourLink.label}</More>
          ) : null}
        </div>
        {hasMedia ? (
          <div className="flex min-w-0 flex-col items-center gap-6">
            {section.photo && !section.shots.length ? (
              <Photo locale={site.locale} photo={section.photo} ratio="4 / 3" />
            ) : null}
            {section.shots.map((s) => (
              <Shot
                key={s.src}
                className={cn("w-full", s.width < s.height && "max-w-[400px]")}
                shot={s}
                sizes={
                  s.width < s.height
                    ? "(max-width: 899px) 86vw, 400px"
                    : "(max-width: 899px) 92vw, 680px"
                }
                words={words}
              />
            ))}
          </div>
        ) : null}
      </div>
      {section.features.length ? (
        <ul className="pf-feats">
          {section.features.map((f) => (
            <li key={f.title}>
              <h3 className="ld-h4">{f.title}</h3>
              <p className="ld-small text-muted">
                {f.body}
                {f.status && f.status !== "shipped" ? (
                  <>
                    {" "}
                    <ShipChip
                      className="ms-0.5 align-middle"
                      settings={site.settings}
                      status={f.status}
                    />
                  </>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}
