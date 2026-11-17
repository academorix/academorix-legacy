import { isApiError, type ConsentSummary } from "@academorix/api";
import { useSetConsents } from "@academorix/api/react";
import type { ConsentKind, Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { ListGroup, Switch } from "heroui-native";
import { X } from "lucide-react-native";
import { Alert, Text } from "react-native";

import { useToast } from "@/lib/toast";
import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";

import { CONSENTS } from "./labels";
import { useI18n } from "@/lib/i18n";

/**
 * The child's consents (photo / medical / transport). Guardians change their own decision —
 * each change asks for confirmation first and records who and when; the latest decision by
 * any guardian is what the academy follows. Everyone else sees them read-only.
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
  const set = useSetConsents();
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
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: t("marketing.sms.saveFailed"),
                    description: isApiError(e) ? e.message : t("mobile.goals.error"),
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
          const by =
            v.byName && v.at
              ? `${v.byName} · ${shortDate(v.at)}`
              : t("mobile.athleteProfile.consents.notRecorded");
          const state = v.granted
            ? t("mobile.athleteProfile.consents.allowed")
            : t("mobile.athleteProfile.consents.notAllowed");
          return (
            <ListGroup.Item
              key={c.kind}
              testID={`player.consent.${c.kind}`}
              accessibilityRole={editable ? "switch" : undefined}
              accessibilityLabel={t("mobile.athleteProfile.consents.stateLabel", { title, state })}
              accessibilityHint={
                editable
                  ? t("mobile.athleteProfile.consents.changeHint", { description })
                  : description
              }
              accessibilityState={
                editable ? { checked: v.granted, disabled: set.isPending } : undefined
              }
              onPress={editable ? () => change(c.kind, title, !v.granted) : undefined}
            >
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">{title}</ListGroup.ItemTitle>
                <ListGroup.ItemDescription className="font-body">
                  {description}
                </ListGroup.ItemDescription>
                <Text className="pt-1 font-body text-xs text-muted">{by}</Text>
              </ListGroup.ItemContent>
              <ListGroup.ItemSuffix>
                {editable ? (
                  <Switch
                    testID={`player.consent.${c.kind}.switch`}
                    isSelected={v.granted}
                    isDisabled={set.isPending}
                    onSelectedChange={(next) => change(c.kind, title, next)}
                    accessibilityLabel={title}
                  />
                ) : (
                  <Pill
                    label={state}
                    tone={v.granted ? "success" : "neutral"}
                    icon={v.granted ? undefined : X}
                  />
                )}
              </ListGroup.ItemSuffix>
            </ListGroup.Item>
          );
        })}
      </ListGroup>
    </Section>
  );
}
