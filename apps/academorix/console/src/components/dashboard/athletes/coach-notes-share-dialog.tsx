import { isApiError, type CoachNote } from "@academorix/api";
import { useSetCoachNoteVisibility } from "@academorix/api/react";
import { useState } from "react";

import { notify } from "@/components/platform";
import { useI18n, useT } from "@/components/i18n/i18n";

import { DecisionDialog } from "../crud/decision-dialog";
import { shareCopy } from "./coach-notes-model";

/*
 * The confirmation before a coach note reaches the family or is taken back (apps/academorix/help/src/internal/standards/ui.md
 * "Confirming": an action that reaches people is a dialog that says who is reached, never a
 * press-again). Sharing notifies the guardians with the first words of the note, so the dialog
 * names the guardians on the athlete's record; taking back says what stays. One dialog for both,
 * used by the athlete's Notes tab and the coaches' feed (through `useNoteVisibilityDialog`) and
 * by the add-note drawer before it saves a note as shared.
 *
 * A failed write throws out of `run`, so the dialog stays open with the server's sentence;
 * `aborted` (someone else changed the note) closes it and `notify.apiError` offers the reload.
 */

/** What the dialog says and to whom. `guardianNames` is empty where the screen has no record. */
export interface ShareTarget {
  athleteName: string;
  guardianNames: readonly string[];
  toShare: boolean;
}

export function NoteShareDialog({
  target,
  onClose,
  run,
}: {
  target: ShareTarget | null;
  onClose: () => void;
  /** Resolve to close; throw to keep the dialog open with the error shown. */
  run: () => Promise<unknown>;
}) {
  const { t, formatLocale } = useI18n();
  const copy = target ? shareCopy(target) : null;
  const names = target
    ? new Intl.ListFormat(formatLocale, { type: "conjunction" }).format(target.guardianNames)
    : "";
  return (
    <DecisionDialog
      body={copy && target ? t(copy.bodyKey, { athlete: target.athleteName, names }) : undefined}
      cancelLabel={t("console.athletes.common.cancel")}
      confirmLabel={copy ? t(copy.confirmKey) : ""}
      isOpen={target !== null}
      neutralVariant={target?.toShare ? "primary" : "secondary"}
      tall
      title={copy && target ? t(copy.titleKey, { athlete: target.athleteName }) : ""}
      tone="default"
      width={460}
      onConfirm={run}
      onOpenChange={(open) => !open && onClose()}
    />
  );
}

/**
 * Share a note with the family or take it back, behind the dialog above. `open(note, context)`
 * asks; render `dialog` once. The note's `canShare` is the server's answer: the caller only
 * offers the button where it is true.
 */
export function useNoteVisibilityDialog() {
  const t = useT();
  const set = useSetCoachNoteVisibility();
  const [asking, setAsking] = useState<{
    note: CoachNote;
    athleteName: string;
    guardianNames: readonly string[];
  } | null>(null);

  const toShare = asking?.note.visibility !== "family";
  const run = async () => {
    if (!asking) return;
    try {
      await set.mutateAsync({
        noteId: asking.note.id,
        visibility: toShare ? "family" : "coach_only",
      });
      notify.success(t(toShare ? "console.coachNotes.shared" : "console.coachNotes.unshared"));
    } catch (e) {
      if (!isApiError(e, "aborted")) throw e;
      notify.apiError(e);
    }
  };

  return {
    open: (note: CoachNote, context: { athleteName: string; guardianNames: readonly string[] }) =>
      setAsking({ note, ...context }),
    dialog: (
      <NoteShareDialog
        run={run}
        target={asking ? { ...asking, toShare } : null}
        onClose={() => setAsking(null)}
      />
    ),
  };
}
