import type { AdminStaffRow } from "@academorix/api";
import { useFileDownloadUrl, useSetStaffPhoto } from "@academorix/api/react";
import { Button } from "@heroui/react";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { RoleAvatar } from "../role-avatar";

const IMAGES = ["image/jpeg", "image/png", "image/webp"];

/** The staff member's profile photo (a `profile_photo` upload) with the dropzone to change it. */
export function StaffPhoto({ row }: { row: AdminStaffRow }) {
  const t = useT();
  const set = useSetStaffPhoto();
  const name = row.staff.displayName;
  const photoId = row.staff.photoFileId ?? null;
  const url = useFileDownloadUrl(photoId, "256");
  // The server checks `structure.edit`, the file's purpose and uploader; a refusal is toasted.
  const save = (fileId: NonNullable<AdminStaffRow["staff"]["photoFileId"]> | null) =>
    set.mutate({ staffId: row.staff.id, fileId }, { onError: (e) => notify.apiError(e) });

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        {url.data?.url ? (
          <img
            alt={t("files.staffPhoto.alt", { name })}
            className="size-16 rounded-full object-cover"
            src={url.data.url}
          />
        ) : (
          <RoleAvatar
            avatar={row.avatar}
            className="size-16"
            name={name}
            role="coach"
            seed={row.staff.userId}
          />
        )}
        {photoId ? (
          <Button
            aria-label={t("files.staffPhoto.removeNamed", { name })}
            isDisabled={set.isPending}
            size="sm"
            variant="secondary"
            onPress={() => save(null)}
          >
            {t("files.staffPhoto.remove")}
          </Button>
        ) : null}
      </div>
      <FileDropzone
        accept={IMAGES}
        isDisabled={set.isPending}
        label={t("files.staffPhoto.label", { name })}
        purpose="profile_photo"
        value={null}
        onChange={(file) => file && save(file.id)}
      />
    </div>
  );
}
