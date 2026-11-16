import {
  useApproveSiteDraft,
  useDiscardSiteDraft,
  useDraftSiteTranslation,
  useSiteAssistantDrafts,
} from "@academorix/api/react";
import { isApiError } from "@academorix/api";
import {
  setSiteText,
  siteWordDiff,
  type SiteAssistantDraftWire,
  type SiteDocumentV2,
  type SiteLocale,
  type SitePageV2,
  type SiteTranslationItem,
} from "@academorix/domain";
import { CircleCheck, Check, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo } from "react";

import { AiAction, AiThinking, Notice, notify, StatusChip } from "@/components/platform";
import { useI18n, useT } from "@/lib/i18n";

import { AiDraftTag } from "./assistant-notices";
import { BetaTag, useLanguageName } from "./language-switch";
import { dirOf, isBetaLanguage } from "./languages.ts";
import { updateSection } from "./website-model";

/*
 * "Draft a translation" (canvas EditorAssistant, "Draft a translation" and "Russian, after the
 * native read"; decision 06-K): the page's texts in the site's main language beside the AI's
 * draft in another language, each marked "AI draft", a text redrafted because its source changed
 * showing what changed in both columns, and the native read state. Nothing is written into the
 * website until a person approves it: "Approve the Arabic" writes every drafted text into the
 * draft document, then marks the draft approved. Arabic and Russian need a native read, recorded
 * when someone approves while using the console in that language (assumed, see the report).
 */

/** The open translation draft for this page and language, if any. */
function useTranslationDraft(pageId: string | undefined, locale: SiteLocale) {
  const drafts = useSiteAssistantDrafts();
  return useMemo(
    () =>
      (drafts.data?.drafts ?? []).find(
        (d) =>
          d.kind === "translation" &&
          d.status === "open" &&
          d.pageId === pageId &&
          d.locale === locale,
      ) ?? null,
    [drafts.data, pageId, locale],
  );
}

export function AssistantTranslation({
  doc,
  edit,
  page,
  locale,
  onClose,
}: {
  doc: SiteDocumentV2;
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2) => void;
  page: SitePageV2 | null;
  locale: SiteLocale;
  onClose: () => void;
}) {
  const t = useT();
  const draft = useTranslationDraft(page?.id, locale);
  const make = useDraftSiteTranslation();
  const languageName = useLanguageName();
  const language = languageName(locale);
  const pageName = page ? page.title[doc.defaultLocale] || page.path : "";

  const start = () => {
    if (!page) return;
    make.mutate(
      { pageId: page.id, locale },
      {
        onError: (e) => {
          if (isApiError(e, "failed_precondition"))
            notify.info(
              (e as { message?: string }).message ??
                t("console.website.assistant.nothingToTranslate"),
            );
          else notify.apiError(e);
        },
      },
    );
  };

  return (
    <>
      <header className="flex items-start gap-3 border-b border-separator px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2
            className="type-small flex items-center gap-2 font-semibold!"
            id="website-assistant-title"
          >
            {t("console.website.assistant.translationTitle", { language })}
            <BetaTag code={locale} />
          </h2>
          <p className="type-caption text-muted">
            {draft
              ? t("console.website.assistant.translationSub", {
                  page: pageName,
                  count: draft.items.length,
                })
              : pageName}
          </p>
        </div>
        <Button
          isIconOnly
          aria-label={t("console.website.assistant.closeTranslation")}
          size="sm"
          variant="ghost"
          onPress={onClose}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </header>

      {draft ? (
        <TranslationBody doc={doc} draft={draft} edit={edit} language={language} onDone={onClose} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
          <p className="type-small text-muted">
            {t("console.website.assistant.translationIntro", { language })}
          </p>
          {isBetaLanguage(locale) ? (
            <Notice kind="info">{t("console.website.language.beta.body")}</Notice>
          ) : null}
          {make.isPending ? (
            <AiThinking label={t("console.website.assistant.writing")} />
          ) : (
            <AiAction
              action={t("console.website.assistant.draftTheLanguage", { language })}
              isDisabled={!page}
              onPress={start}
            />
          )}
        </div>
      )}
    </>
  );
}

/** A text with what changed marked: removed words struck through, new words washed green. */
function Diff({ before, after }: { before: string | null; after: string }) {
  const t = useT();
  if (before === null) return after;
  return (
    <>
      {siteWordDiff(before, after).map((p, i) =>
        p.kind === "same" ? (
          <span key={i}>{p.text}</span>
        ) : p.kind === "old" ? (
          <del
            key={i}
            className="rounded-control bg-danger-soft px-0.5 text-danger-soft-foreground"
            title={t("console.website.assistant.diffOld")}
          >
            {p.text}
          </del>
        ) : (
          <ins
            key={i}
            className="rounded-control bg-success-soft px-0.5 text-success-soft-foreground no-underline"
            title={t("console.website.assistant.diffNew")}
          >
            {p.text}
          </ins>
        ),
      )}
    </>
  );
}

function TranslationBody({
  doc,
  draft,
  edit,
  language,
  onDone,
}: {
  doc: SiteDocumentV2;
  draft: SiteAssistantDraftWire;
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2) => void;
  language: string;
  onDone: () => void;
}) {
  const t = useT();
  const { locale: readerLocale, formatLocale } = useI18n();
  const approve = useApproveSiteDraft();
  const discard = useDiscardSiteDraft();
  const languageName = useLanguageName();
  const source = languageName(doc.defaultLocale);
  // Arabic and Russian need a native read, and so does every Beta language.
  const needsNative = draft.locale !== "en";
  const nativeDate = draft.nativeReadAt
    ? new Intl.DateTimeFormat(formatLocale, { day: "numeric", month: "short" }).format(
        new Date(draft.nativeReadAt),
      )
    : null;
  const dir = dirOf(draft.locale);

  const run = () => {
    // Write every drafted text into the draft document (one undo step), then mark it approved.
    edit((d) =>
      draft.items.reduce(
        (acc: SiteDocumentV2, it: SiteTranslationItem) =>
          updateSection(acc, it.sectionId, (s) => setSiteText(s, it.path, draft.locale, it.draft)),
        d,
      ),
    );
    approve.mutate(
      { id: draft.id, readerLocale },
      {
        onSuccess: () => {
          notify.success(t("console.website.assistant.translationApproved", { language }));
          onDone();
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
        <div className="grid grid-cols-2 gap-4 pb-2">
          <b className="type-caption text-muted">
            {t("console.website.assistant.asPublished", { language: source })}
          </b>
          <b className="type-caption text-muted">
            {t("console.website.assistant.languageDraft", { language })}
          </b>
        </div>
        <ul className="m-0 list-none p-0">
          {draft.items.map((it) => (
            <li
              key={`${it.sectionId}|${it.path}`}
              className="grid grid-cols-2 gap-4 border-t border-separator py-3"
            >
              <p className="type-small" lang={doc.defaultLocale}>
                <Diff after={it.source} before={it.previousSource} />
              </p>
              <div className="flex flex-col gap-1.5">
                <p className="type-small" dir={dir} lang={draft.locale}>
                  <Diff after={it.draft} before={it.previousDraft} />
                </p>
                <span className="flex flex-wrap gap-1.5">
                  <AiDraftTag />
                  {it.previousSource !== null ? (
                    <StatusChip
                      icon={TriangleExclamation}
                      label={t("console.website.assistant.redrafted")}
                      tone="warning"
                    />
                  ) : null}
                </span>
              </div>
            </li>
          ))}
        </ul>
        {needsNative ? (
          <div className="flex flex-wrap items-center gap-2 pt-3">
            {nativeDate ? (
              <>
                <AiDraftTag />
                <StatusChip
                  icon={CircleCheck}
                  label={t("console.website.assistant.nativeDone", { date: nativeDate })}
                  tone="success"
                />
              </>
            ) : (
              <>
                <StatusChip
                  icon={TriangleExclamation}
                  label={t("console.website.assistant.needsNative")}
                  tone="warning"
                />
                <span className="min-w-0 flex-1 type-caption text-muted">
                  {t("console.website.assistant.nativeWhy")}
                </span>
              </>
            )}
          </div>
        ) : null}
      </div>
      <footer className="flex items-center gap-2 border-t border-separator px-4 py-3">
        {!draft.nativeReadAt ? (
          <Button
            isPending={discard.isPending}
            size="sm"
            variant="danger-soft"
            onPress={() =>
              discard.mutate(
                { id: draft.id },
                {
                  onSuccess: () => notify.info(t("console.website.assistant.discarded")),
                  onError: (e) => notify.apiError(e),
                },
              )
            }
          >
            {t("console.website.assistant.discard")}
          </Button>
        ) : null}
        <span className="flex-1" />
        <Button isPending={approve.isPending} size="sm" variant="secondary" onPress={run}>
          <Check aria-hidden className="size-4" />
          {t("console.website.assistant.approveLanguage", { language })}
        </Button>
      </footer>
    </>
  );
}
