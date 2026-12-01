import { Button } from "heroui-native";
import { Share, Text, View } from "react-native";

import { SuccessTick } from "@/src/components/ui/success-tick";
import { Title } from "@/src/components/ui/typography";
import { LTR_INPUT, useI18n } from "@/src/components/i18n/i18n";

/** Codes and keys read left to right in every language, digits tabular. */
const CODE = { ...LTR_INPUT, fontVariant: ["tabular-nums" as const] };

/*
 * The backup codes, shown once (spec 044, 6.2): the success tick draws, the codes sit in a quiet card
 * (selectable, left to right, read out as one list), then "Save or share" and "I saved these codes".
 * The codes are ten or eleven characters each, too wide for the kit's one-cell-per-character
 * `CodeDisplay` eight times over, so they are set as text in a card; they never go into a test id,
 * a log or an analytics event.
 */
export function BackupCodes({
  codes,
  onSaved,
  tickLabel,
}: {
  codes: readonly string[];
  /** "I saved these codes": back to the screen's idle state. */
  onSaved: () => void;
  /** What the success tick says (ACA-2764: codes come with a passkey or a new set too). */
  tickLabel?: string;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-4" testID="twoFactor.codes">
      <View className="items-center gap-3 pt-2">
        <SuccessTick
          size={48}
          label={tickLabel ?? t("auth.security.twoFactorOn")}
          testID="twoFactor.tick"
        />
        <View accessible accessibilityRole="header">
          <Title className="text-center">{t("auth.security.backupTitle")}</Title>
        </View>
      </View>
      <Text className="font-body text-sm leading-5 text-muted">
        {t("auth.security.backupBody")}
      </Text>
      <View
        accessible
        accessibilityLabel={codes.join(", ")}
        className="flex-row flex-wrap gap-x-2 gap-y-3 rounded-lg border border-border bg-surface p-4"
      >
        {codes.map((c) => (
          <Text
            key={c}
            selectable
            style={CODE}
            maxFontSizeMultiplier={1.4}
            className="w-[47%] font-mono text-base text-foreground"
          >
            {c}
          </Text>
        ))}
      </View>
      <Button
        size="lg"
        variant="secondary"
        testID="twoFactor.share"
        accessibilityLabel={t("mobile.security.shareCodes")}
        onPress={() => void Share.share({ message: codes.join("\n") })}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.security.shareCodes")}
        </Button.Label>
      </Button>
      <Button
        size="lg"
        testID="twoFactor.saved"
        accessibilityLabel={t("auth.security.saved")}
        onPress={onSaved}
      >
        <Button.Label className="font-body-semibold">{t("auth.security.saved")}</Button.Label>
      </Button>
    </View>
  );
}
