/*
 * Full messaging on the console (row 2.70, ACA-449): the per-message actions the phone already
 * has (reply with a quote, react, edit inside the window) and the thread's own list actions
 * (pin, archive). Every write goes through the messaging mutation hooks; what a person may do
 * (`canEdit`, `postBlocked`, oversight) is the server's answer, never recomputed here. Oversight
 * reads never show these: the DSL reads, it does not react, reply or edit.
 */
import type { MessageView, ThreadDetail } from "@academorix/api";
import { useArchiveThread, usePinThread, useReactToMessage } from "@academorix/api/react";
import type { ReactionSummary, ReplyQuote } from "@academorix/domain";
import {
  Archive,
  ArrowShapeTurnUpLeft,
  Check,
  Ellipsis,
  Pencil,
  Pin,
  PinSlash,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { clsx } from "clsx";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import {
  type ComposerModeValue,
  listToggle,
  menuAction,
  messageMenuItems,
  shownReactions,
} from "./message-actions-model";

/** The message being answered, quoted above the reply (the server's own preview text). */
export function ReplyQuoteLine({ quote }: { quote: ReplyQuote }) {
  const tr = useT();
  return (
    <blockquote
      aria-label={tr("console.care.care.messages.quoteLabel", { name: quote.senderName })}
      className="type-small border-s-2 border-accent ps-2 text-muted"
    >
      <bdi className="block font-medium text-foreground">{quote.senderName}</bdi>
      <span className="line-clamp-2" dir="auto">
        {quote.preview}
      </span>
    </blockquote>
  );
}

/**
 * The reactions under a message: one chip per emoji with its count. The caller's own reaction
 * also carries a check mark and is said in words, so colour is never the only signal; a chip
 * toggles the caller's reaction of that emoji.
 */
export function ReactionChips({
  reactions,
  disabled,
  onToggle,
}: {
  reactions: readonly ReactionSummary[];
  disabled: boolean;
  onToggle: (emoji: string, on: boolean) => void;
}) {
  const tr = useT();
  const shown = shownReactions(reactions);
  if (!shown.length) return null;
  return (
    <div
      aria-label={tr("console.care.care.messages.reactionsLabel")}
      className="flex flex-wrap gap-1.5"
      role="group"
    >
      {shown.map((r) => {
        const label = `${tr("console.care.care.messages.reactionLabel", {
          emoji: r.emoji,
          count: r.count,
        })}${r.mine ? `. ${tr("console.care.care.messages.reactionMine")}` : ""}`;
        return (
          <Button
            key={r.emoji}
            aria-label={label}
            aria-pressed={r.mine}
            className={clsx(
              "h-7 min-w-0 gap-1 rounded-full px-2",
              r.mine
                ? "border border-(--lit-edge) bg-accent-soft"
                : "border border-border bg-surface",
            )}
            isDisabled={disabled}
            size="sm"
            variant="ghost"
            onPress={() => onToggle(r.emoji, !r.mine)}
          >
            <span aria-hidden>{r.emoji}</span>
            <span aria-hidden className="type-small tabular-nums">
              {r.count}
            </span>
            {r.mine ? <Check aria-hidden className="size-3" /> : null}
          </Button>
        );
      })}
    </div>
  );
}

/** Toggle the caller's reaction on a message; the server's refusal (a bound) comes back as a toast. */
export function useToggleReaction() {
  const react = useReactToMessage();
  return {
    isPending: react.isPending,
    toggle: (messageId: MessageView["id"], emoji: string, on: boolean) =>
      react
        .mutateAsync({ messageId, emoji, on })
        .then(() => undefined)
        .catch((e: unknown) => notify.danger(errorSentence(e))),
  };
}

/**
 * The "More" menu on one message: reply with a quote, a quick reaction, edit (the sender, inside
 * the academy's edit window: the server's `canEdit`).
 */
export function MessageMenu({
  m,
  onReply,
  onEdit,
  onReact,
}: {
  m: MessageView;
  onReply: () => void;
  onEdit: () => void;
  onReact: (emoji: string) => void;
}) {
  const tr = useT();
  const items = messageMenuItems(m);
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={tr("console.care.care.messages.messageActions", {
          name: m.mine ? tr("console.care.care.messages.you") : m.sender.name,
        })}
        size="sm"
        variant="ghost"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={tr("console.care.care.messages.messageActionsShort")}
          onAction={(k) => {
            const a = menuAction(String(k));
            if (a?.kind === "reply") onReply();
            else if (a?.kind === "edit") onEdit();
            else if (a?.kind === "react") onReact(a.emoji);
          }}
        >
          {items.map((item) => {
            if (!("emoji" in item))
              return item.id === "reply" ? (
                <Dropdown.Item
                  key="reply"
                  id="reply"
                  textValue={tr("console.care.care.messages.replyAction")}
                >
                  <ArrowShapeTurnUpLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                  <Label>{tr("console.care.care.messages.replyAction")}</Label>
                </Dropdown.Item>
              ) : (
                <Dropdown.Item
                  key="edit"
                  id="edit"
                  textValue={tr("console.care.care.messages.editAction")}
                >
                  <Pencil aria-hidden className="size-4" />
                  <Label>{tr("console.care.care.messages.editAction")}</Label>
                </Dropdown.Item>
              );
            const label = item.mine
              ? tr("console.care.care.messages.reactRemove", { emoji: item.emoji })
              : tr("console.care.care.messages.reactAdd", { emoji: item.emoji });
            return (
              <Dropdown.Item key={item.id} id={item.id} textValue={label}>
                <span aria-hidden className="w-4 text-center">
                  {item.emoji}
                </span>
                <Label>{label}</Label>
                {item.mine ? <Check aria-hidden className="ms-auto size-3" /> : null}
              </Dropdown.Item>
            );
          })}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** Above the composer: what the next send does instead of a plain message (a reply or an edit). */
export function ComposerMode({
  mode,
  onCancel,
}: {
  mode: ComposerModeValue;
  onCancel: () => void;
}) {
  const tr = useT();
  const title =
    mode.kind === "reply"
      ? tr("console.care.care.messages.replyingTo", {
          name: mode.m.mine ? tr("console.care.care.messages.you") : mode.m.sender.name,
        })
      : tr("console.care.care.messages.editingTitle");
  return (
    <div
      aria-live="polite"
      className="flex items-start justify-between gap-2 rounded-surface border border-border bg-surface-secondary px-3 py-2"
    >
      <div className="min-w-0 space-y-0.5">
        <p className="type-small flex items-center gap-1.5 font-medium">
          {mode.kind === "reply" ? (
            <ArrowShapeTurnUpLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />
          ) : (
            <Pencil aria-hidden className="size-3.5" />
          )}
          <bdi>{title}</bdi>
        </p>
        <p className="type-small line-clamp-1 text-muted" dir="auto">
          {mode.kind === "reply" && !mode.m.body
            ? tr("console.care.care.messages.attachmentOnly")
            : mode.m.body}
        </p>
        {mode.kind === "edit" ? (
          <p className="type-small text-muted">{tr("console.care.care.messages.editKeptNote")}</p>
        ) : null}
      </div>
      <Button
        isIconOnly
        aria-label={
          mode.kind === "reply"
            ? tr("console.care.care.messages.cancelReply")
            : tr("console.care.care.messages.cancelEdit")
        }
        size="sm"
        variant="ghost"
        onPress={onCancel}
      >
        <Xmark aria-hidden className="size-4" />
      </Button>
    </div>
  );
}

/** Pin / archive this conversation in the caller's own list (nobody else's list changes). */
export function ThreadListActions({ t }: { t: ThreadDetail }) {
  const tr = useT();
  const pin = usePinThread();
  const archive = useArchiveThread();
  const run = (p: Promise<{ on: boolean }>, on: string, off: string) =>
    p
      .then((r) => notify.success(r.on ? on : off))
      .catch((e: unknown) => notify.danger(errorSentence(e)));
  return (
    <>
      <Button
        aria-pressed={t.pinned}
        isPending={pin.isPending}
        size="sm"
        variant="ghost"
        onPress={() =>
          void run(
            pin.mutateAsync(listToggle(t, "pin")),
            tr("console.care.care.messages.pinnedDone"),
            tr("console.care.care.messages.unpinnedDone"),
          )
        }
      >
        {t.pinned ? (
          <PinSlash aria-hidden className="size-4" />
        ) : (
          <Pin aria-hidden className="size-4" />
        )}
        {t.pinned ? tr("console.care.care.messages.unpin") : tr("console.care.care.messages.pin")}
      </Button>
      <Button
        aria-pressed={t.archived}
        isPending={archive.isPending}
        size="sm"
        variant="ghost"
        onPress={() =>
          void run(
            archive.mutateAsync(listToggle(t, "archive")),
            tr("console.care.care.messages.archivedDone"),
            tr("console.care.care.messages.unarchivedDone"),
          )
        }
      >
        <Archive aria-hidden className="size-4" />
        {t.archived
          ? tr("console.care.care.messages.unarchive")
          : tr("console.care.care.messages.archive")}
      </Button>
    </>
  );
}
