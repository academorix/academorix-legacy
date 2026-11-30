import type { AdminStaffRow } from "@academorix/api";
import { useSetStaffPhoto } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { AttentionChip, LifecycleChip } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";
import { PHOTO_STATUS_LIFECYCLE, photoNeeded } from "@/functions/staff-photo.function";

import { ConfirmDialog } from "../crud";
import { StaffAvatar } from "../staff-avatar";

/** Users and access › Photos: the review queue (approve, reject, remove, add for someone). */
export const STAFF_PHOTOS_QUEUE_PATH = "/settings/users?tab=photos";

/*
 * Staff 360 › Official photo: the staff member's approved official photo (or their character)
 * and its status. Nobody uploads here: a staff member adds their own from My profile, and a
 * reviewer (`staff.photos.review`, owners / admins) approves, rejects or adds one in Users and
 * access › Photos. A reviewer may remove the photo from here too; the server re-checks.
 */
export function StaffPhoto({ row }: { row: AdminStaffRow }) {
  const t = useT();
  const set = useSetStaffPhoto();
  // Hides the reviewer actions only; the server answers every write (`staff.photos.review`).
  const canReview = useCan("staff.photos.review", null);
  const [confirming, setConfirming] = useState(false);
  const name = row.staff.displayName;
  const status = row.officialPhoto?.status ?? null;
  const removable = status === "approved" || status === "pending";

  // The status chip changes once the staff list refetches; a refusal is toasted.
  const remove = () =>
    set.mutateAsync({ staffId: row.staff.id, fileId: null }).catch((e: unknown) => {
      notify.apiError(e);
    });

  return (
    <div className="space-y-3" data-testid="staff-official-photo">
      <div className="flex flex-wrap items-center gap-3">
        <StaffAvatar
          avatar={row.avatar}
          className="size-16"
          name={name}
          role="coach"
          seed={row.staff.userId}
          userId={row.staff.userId}
        />
        <span className="flex flex-wrap items-center gap-1.5">
          {status ? (
            <LifecycleChip label={t(STATUS_KEY[status])} status={PHOTO_STATUS_LIFECYCLE[status]} />
          ) : null}
          {photoNeeded(row.officialPhoto) ? (
            <AttentionChip label={t("staffPhoto.needed")} status="warning" />
          ) : null}
        </span>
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
