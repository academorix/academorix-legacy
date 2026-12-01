/**
 * The messages screen's page notice "N replies arrived while messaging was off" (ACA-2889
 * follow-up, CTO 30 Nov 2026). While an academy had messaging switched off, the replies families
 * sent were held; once it is on again they are replayed into their conversations, and the staff in
 * those conversations see this notice under the page head with a link to each one.
 *
 * apps/academorix/docs/src/internal/standards/ui.md: a page notice (`Notice`, the feedback family's neutral `info`: icon and
 * word, soft tint, one edge, light and dark from the theme tokens), one sentence, the links, and a
 * dismiss that holds for the person on every device (`useDismissals`) until the next reopening.
 * Every link is a pressable with an accessible name; subjects are isolated for right to left. The
 * count and the conversations are the server's answer; nothing is recounted here.
 */
import { useDismissals, useHeldRepliesNotice } from "@academorix/api/react";
import { Button } from "@heroui/react";

import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { heldRepliesView } from "./held-replies-model";

export interface HeldRepliesNoticeProps {
  /** Ask the server only for staff (it refuses a family member). */
  enabled: boolean;
  /** Opens one conversation in the inbox. */
  onOpen: (threadId: string) => void;
}

export function HeldRepliesNotice({ enabled, onOpen }: HeldRepliesNoticeProps) {
  const tr = useT();
  const answer = useHeldRepliesNotice({ enabled });
  const { ready, isDismissed, dismiss } = useDismissals();
  const view = ready && enabled ? heldRepliesView(answer.data, isDismissed) : null;
  if (!view) return null;
  return (
    <Notice
      data-testid="held-replies-notice"
      dismissLabel={tr("console.care.care.messages.heldReplies.dismiss")}
      kind="info"
      title={tr("console.care.care.messages.heldReplies.title", { count: view.count })}
      onDismiss={() => void dismiss(view.id)}
    >
      <p>{tr("console.care.care.messages.heldReplies.body")}</p>
      <ul className="mt-1 flex flex-wrap gap-x-2 gap-y-1">
        {view.links.map((l) => {
          const subject = l.subject || tr("console.care.care.messages.heldReplies.untitled");
          return (
            <li key={l.threadId}>
              <Button
                aria-label={tr("console.care.care.messages.heldReplies.open", {
                  subject,
                  count: l.count,
                })}
                size="sm"
                variant="ghost"
                onPress={() => onOpen(l.threadId)}
              >
                <bdi>{subject}</bdi>
              </Button>
            </li>
          );
        })}
      </ul>
      {view.more > 0 ? (
        <p className="text-muted">
          {tr("console.care.care.messages.heldReplies.more", { count: view.more })}
        </p>
      ) : null}
    </Notice>
  );
}
