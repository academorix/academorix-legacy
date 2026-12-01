"use client";

/**
 * The panel under `/download`'s title: the button for the visitor's own device. The page is
 * cached for everyone, so the device is known only in the browser; until then (and without
 * JavaScript, or on a device with no app) the panel offers every download. Every variant is drawn
 * in the same grid cell and only the visitor's is visible, so the panel keeps one height and
 * nothing moves when the device becomes known.
 */
import { ArrowDownToLine } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useSyncExternalStore } from "react";

import type { UiLabels } from "@/src/constants/marketing/content";
import {
  detectPlatform,
  type VisitorPlatform,
} from "@/src/functions/marketing/store-link.function";

import { More, Status } from "#components/land/kit/base";
import { Cta } from "#components/land/kit/cta";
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

function Variant({
  action,
  fallbackTitle,
  fallbackBody,
  others,
  othersHref,
  stores,
  storeLabels,
  inReview,
  shown,
}: {
  action: LeadAction | null;
  fallbackTitle: string;
  fallbackBody: string;
  others: string;
  othersHref: string;
  stores: StoreLinks;
  storeLabels: UiLabels["store"];
  inReview: string;
  shown: boolean;
}) {
  const phone = action?.platform === "ios" || action?.platform === "android";
  return (
    <div
      aria-hidden={shown ? undefined : true}
      className={cn(
        "flex flex-col items-start gap-5 [grid-area:1/1] md:flex-row md:items-center md:justify-between",
        !shown && "invisible",
      )}
      data-platform={action?.platform ?? "any"}
    >
      <div className="flex min-w-0 items-start gap-5">
        <span aria-hidden="true" className="ap-appico" data-ld-enter="mark">
          <i />
        </span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 className="ld-h3">{action ? action.title : fallbackTitle}</h2>
          <p className="ld-small text-muted">{action ? action.meta : fallbackBody}</p>
          {action && (action.chip || action.notes || action.comingSoon) ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
              {action.chip ? <Status kind="ok">{action.chip}</Status> : null}
              {action.comingSoon ? <Status kind="coming">{action.comingSoon}</Status> : null}
              {action.notes ? (
                <More className="text-sm" href={action.notes.href}>
                  {action.notes.label}
                </More>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
        {action && phone ? (
          <StoreBadges
            inReview={inReview}
            labels={storeLabels}
            links={stores}
            only={action.platform as "ios" | "android"}
          />
        ) : action?.download ? (
          <Cta
            href={action.download.href}
            size="lg"
            track={`download.lead.${action.platform}`}
            variant="primary"
          >
            <ArrowDownToLine aria-hidden="true" className="size-4" />
            {action.download.label}
          </Cta>
        ) : action?.notify ? (
          <NotifyLink platform={action.platform} size="lg">
            {action.notify}
          </NotifyLink>
        ) : null}
        <More className="text-sm" href={othersHref}>
          {others}
        </More>
      </div>
    </div>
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
  inReview,
}: {
  actions: LeadAction[];
  fallbackTitle: string;
  fallbackBody: string;
  others: string;
  othersHref: string;
  stores: StoreLinks;
  storeLabels: UiLabels["store"];
  inReview: string;
}) {
  const platform = useVisitorPlatform();
  const lead = actions.find((a) => a.platform === platform) ?? null;
  const common = { fallbackTitle, fallbackBody, others, othersHref, stores, storeLabels, inReview };
  return (
    <div
      className="ap-lead relative grid rounded-(--radius-lg) bg-surface p-6 shadow-(--surface-shadow) md:px-8 md:py-7"
      data-testid="download-lead"
    >
      <Variant action={null} shown={!lead} {...common} />
      {actions.map((a) => (
        <Variant key={a.platform} action={a} shown={lead === a} {...common} />
      ))}
    </div>
  );
}
