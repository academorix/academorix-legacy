import { useAcademyPlan } from "@academorix/api/react";
import { ADD_ONS, formatMoney, type SiteDocumentV2, type SiteLocale } from "@academorix/domain";
import { roleMayHave } from "@academorix/iam";
import { useCallback } from "react";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { ownDomainLine, type MissingPlace, type OwnDomainLine } from "./publish-model";
import { findSection } from "./website-model";

/** The academy's prices are in dirhams (the price book holds AED, SAR and USD). */
const CURRENCY = "AED";

/**
 * The Own domain add-on as the price book holds it for this academy (canvas EditorDomain,
 * EditorSettings, EditorStart): its plan when the member may read it, else the one price every
 * plan shares, else nothing. Never a price that is not in the book.
 */
export function useOwnDomainLine(): OwnDomainLine {
  const role = useConsoleSession().me?.consoleRole ?? null;
  const plan = useAcademyPlan(roleMayHave(role, "settings.billing.manage"));
  return ownDomainLine(ADD_ONS.own_domain.perPlan, plan.data?.plan ?? null, CURRENCY);
}

/** The add-on's price a month in words (`formatMoney`), or null when the book has none for us. */
export function useOwnDomainPrice(): string | null {
  const line = useOwnDomainLine();
  return line.kind === "price"
    ? formatMoney({ amountMinor: line.amountMinor, currency: line.currency })
    : null;
}

/*
 * Names in words for the places Settings, Publish and History talk about: a section ("Trials, on
 * Home"), a page ("Home"), a part of the frame ("Header"). The kind's name is the editor's own;
 * the page's title is in the editing language, falling back to the default language, then its path.
 */
export function usePlaceName(
  doc: SiteDocumentV2,
  other: SiteDocumentV2 | null,
  lang: SiteLocale,
): (p: MissingPlace) => string {
  const t = useT();
  return useCallback(
    (p: MissingPlace) => {
      const pageTitle = (id: string) => {
        const page = doc.pages.find((x) => x.id === id) ?? other?.pages.find((x) => x.id === id);
        return page ? page.title[lang] || page.title[doc.defaultLocale] || page.path : id;
      };
      if (p.type === "frame")
        return p.part === "seo"
          ? t("console.website.settings.seo")
          : t.dynamic(`console.website.frame.${p.part}`, p.part);
      if (p.type === "page") return pageTitle(p.pageId);
      const at = findSection(doc, p.sectionId) ?? (other ? findSection(other, p.sectionId) : null);
      if (!at) return p.sectionId;
      const kind = t.dynamic(`console.website.kind.${at.section.kind}`, at.section.kind);
      return t("console.website.publish.onPage", { names: kind, page: pageTitle(at.page.id) });
    },
    [doc, other, lang, t],
  );
}
