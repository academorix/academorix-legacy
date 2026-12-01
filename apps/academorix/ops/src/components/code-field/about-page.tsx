import { useLocation } from "react-router";

import { useI18n } from "@/components/i18n/i18n";
import { aboutAccess, locate } from "@/functions/nav.function";
import { activityStrings } from "@/constants/website/activity-strings.constant";
import { approvalsStrings } from "@/constants/website/approvals-strings.constant";
import { defineStrings, useWebsiteT, type WebsiteStrings } from "@/functions/website/i18n.function";
import { overviewStrings } from "@/constants/website/overview-strings.constant";
import { pagesStrings } from "@/constants/website/pages-strings.constant";
import { pricesStrings } from "@/constants/website/prices-strings.constant";
import { promotionsStrings } from "@/constants/website/promotions-strings.constant";
import { providersStrings } from "@/constants/website/providers-strings.constant";
import { redirectsStrings } from "@/constants/website/redirects-strings.constant";
import { statusStrings } from "@/constants/website/status-strings.constant";
import { structureStrings } from "@/constants/website/structure-strings.constant";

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
