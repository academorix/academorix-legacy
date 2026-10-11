import { LogoApple, LogoGooglePlay } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type { UiLabels } from "@/lib/marketing/content";
import { DOWNLOAD_HREF, STORE_URLS } from "@/lib/marketing/site";

/**
 * App-store buttons, styled in-house (the official badges need the stores' artwork). Each opens
 * its store listing when the build has it (`STORE_URLS`), and `/download` — the beta sign-up
 * (TestFlight / Google Play testing) — until then.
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
  /** On `/download` itself: only the stores whose listing is set (the rest would link here). */
  listedOnly?: boolean;
}) {
  if (listedOnly && !STORE_URLS.appStore && !STORE_URLS.googlePlay) return null;
  const cls =
    "inline-flex h-14 min-w-[180px] items-center gap-3 rounded-[6px] bg-night px-4 text-chalk shadow-[0_0_0_1px_oklch(0.34_0.006_125)] transition-transform duration-(--motion-quick) ease-(--ease-press) hover:bg-graphite active:scale-(--press-scale) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none motion-reduce:active:scale-100";
  const download = localePath(DOWNLOAD_HREF, locale);
  return (
    <div className={cn("flex flex-wrap gap-3", className)}>
      {listedOnly && !STORE_URLS.appStore ? null : (
        <a
          aria-label={STORE_URLS.appStore ? labels.appStoreLabel : labels.appStoreBetaLabel}
          className={cls}
          href={STORE_URLS.appStore ?? download}
        >
          <LogoApple aria-hidden className="size-7" />
          <span className="flex flex-col leading-tight">
            <span className="text-[11px]">{labels.appStoreLine}</span>
            <span className="text-lg font-semibold">{labels.appStore}</span>
          </span>
        </a>
      )}
      {listedOnly && !STORE_URLS.googlePlay ? null : (
        <a
          aria-label={STORE_URLS.googlePlay ? labels.playLabel : labels.playBetaLabel}
          className={cls}
          href={STORE_URLS.googlePlay ?? download}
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
