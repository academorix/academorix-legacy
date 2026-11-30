import { CircleCheck, Circle, ClipboardCheck, ListChecks } from "lucide-react-native";
import { Text, View } from "react-native";

import { CountUp } from "@/src/components/ui/count-up";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { ProgressRing } from "@/src/components/ui/progress-ring";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { useToneColour } from "@/src/components/ui/use-tone-colour";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

/** One task or checklist step for the member. The words arrive already translated and already localised. */
export interface MeTaskItem {
  id: string;
  title: string;
  /** "Today", "Friday 18:00": when it is due, written by the caller. */
  dueLabel?: string;
  done: boolean;
}

function TaskRow({
  task,
  testIDPrefix,
  onToggle,
}: {
  task: MeTaskItem;
  testIDPrefix: string;
  onToggle?: (id: string, done: boolean) => void;
}) {
  const { t } = useI18n();
  const label = t(task.done ? "mobile.staff.me.tasks.markOpen" : "mobile.staff.me.tasks.markDone", {
    title: task.title,
  });
  const body = (
    <>
      <Icon
        as={task.done ? CircleCheck : Circle}
        size={24}
        color={task.done ? "success" : "muted"}
      />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.4}
          className={`font-body-semibold text-base ${
            task.done ? "text-muted line-through" : "text-foreground"
          }`}
        >
          {task.title}
        </Text>
        {task.dueLabel ? (
          <Text maxFontSizeMultiplier={1.4} className="font-body text-sm text-muted">
            {t("mobile.staff.me.tasks.due", { when: task.dueLabel })}
          </Text>
        ) : null}
      </View>
    </>
  );
  const shell =
    "min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-2.5";
  if (!onToggle)
    return (
      <View testID={`${testIDPrefix}.${task.id}`} className={shell}>
        {body}
      </View>
    );
  return (
    <PressableScale
      testID={`${testIDPrefix}.${task.id}`}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: task.done }}
      onPress={() => {
        void Haptics.selectionAsync();
        onToggle(task.id, !task.done);
      }}
      className={shell}
    >
      {body}
    </PressableScale>
  );
}

/**
 * "Your tasks" (board MobileStaffMe frame 8): the open count counting up once over the member's
 * tasks, open ones first, each a row with a check and when it is due. With no tasks it says so
 * (frame 11, empty). Props-driven and not mounted anywhere yet: the server has no tasks for the
 * member (Operations and workforce has no read contract). `onToggle` is the caller's write; leave
 * it out for a read-only list. See the item's serverGaps.
 */
export function MeTasks({
  tasks,
  onToggle,
  index = 0,
}: {
  tasks: readonly MeTaskItem[];
  onToggle?: (id: string, done: boolean) => void;
  /** Position in the screen's arrival order. */
  index?: number;
}) {
  const { t } = useI18n();
  const open = tasks.filter((x) => !x.done);
  const ordered = [...open, ...tasks.filter((x) => x.done)];
  return (
    <Rise index={index}>
      <Section title={t("mobile.staff.me.tasks.title")}>
        {tasks.length === 0 ? (
          <Empty
            testID="staffMe.tasks.empty"
            compact
            icon={ClipboardCheck}
            title={t("mobile.staff.me.tasks.empty")}
            description={t("mobile.staff.me.tasks.emptyBody")}
          />
        ) : (
          <View className="gap-3" testID="staffMe.tasks">
            <View className="flex-row items-end gap-2 px-1">
              <CountUp
                value={open.length}
                className="text-4xl leading-10"
                testID="staffMe.tasks.open"
              />
              <Text className="mb-1 font-body text-sm text-muted">
                {t("mobile.staff.me.tasks.open")}
              </Text>
            </View>
            {ordered.map((x) => (
              <TaskRow key={x.id} task={x} testIDPrefix="staffMe.tasks.row" onToggle={onToggle} />
            ))}
          </View>
        )}
      </Section>
    </Rise>
  );
}

/**
 * A checklist (board MobileStaffMe frame 9): a ring that fills once to how many steps are done,
 * the fraction in its centre and in words, then the steps. The ring is never the only signal.
 * Props-driven and not mounted anywhere yet (no checklist contract for the member).
 */
export function MeChecklist({
  title,
  steps,
  onToggle,
  index = 0,
}: {
  title: string;
  steps: readonly MeTaskItem[];
  onToggle?: (id: string, done: boolean) => void;
  /** Position in the screen's arrival order. */
  index?: number;
}) {
  const { t } = useI18n();
  const colour = useToneColour();
  const done = steps.filter((s) => s.done).length;
  const percent = steps.length === 0 ? 0 : (done / steps.length) * 100;
  const progress = t("mobile.staff.me.checklist.progress", { done, total: steps.length });
  return (
    <Rise index={index}>
      <Section title={title}>
        <View className="gap-3" testID="staffMe.checklist">
          <View className="flex-row items-center gap-4 rounded-lg border border-border bg-surface p-4">
            <ProgressRing
              size={64}
              value={percent}
              color={colour}
              label={t("mobile.staff.me.checklist.ring")}
              valueHidden
              testID="staffMe.checklist.ring"
            >
              <Icon as={ListChecks} size={22} color="muted" />
            </ProgressRing>
            <Text className="min-w-0 flex-1 font-body-semibold text-base text-foreground">
              {progress}
            </Text>
          </View>
          {steps.map((s) => (
            <TaskRow
              key={s.id}
              task={s}
              testIDPrefix="staffMe.checklist.step"
              onToggle={onToggle}
            />
          ))}
        </View>
      </Section>
    </Rise>
  );
}
