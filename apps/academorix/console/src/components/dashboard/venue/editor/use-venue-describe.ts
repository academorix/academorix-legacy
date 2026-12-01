import type { VenueDraft } from "@academorix/api";
import { useDraftVenueFromText } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import type { VenueModel } from "@academorix/venue-geometry";
import { useCallback, useState } from "react";

import { AI_FAILURE_KEY, aiFailureOf } from "@/components/dashboard/assistant/ai-errors";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { applyDraft } from "./describe-model";

/*
 * "Describe it" (E5): the manager writes what the venue is, the Assistant answers with a draft, and nothing
 * changes until the person presses "Use this draft". The state lives with the editor shell, not the panel, so
 * a draft survives a switch of tab. Using it is ONE history step (`commit`): Undo brings the old drawing back,
 * and the normal autosave then applies. A failed request is shown as a toast: the AI's own refusals (off, no
 * credits, notice not accepted) in the catalogue's words, anything else as the server said it.
 */

export interface VenueDescribe {
  text: string;
  setText(v: string): void;
  /** The Assistant's draft, or null before one was asked for (or after Discard / Done). */
  result: VenueDraft | null;
  /** The draft was put on the plan; its marked sizes stay listed until Done. */
  applied: boolean;
  working: boolean;
  /** Ask for a draft from the text. */
  run(): void;
  /** Put the draft on the plan (an undoable step). */
  apply(): void;
  /** Drop the draft (before it was used) or close the checklist (after). */
  discard(): void;
}

export function useVenueDescribe(
  venueId: Id<"resource"> | undefined,
  model: VenueModel,
  commit: (next: VenueModel) => void,
  onApplied: () => void,
  undo: () => void,
): VenueDescribe {
  const t = useT();
  const draft = useDraftVenueFromText();
  const [text, setText] = useState("");
  const [result, setResult] = useState<VenueDraft | null>(null);
  const [applied, setApplied] = useState(false);

  const run = useCallback(() => {
    const description = text.trim();
    if (!venueId || !description || draft.isPending) return;
    setResult(null);
    setApplied(false);
    draft.mutate(
      {
        venueId,
        text: description,
        // The plot the person already set is the size the description is read against.
        plotHint: { width: model.plot.size[0], depth: model.plot.size[1] },
      },
      {
        onSuccess: setResult,
        onError: (e) => {
          const why = aiFailureOf(e);
          if (why === "generic") notify.apiError(e);
          else notify.danger(t(AI_FAILURE_KEY[why]));
        },
      },
    );
  }, [venueId, text, draft, model.plot.size, t]);

  const apply = useCallback(() => {
    if (!result) return;
    commit(applyDraft(model, result.model));
    setApplied(true);
    onApplied();
    notify.success(t("console.venueEditor.describe.applied"), {
      undo: { label: t("console.venueEditor.describe.undoA11y"), onUndo: undo },
    });
  }, [result, model, commit, onApplied, undo, t]);

  const discard = useCallback(() => {
    setResult(null);
    setApplied(false);
  }, []);

  return { text, setText, result, applied, working: draft.isPending, run, apply, discard };
}
