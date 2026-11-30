/*
 * StaffIdCard: the staff ID as the member sees it (MobileWalletTickets 7 to 9): a deep academy-tone
 * card with the member's approved official photo, round and big with the verified mark, their name,
 * their role and the academy. With no approved photo it shows the drawn character and says so; a
 * photo still waiting for approval is not shown on the ID (only an approved one is).
 *
 * Props-driven: `StaffIdFacts` for the facts, `approvedUrl` for the photo (the signed link the
 * caller holds in memory; the image is kept in memory only, never on the disk). The ID shows no date
 * of birth, address, phone or medical data. The status is words and an icon, never colour alone.
 * No motion of its own: the panel that holds it rises in.
 */
import { BadgeCheck, CircleAlert } from "lucide-react-native";
import { Text, View } from "react-native";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { useChalk } from "@/src/components/story/dark";
import { Avatar } from "@/src/components/ui/avatar";
import { Icon } from "@/src/components/ui/icon";
import { leanSkew } from "@/src/components/ui/lean";
import { shortDate } from "@/src/functions/format.function";
import { useI18n, useScript } from "@/src/components/i18n/i18n";
import { arabicTextStyle } from "@/src/functions/typography.function";

import { STAFF_ID_STATUS_KEY, type StaffIdFacts, type StaffIdPhoto } from "./me-id-model";

export interface StaffIdCardProps {
  facts: StaffIdFacts;
  /** The approved official photo's signed link, or null (the character shows). Held in memory only. */
  approvedUrl: string | null;
  /** What the member's photo is, for the line under the picture. */
  photo: StaffIdPhoto;
  testID: string;
}

export function StaffIdCard({ facts, approvedUrl, photo, testID }: StaffIdCardProps) {
  const { t } = useI18n();
  const script = useScript();
  const chalk = useChalk();
  const { poster } = programmeTone(null);
  const name = `${facts.firstName} ${facts.lastName}`.trim();
  const live = facts.status === "active";
  const statusLabel = t(STAFF_ID_STATUS_KEY[facts.status]);
  const shown = photo === "approved" && approvedUrl ? approvedUrl : null;
  const until = facts.validUntil
    ? t("mobile.staffId.card.validUntil", { date: shortDate(facts.validUntil.slice(0, 10)) })
    : null;
  const photoLine =
    photo === "approved"
      ? t("mobile.staffId.card.photoApproved")
      : photo === "waiting"
        ? t("mobile.staffId.card.photoWaiting")
        : t("mobile.staffId.card.photoNone");
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("mobile.staffId.card.a11y", {
        name,
        role: facts.roleLabel,
        academy: facts.academyName,
        state: statusLabel,
        photo: photoLine,
      })}
      className="overflow-hidden rounded-xl bg-night"
      style={{ borderCurve: "continuous" }}
    >
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={`absolute inset-0 ${poster}`}
      />
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute inset-0"
      >
        <View
          className="absolute inset-y-0 end-0 w-12 bg-chalk/5"
          style={{ transform: [{ skewX: leanSkew() }] }}
        />
        <View
          className="absolute inset-y-0 end-14 w-3 bg-chalk/10"
          style={{ transform: [{ skewX: leanSkew() }] }}
        />
      </View>
      <View className={`items-center gap-4 p-5 ${live ? "" : "opacity-80"}`}>
        <Text
          numberOfLines={1}
          className="font-body-semibold text-xs uppercase tracking-wider text-chalk/80"
          style={arabicTextStyle(script)}
          maxFontSizeMultiplier={1.6}
        >
          {t("mobile.staffId.card.eyebrow")}
        </Text>
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          testID={`${testID}.photo`}
        >
          <Avatar
            role={facts.role}
            firstName={facts.firstName}
            lastName={facts.lastName}
            seed={facts.seed}
            avatar={facts.avatar}
            size="xl"
            shape="circle"
            photoUrl={shown}
            verified={!!shown}
            photoCachePolicy={shown ? "memory" : undefined}
          />
        </View>
        <View className="items-center gap-1">
          <Text
            numberOfLines={2}
            className="text-center font-heading-bold text-[28px] uppercase leading-[30px] text-chalk"
            style={arabicTextStyle(script, 40)}
            maxFontSizeMultiplier={1.6}
          >
            {name}
          </Text>
          <Text
            numberOfLines={1}
            className="font-body-semibold text-base text-chalk"
            maxFontSizeMultiplier={1.6}
          >
            {facts.roleLabel}
          </Text>
          <Text
            numberOfLines={1}
            className="font-body text-sm text-chalk/90"
            maxFontSizeMultiplier={1.6}
          >
            {facts.academyName}
          </Text>
          {until ? (
            <Text className="font-body text-xs text-chalk/80" maxFontSizeMultiplier={1.6}>
              {until}
            </Text>
          ) : null}
        </View>
        <View className="flex-row flex-wrap items-center justify-center gap-2">
          {photo === "approved" ? (
            <View className="flex-row items-center gap-1 rounded-full bg-chalk/15 px-2.5 py-1">
              <Icon as={BadgeCheck} size={14} rawColor={chalk} />
              <Text
                testID={`${testID}.verified`}
                className="font-body-semibold text-xs text-chalk"
                maxFontSizeMultiplier={1.4}
              >
                {t("mobile.staffId.card.verified")}
              </Text>
            </View>
          ) : null}
          {live ? null : (
            <View className="flex-row items-center gap-1 rounded-full bg-chalk px-2.5 py-1">
              <Icon as={CircleAlert} size={12} color="danger" />
              <Text
                testID={`${testID}.state`}
                className="font-body-semibold text-xs text-night"
                maxFontSizeMultiplier={1.4}
              >
                {statusLabel}
              </Text>
            </View>
          )}
        </View>
        {photo === "approved" ? null : (
          <Text
            testID={`${testID}.photoLine`}
            className="text-center font-body text-xs text-chalk/90"
            maxFontSizeMultiplier={1.6}
          >
            {photoLine}
          </Text>
        )}
      </View>
    </View>
  );
}
