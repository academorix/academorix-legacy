/**
 * `appOptions` — "One app for every family" (board LandAppSection): the free Academorix app and
 * the academy's own app in the stores. Each card opens on a drawn phone home screen: three
 * neighbouring apps, dimmed, and the highlighted icon with its name. Drawn with tokens and icons
 * (no artwork); the terms line comes from the price book through the content document.
 */
import { Calendar, Camera, Envelope, Puzzle, Shield } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, SVGProps } from "react";

import type { AppOption, AppOptionsSection } from "@/lib/marketing/content";

import { Checks, Section, Status } from "../../kit/base";
import type { SectionProps } from "../types";

const NEIGHBOURS: ComponentType<SVGProps<SVGSVGElement>>[] = [Calendar, Envelope, Camera];

function HomeScreen({ option, apps }: { option: AppOption; apps: string[] }) {
  const [first, ...rest] = apps.map((name, i) => ({ name, Icon: NEIGHBOURS[i] ?? Calendar }));
  const tile = ({ name, Icon }: { name: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }) => (
    <span key={name} className="ap-app dim">
      <span className="ap-ico">
        <Icon />
      </span>
      <span>{name}</span>
    </span>
  );
  return (
    <div aria-label={option.homeAlt} className={cn("ap-home", option.key)} role="img">
      {first ? tile(first) : null}
      <span className="ap-app hl">
        {option.key === "shared" ? (
          <span className="ap-ico ax">
            <i />
          </span>
        ) : (
          <span className="ap-ico own">
            <Shield />
          </span>
        )}
        <span>{option.appName}</span>
      </span>
      {rest.map(tile)}
    </div>
  );
}

export function AppOptions({ section, site }: SectionProps<AppOptionsSection>) {
  return (
    <Section headSize="h1" section={section}>
      <div className="grid gap-6 min-[900px]:grid-cols-2">
        {section.options.map((o) => (
          <article
            key={o._key ?? o.key}
            className="flex flex-col overflow-hidden rounded-(--radius-lg) bg-surface shadow-(--surface-shadow)"
          >
            <HomeScreen apps={section.homeApps} option={o} />
            <div className="flex w-full grow flex-col items-start gap-3.5 p-6 md:px-8 md:pt-7 md:pb-8">
              <div className="flex flex-wrap gap-2">
                {o.chips?.map((c) =>
                  c.kind === "plan" ? (
                    <Status key={c.label} kind="ok">
                      {c.label}
                    </Status>
                  ) : (
                    <span key={c.label} className="ld-st">
                      <Puzzle aria-hidden="true" />
                      {c.label}
                    </span>
                  ),
                )}
                {o.status && o.status !== "shipped" ? (
                  <Status kind={o.status}>{site.settings.land.status[o.status]}</Status>
                ) : null}
              </div>
              <h3 className="ld-h3">{o.title}</h3>
              <p className="ld-body text-muted">{o.body}</p>
              <Checks className="mt-1" items={o.checks} />
              <p className="ap-price mt-auto">
                <b>{o.priceLead}</b>
                <span>{o.priceNote}</span>
              </p>
            </div>
          </article>
        ))}
      </div>
    </Section>
  );
}
