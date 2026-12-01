import type { VisitorView } from "@academorix/api";
import { useCheckInVisitor, useCheckOutVisitor, useVisitorLog } from "@academorix/api/react";
import {
  purposeNearMinors,
  VISITOR_PURPOSES,
  validateVisitorDraft,
  type VisitorPurpose,
} from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { Button } from "heroui-native";
import { LogOut } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { useNow } from "@/src/components/coach/use-now";
import { ChoiceChip } from "@/src/components/commerce/choice-chip";
import { splitName } from "@/src/components/safety/labels";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { PermissionGateState, usePermissionGate } from "@/src/components/ui/permission-gate";
import { gateWaits } from "@/src/components/ui/permission-gate-model";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { time, weekdayDayMonth } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useSharedDesk } from "@/src/components/shared-desk/shared-desk";
import { deskActionAllowed } from "@/src/functions/shared-desk-policy.function";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Front desk — visitors (M9; board MobileStaffDesk frame 3): a poster with who is on site, the
 * check-in form, today's log and check-out. Reading the log needs `reception.use` or
 * `visitors.manage`; writes need `visitors.manage` (the server re-checks). Minimal PII: a display
 * name, never a phone or ID number; a visitor wears initials (they have no account or character).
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
  // A permission read that failed is "can't reach", never "your role can't" (ACA-2933).
  const gate = usePermissionGate(canUse || canManage);
  const log = useVisitorLog();
  const now = useNow(60_000);

  if (deskAllows && gateWaits(gate.view))
    return <PermissionGateState gate={gate} title={t("mobile.queryState.title.visitors")} />;
  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          illustration="primer-kiosk"
          testID="visitors.noAccess"
          title={deskAllows ? t("mobile.visitors.noAccessTitle") : t("mobile.sharedDesk.actionOff")}
          description={deskAllows ? t("mobile.visitors.noAccessDescription") : undefined}
        />
      </View>
    );

  return (
    <Screen onRefresh={() => log.refetch()} testID="visitors.screen">
      <QueryState query={log} title={t("mobile.queryState.title.visitors")}>
        {(l) => (
          <>
            <HeroPoster
              testID="visitors.poster"
              index={0}
              eyebrow={weekdayDayMonth(now)}
              title={t("mobile.visitors.onSite", { count: l.onSite.length })}
            />
            {canManage ? (
              <Rise index={1}>
                <CheckInForm escorts={l.escorts} nextBadge={l.nextBadge} />
              </Rise>
            ) : null}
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
  const out = useCheckOutVisitor({ networkMode: "always" });
  const online = useIsOnline();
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
                onError: (e) => toastFailure(toast, t("mobile.visitors.checkOutFailed"), e),
              },
            );
          },
        },
      ],
    );
  };
  return (
    <View className="gap-3">
      {canManage && !online && rows.some((v) => !v.outAt) ? (
        <Text className="px-1 font-body text-sm text-muted" testID="visitors.checkOut.offline">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      {rows.map((v) => {
        const pending = out.isPending && out.variables?.visitorId === v.id;
        const { firstName, lastName } = splitName(v.name);
        const unescorted = v.flags.includes("unescorted_with_minors");
        const overstay = v.flags.includes("overstay");
        const canOut = canManage && !v.outAt;
        return (
          <StripeRow
            key={v.id}
            testID={`visitors.row.${v.id}`}
            stripe={false}
            title={v.name}
            subtitle={t("mobile.visitors.rowDetail", {
              badge: v.badge,
              host: v.hostName,
              area: v.area,
              time: time(v.inAt),
            })}
            subtitleLines={3}
            leading={
              <Face
                kind="household"
                size="base"
                firstName={firstName}
                lastName={lastName}
                seed={v.id}
              />
            }
            footer={
              v.outAt || unescorted || overstay || canOut ? (
                <>
                  {v.outAt || unescorted || overstay ? (
                    <View className="flex-row flex-wrap gap-2">
                      {v.outAt ? (
                        <Pill
                          rowHeight
                          label={t("mobile.visitors.signedOut", { time: time(v.outAt) })}
                          tone="neutral"
                        />
                      ) : null}
                      {unescorted ? (
                        <Pill
                          rowHeight
                          label={t("mobile.visitors.flag.unescorted")}
                          tone="danger"
                        />
                      ) : null}
                      {overstay ? (
                        <Pill rowHeight label={t("mobile.visitors.flag.overstay")} tone="warning" />
                      ) : null}
                    </View>
                  ) : null}
                  {canOut ? (
                    <View className="flex-row">
                      <Button
                        size="sm"
                        className="min-h-11"
                        variant="secondary"
                        testID={`visitors.checkOut.${v.id}`}
                        accessibilityLabel={t("mobile.visitors.checkOutLabel", { name: v.name })}
                        isDisabled={pending || !online}
                        onPress={() => signOut(v)}
                      >
                        <Icon as={LogOut} mirror size={16} />
                        <Button.Label className="font-body-semibold">
                          {t("mobile.visitors.checkOut")}
                        </Button.Label>
                      </Button>
                    </View>
                  ) : null}
                </>
              ) : undefined
            }
          />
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
  const checkIn = useCheckInVisitor({ networkMode: "always" });
  const online = useIsOnline();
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
          toastFailure(toast, t("mobile.visitors.checkInFailed"), e);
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
        <FormField
          label={t("mobile.visitors.name")}
          labelClassName="font-body-semibold"
          required
          invalid={invalid("name")}
          error={t("mobile.visitors.nameInvalid")}
          testID="visitors.name"
          value={name}
          onChangeText={setName}
          inputProps={{ maxLength: 60 }}
        />
        <FormField
          label={t("mobile.visitors.company")}
          labelClassName="font-body-semibold"
          testID="visitors.company"
          value={company}
          onChangeText={setCompany}
          inputProps={{ maxLength: 80 }}
        />
        <View className="gap-2" accessibilityRole="radiogroup">
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.visitors.purpose")}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {VISITOR_PURPOSES.map((p) => (
              <ChoiceChip
                key={p.code}
                testID={`visitors.purpose.${p.code}`}
                label={t(PURPOSE_LABEL[p.code])}
                selected={p.code === purpose}
                onPress={() => {
                  setPurpose(p.code);
                  setEscort(null);
                }}
              />
            ))}
          </View>
        </View>
        <FormField
          label={t("mobile.visitors.host")}
          labelClassName="font-body-semibold"
          required
          invalid={invalid("hostName")}
          error={t("mobile.visitors.hostInvalid")}
          testID="visitors.host"
          value={hostName}
          onChangeText={setHostName}
        />
        <FormField
          label={t("mobile.visitors.area")}
          labelClassName="font-body-semibold"
          required
          invalid={invalid("area")}
          error={t("mobile.visitors.areaInvalid")}
          testID="visitors.area"
          value={area}
          onChangeText={setArea}
        />
        {nearMinors ? (
          <View className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">
              {t("mobile.visitors.escort")}
            </Text>
            <Text className="font-body text-xs text-muted">{t("mobile.visitors.escortHint")}</Text>
            {escorts.length === 0 ? (
              <Empty
                compact
                pictogram="coach"
                testID="visitors.escort.empty"
                title={t("mobile.desk.state.noEscortsTitle")}
                description={t("mobile.desk.state.noEscortsDescription")}
              />
            ) : (
              <View className="flex-row flex-wrap gap-2">
                {escorts.map((e) => (
                  <ChoiceChip
                    key={e.userId}
                    testID={`visitors.escort.${e.userId}`}
                    label={e.name}
                    selected={escort === e.userId}
                    onPress={() => setEscort(escort === e.userId ? null : e.userId)}
                  />
                ))}
              </View>
            )}
            {tried && needsEscort ? (
              <Text className="font-body text-sm text-danger">
                {t("mobile.visitors.escortRequired")}
              </Text>
            ) : null}
          </View>
        ) : null}
        {!online ? (
          <Text className="font-body text-sm text-muted" testID="visitors.offline">
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
        <Button
          testID="visitors.submit"
          size="lg"
          accessibilityLabel={t("mobile.visitors.checkIn")}
          isDisabled={checkIn.isPending || !online}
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
