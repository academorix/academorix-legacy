/**
 * The two store buttons of the utility pages (moved here from `components/marketing/store-badges.tsx`,
 * same logic): each opens its store listing when the build has one (`STORE_URLS`), else the public
 * beta (`TESTING_URLS`), else `/download`, the beta sign-up form. Styled in-house, the same look as
 * the `/download` page's buttons: the official badges need the stores' artwork.
 *
 * Android (owner, 25 Nov 2026): the Google Play build is in review, so that badge is never a link:
 * the store's name with the word "In review".
 */
import { LogoApple, LogoGooglePlay } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type { UiLabels } from "@/lib/marketing/content";
import { APP_LINKS, DOWNLOAD_HREF, STORE_URLS } from "@/lib/marketing/site";
import { inReviewWord } from "@/lib/marketing/status-words";

import { Cta } from "../../kit/cta";

function Badge({
  href,
  label,
  icon,
  line,
  name,
  track,
  newTab,
}: {
  href: string;
  label: string;
  /** The screen-reader words for a link that opens a new tab. */
  newTab: string;
  icon: ReactNode;
  line: string;
  name: string;
  track: string;
}) {
  const external = href.startsWith("http");
  // A badge is a picture of a button: no external mark, but it opens a new tab and says so
  // (PAGE-TYPES 22). aria-label replaces the content, so the words go inside the label.
  return (
    <a
      aria-label={external ? `${label} ${newTab}` : label}
      className="inline-flex h-12 min-w-[156px] items-center gap-2.5 rounded-(--radius) bg-night px-3.5 text-chalk ring-1 ring-chalk/15 transition-colors duration-(--motion-quick) hover:bg-graphite focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-(--press-scale) active:bg-graphite motion-reduce:active:scale-100"
      data-cta={track}
      href={href}
      rel={external ? "noopener noreferrer" : undefined}
      target={external ? "_blank" : undefined}
    >
      {icon}
      <span className="flex flex-col text-start leading-tight">
        <span className="text-[10px]">{line}</span>
        <span className="text-base font-semibold">{name}</span>
      </span>
    </a>
  );
}

/** A store whose app is not on sale yet: the badge's picture, no link, no press state. */
function PendingBadge({ icon, line, name }: { icon: ReactNode; line: string; name: string }) {
  return (
    <span
      className="inline-flex h-12 min-w-[156px] cursor-default items-center gap-2.5 rounded-(--radius) bg-night px-3.5 text-chalk ring-1 ring-chalk/15"
      data-status="review"
    >
      {icon}
      <span className="flex flex-col text-start leading-tight">
        <span className="text-[10px] font-semibold">{line}</span>
        <span className="text-base font-semibold">{name}</span>
      </span>
    </span>
  );
}

export function FlowStoreBadges({
  labels,
  locale,
  className,
  newTabLabel = "(opens in a new tab)",
  inReview,
}: {
  labels: UiLabels["store"];
  locale: Locale;
  className?: string;
  /** `labels.library.opensInNewTab`, in the page's language. */
  newTabLabel?: string;
  /** `settings.land.status.review`; the table in `inReviewWord` answers while the field is missing. */
  inReview?: string;
}) {
  const download = localePath(DOWNLOAD_HREF, locale);
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      <Badge
        href={APP_LINKS.appStore ?? download}
        icon={<LogoApple aria-hidden="true" className="size-6" />}
        label={STORE_URLS.appStore ? labels.appStoreLabel : labels.appStoreBetaLabel}
        line={labels.appStoreLine}
        name={labels.appStore}
        newTab={newTabLabel}
        track="flow.store.app-store"
      />
      <PendingBadge
        icon={<LogoGooglePlay aria-hidden="true" className="size-5" />}
        line={inReviewWord(inReview, locale)}
        name={labels.googlePlay}
      />
    </div>
  );
}

/**
 * The app's own scheme (`academorix://…`) as the page's main action: for in-app browsers that do
 * not hand a universal link over. A plain link (never prefetched), no Referer.
 */
export function OpenInApp({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Cta href={href} rel="noreferrer" size="lg" track="flow.open-in-app">
      {children}
    </Cta>
  );
}
