import { useStaffPhoto } from "@academorix/api/react";
import { staffPhotoShownFor, type AvatarRole } from "@academorix/domain";
import { Text, View } from "react-native";

import { useT } from "@/src/components/i18n/i18n";
import { staffAvatarSource, staffPhotoWanted } from "@/src/functions/staff-photo.function";

import { Avatar, type AvatarProps, type FaceSize } from "./avatar";

/**
 * A person shown in a staff role (coach on a session or team, the staff member who released a
 * child, a staff reader in the access log, a roll-call recipient): their approved official photo
 * in this academy, with the verified mark, else their character (apps/academorix/docs/src/internal/standards/ui.md "Avatars" ›
 * "Staff official photos").
 *
 * - Guardians and athletes never get a photo (`staffPhotoShownFor`): no request is made and the
 *   character shows, so a guardian who is also staff keeps their character in family views.
 * - `useStaffPhoto` batches every avatar on a screen into one request and renews the 5-minute
 *   link itself; the link is never stored, and the image is kept in memory only.
 * - Their cast character (`PersonAvatar`) shows while there is no approved photo, while the link
 *   loads, and when the image fails to load. Never another picture (a social sign-in image is not
 *   an official photo) and never initials.
 * - A staff role is round with or without a photo (ui.md: round mask, as in the console); a
 *   guardian or athlete drawn here keeps the default shape.
 */
export function StaffAvatar({
  userId,
  role,
  size = "md",
  ...rest
}: Omit<AvatarProps, "photoUrl" | "verified" | "photoCachePolicy" | "shape"> & {
  /** The person's login (`usr_…`); null when the row has none (then never an official photo). */
  userId: string | null | undefined;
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
    <Avatar
      {...rest}
      role={role}
      size={size}
      shape={staffPhotoShownFor(role) ? "circle" : undefined}
    />
  );
}

/** Which face a person wears: the four kinds the app shows. */
export type FaceKind = "staff" | "athlete" | "guardian" | "household";

export type FaceProps = Omit<
  AvatarProps,
  "role" | "photoUrl" | "verified" | "photoCachePolicy" | "size"
> & {
  kind: FaceKind;
  /** 24, 32, 40 or 64 points (`xs`, `sm`, `base`, `lg`). Default `base`. */
  size?: FaceSize;
  /** `staff` only: their login (`usr_...`), so the approved official photo can be asked for. */
  userId?: string | null | undefined;
  /** `staff` only: the staff role's character (`coach`, `admin` ...). Default `coach`. */
  role?: AvatarRole;
  /** `athlete` only, and only where the screen may already show it (photo consent). */
  photoUrl?: string | null;
  /** `athlete` only: `memory` keeps a child's photo out of the phone's disk cache. */
  photoCachePolicy?: "memory";
};

/**
 * One call for the right face (apps/academorix/docs/src/internal/standards/ui.md "J PersonAvatar"), in the kit's four sizes.
 * Every kind is a person, so every kind is `PersonAvatar`: never initials (CTO, 27 Nov).
 * - `staff`: the approved official photo, round, with the verified mark; else their cast character.
 * - `athlete`: their ready-made library character (`avatar.character`, or the `character` prop for
 *   a picker's preview) drawn from the brand pack's picture (ACA-1302; CTO ruling (a), 28 Nov), else
 *   that pick's cast head, else their default cast character from their public id (also while the
 *   image pack is not in the app); a photo only where the caller already may show one. An athlete
 *   with a `sportKey` (or `programme`) gets that programme's ring by default, as the kit's face does.
 * - `guardian`: their cast character, never a photo.
 * - `household`: a household member or another adult with no account (a pickup person, a
 *   visitor): a cast character like a guardian's, from the id the row has.
 * Pass `programme` for a thin ring in the programme's tone. No second avatar: this is `Avatar`.
 */
export function Face({
  kind,
  size = "base",
  userId,
  role,
  photoUrl,
  photoCachePolicy,
  ...rest
}: FaceProps) {
  if (kind === "staff")
    return <StaffAvatar {...rest} userId={userId} role={role ?? "coach"} size={size} />;
  if (kind === "athlete") {
    return (
      <Avatar
        {...rest}
        role="athlete"
        size={size}
        photoUrl={photoUrl}
        photoCachePolicy={photoCachePolicy}
        programme={rest.programme ?? rest.sportKey}
      />
    );
  }
  if (kind === "guardian") return <Avatar {...rest} role="guardian" size={size} />;
  return <Avatar {...rest} role="guardian" size={size} />;
}

export interface AvatarGroupPerson extends Omit<FaceProps, "size" | "kind"> {
  /** A stable key for the list. */
  id: string;
  kind?: FaceKind;
}

/**
 * Overlapping faces with a "+N" tile for the rest. The group is one image to assistive tech and
 * its label names every person, shown or not (the overflow count is never the only signal).
 * Faces overlap on the start side, so the group mirrors in right-to-left layouts.
 */
export function AvatarGroup({
  people,
  max = 3,
  size = "sm",
  testID,
}: {
  people: readonly AvatarGroupPerson[];
  /** Faces shown before the "+N" tile (at least 1). */
  max?: number;
  size?: FaceSize;
  testID?: string;
}) {
  const t = useT();
  const px = { xs: 24, sm: 32, base: 40, lg: 64 }[size];
  const shown = people.slice(0, Math.max(1, max));
  const rest = people.length - shown.length;
  const names = people
    .map((p) => `${p.firstName} ${p.lastName}`.trim())
    .join(t("mobile.kit.face.separator"));
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("mobile.kit.face.group", { names })}
      importantForAccessibility="yes"
      className="flex-row items-center"
    >
      {shown.map((p, i) => {
        const { id, kind = "athlete", ...face } = p;
        return (
          <View
            key={id}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="rounded-full bg-background p-px"
            style={i === 0 ? undefined : { marginStart: -Math.round(px / 4) }}
          >
            <Face {...face} kind={kind} size={size} />
          </View>
        );
      })}
      {rest > 0 ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="items-center justify-center rounded-full border border-border bg-surface-secondary"
          style={{ width: px, height: px, marginStart: -Math.round(px / 4) }}
        >
          <Text
            className="font-body-semibold text-foreground"
            style={{ fontSize: Math.max(10, Math.round(px * 0.35)), fontVariant: ["tabular-nums"] }}
            maxFontSizeMultiplier={1}
          >
            {`+${rest}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
