import { useApproveSiteDraft, useSiteAssistantDrafts } from "@academorix/api/react";
import {
  unapprovedAiSections,
  type SiteDocumentV2,
  type SiteLocale,
  type SitePlacedAiDraft,
} from "@academorix/domain";
import { Button } from "@heroui/react";
import { useMemo } from "react";

import { AiAction, AiMark, Notice, notify } from "@/components/platform";
import { useI18n, useT } from "@/lib/i18n";

import { findSection } from "./website-model";
import { setAssistantDock, useAssistantDock } from "./assistant-dock";

/*
 * The Assistant's marks outside its panel (canvas EditorAssistant, "In the section list" and
 * "Publish leaves drafts out"; decision 06-K): the "AI draft" tag on a section row, the section
 * list's warning with Approve, the Publish dialog's warning with "Review it", and the top bar's
 * toggle. Everything here reads the server's drafts and the draft document: a section is an AI
 * draft while its field still holds exactly the words the Assistant wrote (the same rule Publish
 * applies on the server, `withoutUnapprovedAiDrafts`).
 */

/** The "AI draft" tag: the AI mark and the words (never colour alone, never a warning colour). */
export function AiDraftTag({ className }: { className?: string }) {
  const t = useT();
  return (
    <span
      className={[
        "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full bg-night px-2 type-caption font-semibold! whitespace-nowrap text-paper",
        className ?? "",
      ].join(" ")}
      data-slot="ai-draft-tag"
    >
      <AiMark size={12} />
      {t("console.website.assistant.aiDraft")}
    </span>
  );
}

/** Placed, unapproved section drafts as the publish rule reads them. */
export function usePlacedAiDrafts(): {
  placed: SitePlacedAiDraft[];
  ids: Map<string, string>;
} {
  const drafts = useSiteAssistantDrafts();
  return useMemo(() => {
    const ids = new Map<string, string>();
    const placed: SitePlacedAiDraft[] = [];
    for (const d of drafts.data?.drafts ?? [])
      if (d.kind === "section" && d.status === "placed" && d.sectionId && d.field) {
        placed.push({ sectionId: d.sectionId, field: d.field, locale: d.locale, text: d.text });
        ids.set(d.sectionId, d.id);
      }
    return { placed, ids };
  }, [drafts.data]);
}

/** The sections of `doc` still showing an unapproved AI draft, with the draft that wrote each. */
export function useAiSections(doc: SiteDocumentV2) {
  const { placed, ids } = usePlacedAiDrafts();
  return useMemo(
    () =>
      unapprovedAiSections(doc, placed).map((s) => ({ ...s, draftId: ids.get(s.sectionId) ?? "" })),
    [doc, placed, ids],
  );
}

/**
 * A section row's marker (the editor's `SectionMarker` slot): "AI draft" while the section still
 * shows the Assistant's words. Reads the shared state the docked panel keeps current.
 */
export function AssistantSectionMarker({ sectionId }: { sectionId: string }) {
  const { aiSections } = useAssistantDock();
  return aiSections.has(sectionId) ? <AiDraftTag /> : null;
}

/** Approve one placed draft: its words become the academy's, and Publish takes the section. */
function useApprove() {
  const t = useT();
  const { locale } = useI18n();
  const approve = useApproveSiteDraft();
  return {
    pending: approve.isPending,
    run: (id: string) =>
      approve.mutate(
        { id, readerLocale: locale },
        {
          onSuccess: () => notify.success(t("console.website.assistant.approved")),
          onError: (e) => notify.apiError(e),
        },
      ),
  };
}

/**
 * Under the section list: "AI drafts are never published by themselves. Edit the text or approve
 * it first." with Approve, while the selected section is still an AI draft.
 */
export function AssistantSectionNotice({
  doc,
  sectionId,
}: {
  doc: SiteDocumentV2;
  sectionId: string | null;
}) {
  const t = useT();
  const at = useAiSections(doc).find((s) => s.sectionId === sectionId);
  const approve = useApprove();
  if (!at) return null;
  return (
    <Notice
      actions={
        <Button
          isPending={approve.pending}
          size="sm"
          variant="ghost"
          onPress={() => approve.run(at.draftId)}
        >
          {t("console.website.assistant.approve")}
        </Button>
      }
      kind="warning"
    >
      {t("console.website.assistant.neverByThemselves")}
    </Notice>
  );
}

/**
 * In the Publish dialog: "1 section is still an AI draft: Text on Swimming. It stays off the
 * website until someone approves it." with "Review it" (opens the section and the Assistant).
 */
export function AssistantPublishNotice({
  doc,
  lang,
  onReview,
}: {
  doc: SiteDocumentV2;
  lang: SiteLocale;
  /** Close the dialog and select the section. */
  onReview: (sectionId: string) => void;
}) {
  const t = useT();
  const left = useAiSections(doc);
  if (!left.length) return null;
  const names = left
    .map((s) => {
      const at = findSection(doc, s.sectionId);
      if (!at) return "";
      const kind = t.dynamic(`console.website.kind.${at.section.kind}`, at.section.kind);
      const page = at.page.title[lang] || at.page.title[doc.defaultLocale] || at.page.path;
      return t("console.website.assistant.sectionOnPage", { kind, page });
    })
    .filter(Boolean)
    .join(", ");
  return (
    <Notice
      actions={
        <Button
          size="sm"
          variant="ghost"
          onPress={() => {
            onReview(left[0]!.sectionId);
            setAssistantDock({ open: true, translation: null });
          }}
        >
          {t("console.website.assistant.reviewIt")}
        </Button>
      }
      kind="warning"
    >
      {t("console.website.assistant.leftOff", { count: left.length, names })}
    </Notice>
  );
}

/** The top bar's toggle for the docked panel (the AI action, pressed while it is open). */
export function AssistantToggle() {
  const t = useT();
  const { open } = useAssistantDock();
  return (
    <AiAction
      action={t("console.website.assistant.title")}
      isPressed={open}
      onPress={() => setAssistantDock({ open: !open })}
    />
  );
}
