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
  "inline-flex h-12 min-w-[156px] items-center gap-2.5 rounded-(--radius) bg-night px-3.5 text-chalk ring-1 ring-chalk/15 transition-colors duration-(--motion-quick) hover:bg-graphite active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:active:scale-100";

function Badge({
  href,
  label,
  onPress,
  icon,
  line,
  name,
}: {
  href: string;
  label: string;
  onPress?: () => void;
  icon: ReactNode;
  line: string;
  name: string;
}) {
  const external = href.startsWith("http");
  return (
    <a
      aria-label={label}
      className={BADGE}
      data-cta={`download.store.${name.toLowerCase().replace(/\s+/g, "-")}`}
      href={href}
      rel={external ? "noopener" : undefined}
      onClick={onPress}
    >
      {icon}
      <span className="flex flex-col text-start leading-tight">
        <span className="text-[10px]">{line}</span>
        <span className="text-base font-semibold">{name}</span>
      </span>
    </a>
  );
}

/** Both store buttons, or one of them (`only`). */
export function StoreBadges({
  links,
  labels,
  only,
  className,
}: {
  links: StoreLinks;
  labels: UiLabels["store"];
  only?: "ios" | "android";
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {only === "android" ? null : (
        <Badge
          href={links.appStore ?? BETA_ANCHOR}
          icon={<LogoApple aria-hidden="true" className="size-6" />}
          label={links.appStoreListed ? labels.appStoreLabel : labels.appStoreBetaLabel}
          line={labels.appStoreLine}
          name={labels.appStore}
          onPress={links.appStore ? undefined : pick("ios")}
        />
      )}
      {only === "ios" ? null : (
        <Badge
          href={links.googlePlay ?? BETA_ANCHOR}
          icon={<LogoGooglePlay aria-hidden="true" className="size-5" />}
          label={links.googlePlayListed ? labels.playLabel : labels.playBetaLabel}
          line={labels.playLine}
          name={labels.googlePlay}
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
