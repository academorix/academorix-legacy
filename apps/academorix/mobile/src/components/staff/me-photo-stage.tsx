import { Spinner } from "heroui-native";
import { Text, View } from "react-native";

import { Avatar, type AvatarProps } from "@/src/components/ui/avatar";
import { useI18n } from "@/src/components/i18n/i18n";
import type { WaitingState } from "@/src/functions/staff-photo.function";

/** The member's drawn character, as `Avatar` takes it (everything but the photo). */
export type MePhotoArt = Omit<AvatarProps, "photoUrl" | "verified" | "photoCachePolicy" | "size">;

/**
 * The picture area of the "Official photo" sheet (board MobileStaffMe frames 1 to 5 and 12 to 15):
 * the member's face, round, big, on a quiet card, with one line under each picture that says what
 * it is. Props only, no data of its own: the sheet derives them from `useMyStaffPhoto`.
 *
 * - `picked`: a photo chosen on this phone and not sent yet (the member's own copy, in memory).
 * - `approvedUrl`: the approved photo with the verified mark; it keeps showing while a new one waits.
 * - `waiting`: the new photo being checked, waiting for approval or failed the check (`waitingLine`
 *   is its words, so the state is never colour alone).
 * - none of them: the character, "No photo".
 * The a11y names and test ids are the ones the sheet always had.
 */
export function MePhotoStage({
  art,
  name,
  picked,
  approvedUrl,
  waiting,
  waitingLine,
}: {
  art: MePhotoArt;
  /** The member's full name, for the spoken names. */
  name: string;
  picked: string | null;
  approvedUrl: string | null;
  waiting: { state: WaitingState; url: string | null } | null;
  waitingLine: string;
}) {
  const { t } = useI18n();
  const face = { ...art, size: "xl" as const, shape: "circle" as const };

  if (picked)
    return (
      <View className="items-center gap-3 rounded-xl border border-border bg-surface p-6">
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={t("mobile.photoField.addedA11y", {
            label: t("mobile.staffPhoto.title"),
          })}
          testID="officialPhoto.picked"
        >
          <Avatar {...face} photoUrl={picked} />
        </View>
        <View className="items-center gap-1">
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.staff.me.photo.ready")}
          </Text>
          <Text className="text-center font-body text-xs text-muted">
            {t("mobile.staff.me.photo.readyBody")}
          </Text>
        </View>
      </View>
    );

  return (
    <View className="flex-row flex-wrap justify-center gap-8 rounded-xl border border-border bg-surface p-6">
      {approvedUrl ? (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${t("staffPhoto.verifiedA11y", { name })}, ${t("mobile.staffPhoto.approved")}`}
          testID="officialPhoto.approved"
          className="items-center gap-2"
        >
          <Avatar {...face} photoUrl={approvedUrl} verified photoCachePolicy="memory" />
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.staffPhoto.approved")}
          </Text>
        </View>
      ) : null}
      {waiting ? (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${name}, ${waitingLine}`}
          testID={`officialPhoto.waiting.${waiting.state}`}
          className="max-w-40 items-center gap-2"
        >
          <Avatar {...face} photoUrl={waiting.url} photoCachePolicy="memory" />
          <View className="flex-row items-center gap-1.5">
            {waiting.state === "checking" ? <Spinner size="sm" /> : null}
            <Text
              className={`text-center font-body text-sm ${waiting.state === "failed" ? "text-danger" : "text-muted"}`}
            >
              {waitingLine}
            </Text>
          </View>
        </View>
      ) : null}
      {!approvedUrl && !waiting ? (
        <View className="items-center gap-2" testID="officialPhoto.none">
          <Avatar {...face} />
          <Text className="font-body-semibold text-sm text-foreground">
            {t("staffPhoto.status.missing")}
          </Text>
          <Text className="text-center font-body text-xs text-muted">
            {t("mobile.staff.me.photo.tip")}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
