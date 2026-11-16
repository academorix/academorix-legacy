import type { StaffPhotoSize } from "@academorix/api";
import { useStaffPhoto } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { CircleCheckFill } from "@gravity-ui/icons";
import clsx from "clsx";
import { useState } from "react";

import { useT } from "@/lib/i18n";
import { staffAvatarShowsPhoto, staffPhotoQueried, verifiedMarkSize } from "@/lib/staff-photo";

import { RoleAvatar, type RoleAvatarProps } from "./role-avatar";

/*
 * A staff member's avatar (docs/standards/ui.md "Avatars" › "Staff official photos"): their
 * approved official photo in this academy, round, with the verified mark at the bottom end corner
 * and "<name>, official photo" as its accessible name; otherwise (none approved, still loading, a
 * family role, or the image failed) their character, exactly as `RoleAvatar` draws it.
 *
 * The photo comes from `useStaffPhoto(userId)`: one batched request per screen and a 5-minute
 * signed link to the EXIF-free copy, never stored. A guardian or an athlete never asks for one
 * (`staffPhotoShownFor`), so a family view keeps the character and sends nothing.
 */

export interface StaffAvatarProps extends RoleAvatarProps {
  /** The person's login: whose official photo to show. None = the character. */
  userId: Id<"user"> | string | null | undefined;
  /** The copy to ask for: 256 px for rows, 1024 px for a hero. */
  size?: StaffPhotoSize;
}

export function StaffAvatar({ userId, size = "256", shape = "circle", ...rest }: StaffAvatarProps) {
  const t = useT();
  const asks = staffPhotoQueried(rest.role, userId);
  const photo = useStaffPhoto(asks ? (userId as Id<"user">) : null, size, asks);
  const url = photo.data?.url ?? null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (!url || !staffAvatarShowsPhoto({ role: rest.role, userId, url, failedUrl }))
    return <RoleAvatar {...rest} shape={shape} />;

  const label = t("staffPhoto.verifiedA11y", { name: rest.name });
  return (
    <span
      aria-hidden={rest.decorative || undefined}
      aria-label={rest.decorative ? undefined : label}
      className={clsx("relative inline-flex size-8 shrink-0", rest.className)}
      data-testid="staff-photo"
      role={rest.decorative ? undefined : "img"}
    >
      <img
        alt=""
        className="size-full rounded-full bg-surface object-cover"
        draggable={false}
        src={url}
        onError={() => setFailedUrl(url)}
      />
      <VerifiedPhotoMark size={verifiedMarkSize(rest.className)} />
    </span>
  );
}

/**
 * The verified mark on an approved official photo: `CircleCheckFill` in `text-success` on a
 * `background` ring, 12 px under 40 px and 16 px from 40 px. Decorative: the photo's accessible
 * name already says "official photo", so the mark is never the only signal.
 */
export function VerifiedPhotoMark({ size }: { size: "sm" | "lg" }) {
  return (
    <CircleCheckFill
      aria-hidden
      className={clsx(
        "absolute end-0 bottom-0 rounded-full bg-background text-success ring-2 ring-background",
        size === "lg" ? "size-4" : "size-3",
      )}
      data-testid="staff-photo-mark"
    />
  );
}
