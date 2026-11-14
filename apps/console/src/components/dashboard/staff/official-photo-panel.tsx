import type { FileRef } from "@academorix/api";
import { useMyStaffPhoto, useSubmitMyStaffPhoto } from "@academorix/api/react";
import type { AvatarRole } from "@academorix/domain";
import { Button, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { LifecycleChip, Notice } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";
import { ownPhotoView, photoToSend, PHOTO_STATUS_LIFECYCLE } from "@/lib/staff-photo";

import { RoleAvatar } from "../role-avatar";
import { VerifiedPhotoMark } from "../staff-avatar";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { STATUS_KEY } from "./staff-photo";

/** What the console takes for an official photo (the files service checks again). */
export const OFFICIAL_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

/** How often "My photo" re-reads while the waiting photo is being checked. */
const CHECKING_POLL_MS = 4000;

/*
 * My profile › Official photo (docs/standards/ui.md "Staff official photos"): a staff member adds
 * their own official photo for this academy; a reviewer approves it or rejects it with a reason.
 * Shows the approved photo (with the verified mark), the waiting one (being checked / waiting for
 * approval / couldn't be checked) with Withdraw, the last rejection's reason, and in block mode
 * what a missing photo stops. Only for people with a staff role here (`eligible`, the server's
 * answer). Families and athletes never get this panel.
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
  const [upload, setUpload] = useState<FileRef | null>(null);
  // Remounts the dropzone once a photo was sent, so it is ready for the next one.
  const [round, setRound] = useState(0);
  const sent = useRef<string | null>(null);

  const view = mine.data ? ownPhotoView(mine.data) : null;
  const checking = view?.checking ?? false;
  const refetch = mine.refetch;
  // The scan runs on the server: re-read until the waiting photo has been checked.
  useEffect(() => {
    if (!checking) return;
    const id = window.setInterval(() => void refetch(), CHECKING_POLL_MS);
    return () => window.clearInterval(id);
  }, [checking, refetch]);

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
      { fileId: fileId as FileRef["id"] },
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

  return (
    <Panel
      action={
        <LifecycleChip label={t(STATUS_KEY[m.status])} status={PHOTO_STATUS_LIFECYCLE[m.status]} />
      }
      description={t("console.staffPhoto.help")}
      title={title}
    >
      <div className="space-y-4" data-testid="official-photo-panel">
        <div className="flex flex-wrap items-start gap-6">
          {view.approvedUrl ? (
            <span
              aria-label={t("staffPhoto.verifiedA11y", { name })}
              className="relative inline-flex size-24 shrink-0"
              role="img"
            >
              <img
                alt=""
                className="size-full rounded-full bg-surface object-cover"
                src={view.approvedUrl}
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
          )}
          {view.pending ? (
            <div className="flex min-w-0 flex-1 flex-wrap items-start gap-4">
              {view.pending.url ? (
                <img
                  alt={t("staffPhoto.status.pending")}
                  className="size-24 shrink-0 rounded-full bg-surface object-cover opacity-90"
                  src={view.pending.url}
                />
              ) : null}
              <div className="min-w-0 space-y-2">
                {view.pending.state === "failed" ? (
                  <Notice kind="danger">{t("console.staffPhoto.failed")}</Notice>
                ) : (
                  <p className="type-small flex items-center gap-2" role="status">
                    {view.pending.state === "checking" ? (
                      <>
                        <Spinner aria-hidden size="sm" />
                        {t("console.staffPhoto.checking")}
                      </>
                    ) : (
                      t("console.staffPhoto.waiting")
                    )}
                  </p>
                )}
                <Button
                  isDisabled={submit.isPending}
                  size="sm"
                  variant="secondary"
                  onPress={withdraw}
                >
                  {t("console.staffPhoto.withdraw")}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
        {view.rejection ? (
          <Notice kind="warning">
            {t("console.staffPhoto.rejectedBecause", { reason: view.rejection })}
          </Notice>
        ) : null}
        {view.blockNotice ? (
          <Notice kind="info">{t("console.staffPhoto.blockNotice")}</Notice>
        ) : null}
        <FileDropzone
          key={round}
          accept={OFFICIAL_PHOTO_TYPES}
          isDisabled={submit.isPending}
          label={t("console.staffPhoto.upload")}
          purpose="staff_official_photo"
          value={upload}
          onChange={onUpload}
        />
      </div>
    </Panel>
  );
}
