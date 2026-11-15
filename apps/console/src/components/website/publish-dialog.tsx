import { isApiError, type SiteEditorV2View } from "@academorix/api";
import { usePublishSiteV2 } from "@academorix/api/react";
import { siteChanges, type SiteDocumentV2, type SiteLocale } from "@academorix/domain";
import { ChevronDown, ChevronUp } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useId, useState, type ComponentType } from "react";

import { Notice, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { useBrandDraft } from "./brand-draft";
import { brandSettled } from "./brand-model";
import { PublishConfirm } from "./publish-confirm";
import { changeLines, missingByPlace, missingTranslations, type ChangeLine } from "./publish-model";
import { sectionAt, setPublishHalf } from "./publish-result";
import { usePlaceName } from "./publish-words";
import { findSection, publishOutcome, publishRefusal } from "./website-model";

/*
 * Publish (canvas EditorPublish; plan §3, §7.2; ui.md §5d): one confirmation over the scrim with
 * the site's address under the title, what changes in words ("Changed page: Home", "Changed
 * sections: Hero and Programmes, on Home", "Site settings: languages, search and sharing"), a
 * warning for texts not translated into a language the site publishes (with the list one press
 * away), the brand staged in the editor apart (the `PublishBrandSummary` slot, which shows nothing
 * to someone who can't change the brand), and "Recorded in the audit log" in the footer. The
 * answer reports the site and the brand separately: a half result (brand applied, website not)
 * stays on screen as the editor's notice (`PublishResultNotice`) with the way to the section it
 * names; a version conflict reloads the latest copy and the editor says so.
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
  siteHost,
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
  /** The site's own host (`<slug>.sites.academorix.com`), shown under the title when known. */
  siteHost?: string | null;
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
      const siteError = typeof r.result.site === "object" ? r.result.site.error : null;
      if (siteError && r.result.brand === "ok") {
        // Half published: the reason stays under the top bar, with the way to what to fix.
        const sectionId = sectionAt(doc, siteError);
        const at = findSection(doc, sectionId);
        setPublishHalf({
          siteError,
          sectionId: at ? sectionId : null,
          sectionName: at
            ? t.dynamic(`console.website.kind.${at.section.kind}`, at.section.kind)
            : null,
        });
      } else setPublishHalf(null);
      if (o.tone === "success" && siteHost)
        notify.success(o.message, {
          action: {
            label: t("console.website.publish.viewSite"),
            onPress: () => window.open(`https://${siteHost}/`, "_blank", "noopener,noreferrer"),
          },
        });
      else notify[o.tone](o.message);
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
    <PublishConfirm
      isOpen={isOpen}
      size="md"
      spec={
        isOpen
          ? {
              title: t("console.website.publish.title"),
              subtitle: siteHost ?? undefined,
              body: (
                <ChangeSummary
                  BrandSummary={BrandSummary}
                  doc={doc}
                  lang={lang}
                  newDesign={newDesign}
                  published={view.published}
                />
              ),
              footerNote: t("console.website.publish.audited"),
              cancelLabel: t("console.drawer.cancel"),
              confirmLabel: t("console.website.publish.confirm"),
              tone: "accent",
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

/** What a publish changes, in words: pages, sections by page, site settings, then the brand apart. */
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
  const lines = changeLines(siteChanges(published, doc), published, doc, newDesign);
  return (
    <div className="grid gap-4">
      <p>
        {published ? t("console.website.publish.body") : t("console.website.publish.firstBody")}
      </p>
      {lines.length ? (
        <ChangeList doc={doc} lang={lang} lines={lines} published={published} />
      ) : (
        <p>{t("console.website.publish.nothing")}</p>
      )}
      {doc.locales
        .filter((l) => l !== doc.defaultLocale)
        .map((l) => (
          <Untranslated key={l} doc={doc} lang={lang} locale={l} published={published} />
        ))}
      {BrandSummary ? <BrandSummary /> : null}
    </div>
  );
}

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
  const list = new Intl.ListFormat(lang, { style: "long", type: "conjunction" });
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
            ? list.format(l.keys.map((k) => t.dynamic(`console.website.setting.${k}`, k)))
            : l.type === "page"
              ? list.format(l.ids.map(pageName))
              : l.pageId
                ? t("console.website.publish.onPage", {
                    names: list.format(l.ids.map(sectionName)),
                    page: pageName(l.pageId),
                  })
                : list.format(l.ids.map(sectionName));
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

/** "4 texts have no Arabic yet": visitors reading it see the default language; the list on demand. */
function Untranslated({
  doc,
  published,
  locale,
  lang,
}: {
  doc: SiteDocumentV2;
  published: SiteDocumentV2 | null;
  locale: SiteLocale;
  lang: SiteLocale;
}) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const placeName = usePlaceName(doc, published, lang);
  const missing = missingTranslations(doc, locale);
  if (!missing.length) return null;
  const name = (l: SiteLocale) => t.dynamic(`console.settings.website.lang.${l}`, l);
  const language = name(locale);
  const groups = missingByPlace(missing);
  return (
    <Notice
      actions={
        <Button
          aria-controls={id}
          aria-expanded={open}
          size="sm"
          variant="ghost"
          onPress={() => setOpen((v) => !v)}
        >
          {open
            ? t("console.website.publish.untranslated.hide")
            : t("console.website.publish.untranslated.show")}
          {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
        </Button>
      }
      kind="warning"
      title={t("console.website.publish.untranslated.title", { count: missing.length, language })}
    >
      <p>
        {t("console.website.publish.untranslated.body", {
          language,
          fallback: name(doc.defaultLocale),
        })}
      </p>
      {open ? (
        <ul className="mt-1 grid gap-1" id={id}>
          {groups.map((g, i) => (
            <li key={i}>
              <span className="font-semibold">{placeName(g.place)}</span>
              {": "}
              {g.fields.map((f) => t.dynamic(`console.website.publish.field.${f}`, f)).join(", ")}
            </li>
          ))}
        </ul>
      ) : null}
    </Notice>
  );
}
