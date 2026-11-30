import {
  type SiteBrandedApp,
  type SiteDocumentV2,
  type SiteLocale,
  type SiteSectionV2,
  openDayState,
} from "@academorix/domain";
import { CircleCheck, CircleInfo, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { Notice, StatusChip } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { draftChoices } from "./draft-choices";

/*
 * The pieces every section panel of the wave 3f / 3h boards shares (EditorSectionOpenDay,
 * EditorSectionPartners, EditorSectionForm, EditorSectionAppDownload, EditorSectionFees): the line
 * at the foot that says where the panel stands ("Saved to the draft", "Nothing to save yet",
 * "Not saved yet") and the notice that the last saved version stays on the website until a problem
 * is fixed. Nothing here saves; the editor's own autosave does.
 */

export type SaveLine = "saved" | "nothing" | "notSaved";

/** "Saved to the draft · Publish to put it on the website", or why nothing was saved. */
export function SavedLine({ state }: { state: SaveLine }) {
  const t = useT();
  const bad = state === "notSaved";
  const Icon = bad ? TriangleExclamation : state === "saved" ? CircleCheck : CircleInfo;
  return (
    <p
      className={`type-caption flex items-center gap-1.5 ${bad ? "text-danger" : "text-muted"}`}
      role="status"
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {t(
        bad
          ? "console.website.panel.notSaved"
          : state === "saved"
            ? "console.website.panel.savedToDraft"
            : "console.website.panel.nothingToSave",
      )}
    </p>
  );
}

/** "The last saved <what> stays on the website until this is fixed." with the unsaved line. */
export function LastSavedStays({ what }: { what: string }) {
  const t = useT();
  return (
    <>
      <Notice kind="warning">{t("console.website.panel.lastSavedStays", { what })}</Notice>
      <SavedLine state="notSaved" />
    </>
  );
}

/** A field's one line of fix, in danger colour with its mark (colour is never the only signal). */
export function FieldProblem({ children }: { children: ReactNode }) {
  return (
    <p className="type-caption flex items-start gap-1.5 text-danger" role="alert">
      <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** A warning under a field: the value is saved as it is, the person is told what it will do. */
export function FieldWarning({ children }: { children: ReactNode }) {
  return (
    <p className="type-caption flex items-start gap-1.5 text-warning" role="status">
      <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** A title, a line and the chip that says where something stands (scheduled, live, ended). */
export function StatusRow({
  title,
  detail,
  chip,
}: {
  title: string;
  detail?: string;
  chip?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-surface border border-separator bg-surface-secondary p-3">
      <span className="grid min-w-0 gap-1">
        <b className="type-small">{title}</b>
        {detail ? <span className="type-caption text-muted">{detail}</span> : null}
      </span>
      {chip}
    </div>
  );
}

/** A field's one line of help in the muted colour, with an optional mark. */
export function FieldNote({ children }: { children: ReactNode }) {
  return <p className="type-caption text-muted">{children}</p>;
}

// --- the draft behind a panel -----------------------------------------------------------------

/**
 * The document being edited, for the panels that name records the site already shows (an open
 * day's place, a form's branch and programmes): the editor provides it around the settings panel.
 */
export interface DraftContext {
  doc: SiteDocumentV2;
  /** The branded store app add-on's state, for the app section's "which app" row. */
  brandedApp: SiteBrandedApp | null;
}
export const DraftDocContext = createContext<DraftContext | null>(null);
export const useDraft = () => useContext(DraftDocContext);
export const useDraftDoc = () => useContext(DraftDocContext)?.doc ?? null;

export function useDraftChoices(
  kind: "branches" | "programmes",
  lang: SiteLocale,
  defaultLocale: SiteLocale,
) {
  const doc = useDraftDoc();
  return useMemo(
    () => draftChoices(doc, kind, lang, defaultLocale),
    [doc, kind, lang, defaultLocale],
  );
}

/**
 * The chip beside a section's actions (boards: "Scheduled", "Live", "Ended" on an open day,
 * "On" on a form): a word and a mark, never colour alone. None for a kind with no state of its own.
 */
export function SectionStatus({ section }: { section: SiteSectionV2 }) {
  const t = useT();
  const [now] = useState(() => Date.now());
  if (section.kind === "openday") {
    const state = openDayState(section, now);
    return state === "scheduled" ? (
      <StatusChip icon={Clock} label={t("console.website.openDay.scheduled")} tone="warning" />
    ) : state === "ended" ? (
      <StatusChip icon={Clock} label={t("console.website.openDay.ended")} tone="default" />
    ) : (
      <StatusChip icon={CircleCheck} label={t("console.website.openDay.live")} tone="success" />
    );
  }
  if (section.kind === "form")
    return <StatusChip icon={CircleCheck} label={t("console.website.panel.on")} tone="success" />;
  return null;
}
