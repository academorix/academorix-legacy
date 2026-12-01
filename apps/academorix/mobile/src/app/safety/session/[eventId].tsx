import type { SafetyRosterRow, SessionSafetyView } from "@academorix/api";
import { useAdvanceSession, useSessionSafety } from "@academorix/api/react";
import type { Id, SessionStage } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Button, Spinner } from "heroui-native";
import {
  CircleAlert,
  ClipboardPlus,
  EyeOff,
  HeartPulse,
  KeyRound,
  Megaphone,
  MessageSquareWarning,
  ShieldCheck,
  ShieldX,
  UserCheck,
} from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { Callout } from "@/src/components/safety/callout";
import { moduleOn } from "@/src/functions/config.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { splitName } from "@/src/components/safety/labels";
import { CheckField } from "@/src/components/ui/check-field";
import { Icon } from "@/src/components/ui/icon";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { timeRange } from "@/src/functions/format.function";
import { memberText } from "@/src/functions/member-text.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

type Step = Exclude<SessionStage, "picked_up">;

const STAGE_KEY: Record<SessionStage, AcademorixMessageKey> = {
  arrived: "mobile.safety.stage.arrived",
  checked_in: "mobile.safety.stage.checkedIn",
  running: "mobile.safety.stage.running",
  ended: "mobile.safety.stage.ended",
  picked_up: "mobile.safety.stage.pickedUp",
};

const STAGE_TONE: Record<SessionStage, Tone> = {
  arrived: "info",
  checked_in: "success",
  running: "success",
  ended: "neutral",
  picked_up: "neutral",
};

/**
 * Coach session safety: ratio guard, staff verification, the roster with each athlete's
 * tracker stage, bulk stage actions, pickup verification, incidents, concerns and roll-calls.
 */
export default function SessionSafetyScreen() {
  const { t } = useI18n();
  const { eventId } = useLocalSearchParams<{ eventId: Id<"event"> }>();
  const q = useSessionSafety(eventId);
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.sessionSafety") }} />
      <QueryState query={q} title={t("mobile.queryState.title.session")}>
        {(d) => <Body d={d} eventId={eventId} refetch={q.refetch} />}
      </QueryState>
    </>
  );
}

function Body({
  d,
  eventId,
  refetch,
}: {
  d: SessionSafetyView;
  eventId: Id<"event">;
  refetch: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const advance = useAdvanceSession();
  const online = useIsOnline();
  const { toast } = useToast();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingStage, setPendingStage] = useState<Step | null>(null);
  const present = d.roster.filter((r) => !r.declined);
  const unverified = d.staff.filter((s) => !s.verified);

  const toggle = (id: string) => {
    void Haptics.selectionAsync();
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const run = (stage: Step, scoped: boolean) => {
    const ids = scoped && selected.size ? ([...selected] as Id<"athlete">[]) : [];
    setPendingStage(stage);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    advance.mutate(
      { eventId, athleteIds: ids, stage },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: `${t(STAGE_KEY[stage])}${ids.length ? ` · ${t("mobile.safety.session.athleteCount", { count: ids.length })}` : ""}`,
            description: t("mobile.safety.session.advancedBody"),
          });
          setSelected(new Set());
        },
        onError: (e) =>
          toastFailure(
            toast,
            t("mobile.safety.session.advanceFailed", { stage: t(STAGE_KEY[stage]) }),
            e,
          ),
        onSettled: () => setPendingStage(null),
      },
    );
  };

  const scopeLabel = selected.size
    ? t("mobile.safety.session.selectedCount", { count: selected.size })
    : t("mobile.safety.session.everyone");
  // Stage changes are never queued and never refused on an offline guess: only a send in flight holds them.
  const busy = advance.isPending;

  return (
    <Screen onRefresh={refetch}>
      <View className="gap-1">
        <Eyebrow>{d.session.teamName}</Eyebrow>
        <Title>{d.session.title}</Title>
        <Text className="font-body text-sm text-muted">
          {timeRange(d.session.startsAt, d.session.endsAt)} · {d.session.venue}
        </Text>
      </View>

      {d.activeAlerts.map((a) => (
        <Callout
          key={a.id}
          tone="danger"
          role="alert"
          icon={Megaphone}
          title={t("mobile.safety.session.emergencyTitle", { title: a.title })}
          onPress={() => router.push({ pathname: "/safety/roll-call/[id]", params: { id: a.id } })}
          accessibilityHint={t("mobile.safety.session.openRollCallHint")}
        >
          {t("mobile.safety.session.tapForRollCall", { message: a.message })}
        </Callout>
      ))}

      {d.ratio.ok ? (
        <Callout
          tone="success"
          icon={ShieldCheck}
          title={t("mobile.safety.session.inRatio", { ratio: d.ratio.ratioLabel })}
        >
          {t("mobile.safety.session.ratioBody", {
            staffCount: d.ratio.staffCount,
            athleteCount: d.ratio.athleteCount,
          })}
        </Callout>
      ) : (
        <Callout
          tone="danger"
          role="alert"
          icon={ShieldX}
          title={t(
            d.ratio.blocksStart
              ? "mobile.safety.session.belowRatioBlocked"
              : "mobile.safety.session.belowRatio",
          )}
        >
          {d.ratio.message}
        </Callout>
      )}

      <Section title={t("mobile.safety.session.staffOnDuty")}>
        <View
          testID="sessionSafety.staff"
          className="overflow-hidden rounded-md border border-border bg-surface"
        >
          {d.staff.length === 0 ? (
            <Text
              testID="sessionSafety.staff.empty"
              className="px-4 py-3 font-body text-sm text-muted"
            >
              {t("mobile.safety.state.noStaff")}
            </Text>
          ) : null}
          {d.staff.map((s, i) => (
            <View
              key={s.staffId}
              accessible
              accessibilityLabel={
                s.verified
                  ? t("mobile.safety.session.staffVerifiedA11y", { name: s.name })
                  : t("mobile.safety.session.staffUnverifiedA11y", {
                      name: s.name,
                      hasReason: s.blockedReason ? "yes" : "no",
                      reason: s.blockedReason ?? "",
                    })
              }
              className={`gap-1 px-4 py-3 ${i ? "border-t border-border" : ""}`}
            >
              <View className="flex-row items-center gap-3">
                {/* No login on the row yet, so the staff character stands in for the official photo. */}
                <Face
                  kind="staff"
                  userId={null}
                  size="sm"
                  seed={s.staffId}
                  {...splitName(s.name)}
                />
                <Text className="min-w-0 flex-1 font-body-semibold text-base text-foreground">
                  {s.name}
                </Text>
                <Pill
                  label={t(
                    s.verified
                      ? "mobile.safety.session.verified"
                      : "mobile.safety.session.notVerified",
                  )}
                  tone={s.verified ? "success" : "danger"}
                />
              </View>
              {s.blockedReason ? (
                <Text className="font-body text-xs text-danger">{memberText(s.blockedReason)}</Text>
              ) : null}
            </View>
          ))}
        </View>
        {unverified.length ? (
          <Text className="px-1 font-body text-xs text-muted">
            {t("mobile.safety.session.unverifiedNote")}
          </Text>
        ) : null}
      </Section>

      <Section
        title={t("mobile.safety.session.roster", { count: present.length })}
        action={t(
          selected.size ? "mobile.safety.session.clear" : "mobile.safety.session.selectAll",
        )}
        onAction={() =>
          setSelected(
            selected.size
              ? new Set()
              : new Set(present.filter((r) => !r.pickedUpBy).map((r) => r.athleteId)),
          )
        }
      >
        <View
          testID="sessionSafety.roster"
          className="overflow-hidden rounded-md border border-border bg-surface"
        >
          {d.roster.length === 0 ? (
            <Text
              testID="sessionSafety.roster.empty"
              className="px-4 py-3 font-body text-sm text-muted"
            >
              {t("mobile.safety.state.noRoster")}
            </Text>
          ) : null}
          {d.roster.map((r, i) => (
            <RosterRow
              key={r.athleteId}
              row={r}
              first={i === 0}
              selected={selected.has(r.athleteId)}
              onToggle={() => toggle(r.athleteId)}
              eventId={eventId}
            />
          ))}
        </View>
        <Text className="px-1 font-body text-xs text-muted">
          {t("mobile.safety.session.selectHint", { scope: scopeLabel })}
        </Text>
      </Section>

      <View className="gap-2">
        <View className="flex-row gap-2">
          <StageButton
            testID="sessionSafety.arrived"
            label={t("mobile.safety.session.arrived")}
            stage="arrived"
            pending={pendingStage}
            busy={busy}
            onPress={() => run("arrived", true)}
            scope={scopeLabel}
          />
          <StageButton
            testID="sessionSafety.checkIn"
            label={t("mobile.safety.session.checkIn")}
            stage="checked_in"
            pending={pendingStage}
            busy={busy}
            onPress={() => run("checked_in", true)}
            scope={scopeLabel}
          />
        </View>
        {!d.started ? (
          <Button
            testID="sessionSafety.start"
            size="lg"
            variant={d.canStart ? "primary" : "secondary"}
            isDisabled={busy}
            onPress={() => run("running", false)}
            accessibilityLabel={
              d.canStart
                ? t("mobile.safety.session.startSession")
                : t("mobile.safety.session.startBlockedA11y", { message: d.ratio.message })
            }
          >
            {pendingStage === "running" ? (
              <Spinner size="sm" />
            ) : !d.canStart ? (
              <Icon as={CircleAlert} size={16} color="danger" />
            ) : null}
            <Button.Label className="font-body-semibold">
              {d.canStart
                ? t("mobile.safety.session.startSession")
                : t("mobile.safety.session.startBelowRatio")}
            </Button.Label>
          </Button>
        ) : (
          <Button
            testID="sessionSafety.end"
            variant="secondary"
            isDisabled={busy}
            onPress={() => run("ended", false)}
            accessibilityLabel={t("mobile.safety.session.endSession")}
          >
            {pendingStage === "ended" ? <Spinner size="sm" /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.session.endSession")}
            </Button.Label>
          </Button>
        )}
        {!online ? (
          <Text testID="sessionSafety.offline" className="px-1 font-body text-sm text-muted">
            {t("mobile.offline.protectiveTry")}
          </Text>
        ) : null}
      </View>

      <Section title={t("mobile.safety.session.actions")}>
        <View className="gap-2">
          <Button
            testID="sessionSafety.verifyPickup"
            variant="secondary"
            onPress={() =>
              router.push({ pathname: "/safety/verify/[eventId]", params: { eventId } })
            }
          >
            <Icon as={KeyRound} size={16} />
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.session.verifyPickup")}
            </Button.Label>
          </Button>
          <Button
            testID="sessionSafety.reportIncident"
            variant="secondary"
            onPress={() =>
              router.push({ pathname: "/safety/report-incident", params: { eventId } })
            }
          >
            <Icon as={ClipboardPlus} size={16} />
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.report.title")}
            </Button.Label>
          </Button>
          {moduleOn("raiseConcern") ? (
            <Button
              testID="sessionSafety.concern"
              variant="secondary"
              onPress={() => router.push({ pathname: "/safety/concern", params: { eventId } })}
            >
              <Icon as={MessageSquareWarning} size={16} color="danger" />
              <Button.Label className="font-body-semibold">
                {t("mobile.safety.session.concerned")}
              </Button.Label>
            </Button>
          ) : null}
        </View>
      </Section>
    </Screen>
  );
}

function StageButton({
  testID,
  label,
  stage,
  pending,
  busy,
  scope,
  onPress,
}: {
  testID: string;
  label: string;
  stage: Step;
  pending: Step | null;
  busy: boolean;
  scope: string;
  onPress: () => void;
}) {
  const { t } = useI18n();
  return (
    <Button
      testID={testID}
      className="flex-1"
      variant="secondary"
      isDisabled={busy}
      onPress={onPress}
      accessibilityLabel={t("mobile.safety.session.markA11y", {
        scope,
        label: label.toLowerCase(),
      })}
    >
      {pending === stage ? <Spinner size="sm" /> : <Icon as={UserCheck} size={16} />}
      <Button.Label className="font-body-semibold">{label}</Button.Label>
    </Button>
  );
}

function RosterRow({
  row: r,
  first,
  selected,
  onToggle,
  eventId,
}: {
  row: SafetyRosterRow;
  first: boolean;
  selected: boolean;
  onToggle: () => void;
  eventId: Id<"event">;
}) {
  const { t } = useI18n();
  const { firstName, lastName } = splitName(r.name);
  const stage = r.declined
    ? t("mobile.safety.session.notComing")
    : r.stage
      ? t(STAGE_KEY[r.stage])
      : t("mobile.safety.session.notArrived");
  const tone: Tone = r.declined ? "neutral" : r.stage ? STAGE_TONE[r.stage] : "warning";
  const selectable = !r.declined && !r.pickedUpBy;
  return (
    <View
      className={`flex-row items-center gap-3 px-3 py-2.5 ${first ? "" : "border-t border-border"}`}
    >
      <CheckField
        checked={selected}
        onCheckedChange={onToggle}
        isDisabled={!selectable}
        accessibilityLabel={[
          r.name,
          stage,
          r.pickedUpBy ? t("mobile.safety.session.pickedUpByA11y", { name: r.pickedUpBy }) : null,
          r.mediaConsent ? null : t("mobile.safety.session.noPhotosA11y"),
          r.hasMedicalAlert ? t("mobile.safety.session.medicalAlertA11y") : null,
        ]
          .filter(Boolean)
          .join(", ")}
        className="flex-1"
      >
        <View>
          <Face
            kind="athlete"
            firstName={firstName}
            lastName={lastName}
            photoUrl={r.mediaConsent ? r.photoUrl : null}
            photoCachePolicy="memory"
            size="sm"
            seed={r.athleteId}
          />
          {!r.mediaConsent ? (
            <View className="absolute -bottom-1 -end-1 size-4 items-center justify-center rounded-full border border-border bg-surface-secondary">
              <Icon as={EyeOff} size={10} color="muted" />
            </View>
          ) : null}
        </View>
        <View className="flex-1 gap-0.5">
          <Text
            numberOfLines={1}
            className={`font-body-semibold text-sm ${r.declined ? "text-muted" : "text-foreground"}`}
          >
            {r.name}
          </Text>
          <View className="flex-row flex-wrap items-center gap-1.5">
            <Pill rowHeight label={stage} tone={tone} />
            {!r.mediaConsent ? (
              <Text className="font-body text-xs text-muted">
                {t("mobile.safety.session.noPhotos")}
              </Text>
            ) : null}
          </View>
          {r.pickedUpBy ? (
            <Text className="font-body text-xs text-muted">
              {t("mobile.safety.session.pickedUpBy", { name: r.pickedUpBy })}
            </Text>
          ) : null}
        </View>
      </CheckField>
      {r.hasMedicalAlert && !moduleOn("medicalRecords") ? (
        // Medical cards are off here (pilot: medical status only): keep the alert, no dead link.
        <View
          accessible
          accessibilityLabel={t("mobile.safety.session.medicalAlertLabel", { name: r.name })}
          className="size-9 items-center justify-center rounded-full bg-danger-soft"
        >
          <Icon as={HeartPulse} size={18} color="danger-soft-foreground" />
        </View>
      ) : r.hasMedicalAlert ? (
        <Button
          isIconOnly
          size="sm"
          variant="danger-soft"
          testID={`sessionSafety.medical.${r.athleteId}`}
          accessibilityLabel={t("mobile.safety.session.medicalAlertButton", { name: r.name })}
          onPress={() =>
            router.push({
              pathname: "/safety/medical/[athleteId]",
              params: { athleteId: r.athleteId, eventId },
            })
          }
          className="size-11"
        >
          <Icon as={HeartPulse} size={18} color="danger-soft-foreground" />
        </Button>
      ) : null}
    </View>
  );
}
