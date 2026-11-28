import type { AdminStaffRow } from "@academorix/api";
import { useSetStaffPhoto } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { AttentionChip, LifecycleChip } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";
import { PHOTO_STATUS_LIFECYCLE, photoNeeded } from "@/lib/staff-photo";

import { ConfirmDialog } from "../crud";
import { StaffAvatar } from "../staff-avatar";

/** Users and access › Photos: the review queue (approve, reject, remove, add for someone). */
export const STAFF_PHOTOS_QUEUE_PATH = "/settings/users?tab=photos";

/*
 * Staff 360 › Official photo (board `StaffPhotoEverywhere` › record header, R1-78 / SP-7): the
 * staff member's approved official photo (the 1024 px copy, with the verified mark) or their
 * character, the status chip and "Photo needed" beside it, and one line on what others see.
 * Nobody uploads here: a staff member adds their own from My profile, and a reviewer
 * (`staff.photos.review`, owners / admins) approves, rejects or adds one in Users and access ›
 * Photos. A reviewer may remove the photo from here too; the server re-checks.
 */
export function StaffPhoto({ row }: { row: AdminStaffRow }) {
  const t = useT();
  const set = useSetStaffPhoto();
  // Hides the reviewer actions only; the server answers every write (`staff.photos.review`).
  const canReview = useCan("staff.photos.review", null);
  const [confirming, setConfirming] = useState(false);
  const name = row.staff.displayName;
  const status = row.officialPhoto?.status ?? null;
  const hasApproved = row.officialPhoto?.hasApproved ?? false;
  const removable = status === "approved" || status === "pending";
  // What other people see now, from the server's status words only (never a file id or URL).
  const seen = hasApproved
    ? status === "pending"
      ? "console.staffPhoto.staff.pendingOverApproved"
      : "console.staffPhoto.staff.approved"
    : "console.staffPhoto.staff.character";

  // The status chip changes once the staff list refetches; a refusal is toasted.
  const remove = () =>
    set.mutateAsync({ staffId: row.staff.id, fileId: null }).catch((e: unknown) => {
      notify.apiError(e);
    });

  return (
    <div className="space-y-3" data-testid="staff-official-photo">
      <div className="flex flex-wrap items-center gap-4">
        <StaffAvatar
          avatar={row.avatar}
          className="size-24"
          name={name}
          role="coach"
          seed={row.staff.userId}
          size="1024"
          userId={row.staff.userId}
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <span className="flex flex-wrap items-center gap-1.5">
            {status ? (
              <LifecycleChip
                label={t(STATUS_KEY[status])}
                status={PHOTO_STATUS_LIFECYCLE[status]}
              />
            ) : null}
            {photoNeeded(row.officialPhoto) ? (
              <AttentionChip label={t("staffPhoto.needed")} status="warning" />
            ) : null}
          </span>
          {row.officialPhoto ? <p className="type-small text-muted">{t(seen)}</p> : null}
        </div>
      </div>
      {canReview ? (
        <div className="flex flex-wrap items-center gap-3">
          <Link
            className="type-small font-semibold underline-offset-4 hover:underline"
            to={STAFF_PHOTOS_QUEUE_PATH}
          >
            {t("console.staffPhoto.queue.tab")}
          </Link>
          {removable ? (
            <Button
              className="ms-auto"
              isDisabled={set.isPending}
              size="sm"
              variant="danger-soft"
              onPress={() => setConfirming(true)}
            >
              {t("console.staffPhoto.queue.remove")}
            </Button>
          ) : null}
        </div>
      ) : null}
      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: t("console.staffPhoto.queue.remove"),
          body: t("console.staffPhoto.queue.removeConfirm", { name }),
          confirmLabel: t("console.staffPhoto.queue.remove"),
          tone: "danger",
        }}
        onConfirm={remove}
        onOpenChange={setConfirming}
      />
    </div>
  );
}

/** The status word per photo status (`staffPhoto.status.*`). */
export const STATUS_KEY = {
  missing: "staffPhoto.status.missing",
  pending: "staffPhoto.status.pending",
  approved: "staffPhoto.status.approved",
  rejected: "staffPhoto.status.rejected",
} as const;
