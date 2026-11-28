import type { VenueDraft } from "@academorix/api";
import { useDraftVenueFromPicture, useDraftVenueFromText } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import type { VenueModel } from "@academorix/venue";
import { useCallback, useState } from "react";

import { AI_FAILURE_KEY, aiFailureOf } from "@/components/dashboard/assistant/ai-errors";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { applyDraft } from "./describe-model";
import { pictureMark, preparePicture } from "./picture-draft";
import type { Underlay } from "./types";

/*
 * "Describe it" (E5): the manager writes what the venue is, the Assistant answers with a draft, and nothing
 * changes until the person presses "Use this draft". The state lives with the editor shell, not the panel, so
 * a draft survives a switch of tab. Using it is ONE history step (`commit`): Undo brings the old drawing back,
 * and the normal autosave then applies. A failed request is shown as a toast: the AI's own refusals (off, no
 * credits, notice not accepted) in the catalogue's words, anything else as the server said it.
 *
 * "Draw it from the picture" (E6, ACA-1275) asks for the same draft from the tracing picture and the scale set on
 * it: the picture is redrawn without its metadata and sent for that one draft (`picture-draft.ts`); the server
 * keeps nothing, and every size comes back marked "Check this".
 */

export interface VenueDescribe {
  text: string;
  setText(v: string): void;
  /** The Assistant's draft, or null before one was asked for (or after Discard / Done). */
  result: VenueDraft | null;
  /** The draft was put on the plan; its marked sizes stay listed until Done. */
  applied: boolean;
  working: boolean;
  /** A draft from the tracing picture is being prepared or drawn. */
  pictureWorking: boolean;
  /** Where the current draft came from. */
  source: "text" | "picture" | null;
  /** Ask for a draft from the text. */
  run(): void;
  /** Ask for a draft from the tracing picture (an image with its scale set). */
  drawFromPicture(underlay: Underlay): void;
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
  const fromPicture = useDraftVenueFromPicture();
  const [preparing, setPreparing] = useState(false);
  const [source, setSource] = useState<"text" | "picture" | null>(null);
  const pictureWorking = preparing || fromPicture.isPending;
  const working = draft.isPending || pictureWorking;
  const [text, setText] = useState("");
  const [result, setResult] = useState<VenueDraft | null>(null);
  const [applied, setApplied] = useState(false);

  const failed = useCallback(
    (e: unknown) => {
      const why = aiFailureOf(e);
      if (why === "generic") notify.apiError(e);
      else notify.danger(t(AI_FAILURE_KEY[why]));
    },
    [t],
  );

  const run = useCallback(() => {
    const description = text.trim();
    if (!venueId || !description || working) return;
    setResult(null);
    setApplied(false);
    setSource("text");
    draft.mutate(
      {
        venueId,
        text: description,
        // The plot the person already set is the size the description is read against.
        plotHint: { width: model.plot.size[0], depth: model.plot.size[1] },
      },
      { onSuccess: setResult, onError: failed },
    );
  }, [venueId, text, working, draft, model.plot.size, failed]);

  const drawFromPicture = useCallback(
    (underlay: Underlay) => {
      if (!venueId || working) return;
      setResult(null);
      setApplied(false);
      setSource("picture");
      setPreparing(true);
      void preparePicture(underlay).then(
        ({ picture, size }) => {
          setPreparing(false);
          fromPicture.mutate(
            { venueId, picture, size, mark: pictureMark(underlay, size) },
            { onSuccess: setResult, onError: failed },
          );
        },
        () => {
          setPreparing(false);
          notify.danger(t("console.venueEditor.describe.picture.unreadable"));
        },
      );
    },
    [venueId, working, fromPicture, failed, t],
  );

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

  return {
    text,
    setText,
    result,
    applied,
    working,
    pictureWorking,
    source,
    run,
    drawFromPicture,
    apply,
    discard,
  };
}
