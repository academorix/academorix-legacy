import type { GoalDetail, GoalEventView } from "@academorix/api";
import { useConfirmMilestone, useDecideGoal } from "@academorix/api/react";
import { isolate } from "@academorix/i18n";
import { Image } from "expo-image";
import { Button } from "heroui-native";
import {
  CalendarClock,
  Check,
  CircleSlash,
  Flag,
  Heart,
  MessageSquareText,
  PencilLine,
  Trophy,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { useIsOnline } from "@/src/functions/connectivity.function";
import { memberText } from "@/src/functions/member-text.function";
import { useToast } from "@/src/functions/toast.function";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { TrendChart } from "@/src/components/viz/trend-chart";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { GoalRing } from "./goal-ring";
import { GoalChip } from "./goal-row";
import { GoalShare } from "./goal-share";
import type { GoalAction } from "./goal-actions";
import { openGoalAction } from "./goal-sheets";
import { isoDay, TYPE_KEY, typeLine } from "./labels";

const EVENT: Record<GoalEventView["kind"], { key: AcademorixMessageKey; icon: LucideIcon }> = {
  proposed: { key: "mobile.goals.event.proposed", icon: PencilLine },
  created: { key: "mobile.goals.event.created", icon: Flag },
  approved: { key: "mobile.goals.event.approved", icon: Check },
  declined: { key: "mobile.goals.event.declined", icon: X },
  extended: { key: "mobile.goals.event.extended", icon: CalendarClock },
  dropped: { key: "mobile.goals.event.dropped", icon: CircleSlash },
  achieved: { key: "mobile.goals.event.achieved", icon: Trophy },
  missed: { key: "mobile.goals.event.missed", icon: X },
};

/**
 * One goal, for every persona — the actions come from the server's `can` (athlete: check in;
 * guardian: cheer; coach: approve / decline, confirm a milestone, extend, drop). Rendered by
 * the athlete Goals stack (`/athlete/goal/[id]`) and the shared `/goals/[id]` route.
 * `numbersHidden`: the chart keeps its shape (the bar fraction over time) but no axis, value
 * or percentage is printed anywhere on the page. A tone pool in the goal's programme sits behind
 * the top, the ring fills once, and the sections arrive in order.
 */
export function GoalDetailBody({ goal }: { goal: GoalDetail }) {
  const { t, format } = useI18n();
  const date = (iso: string) => format.date(iso.length === 10 ? isoDay(iso) : iso, "medium");
  const pending = goal.status === "proposed";

  return (
    <>
      <ToneGlow testID="goal.glow" programme={goal.sport} />
      <Rise index={0}>
        <Card className="gap-4">
          <View className="flex-row items-center gap-4">
            <GoalRing goal={goal} size={96} />
            <View className="flex-1 gap-1.5">
              <Title className="text-2xl leading-7 normal-case">{memberText(goal.title)}</Title>
              <Text className="font-body text-sm text-muted">
                {typeLine(t(TYPE_KEY[goal.type]), goal.targetLabel)}
              </Text>
              <GoalChip goal={goal} />
            </View>
          </View>
          {goal.targetSummary ? (
            <Row label={t("mobile.goals.detail.target")} value={isolate(goal.targetSummary)} />
          ) : null}
          <Row label={t("mobile.goals.detail.due")} value={date(goal.dueDate)} />
          {goal.status === "achieved" && goal.achievedAt ? (
            <Row label={t("mobile.goals.detail.achieved")} value={date(goal.achievedAt)} />
          ) : null}
          <Row
            label={t(pending ? "mobile.goals.detail.proposedBy" : "mobile.goals.detail.setBy")}
            value={goal.createdByName}
          />
          {goal.description ? (
            <Text className="font-body text-sm text-foreground">
              {memberText(goal.description)}
            </Text>
          ) : null}
          {goal.reason ? (
            <View className="rounded-sm bg-surface-secondary p-3">
              <Text className="font-body-semibold text-xs text-muted">
                {t("mobile.goals.detail.reason")}
              </Text>
              <Text className="font-body text-sm text-foreground">{memberText(goal.reason)}</Text>
            </View>
          ) : null}
          {/* For the athlete / family; the coach deciding sees the Approve button instead. */}
          {pending && !goal.can.approve ? (
            <Text className="font-body text-sm text-muted">{t("mobile.goals.detail.waiting")}</Text>
          ) : null}
          {goal.numbersHidden ? (
            <Text className="font-body text-xs text-muted">{t("mobile.goals.detail.hidden")}</Text>
          ) : null}
          <GoalShare goal={goal} />
        </Card>
      </Rise>

      {Object.values(goal.can).some(Boolean) ? (
        <Rise index={1}>
          <Actions goal={goal} onSheet={(action) => openGoalAction(goal.id, action)} />
        </Rise>
      ) : null}

      {goal.history.length > 1 ? (
        <Rise index={2}>
          <Section title={t("mobile.goals.detail.history")} pictogram="report">
            <Card className="gap-2">
              <TrendChart
                values={goal.history.map((p) => Math.round(p.pct * 100))}
                height={72}
                accessibilityLabel={t("mobile.goals.detail.chartA11y", {
                  count: goal.history.length,
                })}
              />
              {/* rtl-physical: a time series — oldest on the left, newest on the right. */}
              <View className="flex-row justify-between" style={{ direction: "ltr" }}>
                <Text className="font-body text-xs text-muted">{date(goal.history[0]!.at)}</Text>
                <Text className="font-body text-xs text-muted">
                  {date(goal.history[goal.history.length - 1]!.at)}
                </Text>
              </View>
            </Card>
          </Section>
        </Rise>
      ) : null}

      <Rise index={3}>
        <Section title={t("mobile.goals.detail.checkIns")}>
          {goal.checkInList.length ? (
            <View className="overflow-hidden rounded-md border border-border bg-surface">
              {goal.checkInList.map((c, i) => (
                <View
                  key={c.id}
                  accessible
                  className={`gap-0.5 px-4 py-3 ${i > 0 ? "border-t border-border" : ""}`}
                >
                  <View className="flex-row items-center justify-between gap-2">
                    <Text className="font-body-semibold text-sm text-foreground">
                      {date(c.date)}
                    </Text>
                    {c.value !== null && !goal.numbersHidden ? (
                      <Text className="font-body-semibold text-sm text-foreground">
                        {isolate(
                          `${format.number(c.value)}${goal.target.unit ? ` ${goal.target.unit}` : ""}`,
                        )}
                      </Text>
                    ) : null}
                  </View>
                  {c.note ? (
                    <Text className="font-body text-sm text-foreground">{memberText(c.note)}</Text>
                  ) : null}
                  {/* Signed URLs minted for this read (5 minutes): shown as they came, never cached. */}
                  {c.photos.length ? (
                    <View className="flex-row flex-wrap gap-2 py-1">
                      {c.photos.map((p, n) =>
                        p.url ? (
                          <Image
                            key={p.fileId}
                            source={{ uri: p.url }}
                            style={{ width: 72, height: 72, borderRadius: 6 }}
                            contentFit="cover"
                            cachePolicy="none"
                            accessibilityLabel={t("mobile.goals.detail.photoA11y", {
                              n: n + 1,
                              total: c.photos.length,
                            })}
                          />
                        ) : (
                          <View
                            key={p.fileId}
                            className="h-[72px] w-[72px] items-center justify-center rounded-md border border-dashed border-border p-1"
                          >
                            <Text className="text-center font-body text-xs text-muted">
                              {t("mobile.goals.detail.photoChecking")}
                            </Text>
                          </View>
                        ),
                      )}
                    </View>
                  ) : null}
                  {c.photosWithheld ? (
                    <Text className="font-body text-xs text-muted">
                      {t("mobile.goals.detail.photosWithheld")}
                    </Text>
                  ) : null}
                  <Text className="font-body text-xs text-muted">
                    {t(
                      c.byRole === "coach"
                        ? "mobile.goals.detail.byCoach"
                        : "mobile.goals.detail.by",
                      {
                        name: c.byName,
                      },
                    )}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <Empty
              compact
              pictogram="attendance"
              testID="goal.checkIns.empty"
              title={t("mobile.goals.detail.noCheckIns")}
            />
          )}
        </Section>
      </Rise>

      <Rise index={4}>
        <Section title={t("mobile.goals.detail.cheers")}>
          {goal.cheerList.length ? (
            <View className="gap-2">
              {goal.cheerList.map((c) => (
                <View
                  key={c.id}
                  accessible
                  className="flex-row gap-3 rounded-md border border-border bg-surface p-3"
                >
                  <Icon as={Heart} size={18} color="muted" />
                  <View className="flex-1 gap-0.5">
                    <Text className="font-body text-sm text-foreground">
                      {memberText(c.message)}
                    </Text>
                    <Text className="font-body text-xs text-muted">
                      {c.byName} · {format.relative(c.createdAt)}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <Empty
              compact
              pictogram="message"
              testID="goal.cheers.empty"
              title={t("mobile.goals.detail.noCheers")}
            />
          )}
        </Section>
      </Rise>

      {goal.timeline.length ? (
        <Rise index={5}>
          <Section title={t("mobile.goals.detail.timeline")}>
            <View accessibilityRole="list">
              {goal.timeline.map((e, i) => {
                const last = i === goal.timeline.length - 1;
                const spec = EVENT[e.kind];
                return (
                  <View key={`${e.kind}-${e.at}`} accessible className="flex-row gap-3">
                    <View className="items-center">
                      <View className="size-7 items-center justify-center rounded-full border border-border bg-surface-secondary">
                        <Icon as={spec.icon} size={14} color="muted" />
                      </View>
                      {!last ? (
                        <View className="w-px flex-1 bg-border" style={{ minHeight: 16 }} />
                      ) : null}
                    </View>
                    <View className={`flex-1 gap-0.5 ${last ? "" : "pb-4"}`}>
                      <Text className="font-body-semibold text-sm text-foreground">
                        {t(spec.key, { name: e.byName })}
                      </Text>
                      <Text className="font-body text-xs text-muted">{date(e.at)}</Text>
                      {e.note ? (
                        <Text className="font-body text-sm text-foreground">
                          {memberText(e.note)}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          </Section>
        </Rise>
      ) : null}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text className="font-body text-sm text-muted">{label}</Text>
      <Text className="flex-shrink text-end font-body-semibold text-sm text-foreground">
        {value}
      </Text>
    </View>
  );
}

/** The persona's actions, straight from `goal.can`. One primary (volt) action at most. */
function Actions({ goal, onSheet }: { goal: GoalDetail; onSheet: (s: GoalAction) => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const decide = useDecideGoal();
  const confirm = useConfirmMilestone();
  const online = useIsOnline();
  const { can } = goal;
  if (!Object.values(can).some(Boolean)) return null;

  const approve = () =>
    decide.mutate(
      { goalId: goal.id, decision: "approve" },
      {
        onSuccess: () => toastSuccess(toast, t("mobile.goals.approve.done")),
        onError: (e) => toastFailure(toast, t("mobile.goals.approve.failed"), e),
      },
    );
  const confirmMilestone = () =>
    Alert.alert(t("mobile.goals.milestone.title"), goal.title, [
      { text: t("mobile.goals.cancel"), style: "cancel" },
      {
        text: t("mobile.goals.milestone.confirm"),
        onPress: () =>
          confirm.mutate(
            { goalId: goal.id },
            {
              onSuccess: () => toastSuccess(toast, t("mobile.goals.milestone.done")),
              onError: (e) => toastFailure(toast, t("mobile.goals.milestone.failed"), e),
            },
          ),
      },
    ]);

  // The offline note covers the buttons that need the server now (the sheets guard their own Submit).
  const needsServer = can.approve || can.confirmMilestone || can.checkIn;
  return (
    <View className="gap-2.5">
      {!online && needsServer ? (
        <Text
          testID="goal.offline"
          accessibilityLiveRegion="polite"
          className="px-1 font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      {can.approve ? (
        <Button
          testID="goal.action.approve"
          onPress={approve}
          isDisabled={decide.isPending || !online}
        >
          {decide.isPending ? (
            <ButtonSpinner />
          ) : (
            <Icon as={Check} size={16} color="accent-foreground" />
          )}
          <Button.Label className="font-body-semibold">
            {t("mobile.goals.approve.action")}
          </Button.Label>
        </Button>
      ) : null}
      {can.confirmMilestone ? (
        <Button
          testID="goal.action.milestone"
          variant={can.approve ? "secondary" : "primary"}
          onPress={confirmMilestone}
          isDisabled={confirm.isPending || !online}
        >
          {confirm.isPending ? (
            <ButtonSpinner />
          ) : (
            <Icon as={Trophy} size={16} color={can.approve ? "foreground" : "accent-foreground"} />
          )}
          <Button.Label className="font-body-semibold">
            {t("mobile.goals.milestone.action")}
          </Button.Label>
        </Button>
      ) : null}
      {can.checkIn ? (
        <Button
          testID="goal.action.checkIn"
          isDisabled={!online}
          variant={can.approve || can.confirmMilestone ? "secondary" : "primary"}
          onPress={() => onSheet("checkIn")}
        >
          <Icon
            as={MessageSquareText}
            size={16}
            color={can.approve || can.confirmMilestone ? "foreground" : "accent-foreground"}
          />
          <Button.Label className="font-body-semibold">
            {t("mobile.goals.checkIn.action")}
          </Button.Label>
        </Button>
      ) : null}
      {can.cheer ? (
        <Button
          testID="goal.action.cheer"
          variant={can.approve || can.confirmMilestone || can.checkIn ? "secondary" : "primary"}
          onPress={() => onSheet("cheer")}
        >
          <Icon
            as={Heart}
            size={16}
            color={
              can.approve || can.confirmMilestone || can.checkIn
                ? "foreground"
                : "accent-foreground"
            }
          />
          <Button.Label className="font-body-semibold">
            {t("mobile.goals.cheer.action")}
          </Button.Label>
        </Button>
      ) : null}
      {can.decline || can.extend || can.drop ? (
        <View className="flex-row flex-wrap gap-2">
          {can.decline ? (
            <Button
              testID="goal.action.decline"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onPress={() => onSheet("decline")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.goals.decline.action")}
              </Button.Label>
            </Button>
          ) : null}
          {can.extend ? (
            <Button
              testID="goal.action.extend"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onPress={() => onSheet("extend")}
            >
              <Icon as={CalendarClock} size={14} />
              <Button.Label className="font-body-semibold">
                {t("mobile.goals.extend.action")}
              </Button.Label>
            </Button>
          ) : null}
          {can.drop ? (
            <Button
              testID="goal.action.drop"
              variant="danger-soft"
              size="sm"
              className="min-h-11"
              onPress={() => onSheet("drop")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.goals.drop.action")}
              </Button.Label>
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
