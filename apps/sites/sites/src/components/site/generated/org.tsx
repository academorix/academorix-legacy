import { isOrgHubDocument, type PublicOrgHub } from "@academorix/domain";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { hubForwardTo, ogLocale, siteOrigin } from "@/src/functions/seo.function";
import { siteIndexable } from "@/src/functions/site.function";
import { localizeHref } from "@/src/functions/site-url.function";

import { generatedCtx } from "../page";
import { hubLead, hubTitle, OrgHubPage } from "../org/hub";
import type { GeneratedInput, GeneratedPage } from "./types";

/*
 * The organisation hub page (canvas SiteOrgHub; @academorix/domain site-org.ts): `/` of a hub
 * host. marketing's /sites/resolve answers a published hub as a v2 document with no pages and an
 * `orgHub` part, so the route asks here. With one listed academy the hub forwards to its site (a
 * temporary redirect: a second academy turns it into the page); another address of the hub than its
 * main one (`hub.host`, the own domain once live) forwards there; a language the hub does not
 * publish is a 404, as is every other path of a hub host.
 */

/** The hub and the visited language, or null when this is no hub page. */
function hubOf(input: GeneratedInput): PublicOrgHub | null {
  const doc = input.found.v2;
  if (!isOrgHubDocument(doc) || input.path !== "/") return null;
  return doc.locales.includes(input.locale) ? doc.orgHub : null;
}

function ctxOf(input: GeneratedInput, hub: PublicOrgHub) {
  return generatedCtx({
    found: input.found,
    path: "/",
    title: { [input.found.v2.defaultLocale]: hub.name },
    locale: input.locale,
    fallback: input.fallback,
    languages: input.found.v2.locales,
    live: null,
    now: input.now,
  });
}

export const orgPage: GeneratedPage = {
  kind: "org",
  matches: (path, doc) => path === "/" && isOrgHubDocument(doc),
  needsLive: false,
  render: (input) => {
    const hub = hubOf(input);
    if (!hub) return null;
    if (hub.forwardTo) redirect(hub.forwardTo);
    // The free address once the hub's own domain serves and is the main one: same page, main host.
    const main = hubForwardTo(
      input.found,
      input.host,
      localizeHref("/", input.locale, input.fallback),
    );
    if (main) redirect(main);
    return <OrgHubPage ctx={ctxOf(input, hub)} hub={hub} />;
  },
  metadata: (input): Metadata | null => {
    const hub = hubOf(input);
    if (!hub) return null;
    const doc = input.found.v2;
    const origin = siteOrigin(input.found.primaryHost);
    const ctx = ctxOf(input, hub);
    const title = `${hubTitle(ctx, hub)} · ${hub.name}`;
    const description = hubLead(ctx, hub);
    const url = `${origin}${localizeHref("/", input.locale, doc.defaultLocale)}`;
    return {
      metadataBase: new URL(origin),
      title,
      description,
      robots: hub.forwardTo || !siteIndexable() ? { index: false, follow: false } : undefined,
      alternates: {
        canonical: url,
        languages: Object.fromEntries(
          doc.locales.map((l) => [l, `${origin}${localizeHref("/", l, doc.defaultLocale)}`]),
        ),
      },
      openGraph: {
        type: "website",
        title,
        description,
        siteName: hub.name,
        locale: ogLocale(input.locale, null),
        url,
      },
    };
  },
};
