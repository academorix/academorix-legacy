import { isApiError, type SiteEditorV2View } from "@academorix/api";
import { usePublishSiteV2 } from "@academorix/api/react";
import {
  siteChanges,
  type SiteChangeList,
  type SiteDocumentV2,
  type SiteLocale,
} from "@academorix/domain";
import type { ComponentType } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { useBrandDraft } from "./brand-draft";
import { brandSettled } from "./brand-model";

import { findSection, publishOutcome, publishRefusal, sectionHeading } from "./website-model";

/*
 * Publish (plan §3, §7.2; ui.md §5d): one confirmation listing what changes, in words. Brand
 * changes staged in the editor are listed apart (the `PublishBrandSummary` slot, which shows
 * nothing to someone who can't change the brand). The answer reports the site and the brand
 * separately; a half result says which half went through.
 */

export function PublishDialog({
  isOpen,
  onOpenChange,
  doc,
  view,
  version,
  lang,
  BrandSummary,
  onConflict,
  onPublished,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** The saved draft (Publish is offered only once everything is saved). */
  doc: SiteDocumentV2;
  view: SiteEditorV2View;
  version: number;
  lang: SiteLocale;
  BrandSummary?: ComponentType;
  onConflict: () => void;
  /** Something went live (a publish ends the preview token: the editor mints a new one). */
  onPublished: () => void;
}) {
  const t = useT();
  const publish = usePublishSiteV2();
  const brand = useBrandDraft();

  // The staged brand is still being saved: a Confirm now could apply an older staged copy.
  const savingBrand = !!brand && brand.canEdit && !brandSettled(brand.status);

  const run = async () => {
    if (savingBrand) return;
    try {
      const r = await publish.mutateAsync({ version });
      const o = publishOutcome(r.result, (key, values) => t.dynamic(key, key, values));
      notify[o.tone](o.message);
      // A brand the publish couldn't apply stays visible (Brand tab, this dialog's next opening)
      // with the way out; the staged copy is read again so a stale flag shows.
      if (typeof r.result.brand === "object") {
        brand?.reportPublishError(r.result.brand.error);
        brand?.retry();
      } else brand?.reportPublishError(null);
      if (r.result.site === "ok" || r.result.brand === "ok") onPublished();
    } catch (e) {
      // Said in the member's language by error code; the server's text is English, so it is only
      // the detail of the codes that name what to fix (and the fallback for any other code).
      const said = publishRefusal(e as { code?: string; message?: string }, (key, values) =>
        t.dynamic(key, key, values),
      );
      // A version conflict reloads and says so in the editor's conflict banner; one notice is enough.
      if (isApiError(e, "aborted")) onConflict();
      else if (said) notify.danger(said);
      else notify.apiError(e);
    }
  };

  // A live classic site switches design; a first publish has nothing to switch from.
  const newDesign = !!view.published && view.renderer !== "v2";

  return (
    <ConfirmDialog
      isOpen={isOpen}
      spec={
        isOpen
          ? {
              title: t("console.website.publish.title"),
              body: (
                <ChangeSummary
                  BrandSummary={BrandSummary}
                  doc={doc}
                  lang={lang}
                  newDesign={newDesign}
                  published={view.published}
                />
              ),
              confirmLabel: t("console.website.publish.confirm"),
              tone: "default",
              waiting: savingBrand,
              waitingLabel: t("console.website.publish.savingBrand"),
            }
          : null
      }
      onConfirm={run}
      onOpenChange={onOpenChange}
    />
  );
}

/** What a publish changes, in words: pages, sections, site settings, then the brand apart. */
function ChangeSummary({
  doc,
  published,
  lang,
  newDesign,
  BrandSummary,
}: {
  doc: SiteDocumentV2;
  published: SiteDocumentV2 | null;
  lang: SiteLocale;
  newDesign: boolean;
  BrandSummary?: ComponentType;
}) {
  const t = useT();
  const c = siteChanges(published, doc);
  const pageName = (id: string) => {
    const p = doc.pages.find((x) => x.id === id) ?? published?.pages.find((x) => x.id === id);
    return p ? p.title[lang] || p.title[doc.defaultLocale] || p.path : id;
  };
  const sectionName = (id: string) => {
    const at = findSection(doc, id) ?? (published ? findSection(published, id) : null);
    if (!at) return id;
    const kind = t.dynamic(`console.website.kind.${at.section.kind}`, at.section.kind);
    const heading = sectionHeading(at.section, lang);
    return heading ? `${kind}: ${heading}` : kind;
  };
  const rows = (list: SiteChangeList, name: (id: string) => string, what: "page" | "section") =>
    (["added", "changed", "removed"] as const).flatMap((k) =>
      list[k].length
        ? [
            <li key={`${what}-${k}`}>
              <span className="font-semibold">
                {t.dynamic(`console.website.publish.${what}.${k}`, k, { count: list[k].length })}
              </span>{" "}
              {list[k].map(name).join(", ")}
            </li>,
          ]
        : [],
    );
  const items = [
    ...(newDesign ? [<li key="design">{t("console.website.publish.newDesign")}</li>] : []),
    ...rows(c.pages, pageName, "page"),
    ...rows(c.sections, sectionName, "section"),
    ...(c.settings.length
      ? [
          <li key="settings">
            <span className="font-semibold">{t("console.website.publish.settings")}</span>{" "}
            {c.settings.map((k) => t.dynamic(`console.website.setting.${k}`, k)).join(", ")}
          </li>,
        ]
      : []),
  ];
  return (
    <div className="grid gap-3">
      <p>
        {published ? t("console.website.publish.body") : t("console.website.publish.firstBody")}
      </p>
      {items.length ? (
        <ul className="grid list-disc gap-1 ps-5">{items}</ul>
      ) : (
        <p>{t("console.website.publish.nothing")}</p>
      )}
      {BrandSummary ? <BrandSummary /> : null}
    </div>
  );
}
