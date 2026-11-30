import { useSendBroadcast } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Button, Modal, Popover } from "@heroui/react";
import { useState } from "react";

import { useI18n, useT } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";
import { SettingSwitch } from "@/components/platform/setting-switch";

import { toastError } from "./studio-kit";

/**
 * Share for a board (CoachStudioBoard "Share"): a popover with the "Share with athletes" switch and
 * what it means, what athletes never see, Copy link and Send to team (confirmed in a dialog).
 * The broadcast body is the link plus one sentence only — never player names or notes
 * (a broadcast reaches guardians, safeguarding rule).
 */
export function ShareMenu({
  boardId,
  title,
  teamId,
  teamName,
  shared,
  onSharedChange,
  readOnly,
  metaDirty,
  staffOnlyNotes = 0,
  openThreads = 0,
  fromVideo = false,
}: {
  boardId: Id<"board">;
  title: string;
  teamId: Id<"team"> | null;
  teamName: string | null;
  shared: boolean;
  onSharedChange: (v: boolean) => void;
  readOnly: boolean;
  metaDirty: boolean;
  /** Staff-only notes on the board: sharing leaves them out (`athleteBoardView`). */
  staffOnlyNotes?: number;
  /** Open comment threads: staff only, never shared. */
  openThreads?: number;
  /** Opened from a match video moment: it stays with the team's staff, never shared. */
  fromVideo?: boolean;
}) {
  const t = useT();
  const { formatLocale } = useI18n();
  const broadcast = useSendBroadcast();
  const leftOut = [
    ...(staffOnlyNotes
      ? [t("console.studio.shareV2.leftOutNotes", { count: staffOnlyNotes })]
      : []),
    ...(openThreads ? [t("console.studio.shareV2.leftOutThreads", { count: openThreads })] : []),
  ];
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const link = `${window.location.origin}/studio/boards/${boardId}`;
  const body = `${link}\n\n${t("console.studio.share.message", { title })}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      notify.success(t("console.studio.share.linkCopied"));
    } catch {
      notify.danger(t("console.studio.share.linkCopyFailed"), {
        description: link,
      });
    }
  };

  const sendToTeam = () => {
    if (!teamId) return;
    setSending(true);
    broadcast.mutate(
      {
        subject: title,
        teamId,
        body,
        idempotencyKey: crypto.randomUUID(),
      },
      {
        onSuccess: () => {
          notify.success(t("console.studio.share.sent"));
          setConfirmOpen(false);
        },
        onError: (e) => {
          toastError(t("console.studio.share.sendFailed"), e);
        },
        onSettled: () => {
          setSending(false);
        },
      },
    );
  };

  const sendReason = !teamId
    ? t("console.studio.share.sendDisabled.noTeam")
    : !shared
      ? t("console.studio.share.sendDisabled.notShared")
      : metaDirty
        ? t("console.studio.share.sendDisabled.unsaved")
        : null;

  return (
    <>
      <Popover>
        <Button size="sm" variant="secondary">
          {t("console.studio.share.title")}
        </Button>
        <Popover.Content className="w-80 max-w-[calc(100vw-2rem)] p-0" placement="bottom end">
          <Popover.Dialog aria-label={t("console.studio.share.title")} className="space-y-3 p-3">
            <Popover.Heading className="type-h3">{t("console.studio.share.title")}</Popover.Heading>
            <SettingSwitch
              description={
                fromVideo
                  ? t("console.studio.shareV2.fromVideo")
                  : teamId
                    ? t("console.studio.shareV2.withAthletesHint")
                    : t("console.studio.share.sendDisabled.noTeam")
              }
              isDisabled={readOnly || !teamId || fromVideo}
              isSelected={shared}
              label={t("console.studio.share.withAthletes")}
              onChange={onSharedChange}
            />
            <p className="type-small text-muted">{t("console.studio.shareV2.neverShown")}</p>
            {leftOut.length ? (
              <p className="type-small text-muted" data-slot="share-left-out">
                {t("console.studio.shareV2.leftOut", {
                  list: new Intl.ListFormat(formatLocale, { type: "conjunction" }).format(leftOut),
                })}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onPress={() => void copyLink()}>
                {t("console.studio.share.copyLink")}
              </Button>
              <Button
                isDisabled={sendReason !== null}
                size="sm"
                variant="secondary"
                onPress={() => setConfirmOpen(true)}
              >
                {t("console.studio.share.sendToTeam")}
              </Button>
            </div>
            {sendReason ? <p className="type-small text-muted">{sendReason}</p> : null}
          </Popover.Dialog>
        </Popover.Content>
      </Popover>

      <Modal.Backdrop isOpen={confirmOpen} onOpenChange={setConfirmOpen}>
        <Modal.Container size="sm">
          <Modal.Dialog aria-label={t("console.studio.share.sendConfirm.title")}>
            <Modal.Header>
              <h3 className="type-body-lg font-semibold">
                {t("console.studio.share.sendConfirm.title")}
              </h3>
            </Modal.Header>
            <Modal.Body>
              <p className="type-small">
                {t("console.studio.share.sendConfirm.body", {
                  team: teamName ?? t("console.studio.share.team"),
                })}
              </p>
              <div className="mt-3 rounded-surface border border-separator bg-surface-secondary p-3">
                <pre className="whitespace-pre-wrap type-small text-foreground" dir="auto">
                  {body}
                </pre>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button size="sm" variant="secondary" onPress={() => setConfirmOpen(false)}>
                {t("console.studio.share.sendConfirm.cancel")}
              </Button>
              <Button isDisabled={sending} size="sm" onPress={sendToTeam}>
                {t("console.studio.share.sendConfirm.send")}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
