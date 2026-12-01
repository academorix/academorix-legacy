import { useLocation } from "react-router";

import { useI18n } from "@/lib/i18n";
import { aboutAccess, locate } from "@/lib/nav";
import { activityStrings } from "@/lib/website/activity-strings";
import { approvalsStrings } from "@/lib/website/approvals-strings";
import { defineStrings, useWebsiteT, type WebsiteStrings } from "@/lib/website/i18n";
import { overviewStrings } from "@/lib/website/overview-strings";
import { pagesStrings } from "@/lib/website/pages-strings";
import { pricesStrings } from "@/lib/website/prices-strings";
import { promotionsStrings } from "@/lib/website/promotions-strings";
import { providersStrings } from "@/lib/website/providers-strings";
import { redirectsStrings } from "@/lib/website/redirects-strings";
import { statusStrings } from "@/lib/website/status-strings";
import { structureStrings } from "@/lib/website/structure-strings";

/*
 * "About this page" (board OpsRail, the page header's help): what the page you are on is for, the
 * area it belongs to, who may open it and who may change it, and that everything is recorded. The
 * text is the page's own: a shared-catalogue key on its rail item (`NavItem.aboutKey`), or, for
 * the Website pages, the `about` words in their own bundle (AGENTS.md rule 5). The access line
 * reads the rail item's roster capability: presentation only, the server answers every request.
 */

/** The Website pages whose words live in their own bundles, by rail item id. */
const WEBSITE_ABOUT: Readonly<Partial<Record<string, WebsiteStrings<"about">>>> = {
  websiteOverview: overviewStrings,
  websitePages: pagesStrings,
  websitePromotions: promotionsStrings,
  websiteApprovals: approvalsStrings,
  websitePrices: pricesStrings,
  websiteStatus: statusStrings,
  websiteProviders: providersStrings,
  websiteStructure: structureStrings,
  websiteRedirects: redirectsStrings,
  websiteActivity: activityStrings,
};

/** Read when the page has no Website bundle (the hook is called on every render all the same). */
const NO_BUNDLE = defineStrings({ about: "" }, { about: "" });

export interface PageAbout {
  /** The page's name, as in the breadcrumb. */
  title: string;
  /** "Part of Academies". */
  section: string;
  /** What the page is for. */
  text: string;
  /** Who may open it and who may change it. */
  access: string;
}

/** What "About this page" says on the current page; null where there is nothing to say. */
export function usePageAbout(caps: readonly string[]): PageAbout | null {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const at = locate(pathname);
  const bundle = at ? WEBSITE_ABOUT[at.item.id] : undefined;
  const w = useWebsiteT(bundle ?? NO_BUNDLE);
  if (!at) return null;
  const { item, section } = at;
  const text = item.aboutKey ? t(item.aboutKey) : bundle ? w("about") : "";
  if (!text) return null;
  const access = aboutAccess(item, caps);
  return {
    title: t(item.crumbKey ?? item.labelKey),
    section: t("ops.shell.aboutSection", { section: t(section.labelKey) }),
    text,
    access:
      access.kind === "all"
        ? t("ops.shell.aboutAll")
        : access.kind === "cap"
          ? t("ops.shell.aboutCap", { capability: access.cap })
          : t("ops.shell.aboutReadOnly", { capability: access.cap }),
  };
}
