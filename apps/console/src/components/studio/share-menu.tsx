import { useSendBroadcast } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { CircleCheckFill } from "@gravity-ui/icons";
import { Button, Dropdown, Modal, Tooltip } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";

import { toastError } from "./studio-kit";

/**
 * Share menu for a board: toggle athlete sharing, copy the link, send to team thread.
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
}: {
  boardId: Id<"board">;
  title: string;
  teamId: Id<"team"> | null;
  teamName: string | null;
  shared: boolean;
  onSharedChange: (v: boolean) => void;
  readOnly: boolean;
}) {
  const t = useT();
  const broadcast = useSendBroadcast();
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

  return (
    <>
      <Dropdown>
        <Button size="sm" variant="secondary">
          {t("console.studio.share.title")}
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu aria-label={t("console.studio.share.title")}>
            <Dropdown.Item
              id="share"
              isDisabled={readOnly}
              textValue={t("console.studio.share.withAthletes")}
              onAction={() => onSharedChange(!shared)}
            >
              <span className="flex items-center gap-2">
                {shared ? (
                  <CircleCheckFill aria-hidden className="size-4 text-accent" />
                ) : (
                  <span className="size-4" />
                )}
                {t("console.studio.share.withAthletes")}
              </span>
            </Dropdown.Item>
            <Dropdown.Item
              id="copy"
              textValue={t("console.studio.share.copyLink")}
              onAction={copyLink}
            >
              {t("console.studio.share.copyLink")}
            </Dropdown.Item>
            <Dropdown.Item
              id="send"
              isDisabled={!teamId}
              textValue={t("console.studio.share.sendToTeam")}
              onAction={() => teamId && setConfirmOpen(true)}
            >
              {!teamId ? (
                <Tooltip>
                  <span>{t("console.studio.share.sendToTeam")}</span>
                  <Tooltip.Content>{t("console.studio.share.noTeam")}</Tooltip.Content>
                </Tooltip>
              ) : (
                t("console.studio.share.sendToTeam")
              )}
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>

      <Modal.Backdrop isOpen={confirmOpen} onOpenChange={setConfirmOpen}>
        <Modal.Container size="sm">
          <Modal.Dialog aria-label={t("console.studio.share.sendConfirm.title")}>
            <Modal.Header>
              <h3 className="text-lg font-semibold">
                {t("console.studio.share.sendConfirm.title")}
              </h3>
            </Modal.Header>
            <Modal.Body>
              <p className="text-sm">
                {t("console.studio.share.sendConfirm.body", {
                  team: teamName ?? t("console.studio.share.team"),
                })}
              </p>
              <div className="mt-3 rounded-lg border border-separator bg-surface-secondary p-3">
                <pre className="whitespace-pre-wrap text-sm text-foreground" dir="ltr">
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
