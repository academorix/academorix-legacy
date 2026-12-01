import type { AiAssistantChannel, ChannelLink } from "@academorix/api";
import { useChannelLinks, useMoveChannelLink, useRevokeChannelLink } from "@academorix/api/react";
import { Comments } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useState } from "react";

import { relativeTime } from "@/components/auth/session-device";
import { ConfirmDialog } from "@/components/dashboard/crud";
import { formatDate } from "@/components/dashboard/datetime";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { stableCodeOf } from "@/components/platform/errors";
import { notify } from "@/components/platform/notify";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Connected apps → chats (ACA-2718; ui.md "Linking a chat to the Assistant"): the chats the person
 * linked to the Academorix Assistant in this academy, from the server (`GET /assistant/channel-links`:
 * live links only). Each row: the channel and the chat's last four characters (never the number),
 * when it was linked, when it ends and when it was last used, and Remove (the danger `ConfirmDialog`:
 * the chat stops at once and gets the sign-in reply again). A person in more than one academy can
 * move a chat's link from another academy to this one; it keeps its end date.
 */

const CHANNELS: readonly AiAssistantChannel[] = ["whatsapp", "telegram", "email", "apple"];

const CHANNEL_KEY: Readonly<
  Record<AiAssistantChannel, `auth.chatLink.channel.${AiAssistantChannel}`>
> = {
  whatsapp: "auth.chatLink.channel.whatsapp",
  telegram: "auth.chatLink.channel.telegram",
  email: "auth.chatLink.channel.email",
  apple: "auth.chatLink.channel.apple",
};

export function ConnectedChats() {
  const { t, locale } = useI18n();
  const { me } = useConsoleSession();
  const list = useChannelLinks();
  const revoke = useRevokeChannelLink();
  const move = useMoveChannelLink();
  const [confirming, setConfirming] = useState<ChannelLink | null>(null);
  const links = list.data?.links ?? [];
  const linked = new Set(links.map((l) => l.channel));
  const unlinked = CHANNELS.filter((c) => !linked.has(c));
  const manyAcademies = (me?.memberships.length ?? 0) > 1;
  const name = (c: AiAssistantChannel) => t(CHANNEL_KEY[c]);

  async function remove(l: ChannelLink) {
    try {
      await revoke.mutateAsync(l.id);
      notify.success(t("console.connectedChats.removed", { channel: name(l.channel) }));
    } catch {
      notify.danger(t("console.connectedChats.failed"));
    }
  }

  async function moveHere(c: AiAssistantChannel) {
    try {
      await move.mutateAsync(c);
      notify.success(t("console.connectedChats.moved", { channel: name(c) }));
    } catch (e) {
      notify.danger(
        stableCodeOf(e) === "assistant_channel_link_not_found"
          ? t("console.connectedChats.noneElsewhere", { channel: name(c) })
          : t("console.connectedChats.failed"),
      );
    }
  }

  return (
    <Card className="space-y-4 p-5" data-testid="connected-chats">
      <div className="flex min-w-0 gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-surface bg-surface-secondary">
          <Comments aria-hidden className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold">{t("console.connectedChats.title")}</h2>
          <p className="type-small text-muted">{t("console.connectedChats.body")}</p>
        </div>
      </div>
      {list.isPending ? (
        <RowsSkeleton label={t("console.connectedChats.title")} rows={2} />
      ) : list.isError ? (
        <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
      ) : links.length === 0 ? (
        <p className="type-small text-muted" data-testid="connected-chats-empty">
          {t("console.connectedChats.empty")}
        </p>
      ) : (
        <ul className="divide-y divide-separator">
          {links.map((l) => (
            <li
              key={l.id}
              className="flex min-h-14 flex-wrap items-center gap-3 py-2"
              data-testid={`connected-chat-${l.channel}`}
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {name(l.channel)}{" "}
                  <bdi className="text-muted" dir="ltr">
                    {l.hint}
                  </bdi>
                </p>
                <p className="type-small text-muted">
                  {t("console.connectedChats.dates", {
                    linked: formatDate(l.linkedAt),
                    ends: formatDate(l.expiresAt),
                  })}
                </p>
                <p className="type-small text-muted">
                  {l.lastUsedAt
                    ? t("console.connectedChats.lastUsed", {
                        date: relativeTime(l.lastUsedAt, locale),
                      })
                    : t("console.connectedChats.neverUsed")}
                </p>
              </div>
              <Button
                aria-label={t("console.connectedChats.removeNamed", {
                  channel: name(l.channel),
                  hint: l.hint,
                })}
                isPending={revoke.isPending && revoke.variables === l.id}
                size="sm"
                variant="danger-soft"
                onPress={() => setConfirming(l)}
              >
                {t("console.connectedChats.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {manyAcademies && list.isSuccess && unlinked.length > 0 ? (
        <section
          aria-labelledby="connected-chats-move"
          className="space-y-2 border-t border-separator pt-4"
        >
          <h3 className="type-small font-semibold" id="connected-chats-move">
            {t("console.connectedChats.moveTitle")}
          </h3>
          <p className="type-small text-muted">{t("console.connectedChats.moveBody")}</p>
          <div className="flex flex-wrap gap-2">
            {unlinked.map((c) => (
              <Button
                key={c}
                isPending={move.isPending && move.variables === c}
                size="sm"
                variant="secondary"
                onPress={() => void moveHere(c)}
              >
                {t("console.connectedChats.moveHere", { channel: name(c) })}
              </Button>
            ))}
          </div>
        </section>
      ) : null}
      <ConfirmDialog
        isOpen={confirming !== null}
        spec={{
          title: t("console.connectedChats.removeTitle", {
            channel: confirming ? name(confirming.channel) : "",
          }),
          body: t("console.connectedChats.removeBody", { hint: confirming?.hint ?? "" }),
          confirmLabel: t("console.connectedChats.removeConfirm"),
          tone: "danger",
        }}
        onConfirm={async () => {
          if (confirming) await remove(confirming);
        }}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      />
    </Card>
  );
}
