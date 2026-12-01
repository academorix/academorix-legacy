import { TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { ActionBar } from "@heroui-pro/react/action-bar";

import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/components/i18n/i18n";

/*
 * The Assistant's draft on the canvas (CoachStudioBoard "Assistant draft"): a Pro ActionBar over
 * the board while drafts wait — the AI mark and "Draft · N changes ready", Keep and Discard. A
 * draft someone else changed underneath says so in words and waits in the AI tab ("Changed by
 * <name>, check again"); nothing reaches the board before Keep, and Keep is one undo step.
 */
export function AiDraftBar({
  ready,
  changed,
  onKeep,
  onDiscard,
  onReview,
}: {
  /** Drafts that can be kept now. */
  ready: number;
  /** Drafts someone else changed underneath (they wait in the AI tab). */
  changed: number;
  onKeep(): void;
  onDiscard(): void;
  onReview(): void;
}) {
  const t = useT();
  const open = ready + changed > 0;
  return (
    <ActionBar
      isAttached
      aria-label={t("console.studio.v2.draftBar.label")}
      className="max-w-[calc(100%-1rem)]"
      data-slot="studio-ai-draft-bar"
      isOpen={open}
    >
      <ActionBar.Prefix>
        <AiMark size={16} />
        <span className="type-small font-semibold" role="status">
          {t("console.studio.v2.draftBar.ready", { count: ready })}
        </span>
        {changed ? (
          <span className="type-small flex items-center gap-1 text-warning-text">
            <TriangleExclamation aria-hidden className="size-3.5" />
            {t("console.studio.v2.draftBar.changed", { count: changed })}
          </span>
        ) : null}
      </ActionBar.Prefix>
      <ActionBar.Content>
        <Button isDisabled={!ready} size="sm" onPress={onKeep}>
          {t("console.studio.v2.draftBar.keep", { count: ready })}
        </Button>
        <Button size="sm" variant="ghost" onPress={onReview}>
          {t("console.studio.v2.draftBar.review")}
        </Button>
        <Button size="sm" variant="ghost" onPress={onDiscard}>
          {t("console.studio.v2.draftBar.discard")}
        </Button>
      </ActionBar.Content>
    </ActionBar>
  );
}
