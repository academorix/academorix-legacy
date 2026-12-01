import type { FileRef } from "@academorix/api";
import {
  useMyStaffPhoto,
  useRemoveMyStaffPhoto,
  useSubmitMyStaffPhoto,
} from "@academorix/api/react";
import type { AvatarRole } from "@academorix/domain";
import { ArrowRight } from "@gravity-ui/icons";
import { Button, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { ConfirmPressButton, LifecycleChip, Notice } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";
import {
  approvedKeepsShowing,
  ownPhotoView,
  photoToSend,
  photoUsable,
  pollAgain,
  PHOTO_STATUS_LIFECYCLE,
  uploadLabelKey,
  waitingPhotoLineKey,
} from "@/functions/staff-photo.function";

import { ConfirmDialog } from "../crud";
import { formatDate, formatDateTime } from "../format";
import { RoleAvatar } from "../role-avatar";
import { VerifiedPhotoMark } from "../staff-avatar";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { StaffPhotoNotice } from "./photo-notice";
import { ReusePhotoStep } from "./reuse-photo-step";
import { STATUS_KEY } from "./staff-photo";

/** What the console takes for an official photo (the files service checks again). */
export const OFFICIAL_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

/** How often "My photo" re-reads while the waiting photo is being checked. */
const CHECKING_POLL_MS = 4000;

/**
 * Re-read every `everyMs` while `active`, at most `CHECKING_POLL_MAX` times (as the phone does).
 * The count starts again when `active` turns on again or `resetKey` changes (a new send).
 */
export function useCheckingPoll(
  active: boolean,
  refetch: () => unknown,
  everyMs: number,
  resetKey: string | number,
) {
  // One run per send: a new key (or turning on again) restarts the interval and its count.
  const run = active ? resetKey : null;
  useEffect(() => {
    if (run === null) return;
    let done = 0;
    const id = window.setInterval(() => {
      if (!pollAgain(done)) return window.clearInterval(id);
      done += 1;
      void refetch();
    }, everyMs);
    return () => window.clearInterval(id);
  }, [run, refetch, everyMs]);
}

/*
 * My profile › Official photo (apps/academorix/docs/src/internal/standards/ui.md "Staff official photos"; board
 * `StaffPhotoMine`, R1-78 / SP-7): a staff member adds their own official photo for this academy;
 * a reviewer approves it or rejects it with a reason. In the console frame: the status chip in the
 * panel header, what stops or went wrong as a notice on top (the check failed, the last
 * rejection's reason, block mode), then what shows now beside the waiting photo ("Showing now ·
 * Approved <date>" → the waiting one, "Sent <when>", Withdraw), and the drop zone last. The
 * approved photo can be removed by its owner at any time, with no reviewer step (SP-8): a danger
 * confirm, the file is deleted at once and the character shows. Only for people with a staff role
 * here (`eligible`, the server's answer). Families and athletes never get this panel. The staff
 * notice line (ACA-683) sits on top, acknowledged before others see the approved photo.
 */
export function OfficialPhotoPanel({
  name,
  role,
  seed,
  avatar,
}: {
  name: string;
  role: AvatarRole;
  seed: string;
  avatar?: unknown;
}) {
  const t = useT();
  const mine = useMyStaffPhoto();
  const submit = useSubmitMyStaffPhoto();
  const remove = useRemoveMyStaffPhoto();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [upload, setUpload] = useState<FileRef | null>(null);
  // Remounts the dropzone once a photo was sent, so it is ready for the next one.
  const [round, setRound] = useState(0);
  const sent = useRef<string | null>(null);
  // The approved photo's link that failed to load: the character shows until a fresh link.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const view = mine.data ? ownPhotoView(mine.data) : null;
  // The scan runs on the server: re-read until the waiting photo has been checked (capped; a
  // new send starts the count again).
  useCheckingPoll(view?.checking ?? false, mine.refetch, CHECKING_POLL_MS, round);

  const title = t("console.staffPhoto.panelTitle");
  if (mine.isPending)
    return (
      <Panel title={title}>
        <RowsSkeleton label={title} rows={2} />
      </Panel>
    );
  if (mine.isError)
    return (
      <Panel title={title}>
        <ErrorNote error={mine.error} onRetry={() => void mine.refetch()} />
      </Panel>
    );
  const m = mine.data;
  if (!m.eligible || !view) return null;

  const onUpload = (file: FileRef | null) => {
    setUpload(file);
    const fileId = photoToSend(file, sent.current, { waitForScan: false });
    if (!fileId) return;
    sent.current = fileId;
    submit.mutate(
      { fileId },
      {
        onSuccess: () => {
          notify.success(t("console.staffPhoto.waiting"));
          setUpload(null);
          setRound((n) => n + 1);
        },
        onError: (e) => {
          sent.current = null;
          notify.apiError(e);
        },
      },
    );
  };
  const withdraw = () => submit.mutate({ fileId: null }, { onError: (e) => notify.apiError(e) });
  const removeApproved = async () => {
    try {
      await remove.mutateAsync({});
      notify.success(t("console.staffPhoto.removed"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  const pending = view.pending;
  const sentAt = m.pending?.submittedAt ?? null;
  const approvedOn = m.approved
    ? t("console.staffPhoto.approvedOn", { date: formatDate(m.approved.approvedAt) })
    : null;
  // What other people see now: the approved photo with its mark, or the character.
  const current = photoUsable(view.approvedUrl, failedUrl) ? (
    <span
      aria-label={t("staffPhoto.verifiedA11y", { name })}
      className="relative inline-flex size-24 shrink-0"
      role="img"
    >
      <img
        alt=""
        className="size-full rounded-full bg-surface object-cover"
        draggable={false}
        src={view.approvedUrl}
        onError={() => setFailedUrl(view.approvedUrl)}
      />
      <VerifiedPhotoMark size="lg" />
    </span>
  ) : (
    <RoleAvatar
      avatar={avatar}
      className="size-24"
      name={name}
      role={role}
      seed={seed}
      shape="circle"
    />
  );

  return (
    <Panel
      action={
        <LifecycleChip label={t(STATUS_KEY[m.status])} status={PHOTO_STATUS_LIFECYCLE[m.status]} />
      }
      description={t("console.staffPhoto.help")}
      title={title}
    >
      <div className="space-y-4" data-testid="official-photo-panel">
        {/* ACA-683: the notice line, acknowledged before others see the approved photo. */}
        <StaffPhotoNotice />
        {pending?.state === "failed" ? (
          <Notice kind="danger">{t("console.staffPhoto.failed")}</Notice>
        ) : null}
        {view.rejection ? (
          <Notice kind="warning">
            {t("console.staffPhoto.rejectedBecause", { reason: view.rejection })}
          </Notice>
        ) : null}
        {view.blockNotice ? (
          <Notice kind="info">{t("console.staffPhoto.blockNotice")}</Notice>
        ) : null}

        {pending ? (
          <div className="flex flex-wrap items-center gap-4">
            <figure className="flex shrink-0 flex-col items-center gap-1.5 text-center">
              {current}
              {approvedOn ? (
                <figcaption className="type-small text-muted">
                  <span className="block">{t("console.staffPhoto.showingNow")}</span>
                  {approvedOn}
                </figcaption>
              ) : null}
            </figure>
            <ArrowRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
            {pending.url ? (
              <img
                alt={t("staffPhoto.status.pending")}
                className="size-24 shrink-0 rounded-full bg-surface object-cover opacity-90"
                draggable={false}
                src={pending.url}
              />
            ) : (
              <RoleAvatar
                decorative
                avatar={avatar}
                className="size-24 opacity-90"
                name={name}
                role={role}
                seed={seed}
                shape="circle"
              />
            )}
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="type-body flex items-center gap-2 font-semibold" role="status">
                {pending.state === "checking" ? <Spinner aria-hidden size="sm" /> : null}
                {t(waitingPhotoLineKey(pending.state))}
              </p>
              {sentAt ? (
                <p className="type-small text-muted">
                  {t("console.staffPhoto.sentAt", { when: formatDateTime(sentAt) })}
                </p>
              ) : null}
              {approvedKeepsShowing(Boolean(m.approved), pending.state) ? (
                <p className="type-small text-muted">{t("console.staffPhoto.keepsShowing")}</p>
              ) : null}
              {/* Cheap to redo (send it again), so press-again, not a dialog (ui.md "Confirming"). */}
              <ConfirmPressButton
                armedLabel={t("console.staffPhoto.withdrawArmed")}
                isDisabled={submit.isPending}
                label={t("console.staffPhoto.withdraw")}
                size="sm"
                variant="secondary"
                onConfirm={withdraw}
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            {current}
            <div className="min-w-0 flex-1 space-y-1">
              {approvedOn ? (
                <>
                  <p className="type-body font-semibold">
                    {t("console.staffPhoto.showingEverywhere")}
                  </p>
                  <p className="type-small text-muted">{approvedOn}</p>
                </>
              ) : (
                <p className="type-small text-muted">{t("console.staffPhoto.characterShows")}</p>
              )}
            </div>
          </div>
        )}

        {m.approved ? (
          <div>
            {/* Deletes the approved file at once and a new one needs approval: a dialog (ui.md "Confirming"). */}
            <Button
              isDisabled={remove.isPending || submit.isPending}
              size="sm"
              variant="danger-soft"
              onPress={() => setConfirmRemove(true)}
            >
              {t("console.staffPhoto.remove")}
            </Button>
            <ConfirmDialog
              isOpen={confirmRemove}
              spec={{
                title: t("console.staffPhoto.removeTitle"),
                body: t("console.staffPhoto.removeBody"),
                confirmLabel: t("console.staffPhoto.remove"),
                tone: "danger",
              }}
              onConfirm={removeApproved}
              onOpenChange={setConfirmRemove}
            />
          </div>
        ) : null}

        {/* ACA-1473: the person's own approved photo from another academy, copied on consent. */}
        {view.pending ? null : <ReusePhotoStep disabled={submit.isPending} />}
        <FileDropzone
          key={round}
          accept={OFFICIAL_PHOTO_TYPES}
          isDisabled={submit.isPending}
          label={t(uploadLabelKey(Boolean(m.approved)))}
          purpose="staff_official_photo"
          value={upload}
          onChange={onUpload}
        />
      </div>
    </Panel>
  );
}
