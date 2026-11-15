/**
 * `appGet` — "Get the Academorix app" (board LandAppSection): the store buttons on a soft band,
 * beside a card with the QR code to `/app` (which sends a phone to the App Store or Google Play).
 * The store links come from the one source (`APP_LINKS`): a store with no listing or public beta
 * leads to the beta form on the page. The QR card is left out on phones (they are the phone).
 */
import Image from "next/image";

import type { AppGetSection } from "@/lib/marketing/content";
import { APP_LINKS, STORE_URLS } from "@/lib/marketing/site";

import { Section } from "../../kit/base";
import type { SectionProps } from "../types";
import { StoreBadges } from "./store-badges";

export function AppGet({ section, site }: SectionProps<AppGetSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section flushTop head={false} id={id}>
      <div className="ap-get">
        <div className="flex flex-col items-start gap-5">
          <h2 className="ld-h2" id={`${id}-heading`}>
            {section.title}
          </h2>
          <p className="ld-body max-w-[46ch] text-muted">{section.body}</p>
          <StoreBadges
            labels={site.settings.labels.store}
            links={{
              appStore: APP_LINKS.appStore,
              googlePlay: APP_LINKS.googlePlay,
              appStoreListed: Boolean(STORE_URLS.appStore),
              googlePlayListed: Boolean(STORE_URLS.googlePlay),
            }}
            size="lg"
          />
        </div>
        <figure className="ap-getqr m-0 max-[767px]:hidden">
          <span className="ap-qr lg">
            <Image
              alt={section.qr.alt}
              height={216}
              src="/shots/apps/app-qr.png"
              unoptimized
              width={216}
            />
          </span>
          <figcaption className="flex max-w-[220px] flex-col gap-2">
            <b className="ld-h4">{section.qr.title}</b>
            <span className="ld-small text-muted">{section.qr.body}</span>
            <span className="ap-mono text-muted" dir="ltr">
              {section.qr.url}
            </span>
          </figcaption>
        </figure>
      </div>
    </Section>
  );
}
