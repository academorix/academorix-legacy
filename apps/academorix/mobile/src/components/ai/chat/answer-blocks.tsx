import type { AssistantBlock, AssistantBlockItem, AssistantGuide } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Button, Chip, useThemeColor } from "heroui-native";
import { AreaChart, BarChart, LineChart, Timeline, TrendChip } from "heroui-native-pro";
import {
  Calendar,
  ChevronRight,
  CreditCard,
  FileText,
  Globe,
  Minus,
  Receipt,
  TrendingDown,
  TrendingUp,
  User,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import { useMemo } from "react";
import { Linking, Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { AiMark } from "@/src/components/ui/ai-mark";
import { Icon } from "@/src/components/ui/icon";
import { ExternalMark } from "@/src/components/ui/external-mark";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { Card } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { handOffStudioInstruction } from "@/src/components/studio/studio-handoff";
import { ProcessedInNotice } from "@/src/components/video/processed-in-notice";
import { SampleResultNotice } from "@/src/components/video/sample-result-notice";
import { DataNum, Eyebrow } from "@/src/components/ui/typography";
import { dayLabel, formatNumber, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

import {
  blockRoute,
  groupBlocks,
  hasSampleBlock,
  kpiChange,
  processedInOfBlocks,
  studioProposalRoute,
  toolKey,
  type BlockRoute,
} from "./blocks-model";

/*
 * An answer's blocks on mobile (apps/academorix/help/src/internal/standards/ui.md "Assistant answers"): the fixed catalogue
 * the server resolved from this question's tool results — every number is the server's, never
 * the model's text. One wrapper, one piece per block type, over heroui-native / Native Pro:
 *
 *   kpi          Card + DataNum figures (consecutive figures share a row); a change is a Pro
 *                TrendChip in the neutral tone with an arrow and a printed sign
 *   trend        Pro LineChart / AreaChart / BarChart, time left → right in every language,
 *                with a spoken summary
 *   record_list  pressable rows that open the app's own screen (no route: plain rows)
 *   timeline     Pro Timeline
 *   action       a button that opens the app's own screen; nothing is written from here (a
 *                studio proposal opens the board with the instruction in the Studio AI panel)
 *   source       Chips naming the tools the answer used
 *   sample       the server's mark that the answer used the demo engine's video output: the
 *                "Sample result" notice first (apps/academorix/help/src/internal/standards/ui.md "Sample results")
 *   processed_in the server's mark that the answer used video output processed in the EU or the
 *                US: `ProcessedInNotice` beside it (apps/academorix/help/src/internal/standards/ui.md "Processing location")
 */

const KIND_ICON: Readonly<Record<string, LucideIcon>> = {
  team: Users,
  athlete: User,
  session: Calendar,
  event: Calendar,
  booking: Calendar,
  invoice: Receipt,
};

const when = (at: string | null | undefined) => (at ? `${dayLabel(at)} ${time(at)}` : null);

export function AnswerBlocks({
  blocks,
  onOpen,
  onGuide,
}: {
  blocks: readonly AssistantBlock[];
  /** Open an app screen (the sheet closes first). */
  onOpen: (route: BlockRoute) => void;
  /** Play an AI guide (plan §15) with the one guide player (the sheet closes first). */
  onGuide?: (guide: AssistantGuide) => void;
}) {
  const { t } = useI18n();
  const { groups, sources, pages } = groupBlocks(blocks);
  const sample = hasSampleBlock(blocks);
  const processedIn = processedInOfBlocks(blocks);
  if (!groups.length && !sources.length && !pages.length && !sample && !processedIn) return null;
  return (
    <View className="gap-3">
      <SampleResultNotice sample={sample} />
      <ProcessedInNotice processedIn={processedIn} />
      {groups.map((g, i) => {
        const b = g[0]!;
        // Each block arrives in order (Rise): the catalogue's pieces, one after the other.
        const piece = (() => {
          switch (b.kind) {
            case "kpi":
              return <KpiBlocks blocks={g} />;
            case "trend":
              return <TrendBlock block={b} />;
            case "record_list":
              return <RecordListBlock block={b} onOpen={onOpen} />;
            case "timeline":
              return <TimelineBlock block={b} />;
            case "action":
              return <ActionBlock block={b} onOpen={onOpen} />;
            case "guide":
              return b.guide && onGuide ? (
                <GuideBlock guide={b.guide} onStart={() => onGuide(b.guide!)} />
              ) : null;
            default:
              return null;
          }
        })();
        return piece ? (
          <Rise key={i} index={i}>
            {piece}
          </Rise>
        ) : null;
      })}
      {sources.length ? (
        <View
          accessible
          accessibilityLabel={`${t("mobile.ai.blocks.sources")}: ${sources.map((s) => t(toolKey(s))).join(", ")}`}
          className="flex-row flex-wrap items-center gap-1.5"
        >
          <Text className="font-body text-xs text-muted">{t("mobile.ai.blocks.sources")}</Text>
          {sources.map((name) => (
            <Chip key={name} size="sm" variant="secondary">
              <Icon as={FileText} size={12} color="muted" />
              <Chip.Label className="font-body text-xs">{t(toolKey(name))}</Chip.Label>
            </Chip>
          ))}
        </View>
      ) : null}
      {pages.length ? (
        <View className="flex-row flex-wrap items-center gap-1.5">
          <Text className="font-body text-xs text-muted">{t("mobile.ai.blocks.sources")}</Text>
          {pages.map((p) => (
            <PressableScale
              key={p.url}
              accessibilityRole="link"
              accessibilityLabel={t("mobile.ai.web.source", { label: p.label })}
              testID="ai-source-web"
              className="min-h-11 justify-center"
              hitSlop={8}
              onPress={() => void Linking.openURL(p.url)}
            >
              <Chip size="sm" variant="secondary">
                <Icon as={Globe} size={12} color="muted" />
                <Chip.Label className="font-body text-xs">{p.label}</Chip.Label>
                <ExternalMark size={12} />
              </Chip>
            </PressableScale>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Figures. Percent values are 0–100; a change is neutral in tone, its arrow and sign say which way. */
function KpiBlocks({ blocks }: { blocks: readonly AssistantBlock[] }) {
  const { t } = useI18n();
  const show = (b: AssistantBlock, v: number) =>
    b.unit === "percent"
      ? formatNumber(v / 100, { style: "percent", maximumFractionDigits: 1 })
      : b.unit === "minutes"
        ? t("mobile.ai.blocks.minutes", { value: formatNumber(v) })
        : formatNumber(v);
  return (
    <View accessibilityLabel={t("mobile.ai.blocks.figures")} className="flex-row flex-wrap gap-2">
      {blocks.map((b, i) => {
        const value = b.money
          ? formatMoney(b.money)
          : b.value !== undefined
            ? show(b, b.value)
            : null;
        if (value === null) return null;
        const change = b.money ? null : kpiChange(b.delta);
        const changeText = change
          ? b.unit === "percent"
            ? formatNumber(change.delta / 100, {
                style: "percent",
                maximumFractionDigits: 1,
                signDisplay: "exceptZero",
              })
            : formatNumber(change.delta, { signDisplay: "exceptZero" })
          : null;
        const label = b.label ?? "";
        const spoken = [
          `${label}: ${value}`,
          changeText ? t("mobile.ai.blocks.change", { delta: changeText }) : null,
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <Card key={i} className="min-w-[46%] flex-1">
            <View accessible accessibilityLabel={spoken} className="gap-1">
              <Eyebrow>{label}</Eyebrow>
              <View className="flex-row flex-wrap items-center gap-2">
                <DataNum className="text-2xl">{value}</DataNum>
                {change && changeText ? (
                  <TrendChip trend="neutral">
                    <TrendChip.Indicator>
                      {change.direction === "up" ? (
                        <TrendingUp />
                      ) : change.direction === "down" ? (
                        <TrendingDown />
                      ) : (
                        <Minus />
                      )}
                    </TrendChip.Indicator>
                    <TrendChip.Value>{changeText}</TrendChip.Value>
                  </TrendChip>
                ) : null}
              </View>
            </View>
          </Card>
        );
      })}
    </View>
  );
}

// victory draws axes in physical coordinates; the chart shows none (the summary carries the scale).
const NO_X_AXIS = { tickValues: [], lineWidth: 0 };
const NO_Y_AXIS = [{ tickValues: [], lineWidth: 0 }];

/** A series over time; the spoken summary is the chart's accessible name. */
function TrendBlock({ block }: { block: AssistantBlock }) {
  const { t } = useI18n();
  const [muted] = useThemeColor(["muted"]);
  const mark = useCSSVariable("--color-mark");
  const color = typeof mark === "string" ? mark : muted;
  const data = useMemo(() => (block.series ?? []).map((p, i) => ({ i, y: p.y })), [block.series]);
  const series = block.series ?? [];
  if (series.length < 2) return null;
  const label = block.label ?? "";
  const ys = series.map((p) => p.y);
  const domain = { y: [Math.min(0, ...ys), Math.max(1, ...ys)] as [number, number] };
  const summary = t("mobile.ai.blocks.trend", {
    label,
    count: series.length,
    first: formatNumber(series[0]!.y),
    last: formatNumber(series.at(-1)!.y),
  });
  const common = {
    data,
    xKey: "i" as const,
    yKeys: ["y" as const],
    domain,
    xAxis: NO_X_AXIS,
    yAxis: NO_Y_AXIS,
    domainPadding: { top: 6, bottom: 4, left: 8, right: 8 },
    animation: "disable-all" as const,
    wrapperClassName: "h-full",
  };
  // rtl-physical: a time series — oldest on the left, newest on the right, as in any chart.
  return (
    <Card className="gap-2">
      <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={summary}
        style={{ height: 140 }}
      >
        {block.chart === "bar" ? (
          <BarChart {...common}>
            {({ points, chartBounds }) => (
              <BarChart.Bar
                points={points.y}
                chartBounds={chartBounds}
                color={color}
                innerPadding={0.3}
                roundedCorners={{ topLeft: 3, topRight: 3 }}
              />
            )}
          </BarChart>
        ) : block.chart === "area" ? (
          <AreaChart {...common}>
            {({ points, chartBounds }) => (
              <>
                <AreaChart.Area points={points.y} y0={chartBounds.bottom} color={color} />
                <LineChart.Line points={points.y} color={color} strokeWidth={2} />
              </>
            )}
          </AreaChart>
        ) : (
          <LineChart {...common}>
            {({ points }) => (
              <LineChart.Line points={points.y} color={color} strokeWidth={2} curveType="linear" />
            )}
          </LineChart>
        )}
      </View>
    </Card>
  );
}

/** Records the answer is about: one row each, opening the app's screen where there is one. */
function RecordListBlock({
  block,
  onOpen,
}: {
  block: AssistantBlock;
  onOpen: (route: BlockRoute) => void;
}) {
  const { t } = useI18n();
  const items = block.items ?? [];
  if (!items.length) return null;
  return (
    <View className="gap-2">
      {block.title ? (
        <Text accessibilityRole="header" className="font-body-semibold text-sm text-foreground">
          {block.title}
        </Text>
      ) : null}
      {items.map((it) => (
        <RecordRow key={`${it.kind}:${it.id}:${it.label}`} item={it} onOpen={onOpen} t={t} />
      ))}
    </View>
  );
}

function RecordRow({
  item,
  onOpen,
  t,
}: {
  item: AssistantBlockItem;
  onOpen: (route: BlockRoute) => void;
  t: ReturnType<typeof useI18n>["t"];
}) {
  const route = blockRoute(item);
  const sub = [item.sub, when(item.at)].filter(Boolean).join(" · ");
  // A row that opens a screen is one target (StripeRow); the stripe is the academy's own accent
  // because the block carries no programme.
  return (
    <StripeRow
      testID={`ai-record-${item.kind}`}
      title={item.label}
      {...(sub ? { subtitle: sub } : {})}
      leading={<Icon as={KIND_ICON[item.kind] ?? FileText} size={18} color="muted" />}
      trailing={route ? <Icon as={ChevronRight} mirror size={16} color="muted" /> : undefined}
      {...(route
        ? {
            onPress: () => onOpen(route),
            accessibilityLabel: t("mobile.ai.blocks.open", { label: item.label }),
            ...(sub ? { accessibilityHint: sub } : {}),
          }
        : {})}
    />
  );
}

/** Dated items, oldest first as the server sent them. */
function TimelineBlock({ block }: { block: AssistantBlock }) {
  const items = block.items ?? [];
  if (!items.length) return null;
  return (
    <View className="gap-2">
      {block.title ? (
        <Text accessibilityRole="header" className="font-body-semibold text-sm text-foreground">
          {block.title}
        </Text>
      ) : null}
      <Timeline accessibilityRole="list" density="compact" animation="disable-all">
        {items.map((it, i) => {
          const at = when(it.at);
          return (
            <Timeline.Item
              key={`${i}:${it.label}`}
              status="default"
              accessible
              accessibilityLabel={at ? `${it.label}, ${at}` : it.label}
            >
              <Timeline.Rail>
                <Timeline.Marker>
                  <Icon as={KIND_ICON[it.kind] ?? Calendar} size={12} color="muted" />
                </Timeline.Marker>
                <Timeline.Connector />
              </Timeline.Rail>
              <Timeline.Content>
                <Timeline.Title className="font-body-semibold text-sm text-foreground">
                  {it.label}
                </Timeline.Title>
                {at ? <Text className="font-body text-xs text-muted">{at}</Text> : null}
              </Timeline.Content>
            </Timeline.Item>
          );
        })}
      </Timeline>
    </View>
  );
}

/** A next step: opens the app's own screen, where the person acts (and confirms) as usual. */
function ActionBlock({
  block,
  onOpen,
}: {
  block: AssistantBlock;
  onOpen: (route: BlockRoute) => void;
}) {
  const { t } = useI18n();
  const a = block.action;
  if (!a) return null;
  if (a.kind === "pay_invoice") {
    const route = blockRoute({ kind: "invoice", id: a.invoiceId });
    if (!route) return null;
    const label = t("mobile.ai.blocks.payInvoice", {
      number: a.number,
      amount: formatMoney(a.amountDue),
    });
    return (
      <Button
        size="sm"
        variant="secondary"
        accessibilityLabel={label}
        accessibilityHint={t("mobile.ai.sheet.payInvoiceHint")}
        testID="ai-block-pay-invoice"
        className="min-h-11 self-start"
        onPress={() => onOpen(route)}
      >
        <Icon as={CreditCard} size={16} />
        <Button.Label className="font-body-semibold">{label}</Button.Label>
      </Button>
    );
  }
  if (a.kind === "studio_proposal") {
    // Item 13: opens the board with the instruction in the Studio AI panel; the coach sends it,
    // previews and applies there. Nothing is sent from here.
    const route = studioProposalRoute(a.record, a.instruction);
    if (!route) return null;
    const board = a.record.id;
    const instruction = a.instruction;
    const label = t("mobile.ai.studio.open", { label: a.record.label });
    return (
      <Button
        size="sm"
        variant="secondary"
        accessibilityLabel={label}
        accessibilityHint={t("mobile.ai.studio.openHint")}
        testID="ai-block-studio"
        className="min-h-11 self-start"
        onPress={() => {
          // In memory, never in the route: only this hand-off is labelled "from the assistant".
          handOffStudioInstruction(board, instruction);
          onOpen(route);
        }}
      >
        <AiMark size={16} />
        <Button.Label className="font-body-semibold">{label}</Button.Label>
      </Button>
    );
  }
  const route = blockRoute(a.record);
  if (!route) return null;
  const label = t("mobile.ai.blocks.open", { label: a.record.label });
  return (
    <Button
      size="sm"
      variant="secondary"
      accessibilityLabel={label}
      testID="ai-block-open"
      className="min-h-11 self-start"
      onPress={() => onOpen(route)}
    >
      <Icon as={ChevronRight} mirror size={16} />
      <Button.Label className="font-body-semibold">{label}</Button.Label>
    </Button>
  );
}

/** An AI guide: its steps and Start guide (the guide player shows each step; it never presses). */
function GuideBlock({ guide, onStart }: { guide: AssistantGuide; onStart: () => void }) {
  const { t } = useI18n();
  return (
    <Card className="gap-2">
      <Text accessibilityRole="header" className="font-body-semibold text-sm text-foreground">
        {guide.title}
      </Text>
      {guide.steps.map((s, i) => (
        <Text key={i} className="font-body text-sm text-muted">
          {`${i + 1}. ${
            s.text ||
            (s.route ? t.dynamic(`assistant.ui.route.${s.route}`, s.route) : "") ||
            (s.labelKey ? t.dynamic(s.labelKey, "") : "")
          }${s.kind === "wait_for_action" ? ` ${t("mobile.guides.youPress")}` : ""}`}
        </Text>
      ))}
      <Button
        accessibilityLabel={t("mobile.guides.start")}
        testID="ai-guide-start"
        size="sm"
        className="min-h-11"
        onPress={onStart}
      >
        <AiMark size={14} />
        <Button.Label>{t("mobile.guides.start")}</Button.Label>
      </Button>
    </Card>
  );
}
