import { LogoApple, LogoGooglePlay } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type { UiLabels } from "@/lib/marketing/content";
import { APP_LINKS, DOWNLOAD_HREF, STORE_URLS } from "@/lib/marketing/site";

import { CtaLink } from "./cta-link";

/**
 * App-store buttons, styled in-house (the official badges need the stores' artwork). A store
 * badge shows only when the build has somewhere in that store to send people: its listing
 * (`STORE_URLS`) or its public beta (TestFlight / Google Play testing, `TESTING_URLS`). Until
 * then the store is offered as a plain "join the beta" button to `/download` (the beta sign-up
 * form) — never as an official-looking badge that doesn't open the store.
 */
export function StoreBadges({
  labels,
  locale,
  className,
  listedOnly = false,
}: {
  labels: UiLabels["store"];
  locale: Locale;
  className?: string;
  /** On `/download` itself: only the stores with a listing or public beta (the rest would link here). */
  listedOnly?: boolean;
}) {
  if (listedOnly && !APP_LINKS.appStore && !APP_LINKS.googlePlay) return null;
  const cls =
    "inline-flex h-14 min-w-[180px] items-center gap-3 rounded-[6px] bg-night px-4 text-chalk shadow-[0_0_0_1px_oklch(0.34_0.006_125)] transition-transform duration-(--motion-quick) ease-(--ease-press) hover:bg-graphite active:scale-(--press-scale) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none motion-reduce:active:scale-100";
  const download = localePath(DOWNLOAD_HREF, locale);
  const beta = (label: string, Logo: typeof LogoApple) => (
    <CtaLink href={download} size="lg" track="store-beta" variant="secondary">
      <Logo aria-hidden className="size-5" />
      {label}
    </CtaLink>
  );
  return (
    <div className={cn("flex flex-wrap gap-3", className)}>
      {!APP_LINKS.appStore ? (
        listedOnly ? null : (
          beta(labels.appStoreBetaLabel, LogoApple)
        )
      ) : (
        <a
          aria-label={STORE_URLS.appStore ? labels.appStoreLabel : labels.appStoreBetaLabel}
          className={cls}
          href={APP_LINKS.appStore}
        >
          <LogoApple aria-hidden className="size-7" />
          <span className="flex flex-col leading-tight">
            <span className="text-[11px]">{labels.appStoreLine}</span>
            <span className="text-lg font-semibold">{labels.appStore}</span>
          </span>
        </a>
      )}
      {!APP_LINKS.googlePlay ? (
        listedOnly ? null : (
          beta(labels.playBetaLabel, LogoGooglePlay)
        )
      ) : (
        <a
          aria-label={STORE_URLS.googlePlay ? labels.playLabel : labels.playBetaLabel}
          className={cls}
          href={APP_LINKS.googlePlay}
        >
          <LogoGooglePlay aria-hidden className="size-6" />
          <span className="flex flex-col leading-tight">
            <span className="text-[11px]">{labels.playLine}</span>
            <span className="text-lg font-semibold">{labels.googlePlay}</span>
          </span>
        </a>
      )}
    </div>
  );
}
