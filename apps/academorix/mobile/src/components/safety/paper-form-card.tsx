/*
 * A paper form on file (ACA-2584, CTO ruling 28 Nov 2026, FIG-88). Staff can never record a consent
 * as if the guardian gave it; for photo, medical sharing, emergency treatment and transport they may
 * put the guardian's signed paper form on file. The guardian sees it here, apart from their own
 * answers, and either CONFIRMS it (it becomes their own decision, recorded with their name, the time
 * and the wording version) or WITHDRAWS it (effective at once, like any withdrawal).
 *
 * Presentational: the screen passes the state and the two callbacks, and runs the confirmation and
 * the write (`useSetConsent`). The state is a pill with words, never colour alone. The scan opens as
 * a 5-minute signed link in the browser; it is never cached.
 */
import { usePaperFormFileUrl } from "@academorix/api/react";
import type { Id, PaperFormRef } from "@academorix/domain";
import { useMarkFallback } from "@academorix/i18n/native";
import { Button } from "heroui-native";
import { FileText } from "lucide-react-native";
import { Linking, Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { shortDate } from "@/src/functions/format.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";

export function PaperFormCard({
  athleteId,
  first,
  label,
  labelKey,
  paperForm,
  waiting = false,
  pending,
  onConfirm,
  onWithdraw,
}: {
  athleteId: Id<"athlete">;
  /** The child's first name. */
  first: string;
  /** The consent's name ("Photos"). */
  label: string;
  /** The catalogue key `label` came from: the heading is marked when it shows the approved English. */
  labelKey?: string;
  paperForm: PaperFormRef;
  /**
   * R2: received after the guardian's own no. It stays off until they confirm it; the card says
   * so instead of "on file".
   */
  waiting?: boolean;
  pending: boolean;
  onConfirm: () => void;
  onWithdraw: () => void;
}) {
  const { t } = useI18n();
  const tn = useTn();
  const mark = useMarkFallback();
  const legacy = paperForm.source !== "upload";
  const scan = usePaperFormFileUrl(athleteId, paperForm.hasFile ? paperForm.id : null);
  const url = scan.data?.url ?? null;
  return (
    <View
      testID={`consents.paper.${paperForm.id}`}
      className="gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <View className="flex-row items-center gap-3">
        <View className="size-10 items-center justify-center rounded-full bg-surface-secondary">
          <Icon as={FileText} size={20} color="foreground" />
        </View>
        <Text
          accessibilityRole="header"
          className="min-w-0 flex-1 font-heading-bold text-lg text-foreground"
        >
          {labelKey ? mark(labelKey, label) : label}
        </Text>
        <Pill
          label={
            paperForm.unattributed
              ? t("mobile.safety.consents.paper.unconfirmed")
              : t("mobile.safety.consents.paper.title")
          }
          tone={paperForm.unattributed || waiting ? "warning" : "neutral"}
          icon={FileText}
        />
      </View>
      <Text className="font-body text-sm text-muted">
        {waiting
          ? tn("mobile.safety.consents.paper.pendingBody", {
              name: paperForm.attestedByName,
              date: shortDate(paperForm.attestedAt),
            })
          : legacy
            ? tn("mobile.safety.consents.paper.bodyLegacy", {
                date: shortDate(paperForm.attestedAt),
              })
            : tn("mobile.safety.consents.paper.body", {
                name: paperForm.attestedByName,
                first,
                date: shortDate(paperForm.attestedAt),
              })}
      </Text>
      {!legacy && paperForm.formVersion !== null ? (
        <Text className="font-body text-xs text-muted">
          {t("mobile.safety.consents.paper.version", { version: paperForm.formVersion })}
        </Text>
      ) : null}
      {url ? (
        <Button
          variant="ghost"
          testID={`consents.paper.${paperForm.id}.scan`}
          accessibilityRole="link"
          accessibilityLabel={t("mobile.safety.consents.paper.openScan")}
          onPress={() => void Linking.openURL(url)}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.safety.consents.paper.openScan")}
          </Button.Label>
        </Button>
      ) : null}
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          testID={`consents.paper.${paperForm.id}.confirm`}
          accessibilityLabel={t("mobile.safety.consents.paper.confirmA11y", { label })}
          isDisabled={pending}
          onPress={onConfirm}
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {t("mobile.safety.consents.paper.confirm")}
          </Button.Label>
        </Button>
        <Button
          className="flex-1"
          variant="secondary"
          testID={`consents.paper.${paperForm.id}.withdraw`}
          accessibilityLabel={t("mobile.safety.consents.paper.withdrawA11y", { label })}
          isDisabled={pending}
          onPress={onWithdraw}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.safety.consents.paper.withdraw")}
          </Button.Label>
        </Button>
      </View>
    </View>
  );
}
