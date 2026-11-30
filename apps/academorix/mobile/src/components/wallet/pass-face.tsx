/*
 * WalletPassFace: the membership pass as the family sees it before and after it goes to Wallet
 * (MobileFamilyWalletPass 1, 6, 10, 14 preview; the Android in-app pass with its code; the states
 * of a pass that no longer works: removed, ended, stopped). The system sheets and Wallet itself
 * are drawn by the OS and are not built here.
 *
 * Props-driven: it takes `PassFacts` and nothing else about the child, so it can only show a first
 * name, the drawn character, the programme, the valid-until date and the academy. The character is
 * drawn (`Avatar` with no photo URL, no date of birth, no join date): a pass never carries a photo,
 * a surname, a date of birth or medical data. The state is words and an icon, never colour alone.
 * A QR code (the in-app pass) is the server's one-time token, held by the caller in memory only.
 * No motion of its own: the sheet that holds it rises in.
 */
import { CircleAlert } from "lucide-react-native";
import { Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { Avatar } from "@/src/components/ui/avatar";
import { Icon } from "@/src/components/ui/icon";
import { leanSkew } from "@/src/components/ui/lean";
import { shortDate } from "@/src/functions/format.function";
import { useI18n, useScript } from "@/src/components/i18n/i18n";
import { arabicTextStyle } from "@/src/functions/typography.function";

import { FACE_STATE_KEY, type PassFacts, type PassReason } from "./pass-model";

export interface WalletPassFaceProps {
  facts: PassFacts;
  /** `active` (default) or why the pass no longer works. */
  /** `preview`: the face before any pass was issued (never read as "Active"). */
  state?: PassReason | "active" | "invalid" | "preview";
  /** The one-time pass code, shown as a QR (the in-app pass). Never stored by the face. */
  code?: string | null;
  /** The small version (a row's preview): no code, a smaller character. */
  compact?: boolean;
  testID: string;
}

export function WalletPassFace({
  facts,
  state = "active",
  code = null,
  compact = false,
  testID,
}: WalletPassFaceProps) {
  const { t } = useI18n();
  const script = useScript();
  const { poster } = programmeTone(facts.sportKey);
  const programme = facts.programmeKey ? t(facts.programmeKey) : null;
  const until = facts.validUntil
    ? t("mobile.walletPass.face.validUntil", { date: shortDate(facts.validUntil.slice(0, 10)) })
    : null;
  const stateLabel = t(FACE_STATE_KEY[state]);
  const live = state === "active" || state === "preview";
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("mobile.walletPass.face.a11y", {
        name: facts.firstName,
        programme: programme ?? "",
        academy: facts.academyName,
        state: stateLabel,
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
      <View className={`gap-4 p-5 ${live ? "" : "opacity-80"}`}>
        <View className="flex-row items-center gap-4">
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Avatar
              role="athlete"
              firstName={facts.firstName}
              lastName=""
              seed={facts.seed}
              avatar={facts.avatar}
              sportKey={facts.sportKey}
              size={compact ? "base" : "xl"}
            />
          </View>
          <View className="min-w-0 flex-1 gap-1">
            <Text
              numberOfLines={1}
              className="font-body-semibold text-xs uppercase tracking-wider text-chalk/80"
              style={arabicTextStyle(script)}
              maxFontSizeMultiplier={1.6}
            >
              {t("mobile.walletPass.face.eyebrow")}
            </Text>
            <Text
              numberOfLines={1}
              className={`font-heading-bold uppercase text-chalk ${compact ? "text-xl leading-6" : "text-[28px] leading-[30px]"}`}
              style={arabicTextStyle(script, compact ? 28 : 40)}
              maxFontSizeMultiplier={1.6}
            >
              {facts.firstName}
            </Text>
            {programme ? (
              <Text
                numberOfLines={1}
                className="font-body-medium text-sm text-chalk/90"
                maxFontSizeMultiplier={1.6}
              >
                {programme}
              </Text>
            ) : null}
          </View>
        </View>
        {code && !compact ? (
          <View className="items-center">
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={t("mobile.walletPass.inApp.qrA11y", { name: facts.firstName })}
              testID={`${testID}.code`}
              className="rounded-md bg-white p-3"
            >
              <QRCode value={code} size={160} ecl="M" />
            </View>
          </View>
        ) : null}
        <View className="flex-row items-end justify-between gap-3">
          <View className="min-w-0 flex-1 gap-0.5">
            <Text
              numberOfLines={1}
              className="font-body-semibold text-sm text-chalk"
              maxFontSizeMultiplier={1.6}
            >
              {facts.academyName}
            </Text>
            {until ? (
              <Text
                numberOfLines={1}
                className="font-body text-xs text-chalk/80"
                maxFontSizeMultiplier={1.6}
              >
                {until}
              </Text>
            ) : null}
          </View>
          {live ? null : (
            <View className="flex-row items-center gap-1 rounded-full bg-chalk px-2.5 py-1">
              <Icon as={CircleAlert} size={12} color="danger" />
              <Text
                testID={`${testID}.state`}
                className="font-body-semibold text-xs text-night"
                maxFontSizeMultiplier={1.4}
              >
                {stateLabel}
              </Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
