import type { SiteDocumentV2, SiteLocale } from "@academorix/domain";

import { createFormatters } from "@academorix/i18n";

import { useT } from "@/components/i18n/i18n";

import type { ChangeLine } from "./publish-model";
import { findSection } from "./website-model";

/*
 * What a publish changes, as the board lists it (canvas EditorPublish, EditorSchedule): one line
 * per kind of change. Shared by the Publish dialog and the scheduled publish.
 */

/** The board's list: "Label: values", one line per kind of change. Shared with History. */
export function ChangeList({
  lines,
  doc,
  published,
  lang,
}: {
  lines: readonly ChangeLine[];
  doc: SiteDocumentV2;
  published: SiteDocumentV2 | null;
  lang: SiteLocale;
}) {
  const t = useT();
  // Lists in the site's language (the change is to its words), through the shared formatters.
  const { list } = createFormatters({ locale: lang });
  const pageName = (id: string) => {
    const p = doc.pages.find((x) => x.id === id) ?? published?.pages.find((x) => x.id === id);
    return p ? p.title[lang] || p.title[doc.defaultLocale] || p.path : id;
  };
  const sectionName = (id: string) => {
    const at = findSection(doc, id) ?? (published ? findSection(published, id) : null);
    if (!at) return id;
    return t.dynamic(`console.website.kind.${at.section.kind}`, at.section.kind);
  };
  return (
    <ul className="grid gap-1.5">
      {lines.map((l, i) => {
        if (l.type === "design")
          return (
            <li key="design" className="type-small">
              {t("console.website.publish.newDesign")}
            </li>
          );
        const label =
          l.type === "settings"
            ? t("console.website.publish.settings")
            : t.dynamic(`console.website.publish.${l.type}.${l.kind}`, l.kind, {
                count: l.ids.length,
              });
        const value =
          l.type === "settings"
            ? list(l.keys.map((k) => t.dynamic(`console.website.setting.${k}`, k)))
            : l.type === "page"
              ? list(l.ids.map(pageName))
              : l.pageId
                ? t("console.website.publish.onPage", {
                    names: list(l.ids.map(sectionName)),
                    page: pageName(l.pageId),
                  })
                : list(l.ids.map(sectionName));
        return (
          <li key={`${l.type}-${i}`} className="type-small flex flex-wrap gap-x-1.5">
            <span className="font-semibold">{label}</span>
            <span>{value}</span>
          </li>
        );
      })}
    </ul>
  );
}
