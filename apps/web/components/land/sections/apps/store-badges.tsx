"use client";

/**
 * The store buttons and the "email me" links of `/download` (moved here from
 * `components/marketing/store-badges.tsx` and `app-downloads.tsx`, same logic). A store button
 * opens its listing when the build has one (`STORE_URLS`), else the public beta (TestFlight /
 * Google Play testing, `TESTING_URLS`); with neither it goes to the beta form on this page and
 * ticks that device there. Styled in-house: the official badges need the stores' artwork.
 */
import { LogoApple, LogoGooglePlay } from "@gravity-ui/icons";
import { buttonVariants, cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { UiLabels } from "@/lib/marketing/content";
import { BETA_PLATFORM_EVENT } from "@/lib/marketing/store-link";

import { useNewTabLabel } from "../../kit/link";
import { motion } from "../../kit/motion";

/** Where the beta form sits on the page. */
export const BETA_ANCHOR = "#beta";

/** Ticks `platform` in the beta form on the page. */
const pick = (platform: string) => () =>
  window.dispatchEvent(new CustomEvent(BETA_PLATFORM_EVENT, { detail: platform }));

export interface StoreLinks {
  /** The App Store listing or TestFlight link, when there is one. */
  appStore?: string;
  googlePlay?: string;
  /** True when the link is the store listing itself (not the public beta). */
  appStoreListed: boolean;
  googlePlayListed: boolean;
}

const BADGE =
  "inline-flex items-center gap-2.5 rounded-(--radius) bg-night text-chalk ring-1 ring-chalk/15 transition-colors duration-(--motion-quick) hover:bg-graphite active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:active:scale-100";
const BADGE_SIZE = {
  md: { box: "h-12 min-w-[156px] px-3.5", line: "text-[10px]", name: "text-base" },
  lg: {
    box: "h-13 min-w-[168px] ps-3.5 pe-4.5 rounded-[calc(var(--radius)*2)]",
    line: "text-[11px]",
    name: "text-xl leading-none",
  },
} as const;

function Badge({
  href,
  label,
  onPress,
  icon,
  line,
  name,
  size,
}: {
  href: string;
  label: string;
  onPress?: () => void;
  icon: ReactNode;
  line: string;
  name: string;
  size: keyof typeof BADGE_SIZE;
}) {
  const external = href.startsWith("http");
  const newTab = useNewTabLabel();
  const z = BADGE_SIZE[size];
  const badge = cn(BADGE, z.box);
  // A store badge is a picture of a button, so it carries no external mark after its words; it
  // still opens a new tab and says so to a screen reader (PAGE-TYPES 22).
  return (
    <a
      aria-label={external ? `${label} ${newTab}` : label}
      className={badge}
      data-cta={`download.store.${name.toLowerCase().replace(/\s+/g, "-")}`}
      href={href}
      rel={external ? "noopener noreferrer" : undefined}
      target={external ? "_blank" : undefined}
      onClick={onPress}
    >
      {icon}
      <span className="flex flex-col gap-px text-start leading-tight">
        <span className={z.line}>{line}</span>
        <span className={cn("font-semibold", z.name)}>{name}</span>
      </span>
    </a>
  );
}

/** Both store buttons, or one of them (`only`). */
export function StoreBadges({
  links,
  labels,
  only,
  size = "md",
  className,
}: {
  links: StoreLinks;
  labels: UiLabels["store"];
  only?: "ios" | "android";
  /** `lg`: the bigger buttons of the "Get the Academorix app" band. */
  size?: "md" | "lg";
  className?: string;
}) {
  const icon = size === "lg" ? "size-6.5" : "size-6";
  return (
    // The store buttons rise 60 ms apart when they come into view (kit stagger, brand motion).
    <div
      className={cn("flex flex-wrap", size === "lg" ? "gap-3" : "gap-2", className)}
      {...motion("stagger")}
    >
      {only === "android" ? null : (
        <Badge
          href={links.appStore ?? BETA_ANCHOR}
          icon={<LogoApple aria-hidden="true" className={icon} />}
          label={links.appStoreListed ? labels.appStoreLabel : labels.appStoreBetaLabel}
          line={labels.appStoreLine}
          name={labels.appStore}
          size={size}
          onPress={links.appStore ? undefined : pick("ios")}
        />
      )}
      {only === "ios" ? null : (
        <Badge
          href={links.googlePlay ?? BETA_ANCHOR}
          icon={
            <LogoGooglePlay aria-hidden="true" className={size === "lg" ? "size-6" : "size-5"} />
          }
          label={links.googlePlayListed ? labels.playLabel : labels.playBetaLabel}
          line={labels.playLine}
          name={labels.googlePlay}
          size={size}
          onPress={links.googlePlay ? undefined : pick("android")}
        />
      )}
    </div>
  );
}

/**
 * A desktop app with no installer yet: "Email me when it's ready" scrolls to the beta form and
 * ticks that device there.
 */
export function NotifyLink({
  platform,
  children,
  icon,
  primary,
  size = "md",
}: {
  platform: string;
  children: ReactNode;
  icon?: ReactNode;
  primary?: boolean;
  size?: "md" | "lg";
}) {
  return (
    <a
      className={cn(
        buttonVariants({ variant: primary ? "primary" : "outline", size }),
        "rounded-(--radius) whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        primary && "shadow-[0_0_0_1.5px_var(--keyline)]",
        size === "lg" && "h-12 px-5 text-base",
      )}
      data-cta={`download.notify.${platform}`}
      data-volt={primary ? "" : undefined}
      href={BETA_ANCHOR}
      onClick={pick(platform)}
    >
      {icon}
      {children}
    </a>
  );
}
