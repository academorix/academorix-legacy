"use client";

/**
 * The store buttons and the "email me" links of `/download` (moved here from
 * `components/marketing/store-badges.tsx` and `app-downloads.tsx`, same logic). A store button
 * opens its listing when the build has one (`STORE_URLS`), else the public beta (TestFlight /
 * Google Play testing, `TESTING_URLS`); with neither it goes to the beta form on this page and
 * ticks that device there. Styled in-house: the official badges need the stores' artwork.
 *
 * Android is the exception (owner, 25 Nov 2026): the Google Play build is in review, so its badge is
 * never a link, whatever `STORE_URLS` / `TESTING_URLS` hold: the store's name with the word "In
 * review" (`inReviewWord`). It becomes a link again when the owner says the listing is live.
 */
import { LogoApple, LogoGooglePlay } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { UiLabels } from "@/src/constants/marketing/content";
import { BETA_PLATFORM_EVENT } from "@/src/functions/marketing/store-link.function";

import { Cta } from "#components/land/kit/cta";
import { useNewTabLabel } from "#components/land/kit/link";
import { motion } from "#components/land/kit/motion";

/** Where the beta form sits on the page. */
export const BETA_ANCHOR = "#beta";

/** Ticks `platform` in the beta form on the page. */
const pick = (platform: string) => () =>
  window.dispatchEvent(new CustomEvent(BETA_PLATFORM_EVENT, { detail: platform }));

export interface StoreLinks {
  /** The App Store listing or TestFlight link, when there is one. */
  appStore?: string;
  /** Not used while the Android build is in review: its badge is never a link. */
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

/** A store whose app is not on sale yet: the badge's picture without a link or a press state. */
function PendingBadge({
  icon,
  line,
  name,
  size,
}: {
  icon: ReactNode;
  /** The word that says why it is not a link ("In review"). */
  line: string;
  name: string;
  size: keyof typeof BADGE_SIZE;
}) {
  const z = BADGE_SIZE[size];
  return (
    <span
      className={cn(
        "inline-flex cursor-default items-center gap-2.5 rounded-(--radius) bg-night text-chalk ring-1 ring-chalk/15",
        z.box,
      )}
      data-status="review"
    >
      {icon}
      <span className="flex flex-col gap-px text-start leading-tight">
        <span className={cn("font-semibold", z.line)}>{line}</span>
        <span className={cn("font-semibold", z.name)}>{name}</span>
      </span>
    </span>
  );
}

/** Both store buttons, or one of them (`only`). */
export function StoreBadges({
  links,
  labels,
  inReview,
  only,
  size = "md",
  className,
}: {
  links: StoreLinks;
  labels: UiLabels["store"];
  /** `inReviewWord(settings.land.status.review, locale)`: the Android badge's word. */
  inReview: string;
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
        <PendingBadge
          icon={
            <LogoGooglePlay aria-hidden="true" className={size === "lg" ? "size-6" : "size-5"} />
          }
          line={inReview}
          name={labels.googlePlay}
          size={size}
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
    <Cta
      href={BETA_ANCHOR}
      size={size}
      track={`download.notify.${platform}`}
      variant={primary ? "primary" : "secondary"}
      onClick={pick(platform)}
    >
      {icon}
      {children}
    </Cta>
  );
}
