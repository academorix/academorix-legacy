import type { ConsentSummary } from "@academorix/api";
import { useSetConsents } from "@academorix/api/react";
import type { ConsentKind, Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { ListGroup } from "heroui-native";
import { X } from "lucide-react-native";
import { Alert, Text } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { useToast } from "@/src/functions/toast.function";
import { Pill } from "@/src/components/ui/pill";
import { Section } from "@/src/components/ui/section";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate } from "@/src/functions/format.function";

import { CONSENTS } from "./labels";
import { useI18n } from "@/src/components/i18n/i18n";
import { useMarkFallback } from "@academorix/i18n/native";

/**
 * The child's consents (photo / medical / transport). Guardians change their own decision —
 * each change asks for confirmation first and records who and when; the latest decision by
 * any guardian is what the academy follows. Everyone else sees them read-only. A signed paper
 * form staff put on file reads "Paper form on file" (ACA-2584); the guardian confirms it in
 * Consents.
 */
export function ConsentsSection({
  athleteId,
  firstName,
  consents,
  editable,
}: {
  athleteId: Id<"athlete">;
  firstName: string;
  consents: ConsentSummary;
  editable: boolean;
}) {
  const { t } = useI18n();
  // ACA-3020: a consent title or description shown in the approved English is marked lang="en".
  const mark = useMarkFallback();
  const set = useSetConsents();
  const online = useIsOnline();
  const { toast } = useToast();

  const change = (kind: ConsentKind, title: string, next: boolean) => {
    Alert.alert(
      t(
        next
          ? "mobile.athleteProfile.consents.allowTitle"
          : "mobile.athleteProfile.consents.withdrawTitle",
        {
          consent: title.toLowerCase(),
        },
      ),
      t(
        next
          ? "mobile.athleteProfile.consents.allowBody"
          : "mobile.athleteProfile.consents.withdrawBody",
        {
          name: firstName,
        },
      ),
      [
        { text: t("mobile.switch.profile.cancel"), style: "cancel" },
        {
          text: t(
            next
              ? "mobile.athleteProfile.consents.allow"
              : "mobile.athleteProfile.consents.withdraw",
          ),
          style: next ? "default" : "destructive",
          onPress: () => {
            set.mutate(
              { athleteId, consents: { [kind]: next } },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: t(
                      next
                        ? "mobile.athleteProfile.consents.given"
                        : "mobile.athleteProfile.consents.withdrawn",
                    ),
                  });
                },
                onError: (e) => {
                  toastFailure(toast, t("marketing.sms.saveFailed"), e, {
                    fallback: t("mobile.goals.error"),
                  });
                },
              },
            );
          },
        },
      ],
    );
  };

  return (
    <Section title={t("mobile.header.consents")} pictogram="guardian">
      <ListGroup className="rounded-md">
        {CONSENTS.map((c) => {
          const title = t(c.titleKey);
          const description = t(c.descriptionKey);
          const v = consents[c.kind];
          // ACA-2584: a paper form staff put on file reads as such, never as the guardian's answer.
          const paper = v.granted && v.basis !== undefined && v.basis !== "person";
          const by = paper
            ? t("mobile.safety.consents.paper.row")
            : v.byName && v.at
              ? `${v.byName} · ${shortDate(v.at)}`
              : t("mobile.athleteProfile.consents.notRecorded");
          const state = v.granted
            ? t("mobile.athleteProfile.consents.allowed")
            : t("mobile.athleteProfile.consents.notAllowed");
          return (
            <SwitchRow
              key={c.kind}
              testID={`player.consent.${c.kind}`}
              switchTestID={`player.consent.${c.kind}.switch`}
              title={mark(c.titleKey, title)}
              description={mark(c.descriptionKey, description)}
              selected={v.granted}
              disabled={set.isPending || !online}
              blockRow={set.isPending || !online}
              onRowPress={editable ? () => change(c.kind, title, !v.granted) : undefined}
              onSelectedChange={(next) => change(c.kind, title, next)}
              rowAccessibilityLabel={t("mobile.athleteProfile.consents.stateLabel", {
                title,
                state,
              })}
              rowAccessibilityHint={
                editable
                  ? t("mobile.athleteProfile.consents.changeHint", { description })
                  : description
              }
              accessibilityLabel={title}
              trailing={
                editable ? undefined : (
                  <Pill
                    label={state}
                    tone={v.granted ? "success" : "neutral"}
                    icon={v.granted ? undefined : X}
                  />
                )
              }
            >
              <Text className="pt-1 font-body text-xs text-muted">{by}</Text>
            </SwitchRow>
          );
        })}
      </ListGroup>
      {editable && !online ? (
        <Text testID="player.consents.offline" className="px-1 font-body text-xs text-muted">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </Section>
  );
}
