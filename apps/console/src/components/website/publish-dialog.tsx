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
import { useState, type ComponentType } from "react";

import { notify } from "@/components/platform";
import { ExternalLink } from "@/components/platform/external-link";
import { useT } from "@/components/i18n/i18n";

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
import { changeLines } from "./publish-model";
import { sectionAt, setPublishHalf, setPublishRefused } from "./publish-result";
import { PublishLanguages } from "./publish-languages";
import { usePublishRefusals } from "./use-publish-refusal";
import { findSection, publishOutcome, siteReason } from "./website-model";

/*
 * Publish (canvas EditorPublish; plan §3, §7.2; ui.md §5d): one confirmation over the scrim with
 * the site's address under the title, what changes in words ("Changed page: Home", "Changed
 * sections: Hero and Programmes, on Home", "Site settings: languages, search and sharing"), a
 * per-language readiness (`PublishLanguages`: ready, or the texts missing listed by page and section
 * with the note that visitors see the default language for them), the brand staged in the editor apart (the `PublishBrandSummary` slot, which shows nothing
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
  saved,
  lang,
  BrandSummary,
  onConflict,
  onConfirmBeta,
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
  /** Everything is saved, so `version` is current (a Beta confirmation waits for it). */
  saved: boolean;
  lang: SiteLocale;
  BrandSummary?: ComponentType;
  onConflict: () => void;
  /** Write the confirmation of the Beta languages the server named on the draft. */
  onConfirmBeta: (locales: SiteLocale[]) => void;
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
  // A refusal says what to fix in words, with the place (and the Beta question for a language
  // nobody confirmed); the Beta answer tries again with the version the confirmation was saved at.
  const refusals = usePublishRefusals({ doc, lang, version, saved, onConfirmBeta });

  const runLater = async (v: number): Promise<void> => {
    const at = siteScheduleInstant(when.date, when.time);
    if (!at || problem) {
      notify.warning(problem ?? t("console.website.schedule.problem.choose"));
      throw new Error("schedule");
    }
    try {
      const out = await setSchedule.mutateAsync({ runAt: at.toISOString(), version: v });
      setPublishRefused(null);
      notify.success(
        t("console.website.schedule.set", {
          when: out.schedule ? siteScheduleWall(new Date(out.schedule.runAt)).time : when.time,
        }),
      );
    } catch (e) {
      if (isApiError(e, "aborted")) {
        onConflict();
        throw e;
      }
      if (refusals.refuse(e, runLater)) return;
      notify.apiError(e);
      throw e;
    }
  };

  const run = async () => {
    if (savingBrand) return;
    if (later) return runLater(version);
    return attempt(version);
  };

  const attempt = async (v: number): Promise<void> => {
    try {
      const r = await publish.mutateAsync({ version: v });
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
      setPublishRefused(null);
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
      // A version conflict reloads and says so in the editor's conflict banner; one notice is enough.
      if (isApiError(e, "aborted")) onConflict();
      // Said in the member's words with the place to fix (a notice that stays), or the Beta question.
      else if (!refusals.refuse(e, attempt)) notify.apiError(e);
    }
  };

  // A live classic site switches design; a first publish has nothing to switch from.
  const newDesign = !!view.published && view.renderer !== "v2";

  return (
    <>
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
      {refusals.dialog}
    </>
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
      <PublishLanguages doc={doc} lang={lang} published={published} />
      {BrandSummary ? <BrandSummary /> : null}
    </div>
  );
}
