"use client";

/**
 * The panel under `/download`'s title: the button for the visitor's own device. The page is
 * cached for everyone, so the device is known only in the browser; until then (and without
 * JavaScript, or on a device with no app) the panel offers every download, at the same height.
 */
import { ArrowDownToLine } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useSyncExternalStore } from "react";

import type { UiLabels } from "@/lib/marketing/content";
import { detectPlatform, type VisitorPlatform } from "@/lib/marketing/store-link";

import { More, Status } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { NotifyLink, StoreBadges, type StoreLinks } from "./store-badges";

/** One platform's panel, decided on the server. */
export interface LeadAction {
  platform: VisitorPlatform;
  title: string;
  /** The line under the title (release, or who it is for and what it needs). */
  meta: string;
  /** The Mac's signed chip. */
  chip?: string;
  /** Release notes, for a desktop app with a release. */
  notes?: { label: string; href: string };
  /** A desktop installer to download, or nothing yet (`notify`). */
  download?: { href: string; label: string };
  notify?: string;
  comingSoon?: string;
}

const noop = () => () => {};
function useVisitorPlatform(): VisitorPlatform | null {
  return useSyncExternalStore(
    noop,
    () => detectPlatform(navigator.userAgent, navigator.maxTouchPoints),
    () => null,
  );
}

export function LeadPanel({
  actions,
  fallbackTitle,
  fallbackBody,
  others,
  othersHref,
  stores,
  storeLabels,
}: {
  actions: LeadAction[];
  fallbackTitle: string;
  fallbackBody: string;
  others: string;
  othersHref: string;
  stores: StoreLinks;
  storeLabels: UiLabels["store"];
}) {
  const platform = useVisitorPlatform();
  const lead = actions.find((a) => a.platform === platform) ?? null;
  const phone = lead?.platform === "ios" || lead?.platform === "android";
  return (
    <div
      aria-live="polite"
      className="ap-lead relative flex min-h-36 flex-col items-start gap-5 rounded-(--radius-lg) bg-surface p-6 shadow-(--surface-shadow) md:flex-row md:items-center md:justify-between md:p-8"
      data-testid="download-lead"
    >
      <div className="flex min-w-0 items-start gap-5">
        <span aria-hidden="true" className="ap-appico">
          <i />
        </span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 className="ld-h3">{lead ? lead.title : fallbackTitle}</h2>
          <p className="ld-small text-muted">{lead ? lead.meta : fallbackBody}</p>
          {lead && (lead.chip || lead.notes || lead.comingSoon) ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
              {lead.chip ? <Status kind="ok">{lead.chip}</Status> : null}
              {lead.comingSoon ? <Status kind="coming">{lead.comingSoon}</Status> : null}
              {lead.notes ? (
                <More className="text-sm" href={lead.notes.href}>
                  {lead.notes.label}
                </More>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <div className={cn("flex shrink-0 flex-col gap-2", "items-start md:items-end")}>
        {lead && phone ? (
          <StoreBadges
            labels={storeLabels}
            links={stores}
            only={lead.platform as "ios" | "android"}
          />
        ) : lead?.download ? (
          <Cta
            href={lead.download.href}
            size="lg"
            track={`download.lead.${lead.platform}`}
            variant="primary"
          >
            <ArrowDownToLine aria-hidden="true" className="size-4" />
            {lead.download.label}
          </Cta>
        ) : lead?.notify ? (
          <NotifyLink primary platform={lead.platform} size="lg">
            {lead.notify}
          </NotifyLink>
        ) : null}
        <More className="text-sm" href={othersHref}>
          {others}
        </More>
      </div>
    </div>
  );
}
