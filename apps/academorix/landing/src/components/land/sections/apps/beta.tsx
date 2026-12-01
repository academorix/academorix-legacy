/**
 * `appBeta` on `/download`: why to join beside the sign-up form (the phone betas on TestFlight and
 * Google Play testing, and "email me" for a desktop app with no public installer yet). Store
 * buttons show only for a store with a listing or a public beta: the others would lead here.
 */
import type { AppBetaSection } from "@/src/constants/marketing/content";
import { getDownloadLinks } from "@/src/functions/marketing/desktop-release.function";
import { APP_LINKS, STORE_URLS } from "@/src/functions/marketing/site.function";
import { inReviewWord } from "@/src/functions/marketing/status-words.function";

import { Checks, Head, Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { BetaForm } from "./beta-form";
import { StoreBadges } from "./store-badges";

export async function AppBeta({ section, site }: SectionProps<AppBetaSection>) {
  const id = section.anchor ?? section._key;
  const links = await getDownloadLinks();
  // A desktop app you can already download needs no "email me" option.
  const hide = (["mac", "windows"] as const).filter((p) => links[p]);
  // The Android badge is never a link (its build is in review): the row shows with the iPhone listing.
  const listed = APP_LINKS.appStore;
  return (
    <Section head={false} id={id}>
      <div className="grid items-start gap-12 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <div className="flex flex-col items-start gap-6">
          <Head
            className="mb-0!"
            eyebrow={section.eyebrow}
            id={`${id}-heading`}
            lede={section.body}
            mark={section.titleMark}
            title={section.title}
          />
          <Checks items={section.points} />
          {listed ? (
            <StoreBadges
              inReview={inReviewWord(site.settings.land.status.review, site.locale)}
              labels={site.settings.labels.store}
              links={{
                appStore: APP_LINKS.appStore,
                googlePlay: APP_LINKS.googlePlay,
                appStoreListed: Boolean(STORE_URLS.appStore),
                googlePlayListed: Boolean(STORE_URLS.googlePlay),
              }}
            />
          ) : null}
        </div>
        <BetaForm copy={site.settings.forms} hide={hide} labelledBy={`${id}-heading`} />
      </div>
    </Section>
  );
}
