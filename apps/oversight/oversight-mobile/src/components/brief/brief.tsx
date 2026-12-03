import type { DayBrief, DayBriefKind, DayBriefLine } from "@academorix/oversight-api";
import { useRouter } from "expo-router";
import { Separator, Surface, useThemeColor } from "heroui-native";
import {
  BellRing,
  CalendarCheck,
  ClipboardCheck,
  FileSearch,
  FolderOpen,
  Inbox,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react-native";
import { Fragment } from "react";
import { Pressable, Text, View } from "react-native";

import { ForwardChevron } from "@/src/components/icons/icons";
import { WordChip } from "@/src/components/work/work";
import { briefTarget, hasWebOnlyLines } from "@/src/functions/alerts.function";
import { isolate, useI18n } from "@/src/components/i18n/i18n";

/*
 * The day brief (M3, ACA-1331): the official's day in one read (`getDayBrief`), at the top of Today.
 * One line per kind with something in it, urgent first (a serious alert, an approval that runs out
 * today), each with its icon, its count in words and, when urgent, a word chip: colour is never the
 * only signal. Approvals and alerts open their own screens; visits are the list below; cases,
 * requests and evidence are worked on the web, and the brief says so.
 */

const KIND_ICON: Readonly<Record<DayBriefKind, LucideIcon>> = {
  visits: CalendarCheck,
  approvals: ClipboardCheck,
  alerts: BellRing,
  cases: FolderOpen,
  requests: Inbox,
  evidence: FileSearch,
};

function BriefLine({ line }: { line: DayBriefLine }) {
  const { t, td } = useI18n();
  const router = useRouter();
  const [muted, accent, danger] = useThemeColor(["muted", "accent-soft-foreground", "danger"]);
  const Icon = KIND_ICON[line.kind];
  const words = td(`oversight.mobile.brief.${line.kind}`, line.kind, { count: line.count });
  const urgent = line.urgent ? t("oversight.mobile.brief.urgent") : null;
  const target = briefTarget(line.kind);
  const opens = target === "/approvals" || target === "/alerts";
  const body = (
    <>
      <View className="size-9 items-center justify-center rounded-full bg-surface-secondary">
        <Icon color={line.urgent ? danger : accent} size={18} />
      </View>
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">{words}</Text>
        {urgent ? (
          <View className="flex-row">
            <WordChip icon={TriangleAlert} label={urgent} tone="danger" />
          </View>
        ) : null}
      </View>
      {opens ? <ForwardChevron color={muted} /> : null}
    </>
  );
  const label = urgent ? `${words}, ${urgent}` : words;
  if (!opens)
    return (
      <View
        accessible
        accessibilityLabel={label}
        className="min-h-14 flex-row items-center gap-3 px-4 py-3"
      >
        {body}
      </View>
    );
  return (
    <Pressable
      accessibilityHint={t(
        target === "/approvals"
          ? "oversight.mobile.brief.openApprovals"
          : "oversight.mobile.brief.openAlerts",
      )}
      accessibilityLabel={label}
      accessibilityRole="button"
      className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-default"
      onPress={() => router.push(target)}
    >
      {body}
    </Pressable>
  );
}

/** The brief's card. `null` while it loads; a failed read says so in one line. */
export function DayBriefCard({
  brief,
  failed,
  isInspector,
}: {
  brief: DayBrief | undefined;
  failed: boolean;
  isInspector: boolean;
}) {
  const { t, text, format } = useI18n();
  if (failed)
    return (
      <Text accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
        {t("oversight.mobile.brief.failed")}
      </Text>
    );
  if (!brief) return null;
  // The visits line is the list below for an inspector: the brief says what is next instead.
  const lines = brief.lines.filter((l) => !(isInspector && l.kind === "visits"));
  const next = brief.visits?.next ?? null;
  return (
    <Surface className="gap-0 p-0" variant="default">
      <View accessible className="gap-1 px-4 pb-2 pt-4">
        <Text accessibilityRole="header" className="font-heading text-lg text-foreground">
          {t("oversight.mobile.brief.title", {
            date: format.date(brief.date, { weekday: "long", day: "numeric", month: "long" }),
          })}
        </Text>
        {next ? (
          <Text className="font-body text-sm text-muted">
            {t("oversight.mobile.brief.next", {
              academy: text(next.academy.name),
              time: isolate(next.time),
            })}
          </Text>
        ) : null}
      </View>
      {lines.length === 0 ? (
        <Text className="px-4 pb-4 font-body text-sm text-muted">
          {t("oversight.mobile.brief.nothing")}
        </Text>
      ) : (
        lines.map((line) => (
          <Fragment key={line.kind}>
            <Separator />
            <BriefLine line={line} />
          </Fragment>
        ))
      )}
      {hasWebOnlyLines(lines) ? (
        <>
          <Separator />
          <Text className="px-4 py-3 font-body text-xs text-muted">
            {t("oversight.mobile.brief.onTheWeb")}
          </Text>
        </>
      ) : null}
    </Surface>
  );
}
