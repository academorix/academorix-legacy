import { isApiError, type SiteEditorV2View } from "@academorix/api";
import {
  useCancelSiteSchedule,
  usePublishSiteV2,
  useSetSiteSchedule,
  useSiteSchedule,
} from "@academorix/api/react";
import {
  siteChanges,
  siteScheduleInstant,
  siteScheduleWall,
  type SiteDocumentV2,
  type SiteLocale,
} from "@academorix/domain";
import { ChevronDown, ChevronUp } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useId, useState, type ComponentType } from "react";

import { Notice, notify } from "@/components/platform";
import { ExternalLink } from "@/components/platform/external-link";
import { useT } from "@/lib/i18n";

import { AssistantPublishNotice } from "./assistant-notices";
import { useBrandDraft } from "./brand-draft";
import {
  defaultScheduleValue,
  ScheduleWhen,
  useScheduleProblem,
  type ScheduleWhenValue,
} from "./editor-extras-schedule";
import { brandSettled } from "./brand-model";
import { ChangeList } from "./change-list";
import { PublishConfirm } from "./publish-confirm";
import { changeLines, missingByPlace, missingTranslations } from "./publish-model";
import { sectionAt, setPublishHalf } from "./publish-result";
import { usePlaceName } from "./publish-words";
import { findSection, publishOutcome, publishRefusal, siteReason } from "./website-model";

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
 *
 * "When: Now / At a set time" (canvas EditorSchedule) sits under the changes: at a set time the
 * button reads "Schedule publish" and the draft as it is now is published then (Dubai time). Sections
 * with an AI draft nobody approved are named above the button; publishing leaves them off the site.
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
  onGoToSection,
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
  /** Close the dialog and open a section (the AI draft notice's "Review it"). */
  onGoToSection?: (sectionId: string) => void;
}) {
  const t = useT();
  const publish = usePublishSiteV2();
  const schedule = useSiteSchedule(isOpen);
  const setSchedule = useSetSiteSchedule();
  const cancelSchedule = useCancelSiteSchedule();
  const waiting = schedule.data?.schedule?.status === "scheduled" ? schedule.data.schedule : null;
  const [when, setWhen] = useState<ScheduleWhenValue>(() => ({
    ...defaultScheduleValue(),
    when: "now",
  }));
  const problem = useScheduleProblem(when);
  const later = when.when === "later";
  const openChange = (open: boolean) => {
    // Every opening starts at "Now".
    if (!open) setWhen({ ...defaultScheduleValue(), when: "now" });
    onOpenChange(open);
  };
  const brand = useBrandDraft();
  // The staged brand is still being saved: a Confirm now could apply an older staged copy.
  const savingBrand = !!brand && brand.canEdit && !brandSettled(brand.status);

  const runLater = async () => {
    const at = siteScheduleInstant(when.date, when.time);
    if (!at || problem) {
      notify.warning(problem ?? t("console.website.schedule.problem.choose"));
      throw new Error("schedule");
    }
    try {
      const v = await setSchedule.mutateAsync({ runAt: at.toISOString(), version });
      notify.success(
        t("console.website.schedule.set", {
          when: v.schedule ? siteScheduleWall(new Date(v.schedule.runAt)).time : when.time,
        }),
      );
    } catch (e) {
      if (isApiError(e, "aborted")) onConflict();
      else notify.apiError(e);
      throw e;
    }
  };

  const run = async () => {
    if (savingBrand) return;
    if (later) return runLater();
    try {
      const r = await publish.mutateAsync({ version });
      const o = publishOutcome(r.result, (key, values) => t.dynamic(key, key, values));
      const siteError = typeof r.result.site === "object" ? r.result.site.error : null;
      if (siteError && r.result.brand === "ok") {
        // Half published: the reason stays under the top bar, with the way to what to fix.
        const sectionId = sectionAt(doc, siteError);
        const at = findSection(doc, sectionId);
        setPublishHalf({
          siteError: siteReason(siteError, (key, values) => t.dynamic(key, key, values)),
          sectionId: at ? sectionId : null,
          sectionName: at
            ? t.dynamic(`console.website.kind.${at.section.kind}`, at.section.kind)
            : null,
        });
      } else setPublishHalf(null);
      if (o.tone === "success" && siteHost)
        // A real link (external mark, new tab, announced), not a button that opens a window.
        notify.success(o.message, {
          description: (
            <ExternalLink href={`https://${siteHost}/`}>
              {t("console.website.publish.viewSite")}
            </ExternalLink>
          ),
          timeout: 8000,
        });
      else notify[o.tone](o.message);
      // A brand the publish couldn't apply stays visible (Brand tab, this dialog's next opening)
      // with the way out; the staged copy is read again so a stale flag shows.
      if (typeof r.result.brand === "object") {
        brand?.reportPublishError(r.result.brand.error);
        brand?.retry();
      } else brand?.reportPublishError(null);
      // Publishing now replaces a schedule still waiting (EditorSchedule).
      if (r.result.site === "ok" && waiting) await cancelSchedule.mutateAsync({}).catch(() => {});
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
                <div className="grid gap-4">
                  <ChangeSummary
                    BrandSummary={BrandSummary}
                    doc={doc}
                    lang={lang}
                    newDesign={newDesign}
                    published={view.published}
                  />
                  <AssistantPublishNotice
                    doc={doc}
                    lang={lang}
                    onReview={(id) => {
                      openChange(false);
                      onGoToSection?.(id);
                    }}
                  />
                  <ScheduleWhen value={when} onChange={setWhen} />
                </div>
              ),
              footerNote: t("console.website.publish.audited"),
              cancelLabel: t("console.drawer.cancel"),
              confirmLabel: later
                ? t("console.website.schedule.schedulePublish")
                : t("console.website.publish.confirm"),
              tone: "accent",
              waiting: savingBrand || (later && !!problem),
              waitingLabel: savingBrand
                ? t("console.website.publish.savingBrand")
                : t("console.website.schedule.schedulePublish"),
            }
          : null
      }
      onConfirm={run}
      onOpenChange={openChange}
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
