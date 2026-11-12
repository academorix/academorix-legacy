"use client";

import {
  ArrowDownToLine,
  CircleCheck,
  Clock,
  Envelope,
  LogoAndroid,
  LogoApple,
  LogoMacos,
  LogoWindows,
} from "@gravity-ui/icons";
import { buttonVariants, cn } from "@heroui/styles";
import { useSyncExternalStore, type ComponentType, type SVGProps } from "react";

import {
  BETA_PLATFORM_EVENT,
  detectPlatform,
  type VisitorPlatform,
} from "@/lib/marketing/store-link";

import { Badge } from "./badge";
import { Display } from "./display";

/**
 * What one platform's button does, decided on the server from the site's download links:
 * `download` an installer, open a `store` listing (or its public beta), or, with nothing to
 * link yet, `form`: scroll to the sign-up form on the page and tick that device.
 */
export interface PlatformAction {
  platform: VisitorPlatform;
  name: string;
  audience: string;
  requirements: string;
  kind: "download" | "store" | "form";
  href: string;
  label: string;
  /** Desktop apps with no public installer yet. */
  comingSoon: boolean;
}

export interface AppDownloadsCopy {
  /** `{platform}` already left in place: filled here with the detected platform's name. */
  leadTitle: string;
  leadFallback: string;
  leadFallbackBody: string;
  comingSoon: string;
  requirementsLabel: string;
  allHref: string;
  allLabel: string;
}

const LOGO: Record<VisitorPlatform, ComponentType<SVGProps<SVGSVGElement>>> = {
  mac: LogoMacos,
  windows: LogoWindows,
  ios: LogoApple,
  android: LogoAndroid,
};

const noop = () => () => {};
/** The visitor's platform, known only in the browser (the page itself is cached for everyone). */
function useVisitorPlatform(): VisitorPlatform | null {
  return useSyncExternalStore(
    noop,
    () => detectPlatform(navigator.userAgent, navigator.maxTouchPoints),
    () => null,
  );
}

function ActionButton({ action, lead = false }: { action: PlatformAction; lead?: boolean }) {
  const primary = lead || action.kind !== "form";
  const Icon =
    action.kind === "download" ? ArrowDownToLine : action.kind === "form" ? Envelope : null;
  return (
    <a
      className={cn(
        buttonVariants({ variant: primary ? "primary" : "secondary", size: lead ? "lg" : "md" }),
        "rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        primary && "shadow-[0_0_0_1.5px_var(--keyline)]",
        !lead && "w-full",
      )}
      data-cta={`download.${action.kind === "form" ? "notify." : ""}${action.platform}`}
      data-volt={primary ? "" : undefined}
      download={action.kind === "download" ? "" : undefined}
      href={action.href}
      rel={action.kind === "store" ? "noopener" : undefined}
      onClick={
        action.kind === "form"
          ? () =>
              window.dispatchEvent(
                new CustomEvent(BETA_PLATFORM_EVENT, { detail: action.platform }),
              )
          : undefined
      }
    >
      {Icon ? <Icon aria-hidden className="size-4 shrink-0" /> : null}
      {action.label}
    </a>
  );
}

function SoonBadge({ label }: { label: string }) {
  return (
    <Badge className="self-start" tone="soon">
      <Clock aria-hidden className="size-3" />
      {label}
    </Badge>
  );
}

/**
 * `/download`: the button for the visitor's own device first, then every platform. The list is
 * the same for everyone (and without JavaScript); only the lead panel changes once the browser
 * says what it is, and it keeps its height so nothing jumps.
 */
export function AppDownloads({
  actions,
  copy,
}: {
  actions: readonly PlatformAction[];
  copy: AppDownloadsCopy;
}) {
  const platform = useVisitorPlatform();
  const lead = actions.find((a) => a.platform === platform) ?? null;
  const LeadLogo = lead ? LOGO[lead.platform] : null;
  return (
    <div className="flex flex-col gap-8" data-cta-area="download">
      <div
        aria-live="polite"
        className="relative isolate flex min-h-44 flex-col items-start gap-4 overflow-hidden rounded-[6px] bg-surface p-6 shadow-(--surface-shadow) md:flex-row md:items-center md:justify-between md:p-8"
        data-testid="download-lead"
      >
        {/* The trial band's treatment: brand lanes fading in from the end side, the mark's bar
            at the start. Decorative, static, and mirrored by the logical sides in RTL. */}
        <div
          aria-hidden
          className="brand-pattern-lanes brand-pattern-fade-end pointer-events-none absolute inset-y-0 end-0 -z-[1] w-2/3 opacity-70 sm:w-1/2"
        />
        <span
          aria-hidden
          className="absolute inset-y-0 start-0 w-1 bg-mark [transform:skewX(var(--lean))]"
        />
        <div className="flex min-w-0 items-start gap-4">
          {LeadLogo ? (
            <span className="flex size-12 shrink-0 items-center justify-center rounded-(--radius) bg-surface-secondary">
              <LeadLogo aria-hidden className="size-7" />
            </span>
          ) : null}
          <div className="flex min-w-0 flex-col gap-2">
            <Display as="h3" size="title">
              {lead ? copy.leadTitle.replace("{platform}", lead.name) : copy.leadFallback}
            </Display>
            <p className="type-body text-muted">
              {lead ? `${lead.audience}. ${lead.requirements}` : copy.leadFallbackBody}
            </p>
            {lead?.comingSoon ? <SoonBadge label={copy.comingSoon} /> : null}
          </div>
        </div>
        {lead ? (
          <ActionButton lead action={lead} />
        ) : (
          <a
            className={cn(
              buttonVariants({ variant: "secondary", size: "lg" }),
              "rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
            )}
            href={copy.allHref}
          >
            {copy.allLabel}
          </a>
        )}
      </div>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" id={copy.allHref.slice(1)}>
        {actions.map((a) => {
          const Logo = LOGO[a.platform];
          const mine = a.platform === platform;
          return (
            <li
              key={a.platform}
              className={cn(
                "flex flex-col gap-4 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow)",
                mine && "outline-2 outline-mark",
              )}
              data-platform={a.platform}
            >
              <div className="flex items-center justify-between gap-3">
                <Logo aria-hidden className="size-8" />
                {a.comingSoon ? <SoonBadge label={copy.comingSoon} /> : null}
              </div>
              <div className="flex flex-col gap-1">
                <h3 className="type-title flex items-center gap-2">
                  {a.name}
                  {mine ? <CircleCheck aria-hidden className="size-4 text-mark" /> : null}
                </h3>
                <p className="type-body text-muted">{a.audience}</p>
              </div>
              <p className="type-caption text-muted">
                <span className="font-semibold text-foreground">{copy.requirementsLabel}</span>{" "}
                {a.requirements}
              </p>
              <div className="mt-auto pt-2">
                <ActionButton action={a} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
