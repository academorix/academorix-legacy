import type { VisitorView } from "@academorix/api";
import { useCheckInVisitor, useCheckOutVisitor, useVisitorLog } from "@academorix/api/react";
import {
  purposeNearMinors,
  VISITOR_PURPOSES,
  validateVisitorDraft,
  type VisitorPurpose,
} from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { Button, FieldError, Input, Label, PressableFeedback, TextField } from "heroui-native";
import { LogOut, UserCheck } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { time } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { useSharedDesk } from "@/lib/shared-desk";
import { deskActionAllowed } from "@/lib/shared-desk-policy";
import { useToast } from "@/lib/toast";

/*
 * Front desk — visitors (M9): today's log, check-in form, check-out. Reading the log needs
 * `reception.use` or `visitors.manage`; writes need `visitors.manage` (the server re-checks).
 * Minimal PII: a display name, never a phone or ID number.
 */

const PURPOSE_LABEL: Record<VisitorPurpose, AcademorixMessageKey> = {
  meeting: "mobile.visitors.purpose.meeting",
  tour: "mobile.visitors.purpose.tour",
  spectator: "mobile.visitors.purpose.spectator",
  contractor: "mobile.visitors.purpose.contractor",
  delivery: "mobile.visitors.purpose.delivery",
  trial_family: "mobile.visitors.purpose.trialFamily",
  other: "mobile.visitors.purpose.other",
};

export default function VisitorsScreen() {
  const { t } = useI18n();
  const deskAllows = deskActionAllowed(useSharedDesk(), "visitors");
  const canUse = useCan("reception.use");
  const canManage = useCan("visitors.manage");
  const allowed = (canUse || canManage) && deskAllows;
  const log = useVisitorLog();

  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          icon={UserCheck}
          title={deskAllows ? t("mobile.visitors.noAccessTitle") : t("mobile.sharedDesk.actionOff")}
          description={deskAllows ? t("mobile.visitors.noAccessDescription") : undefined}
        />
      </View>
    );

  return (
    <Screen onRefresh={() => log.refetch()}>
      <QueryState query={log}>
        {(l) => (
          <>
            {canManage ? <CheckInForm escorts={l.escorts} nextBadge={l.nextBadge} /> : null}
            <Section title={t("mobile.visitors.onSite", { count: l.onSite.length })}>
              {l.onSite.length ? (
                <VisitorList rows={l.onSite} canManage={canManage} />
              ) : (
                <Text className="font-body text-sm text-muted">
                  {t("mobile.visitors.noneOnSite")}
                </Text>
              )}
            </Section>
            <Section title={t("mobile.visitors.today")}>
              {l.today.length ? (
                <VisitorList rows={l.today} canManage={false} />
              ) : (
                <Text className="font-body text-sm text-muted">
                  {t("mobile.visitors.noneToday")}
                </Text>
              )}
            </Section>
          </>
        )}
      </QueryState>
    </Screen>
  );
}

function VisitorList({ rows, canManage }: { rows: readonly VisitorView[]; canManage: boolean }) {
  const { t } = useI18n();
  const out = useCheckOutVisitor();
  const { toast } = useToast();
  const signOut = (v: VisitorView) => {
    Alert.alert(
      t("mobile.visitors.checkOutTitle", { name: v.name }),
      t("mobile.visitors.checkOutBody", { badge: v.badge }),
      [
        { text: t("mobile.visitors.cancel"), style: "cancel" },
        {
          text: t("mobile.visitors.checkOut"),
          onPress: () => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            out.mutate(
              { visitorId: v.id },
              {
                onSuccess: () =>
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
                onError: (e) =>
                  toast.show({
                    variant: "danger",
                    label: t("mobile.visitors.checkOutFailed"),
                    description: e instanceof Error ? e.message : undefined,
                  }),
              },
            );
          },
        },
      ],
    );
  };
  return (
    <View className="overflow-hidden rounded-md border border-border bg-surface">
      {rows.map((v, i) => {
        const pending = out.isPending && out.variables?.visitorId === v.id;
        return (
          <View
            key={v.id}
            testID={`visitors.row.${v.id}`}
            className={`min-h-14 flex-row items-center gap-3 px-4 py-2 ${i ? "border-t border-border" : ""}`}
          >
            <View className="flex-1 gap-1">
              <Text className="font-body-semibold text-base text-foreground">{v.name}</Text>
              <Text className="font-body text-sm text-muted">
                {t("mobile.visitors.rowDetail", {
                  badge: v.badge,
                  host: v.hostName,
                  area: v.area,
                  time: time(v.inAt),
                })}
              </Text>
              <View className="flex-row flex-wrap gap-1">
                {v.outAt ? (
                  <Pill
                    label={t("mobile.visitors.signedOut", { time: time(v.outAt) })}
                    tone="neutral"
                  />
                ) : null}
                {v.flags.includes("unescorted_with_minors") ? (
                  <Pill label={t("mobile.visitors.flag.unescorted")} tone="danger" />
                ) : null}
                {v.flags.includes("overstay") ? (
                  <Pill label={t("mobile.visitors.flag.overstay")} tone="warning" />
                ) : null}
              </View>
            </View>
            {canManage && !v.outAt ? (
              <PressableFeedback
                testID={`visitors.checkOut.${v.id}`}
                accessibilityRole="button"
                accessibilityLabel={t("mobile.visitors.checkOutLabel", { name: v.name })}
                accessibilityState={{ busy: pending }}
                isDisabled={pending}
                onPress={() => signOut(v)}
                className="min-h-12 flex-row items-center gap-1.5 rounded-md border border-border px-4"
              >
                <Icon as={LogOut} mirror size={18} color="foreground" />
                <Text className="font-body-semibold text-foreground">
                  {t("mobile.visitors.checkOut")}
                </Text>
              </PressableFeedback>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function CheckInForm({
  escorts,
  nextBadge,
}: {
  escorts: readonly { userId: string; name: string }[];
  nextBadge: string;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const checkIn = useCheckInVisitor();
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [hostName, setHostName] = useState("");
  const [area, setArea] = useState("");
  const [purpose, setPurpose] = useState<VisitorPurpose>("meeting");
  const [escort, setEscort] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const nearMinors = purposeNearMinors(purpose);
  const draft = {
    name,
    company: company.trim() || null,
    purpose,
    hostName,
    area,
    nearMinors,
    escortUserId: escort,
  };
  const errors = validateVisitorDraft(draft);
  const needsEscort = nearMinors && !escort;
  const invalid = (k: string) => tried && !!errors[k];

  const submit = () => {
    setTried(true);
    if (Object.keys(errors).length || needsEscort) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    checkIn.mutate(
      { ...draft, name: name.trim(), hostName: hostName.trim(), area: area.trim() },
      {
        onSuccess: (v) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: t("mobile.visitors.checkedIn", { name: v.name, badge: v.badge }),
          });
          setName("");
          setCompany("");
          setHostName("");
          setArea("");
          setEscort(null);
          setTried(false);
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.visitors.checkInFailed"),
            description: e instanceof Error ? e.message : undefined,
          });
        },
      },
    );
  };

  return (
    <Section title={t("mobile.visitors.checkInTitle")}>
      <Card className="gap-3 p-4">
        <Text className="font-body text-sm text-muted">
          {t("mobile.visitors.nextBadge", { badge: nextBadge })}
        </Text>
        <TextField isInvalid={invalid("name")} isRequired>
          <Label className="font-body-semibold">{t("mobile.visitors.name")}</Label>
          <Input testID="visitors.name" value={name} onChangeText={setName} maxLength={60} />
          {invalid("name") ? <FieldError>{t("mobile.visitors.nameInvalid")}</FieldError> : null}
        </TextField>
        <TextField>
          <Label className="font-body-semibold">{t("mobile.visitors.company")}</Label>
          <Input
            testID="visitors.company"
            value={company}
            onChangeText={setCompany}
            maxLength={80}
          />
        </TextField>
        <View className="gap-2" accessibilityRole="radiogroup">
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.visitors.purpose")}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {VISITOR_PURPOSES.map((p) => {
              const on = p.code === purpose;
              return (
                <PressableFeedback
                  key={p.code}
                  testID={`visitors.purpose.${p.code}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={t(PURPOSE_LABEL[p.code])}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setPurpose(p.code);
                    setEscort(null);
                  }}
                  className={`min-h-11 justify-center rounded-md border px-3 ${on ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
                >
                  <Text className="font-body-semibold text-sm text-foreground">
                    {t(PURPOSE_LABEL[p.code])}
                  </Text>
                </PressableFeedback>
              );
            })}
          </View>
        </View>
        <TextField isInvalid={invalid("hostName")} isRequired>
          <Label className="font-body-semibold">{t("mobile.visitors.host")}</Label>
          <Input testID="visitors.host" value={hostName} onChangeText={setHostName} />
          {invalid("hostName") ? <FieldError>{t("mobile.visitors.hostInvalid")}</FieldError> : null}
        </TextField>
        <TextField isInvalid={invalid("area")} isRequired>
          <Label className="font-body-semibold">{t("mobile.visitors.area")}</Label>
          <Input testID="visitors.area" value={area} onChangeText={setArea} />
          {invalid("area") ? <FieldError>{t("mobile.visitors.areaInvalid")}</FieldError> : null}
        </TextField>
        {nearMinors ? (
          <View className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">
              {t("mobile.visitors.escort")}
            </Text>
            <Text className="font-body text-xs text-muted">{t("mobile.visitors.escortHint")}</Text>
            <View className="flex-row flex-wrap gap-2">
              {escorts.map((e) => {
                const on = escort === e.userId;
                return (
                  <PressableFeedback
                    key={e.userId}
                    testID={`visitors.escort.${e.userId}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={t("mobile.visitors.escortLabel", { name: e.name })}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setEscort(on ? null : e.userId);
                    }}
                    className={`min-h-11 justify-center rounded-md border px-3 ${on ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
                  >
                    <Text className="font-body-semibold text-sm text-foreground">{e.name}</Text>
                  </PressableFeedback>
                );
              })}
            </View>
            {tried && needsEscort ? (
              <Text className="font-body text-sm text-danger">
                {t("mobile.visitors.escortRequired")}
              </Text>
            ) : null}
          </View>
        ) : null}
        <Button
          testID="visitors.submit"
          size="lg"
          accessibilityLabel={t("mobile.visitors.checkIn")}
          isDisabled={checkIn.isPending}
          onPress={submit}
        >
          <Button.Label>
            {checkIn.isPending ? t("mobile.frontDesk.checkingIn") : t("mobile.visitors.checkIn")}
          </Button.Label>
        </Button>
      </Card>
    </Section>
  );
}
