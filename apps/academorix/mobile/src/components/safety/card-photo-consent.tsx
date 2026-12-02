/*
 * The card photo consent (map B4: MobileArrivalCharacter 13 to 15: consent, added, withdraw; high
 * risk: consent). A calm panel at the top of the consents screen: no poster and no motion. It is the
 * guardian's own yes for a photo on the player card, on the existing `photo` consent kind: the
 * decision, who made it and when come from the server's `consents.current.photo`, and every change
 * still goes through the screen's confirmation and `useSetConsent` (recorded with who and when).
 *
 * Presentational: the screen passes the state and the two callbacks. Agreeing never adds a photo by
 * itself (the card's "Add photo" does, for a coach or a guardian), and this yes alone does not open
 * the card to a photo: every linked guardian's own photo answer must be yes too (ACA-1207), so the
 * "add next" line says so; withdrawing says what comes off the card. The state is spoken as a pill with words, never by colour alone.
 */
import { Button } from "heroui-native";
import { Camera } from "lucide-react-native";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { shortDate } from "@/src/functions/format.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";

export function CardPhotoConsent({
  first,
  granted,
  byName,
  at,
  pending,
  onAgree,
  onWithdraw,
}: {
  /** The child's first name. */
  first: string;
  granted: boolean;
  /** Who gave or withdrew it last and when, when the server recorded it. */
  byName?: string | null | undefined;
  at?: string | null | undefined;
  pending: boolean;
  onAgree: () => void;
  onWithdraw: () => void;
}) {
  const { t } = useI18n();
  const tn = useTn();
  return (
    <View
      testID="consents.cardPhoto"
      className="gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <View className="flex-row items-center gap-3">
        <View className="size-10 items-center justify-center rounded-full bg-surface-secondary">
          <Icon as={Camera} size={20} color="foreground" />
        </View>
        <Text
          accessibilityRole="header"
          className="min-w-0 flex-1 font-heading-bold text-lg text-foreground"
        >
          {t("mobile.cardPhoto.title")}
        </Text>
        <Pill
          label={granted ? t("mobile.cardPhoto.agreed") : t("mobile.cardPhoto.notAgreed")}
          tone={granted ? "success" : "neutral"}
        />
      </View>
      <Text className="font-body text-sm text-muted">
        {granted
          ? tn("mobile.cardPhoto.onBody", { first })
          : tn("mobile.cardPhoto.offBody", { first })}
      </Text>
      {granted && byName && at ? (
        <Text className="font-body text-xs text-muted">
          {t("mobile.cardPhoto.agreedBy", { name: byName, date: shortDate(at) })}
        </Text>
      ) : null}
      {granted ? (
        <Text className="font-body text-sm text-foreground">
          {t("mobile.cardPhoto.agreedAddNext", { first })}
        </Text>
      ) : null}
      {granted ? (
        <Button
          variant="secondary"
          testID="consents.cardPhoto.withdraw"
          accessibilityLabel={t("mobile.cardPhoto.withdrawA11y", { first })}
          isDisabled={pending}
          onPress={onWithdraw}
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {tn("mobile.cardPhoto.withdraw")}
          </Button.Label>
        </Button>
      ) : (
        <Button
          testID="consents.cardPhoto.agree"
          accessibilityLabel={t("mobile.cardPhoto.agreeA11y", { first })}
          isDisabled={pending}
          onPress={onAgree}
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{tn("mobile.cardPhoto.agree")}</Button.Label>
        </Button>
      )}
    </View>
  );
}
