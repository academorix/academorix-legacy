import { useStaffPhoto } from "@academorix/api/react";

import { staffAvatarSource, staffPhotoWanted } from "@/lib/staff-photo";

import { Avatar, type AvatarProps } from "./avatar";

/**
 * A person shown in a staff role (coach on a session or team, the staff member who released a
 * child, a staff reader in the access log, a roll-call recipient): their approved official photo
 * in this academy, with the verified mark, else their character (docs/standards/ui.md "Avatars" ›
 * "Staff official photos").
 *
 * - Guardians and athletes never get a photo (`staffPhotoShownFor`): no request is made and the
 *   character shows, so a guardian who is also staff keeps their character in family views.
 * - `useStaffPhoto` batches every avatar on a screen into one request and renews the 5-minute
 *   link itself; the link is never stored, and the image is kept in memory only.
 * - The character shows while there is no approved photo, while the link loads, and when the
 *   image fails to load.
 */
export function StaffAvatar({
  userId,
  role,
  size = "md",
  fallbackPhotoUrl,
  ...rest
}: Omit<AvatarProps, "photoUrl" | "verified" | "photoCachePolicy"> & {
  /** The person's login (`usr_…`); null when the row has none (then never an official photo). */
  userId: string | null | undefined;
  /** The photo the row already carried (e.g. `me.user.avatarUrl`), shown without the mark when there is no official photo. */
  fallbackPhotoUrl?: string | null;
}) {
  const wanted = staffPhotoWanted(role, userId);
  const link = useStaffPhoto(wanted ? userId : null, size === "xl" ? "1024" : "256", wanted);
  const { photoUrl, verified } = staffAvatarSource({ role, userId, link: link.data });
  return verified ? (
    <Avatar
      {...rest}
      role={role}
      size={size}
      photoUrl={photoUrl}
      verified
      photoCachePolicy="memory"
    />
  ) : (
    <Avatar {...rest} role={role} size={size} photoUrl={fallbackPhotoUrl} />
  );
}
