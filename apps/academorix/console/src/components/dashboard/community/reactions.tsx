import { useSetReaction } from "@academorix/api/react";
import {
  COMMUNITY_EMOJI_GROUPS,
  COMMUNITY_QUICK_REACTIONS,
  searchCommunityEmoji,
  type CommunityReactionSummary,
} from "@academorix/domain";
import { FaceSmile } from "@gravity-ui/icons";
import { Button, Popover, SearchField } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { errorSentence, notify } from "@/components/platform";
import { SelectedMark } from "@/components/platform/selected-mark";
import { useT } from "@/components/i18n/i18n";

import { useCommunity } from "./kit";

/*
 * Reactions: the quick ones in the row (from the server's list), every emoji in a popover built from
 * HeroUI parts over the domain's list (apps/academorix/help/src/internal/standards/ui.md: no third-party picker). One reaction
 * per member per item; the same emoji again removes it. Nobody's name is shown.
 */

/** The emoji picker: a search field and the domain's groups in a grid. */
export function EmojiPicker({
  current,
  disabled,
  onPick,
}: {
  current: string | null;
  disabled?: boolean;
  onPick: (emoji: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const searching = q.trim().length > 0;
  const results = searching ? searchCommunityEmoji(q) : [];

  const grid = (list: readonly { emoji: string }[]) => (
    <div className="flex flex-wrap gap-1">
      {list.map((x) => (
        <Button
          key={x.emoji}
          isIconOnly
          aria-label={
            current === x.emoji
              ? t("console.community.emoji.remove", { emoji: x.emoji })
              : t("console.community.emoji.set", { emoji: x.emoji })
          }
          aria-pressed={current === x.emoji}
          className={clsx("relative size-10 type-h3", current === x.emoji && "bg-accent-soft")}
          size="sm"
          variant="ghost"
          onPress={() => {
            setOpen(false);
            setQ("");
            onPick(x.emoji);
          }}
        >
          <span aria-hidden>{x.emoji}</span>
          <SelectedMark placement="corner" shown={current === x.emoji} />
        </Button>
      ))}
    </div>
  );

  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <Button
        isIconOnly
        aria-label={t("console.community.react.more")}
        isDisabled={disabled}
        size="sm"
        variant="ghost"
      >
        <FaceSmile aria-hidden className="size-4" />
      </Button>
      <Popover.Content className="w-80 max-w-[calc(100vw-2rem)]" placement="bottom start">
        <Popover.Dialog aria-label={t("console.community.emoji.title")}>
          <div className="flex flex-col gap-3">
            <SearchField
              aria-label={t("console.community.emoji.search")}
              autoFocus
              value={q}
              onChange={setQ}
            >
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder={t("console.community.emoji.search")} />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
            <div className="max-h-64 space-y-3 overflow-y-auto">
              {searching ? (
                results.length ? (
                  grid(results)
                ) : (
                  <p className="type-small text-muted">{t("console.community.emoji.none")}</p>
                )
              ) : (
                COMMUNITY_EMOJI_GROUPS.map((g) => (
                  <section
                    key={g.key}
                    aria-label={t.dynamic(`console.community.emoji.group.${g.key}`, g.key)}
                  >
                    <h4 className="type-label mb-1 text-muted">
                      {t.dynamic(`console.community.emoji.group.${g.key}`, g.key)}
                    </h4>
                    {grid(g.emoji)}
                  </section>
                ))
              )}
            </div>
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

export const myReaction = (reactions: readonly CommunityReactionSummary[]) =>
  reactions.find((r) => r.mine)?.emoji ?? null;

/** Quick reactions with counts, plus the picker. `canReact` is the server's answer. */
export function ReactionBar({
  targetType,
  targetId,
  reactions,
  canReact,
  compact,
}: {
  targetType: "post" | "comment" | "live";
  targetId: string;
  reactions: readonly CommunityReactionSummary[];
  canReact: boolean;
  compact?: boolean;
}) {
  const t = useT();
  const { home } = useCommunity();
  const set = useSetReaction();
  const mine = myReaction(reactions);
  const quick: readonly string[] = home.quickReactions.length
    ? home.quickReactions
    : COMMUNITY_QUICK_REACTIONS;
  const shown = [...new Set([...quick, ...reactions.map((r) => r.emoji)])];
  const countOf = (emoji: string) => reactions.find((r) => r.emoji === emoji)?.count ?? 0;

  const react = (emoji: string) =>
    set
      .mutateAsync({ targetType, targetId, emoji: mine === emoji ? null : emoji })
      .catch((e: unknown) => notify.danger(errorSentence(e)));

  return (
    <div
      aria-label={t("console.community.react.group")}
      className="flex flex-wrap items-center gap-1"
      role="group"
    >
      {shown
        .filter((e) => !compact || countOf(e) > 0 || quick.includes(e))
        .map((emoji) => {
          const count = countOf(emoji);
          const on = mine === emoji;
          return (
            <Button
              key={emoji}
              aria-label={
                on
                  ? t("console.community.react.remove", { emoji, count })
                  : t("console.community.react.add", { emoji, count })
              }
              aria-pressed={on}
              className={clsx("min-w-0 gap-1 px-2", on && "bg-accent-soft font-semibold")}
              isDisabled={!canReact || set.isPending}
              size="sm"
              variant="ghost"
              onPress={() => void react(emoji)}
            >
              <span aria-hidden>{emoji}</span>
              {count > 0 ? <span className="type-small tabular-nums">{count}</span> : null}
            </Button>
          );
        })}
      <EmojiPicker
        current={mine}
        disabled={!canReact || set.isPending}
        onPick={(e) => void react(e)}
      />
    </div>
  );
}
