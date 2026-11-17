import { isolate } from "@academorix/i18n";
import type { PickupCodeView, PickupEventView, PickupPersonView } from "@academorix/api";
import {
  useCancelPickupCode,
  useIssuePickupCode,
  usePickupOverview,
  useRevokePickupPerson,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Button, Spinner } from "heroui-native";
import { Camera, CircleCheck, KeyRound, Phone, ShieldX, UserPlus } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { useNow } from "@/components/coach/use-now";
import { Callout } from "@/components/safety/callout";
import {
  AUTH_STATE,
  CODE_STATE,
  RELATIONSHIP_LABEL_KEYS,
  WEEKDAYS,
  countdown,
  errorText,
  splitName,
} from "@/components/safety/labels";
import { CodeDisplay } from "@/components/ui/code-field";
import { PressableScale } from "@/components/ui/press";
import { Face } from "@/components/ui/staff-avatar";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { dayLabel, shortDate, time } from "@/lib/format";
import { Empty } from "@/components/ui/empty";
import { useI18n } from "@/lib/i18n";
import type { T } from "@/lib/message";

/** Who may collect a child, their one-time codes, and the pickup history. */
export default function PickupScreen() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = usePickupOverview(athleteId);
  const issue = useIssuePickupCode();
  const { toast } = useToast();

  const issueFor = (authorisationId: string | null, name: string | null) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    issue.mutate(
      { athleteId, authorisationId },
      {
        onSuccess: (code) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          router.push({ pathname: "/safety/code", params: { athleteId, code: code.code } });
        },
        onError: (e) =>
          toast.show({
            variant: "danger",
            label: name
              ? t("mobile.safety.pickup.couldntIssueFor", { name })
              : t("mobile.safety.pickup.couldntIssueForYou"),
            description: errorText(t, e),
          }),
      },
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.pickup.title") }} />
      <QueryState query={q} title={t("mobile.queryState.title.pickup")}>
        {(d) => {
          const first = d.athleteName.split(" ")[0] ?? d.athleteName;
          const live = d.codes.filter((c) => c.state === "live");
          const people = [...d.people].sort(
            (a, b) => Number(b.isGuardian) - Number(a.isGuardian) || a.name.localeCompare(b.name),
          );
          return (
            <Screen onRefresh={() => q.refetch()}>
              {d.policy.requireCodeForNonGuardians ? (
                <Callout tone="info" title={t("mobile.safety.pickup.gateTitle")} icon={KeyRound}>
                  {t("mobile.safety.pickup.gateBody", {
                    first,
                    hours: Math.round(d.policy.codeTtlMinutes / 60),
                  })}
                </Callout>
              ) : null}

              <Section title={t("mobile.safety.pickup.liveCodes")}>
                {live.length ? (
                  <View className="gap-3">
                    {live.map((c) => (
                      <LiveCode key={c.code} athleteId={athleteId} code={c} />
                    ))}
                  </View>
                ) : (
                  <Text className="px-1 font-body text-muted">
                    {t("mobile.safety.pickup.noLiveCodes")}
                  </Text>
                )}
                <Button
                  testID="pickup.issueSelf"
                  variant="secondary"
                  isDisabled={issue.isPending}
                  onPress={() => issueFor(null, null)}
                  accessibilityLabel={t("mobile.safety.pickup.issueForSelfLabel", { first })}
                >
                  {issue.isPending ? <Spinner size="sm" /> : <Icon as={KeyRound} size={16} />}
                  <Button.Label className="font-body-semibold">
                    {t("mobile.safety.pickup.codeForMe")}
                  </Button.Label>
                </Button>
              </Section>

              <Section
                title={t("mobile.safety.pickup.whoCanCollect")}
                action={t("mobile.safety.pickup.add")}
                actionTestID="pickup.add"
                onAction={() =>
                  router.push({ pathname: "/safety/pickup-person", params: { athleteId } })
                }
              >
                {people.length === 0 ? (
                  <Empty
                    calm
                    compact
                    illustration="primer-children"
                    testID="pickup.people.empty"
                    title={t("mobile.safety.pickup.noPeopleTitle")}
                    description={t("mobile.safety.pickup.noPeopleBody", { first })}
                  />
                ) : null}
                <View className="gap-3">
                  {people.map((p) => (
                    <PersonCard
                      key={p.id}
                      person={p}
                      busy={issue.isPending}
                      onIssue={() => issueFor(p.id, p.name)}
                      athleteId={athleteId}
                    />
                  ))}
                </View>
                <Button
                  testID="pickup.addPerson"
                  onPress={() =>
                    router.push({ pathname: "/safety/pickup-person", params: { athleteId } })
                  }
                  accessibilityLabel={t("mobile.safety.pickup.addPersonLabel", { first })}
                >
                  <Icon as={UserPlus} size={16} color="accent-foreground" />
                  <Button.Label className="font-body-semibold">
                    {t("mobile.safety.pickup.addPerson")}
                  </Button.Label>
                </Button>
              </Section>

              <Section title={t("mobile.safety.common.history")}>
                {d.history.length ? (
                  <View className="gap-2">
                    {d.history.map((h) => (
                      <HistoryRow key={h.id} event={h} />
                    ))}
                  </View>
                ) : (
                  <Empty
                    compact
                    calm
                    pictogram="attendance"
                    testID="pickup.history.empty"
                    title={t("mobile.empty.pickups")}
                  />
                )}
              </Section>
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}

function LiveCode({ athleteId, code }: { athleteId: Id<"athlete">; code: PickupCodeView }) {
  const { t } = useI18n();
  const now = useNow(15_000);
  const cancel = useCancelPickupCode();
  const { toast } = useToast();
  const left = countdown(t, code.expiresAt, now);
  const isSelf = code.forName === null || code.forName === undefined;
  const who = code.forName ?? "";
  const askCancel = () =>
    Alert.alert(
      t("mobile.safety.pickup.cancelCodeTitle"),
      t("mobile.safety.pickup.cancelCodeBody", { code: code.code }),
      [
        { text: t("mobile.safety.common.keep"), style: "cancel" },
        {
          text: t("mobile.safety.common.cancelCode"),
          style: "destructive",
          onPress: () =>
            cancel.mutate(
              { code: code.code },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: t("mobile.safety.common.codeCancelled"),
                  });
                },
                onError: (e) => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: t("mobile.safety.common.couldntCancel"),
                    description: errorText(t, e),
                  });
                },
              },
            ),
        },
      ],
    );
  const expiry = left
    ? t("mobile.safety.pickup.expiresIn", { left })
    : t("mobile.labels.state.expired");
  return (
    <Card className="gap-3">
      <PressableScale
        testID={`pickup.code.${code.code}`}
        accessibilityRole="button"
        accessibilityLabel={t("mobile.safety.pickup.codeLabel", {
          isSelf: isSelf ? "yes" : "no",
          name: who,
          code: code.code.split("").join(" "),
          expiry,
        })}
        onPress={() =>
          router.push({ pathname: "/safety/code", params: { athleteId, code: code.code } })
        }
        className="gap-3"
      >
        <View className="flex-row items-center justify-between gap-3">
          <Text className="flex-1 font-body-semibold text-sm text-muted">
            {t("mobile.safety.pickup.forName", { isSelf: isSelf ? "yes" : "no", name: who })}
          </Text>
          <Pill label={t(CODE_STATE[code.state].labelKey)} tone={CODE_STATE[code.state].tone} />
        </View>
        {/* A calm code: its characters are there at once, nothing arrives. */}
        <CodeDisplay calm code={code.code} label={t("mobile.safety.verify.codeLabel")} />
        <Text className="font-body text-xs text-muted">{expiry}</Text>
      </PressableScale>
      <Button
        testID={`pickup.cancel.${code.code}`}
        size="sm"
        variant="danger-soft"
        isDisabled={cancel.isPending}
        onPress={askCancel}
        accessibilityLabel={t("mobile.safety.pickup.cancelCodeLabel", {
          isSelf: isSelf ? "yes" : "no",
          name: who,
        })}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.safety.common.cancelCode")}
        </Button.Label>
      </Button>
    </Card>
  );
}

function daysText(t: T, p: PickupPersonView): string | null {
  if (!p.days) return null;
  return WEEKDAYS.filter((w) => p.days!.includes(w.day))
    .map((w) => t(w.shortKey))
    .join(", ");
}

function PersonCard({
  person: p,
  athleteId,
  busy,
  onIssue,
}: {
  person: PickupPersonView;
  athleteId: Id<"athlete">;
  busy: boolean;
  onIssue: () => void;
}) {
  const { t } = useI18n();
  const revoke = useRevokePickupPerson();
  const { toast } = useToast();
  const { firstName, lastName } = splitName(p.name);
  const st = AUTH_STATE[p.state];
  const validity = `${
    p.validUntil
      ? t("mobile.safety.pickup.validityRange", {
          from: shortDate(p.validFrom),
          to: shortDate(p.validUntil),
        })
      : t("mobile.safety.pickup.validityFrom", { date: shortDate(p.validFrom) })
  }${daysText(t, p) ? ` · ${daysText(t, p)}` : ""}`;
  const editable = !p.isGuardian && p.state !== "revoked";

  const askRevoke = () =>
    Alert.alert(
      t("mobile.safety.pickup.removeTitle", { name: p.name }),
      t("mobile.safety.pickup.removeBody"),
      [
        { text: t("mobile.safety.common.keep"), style: "cancel" },
        {
          text: t("mobile.safety.common.remove"),
          style: "destructive",
          onPress: () =>
            revoke.mutate(
              { id: p.id },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: t("mobile.safety.pickup.removed", { name: p.name }),
                  });
                },
                onError: (e) => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: t("mobile.safety.pickup.couldntRemove"),
                    description: errorText(t, e),
                  });
                },
              },
            ),
        },
      ],
    );

  return (
    <Card className="gap-3">
      <View className="flex-row items-start gap-3">
        <Face
          kind={p.isGuardian ? "guardian" : "household"}
          size="base"
          firstName={firstName}
          lastName={lastName}
          seed={p.id}
        />
        <View className="flex-1 gap-1">
          <Text className="font-body-semibold text-base text-foreground">{p.name}</Text>
          <Text className="font-body text-sm text-muted">
            {p.isGuardian
              ? t("mobile.safety.pickup.guardian")
              : t(RELATIONSHIP_LABEL_KEYS[p.relationship])}
            {p.phone ? ` · ${isolate(p.phone)}` : ""}
          </Text>
          <View className="flex-row flex-wrap gap-1.5 pt-1">
            <Pill rowHeight label={t(st.labelKey)} tone={st.tone} />
            {p.photoRef ? (
              <Pill
                rowHeight
                label={t("mobile.safety.pickup.photoOnFile")}
                tone="neutral"
                icon={Camera}
              />
            ) : (
              <Pill
                rowHeight
                label={t("mobile.safety.pickup.noPhoto")}
                tone="neutral"
                icon={null}
              />
            )}
          </View>
          {!p.isGuardian ? (
            <Text className="pt-1 font-body text-xs text-muted">{validity}</Text>
          ) : null}
        </View>
      </View>
      {editable ? (
        <View className="flex-row gap-2">
          {p.state === "active" ? (
            <Button
              testID={`pickup.issue.${p.id}`}
              size="sm"
              variant="secondary"
              className="flex-1"
              isDisabled={busy}
              onPress={onIssue}
              accessibilityLabel={t("mobile.safety.pickup.issueCodeLabel", { name: p.name })}
            >
              <Icon as={KeyRound} size={14} />
              <Button.Label className="font-body-semibold">
                {t("mobile.safety.pickup.issueCode")}
              </Button.Label>
            </Button>
          ) : null}
          <Button
            testID={`pickup.edit.${p.id}`}
            size="sm"
            variant="tertiary"
            className="flex-1"
            onPress={() =>
              router.push({ pathname: "/safety/pickup-person", params: { athleteId, id: p.id } })
            }
            accessibilityLabel={t("mobile.safety.pickup.editLabel", { name: p.name })}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.common.edit")}
            </Button.Label>
          </Button>
          <Button
            testID={`pickup.remove.${p.id}`}
            size="sm"
            variant="danger-soft"
            isDisabled={revoke.isPending}
            onPress={askRevoke}
            accessibilityLabel={t("mobile.safety.pickup.removeLabel", { name: p.name })}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.common.remove")}
            </Button.Label>
          </Button>
        </View>
      ) : null}
      {p.phone && p.state === "active" && !p.isGuardian ? (
        <View className="flex-row items-center gap-1.5">
          <Icon as={Phone} size={12} color="muted" />
          <Text className="font-body text-xs text-muted">
            {t("mobile.safety.pickup.coachCanCall")}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

function HistoryRow({ event: h }: { event: PickupEventView }) {
  const { t } = useI18n();
  const blocked = h.outcome === "blocked";
  const line = blocked
    ? t("mobile.safety.pickup.lineBlocked", { name: h.collectorName, time: time(h.at) })
    : t("mobile.safety.pickup.linePickedUp", { name: h.collectorName, time: time(h.at) });
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.safety.pickup.historyLabel", {
        line,
        day: dayLabel(h.at),
        reason: h.reason,
        name: h.verifiedByName,
      })}
      className={`flex-row gap-3 rounded-md border p-3 ${blocked ? "border-danger bg-danger-soft" : "border-border bg-surface"}`}
    >
      <Icon
        as={blocked ? ShieldX : CircleCheck}
        size={18}
        color={blocked ? "danger-soft-foreground" : "success-soft-foreground"}
      />
      <View className="flex-1 gap-0.5">
        <Text
          className={`font-body-semibold text-sm ${blocked ? "text-danger-soft-foreground" : "text-foreground"}`}
        >
          {line}
        </Text>
        <Text className="font-body text-xs text-muted">
          {t("mobile.safety.pickup.historyMeta", {
            day: dayLabel(h.at),
            hasTitle: h.eventTitle ? "yes" : "no",
            title: h.eventTitle ?? "",
            name: h.verifiedByName,
          })}
        </Text>
        {blocked ? <Text className="font-body text-xs text-foreground">{h.reason}</Text> : null}
      </View>
      {/* The staff member who checked the collector at the gate: their official photo once approved. */}
      <Face
        kind="staff"
        userId={h.verifiedBy}
        role="coach"
        size="sm"
        seed={h.verifiedBy}
        {...splitName(h.verifiedByName)}
      />
    </View>
  );
}
