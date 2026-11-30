import * as Haptics from "@/src/functions/haptics.function";
import { Alert, Text, View } from "react-native";

import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Card } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useI18n } from "@/src/components/i18n/i18n";

export interface QuotePermissionProps {
  academyName: string;
  /** The saved choice, as the server holds it. */
  allowed: boolean;
  /** A save is in flight: the switch waits. */
  pending?: boolean;
  /** The caller saves the new choice and says so; this only reports the person's decision. */
  onChange: (next: boolean) => void;
}

/**
 * "May we quote you on the website?" (board frames 5 and 6). One switch, off until the person turns
 * it on, with the state also written in words. Turning it ON goes straight through; turning it OFF
 * asks once in a native dialog that gives no reason to pick and asks for none (a withdrawal is as
 * easy as the grant). Props-driven: the server has no quote-permission consent yet (only the four
 * marketing channels), so nothing mounts this until it does (see the item's serverGaps).
 */
export function QuotePermission({
  academyName,
  allowed,
  pending = false,
  onChange,
}: QuotePermissionProps) {
  const { t } = useI18n();
  const change = (next: boolean) => {
    if (next) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onChange(true);
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      t("mobile.family.quote.offTitle"),
      t("mobile.family.quote.offBody", { academy: academyName }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("mobile.family.quote.offConfirm"),
          style: "destructive",
          onPress: () => onChange(false),
        },
      ],
    );
  };
  return (
    <View className="gap-4 px-5 pb-10 pt-6" testID="quote.sheet">
      <ToneGlow height={220} />
      <Rise index={0} className="gap-1">
        <Title>{t("mobile.family.quote.title")}</Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.family.quote.body", { academy: academyName })}
        </Text>
      </Rise>
      <Rise index={1}>
        <Card className="gap-3">
          <SwitchRow
            variant="plain"
            className="min-h-11"
            titleClassName="min-w-0 font-body-semibold text-base text-foreground"
            title={t("mobile.family.quote.switch")}
            switchTestID="quote.switch"
            accessibilityLabel={t("mobile.family.quote.switch")}
            selected={allowed}
            disabled={pending}
            onSelectedChange={change}
          />
          <View className="flex-row">
            <Pill
              label={t(allowed ? "mobile.family.quote.state.on" : "mobile.family.quote.state.off")}
              tone={allowed ? "success" : "neutral"}
            />
          </View>
        </Card>
      </Rise>
    </View>
  );
}
