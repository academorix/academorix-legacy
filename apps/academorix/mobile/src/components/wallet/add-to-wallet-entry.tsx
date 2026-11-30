/*
 * The Add to Wallet entry on a child's profile (MobileFamilyWalletPass 1, 6, 10, 14; and frame 10
 * of MobileFamilyPlayerCard, the wallet pass preview): a small pass face for the child and one
 * button that opens the Wallet pass sheet. Shown to a guardian of the child or the athlete
 * themself (`can.editPreferences` is the server's guardian flag; `athleteId` on the session is the
 * athlete's own); a coach or the front desk viewing the profile never sees it.
 *
 * What the preview shows is the pass itself: first name, drawn character, programme, valid-until,
 * academy. Never a photo, a surname, a date of birth or medical data. The button is the
 * secondary kind: the profile already has its one accent action.
 */
import type { AthleteDetail } from "@academorix/api";
import { useWalletPasses } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Wallet as WalletIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";

import { WalletPassFace } from "./pass-face";
import { latestPassFor, passStateOf } from "./pass-model";
import { usePassFacts } from "./use-pass-facts";

export function AddToWalletEntry({ detail }: { detail: AthleteDetail }) {
  const { me } = useSignedIn();
  const eligible = detail.can.editPreferences || me.athleteId === detail.athlete.id;
  if (!eligible) return null;
  return <Entry detail={detail} />;
}

function Entry({ detail }: { detail: AthleteDetail }) {
  const { t } = useI18n();
  const { athlete } = detail;
  const passes = useWalletPasses();
  const facts = usePassFacts({
    id: athlete.id,
    firstName: athlete.firstName,
    avatar: athlete.avatar,
    sportKey: detail.enrollments[0]?.sportKey ?? null,
  });
  // Loading or failed is not "no pass": the list's answer is unknown until it arrives.
  const known = passes.isSuccess;
  const listed = passStateOf(latestPassFor(passes.data?.items ?? [], athlete.id));
  const open = () => {
    void Haptics.selectionAsync().catch(() => undefined);
    router.push({ pathname: "/wallet-pass/[athleteId]", params: { athleteId: athlete.id } });
  };
  const label = !known
    ? passes.isError
      ? t("mobile.walletPass.entry.retry")
      : t("mobile.walletPass.entry.checking")
    : listed === "none"
      ? t("mobile.walletPass.entry.add")
      : t("mobile.walletPass.entry.manage");
  return (
    <Section title={t("mobile.walletPass.entry.title")} pictogram="guardian">
      <Card className="gap-4">
        <WalletPassFace
          testID={`player.wallet.face.${athlete.id}`}
          facts={facts}
          state={
            !known || listed === "none" ? "preview" : listed === "revoked" ? "invalid" : "active"
          }
          compact
        />
        <View className="flex-row flex-wrap items-center gap-2">
          {known && listed === "active" ? (
            <Pill rowHeight tone="success" label={t("mobile.walletPass.entry.issued")} />
          ) : null}
          {known && listed === "revoked" ? (
            <Pill rowHeight tone="warning" label={t("mobile.walletPass.entry.revoked")} />
          ) : null}
        </View>
        <Text className="font-body text-sm text-muted">{t("mobile.walletPass.entry.blurb")}</Text>
        <Button
          variant="secondary"
          testID={`player.wallet.${athlete.id}`}
          isDisabled={!known && !passes.isError}
          onPress={known ? open : () => void passes.refetch()}
          accessibilityLabel={
            !known
              ? label
              : listed === "none"
                ? t("mobile.walletPass.entry.addA11y", { name: athlete.firstName })
                : t("mobile.walletPass.entry.manageA11y", { name: athlete.firstName })
          }
          className="min-h-11"
        >
          <Icon as={WalletIcon} size={18} />
          <Button.Label className="font-body-semibold">{label}</Button.Label>
        </Button>
      </Card>
    </Section>
  );
}
