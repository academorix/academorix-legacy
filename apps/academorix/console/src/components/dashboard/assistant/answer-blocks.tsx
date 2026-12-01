import {
  isApiError,
  type AssistantBlock,
  type AssistantBlockItem,
  type AssistantGuide,
  type AssistantMessageDraft,
} from "@academorix/api";
import { useHasVideoPlayer } from "@/functions/video-seek.function";
import { blocksHaveVideoTimes, rowVideoTimes } from "./video-times";
import { ClockText, ClockValue, VideoJumpHint } from "./video-times-view";
import { useSaveGuide } from "@academorix/api/react";
import { isRecordType } from "@academorix/domain";
import {
  ArrowRight,
  Calendar,
  CreditCard,
  FileText,
  Globe,
  ListUl,
  Pencil,
  Person,
  Persons,
  Receipt,
} from "@gravity-ui/icons";
import { ChatSource } from "@heroui-pro/react/chat-source";
import { ItemCard } from "@heroui-pro/react/item-card";
import { Button, Chip, Label, TextArea, TextField, Input } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { useId, useState, type ComponentType, type SVGProps } from "react";
import { Link } from "react-router";

import { BarsChart, TrendChart } from "@/components/dashboard/analytics/charts";
import { KpiStrip } from "@/components/dashboard/analytics/kpi-strip";
import { MetricKpi } from "@/components/dashboard/analytics/metric-kpi";
import { formatDateTime } from "@/components/dashboard/datetime";
import { ActivityTimeline } from "@/components/platform/activity-timeline";
import { recordHref } from "@/components/platform/records/record-links";
import { handOffStudioInstruction } from "@/components/studio/studio-handoff";
import { useI18n, useT } from "@/components/i18n/i18n";

import { toolKey } from "./tool-names";
import { AiMark } from "@/components/platform/ai-mark";
import { AiAction } from "@/components/platform/ai-action";
import { notify } from "@/components/platform/notify";
import { startGuide } from "@/components/walkthroughs/guide-host";
import { AiDraftLabel } from "@/components/platform/ai-draft-label";
import { ProcessedInNotice } from "@/components/dashboard/video/processed-in-notice";
import { SampleResultNotice } from "@/components/dashboard/video/sample-result-notice";
import {
  handOffAnnouncementDraft,
  prefillFromDraft,
} from "@/components/dashboard/notifications/announcement-handoff";

/*
 * An answer's blocks (apps/academorix/help/src/internal/standards/ui.md "Assistant answers"): the fixed catalogue the server
 * resolved from this question's tool results — every number is the server's, never the model's
 * text. One wrapper per block type, each over the console's existing kit:
 *
 *   kpi          KpiStrip + MetricKpi (consecutive figures share one strip)
 *   trend        TrendChart (line / area) or BarsChart, time left → right in every language
 *   record_list  HeroUI Pro ItemCards, each a link through recordHref (unknown kinds: no link)
 *   timeline     ActivityTimeline
 *   action       a button that opens the app's own screen; nothing is written from here (a
 *                studio proposal opens the board with the instruction in the Studio AI box)
 *   source       HeroUI Pro ChatSource chips naming the tools the answer used
 *   message_draft  a message the AI wrote (ACA-2434): title and body with the suggested audience
 *                and channels, the AI draft label, Edit (in place) and Use (the announcement
 *                composer opens prefilled); nothing is sent from here
 *   sample       the server's mark that the answer used the demo engine's video output: the
 *                "Sample result" notice first, over the whole answer (apps/academorix/help/src/internal/standards/ui.md
 *                "Sample results"); never worked out here
 *   processed_in the server's mark that the answer used video output processed in the EU or the
 *                US: `ProcessedInNotice` beside the sample notice (apps/academorix/help/src/internal/standards/ui.md
 *                "Processing location"); never worked out here
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const KIND_ICON: Readonly<Record<string, Icon>> = {
  team: Persons,
  athlete: Person,
  session: Calendar,
  invoice: Receipt,
  booking: Calendar,
  event: Calendar,
};

/** Where a block's record opens in the console, or null (a booking, an event, a tool). */
export function blockHref(item: Pick<AssistantBlockItem, "kind" | "id">): string | null {
  return item.id && isRecordType(item.kind) ? recordHref(item.kind, item.id) : null;
}

export function AnswerBlocks({
  blocks,
  onOpen,
  canSaveGuides = false,
}: {
  blocks: readonly AssistantBlock[];
  /** Open an app screen (the panel closes on small screens first). */
  onOpen: (href: string) => void;
  /** The server says this person manages the academy's AI (curators save guides; re-checked). */
  canSaveGuides?: boolean;
}) {
  const t = useT();
  // Consecutive figures share one strip; everything else keeps its order. Sources go last; the
  // sample notice goes first, the processing notice beside it.
  const sample = blocks.some((x) => x.kind === "sample");
  const processedIn = blocks.find((x) => x.kind === "processed_in")?.processedIn;
  const groups: AssistantBlock[][] = [];
  const notices = new Set<AssistantBlock["kind"]>(["source", "sample", "processed_in"]);
  for (const b of blocks.filter((x) => !notices.has(x.kind))) {
    const last = groups.at(-1);
    if (b.kind === "kpi" && last?.[0]?.kind === "kpi") last.push(b);
    else groups.push([b]);
  }
  const sources = blocks.filter((x) => x.kind === "source").flatMap((x) => x.items ?? []);
  if (!groups.length && !sources.length && !sample && !processedIn) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="assistant-blocks">
      <SampleResultNotice sample={sample} />
      <ProcessedInNotice processedIn={processedIn} />
      {groups.map((g, i) => {
        const b = g[0]!;
        switch (b.kind) {
          case "kpi":
            return <KpiBlocks key={i} blocks={g} />;
          case "trend":
            return <TrendBlock key={i} block={b} />;
          case "record_list":
            return <RecordListBlock key={i} block={b} />;
          case "timeline":
            return <TimelineBlock key={i} block={b} onOpen={onOpen} />;
          case "action":
            return <ActionBlock key={i} block={b} onOpen={onOpen} />;
          case "guide":
            return b.guide ? <GuideBlock key={i} canSave={canSaveGuides} guide={b.guide} /> : null;
          case "message_draft":
            return b.draft ? <DraftBlock key={i} draft={b.draft} onOpen={onOpen} /> : null;
          default:
            return null;
        }
      })}
      <VideoJumpHint present={blocksHaveVideoTimes(blocks)} />
      {sources.length ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="type-small text-muted">{t("console.assistant.blocks.sources")}</span>
          <SourceBlock items={sources} />
        </div>
      ) : null}
    </div>
  );
}

/** Figures. Percent values are 0–100 (`ratePercent`); a change is neutral in colour, its arrow says which way. */
function KpiBlocks({ blocks }: { blocks: readonly AssistantBlock[] }) {
  const t = useT();
  const { format } = useI18n();
  return (
    <KpiStrip className="rounded-surface" label={t("console.assistant.blocks.figures")}>
      {blocks.map((b, i) => {
        const label = b.label ?? "";
        if (b.money)
          return (
            <MetricKpi
              key={i}
              currency={b.money.currency}
              display={format.money(b.money)}
              kind="money"
              label={label}
              value={b.money.amountMinor}
            />
          );
        const v = b.value ?? null;
        const percent = b.unit === "percent";
        const scaled = v === null ? null : percent ? v / 100 : v;
        const previous =
          v === null || b.delta === undefined
            ? undefined
            : percent
              ? (v - b.delta) / 100
              : v - b.delta;
        return (
          <MetricKpi
            key={i}
            display={
              b.unit === "minutes" && v !== null
                ? t("console.assistant.blocks.minutes", { value: format.number(v) })
                : undefined
            }
            goodWhen="neither"
            kind={percent ? "percent" : "count"}
            label={label}
            previous={previous}
            value={scaled}
          />
        );
      })}
    </KpiStrip>
  );
}

/** A series over time; the figure's summary is the chart's accessible name. */
function TrendBlock({ block }: { block: AssistantBlock }) {
  const t = useT();
  const { format } = useI18n();
  const series = block.series ?? [];
  if (series.length < 2) return null;
  const label = block.label ?? "";
  const data = series.map((p) => ({ x: p.x, y: p.y }));
  const summary = t("console.assistant.blocks.trend", {
    label,
    count: series.length,
    first: format.number(series[0]!.y),
    last: format.number(series.at(-1)!.y),
  });
  const line = [{ key: "y", label }];
  return (
    <figure
      aria-label={summary}
      className="m-0 flex flex-col gap-2 rounded-surface bg-surface p-3"
      role="img"
    >
      <figcaption className="type-small font-medium">{label}</figcaption>
      <div aria-hidden inert>
        {block.chart === "bar" ? (
          <BarsChart data={data} height={160} series={line} x="x" />
        ) : (
          <TrendChart data={data} height={160} series={line} x="x" />
        )}
      </div>
    </figure>
  );
}

/** Records the answer is about: one card each, a link where the console has a page for it. */
function RecordListBlock({ block }: { block: AssistantBlock }) {
  const t = useT();
  const jump = useHasVideoPlayer();
  const items = block.items ?? [];
  if (!items.length) return null;
  return (
    <section aria-label={block.title} className="flex flex-col gap-2">
      {block.title ? <h4 className="type-small m-0 font-semibold">{block.title}</h4> : null}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {items.map((it) => {
          const href = blockHref(it);
          const KindIcon = KIND_ICON[it.kind] ?? FileText;
          // A match-video time in a row (the Assistant's answer about a match) jumps the player.
          const video = rowVideoTimes(it);
          return (
            <li key={`${it.kind}:${it.id}:${it.label}`}>
              <ItemCard className="relative" variant="secondary">
                <ItemCard.Icon>
                  <KindIcon aria-hidden className="size-4" />
                </ItemCard.Icon>
                <ItemCard.Content>
                  <ItemCard.Title>
                    {video.label ? <ClockText jump={jump} text={it.label} /> : it.label}
                  </ItemCard.Title>
                  {it.sub || it.at ? (
                    <ItemCard.Description>
                      {it.sub ? video.sub ? <ClockText jump={jump} text={it.sub} /> : it.sub : null}
                      {it.sub && it.at ? " · " : null}
                      {video.at ? (
                        <ClockValue jump={jump} time={video.at} />
                      ) : it.at ? (
                        formatDateTime(it.at)
                      ) : null}
                    </ItemCard.Description>
                  ) : null}
                </ItemCard.Content>
                {href ? (
                  <ItemCard.Action>
                    <ArrowRight aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
                    <Link
                      aria-label={t("console.assistant.blocks.open", { label: it.label })}
                      className="absolute inset-0 rounded-control outline-none focus-visible:ring-2 focus-visible:ring-focus"
                      to={href}
                    />
                  </ItemCard.Action>
                ) : null}
              </ItemCard>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Dated items, oldest first as the server sent them. */
function TimelineBlock({
  block,
  onOpen,
}: {
  block: AssistantBlock;
  onOpen: (href: string) => void;
}) {
  const t = useT();
  const items = block.items ?? [];
  if (!items.length) return null;
  return (
    <section aria-label={block.title} className="flex flex-col gap-2">
      {block.title ? <h4 className="type-small m-0 font-semibold">{block.title}</h4> : null}
      <ActivityTimeline
        entries={items.map((it, i) => {
          const href = blockHref(it);
          const KindIcon = KIND_ICON[it.kind] ?? ListUl;
          return {
            id: `${i}`,
            icon: <KindIcon className="size-3.5" />,
            title: it.label,
            meta: it.at ? formatDateTime(it.at) : undefined,
            ...(href
              ? {
                  onPress: () => onOpen(href),
                  pressLabel: t("console.assistant.blocks.open", { label: it.label }),
                }
              : {}),
          };
        })}
        label={block.title ?? t("console.assistant.blocks.figures")}
      />
    </section>
  );
}

/** A next step: opens the app's own screen, where the person acts (and confirms) as usual. */
function ActionBlock({ block, onOpen }: { block: AssistantBlock; onOpen: (href: string) => void }) {
  const t = useT();
  const { format } = useI18n();
  const hintId = useId();
  const a = block.action;
  if (!a) return null;
  if (a.kind === "pay_invoice") {
    const href = recordHref("invoice", a.invoiceId);
    return (
      <Button
        className="min-h-11 w-fit gap-1.5 sm:min-h-9"
        size="sm"
        variant="secondary"
        onPress={() => onOpen(href)}
      >
        <CreditCard aria-hidden className="size-4" />
        {t("console.assistant.blocks.payInvoice", {
          number: a.number,
          amount: format.money(a.amountDue),
        })}
      </Button>
    );
  }
  if (a.kind === "studio_proposal") {
    // Item 13: opens the board with the instruction in the Studio AI box. The editor runs the
    // proposal on the board on screen; the coach previews and applies there (never sent here).
    const href = studioProposalHref(a.record, a.instruction);
    if (!href) return null;
    const board = a.record.id;
    const instruction = a.instruction;
    return (
      <div className="flex flex-col gap-1">
        <Button
          aria-describedby={hintId}
          className="min-h-11 w-fit gap-1.5 sm:min-h-9"
          size="sm"
          variant="secondary"
          onPress={() => {
            // In memory, never in the URL: only this hand-off is labelled "from the assistant".
            handOffStudioInstruction(board, instruction);
            onOpen(href);
          }}
        >
          <AiMark size={16} />
          {t("console.assistant.studio.open", { label: a.record.label })}
        </Button>
        <p className="type-small text-muted" id={hintId}>
          {t("console.assistant.studio.hint")}
        </p>
      </div>
    );
  }
  const href = blockHref(a.record);
  if (!href) return null;
  return (
    <Button
      className="min-h-11 w-fit gap-1.5 sm:min-h-9"
      size="sm"
      variant="secondary"
      onPress={() => onOpen(href)}
    >
      <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
      {t("console.assistant.blocks.open", { label: a.record.label })}
    </Button>
  );
}

/** The longest instruction Studio AI takes (the server already cut it to this). */
const STUDIO_INSTRUCTION_MAX = 500;

/**
 * Where a studio proposal opens: the board in Coach Studio. The instruction goes with it in
 * memory (studio-handoff.ts), never in the URL, so a crafted link can't pass as the assistant's.
 * Null for anything but a board or without an instruction.
 */
export function studioProposalHref(
  record: Pick<AssistantBlockItem, "kind" | "id">,
  instruction: string,
): string | null {
  if (record.kind !== "board" || !record.id) return null;
  return instruction.trim().slice(0, STUDIO_INSTRUCTION_MAX)
    ? recordHref("board", record.id)
    : null;
}

/**
 * Where the answer came from: the tools it used, by localised name (never a link out), or — for
 * a web answer (item 11) — the web pages it cites, each opening in a new tab.
 */
function SourceBlock({ items }: { items: readonly AssistantBlockItem[] }) {
  const t = useT();
  const pages = items.filter((it) => it.kind === "web" && /^https?:\/\//i.test(it.id));
  const names = [
    ...new Set(items.filter((it) => it.kind !== "web").map((it) => it.id || it.label)),
  ];
  return (
    <>
      {pages.map((p) => (
        <ChatSource key={p.id} href={p.id} sourceType="url" title={p.label}>
          <ChatSource.Trigger
            aria-label={t("console.assistant.web.source", { label: p.label })}
            href={p.id}
            rel="noopener noreferrer"
            target="_blank"
          >
            <ChatSource.Icon>
              <Globe aria-hidden className="size-3.5" />
            </ChatSource.Icon>
            <ChatSource.Title>{p.label}</ChatSource.Title>
          </ChatSource.Trigger>
        </ChatSource>
      ))}
      {names.map((name) => {
        const title = t(toolKey(name));
        return (
          <ChatSource key={name} sourceType="document" title={title}>
            <ChatSource.Trigger>
              <ChatSource.Icon>
                <FileText aria-hidden className="size-3.5" />
              </ChatSource.Icon>
              <ChatSource.Title>{title}</ChatSource.Title>
            </ChatSource.Trigger>
          </ChatSource>
        );
      })}
    </>
  );
}

/**
 * An AI guide (plan §15, `ai.guides`): its steps, Start guide (the one guide player plays it; it
 * never presses anything) and, for the academy's curators, Save as walkthrough (the server checks
 * the curator's permission and every anchor; a refusal is a toast).
 */
function GuideBlock({ guide, canSave }: { guide: AssistantGuide; canSave: boolean }) {
  const t = useT();
  const save = useSaveGuide();
  return (
    <section
      aria-label={t("console.guides.block.label", { title: guide.title })}
      className="flex flex-col gap-2 rounded-surface border border-separator p-3"
      data-testid="assistant-guide"
    >
      <h3 className="type-small font-semibold">{guide.title}</h3>
      <ol className="m-0 flex list-decimal flex-col gap-1 ps-5">
        {guide.steps.map((s, i) => (
          <li key={i} className="type-small text-muted">
            {s.text ||
              (s.route ? t.dynamic(`assistant.ui.route.${s.route}`, s.route) : "") ||
              (s.labelKey ? t.dynamic(s.labelKey, "") : "")}
            {s.kind === "wait_for_action" ? (
              <span className="ms-1 font-medium text-foreground">
                {t("console.guides.block.youPress")}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <AiAction action={t("console.guides.block.start")} onPress={() => startGuide(guide)} />
        {canSave ? (
          <Button
            className="min-h-11 sm:min-h-8"
            isDisabled={save.isPending || save.isSuccess}
            size="sm"
            variant="ghost"
            onPress={() =>
              save.mutate(
                { app: "console", guide },
                {
                  onSuccess: () => notify.success(t("console.guides.block.saved")),
                  onError: (e) =>
                    isApiError(e)
                      ? notify.apiError(e)
                      : notify.danger(t("console.guides.block.saveFailed")),
                },
              )
            }
          >
            {t("console.guides.block.save")}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

/** Where "Use" opens: the announcement composer (the person sends from there). */
export const ANNOUNCEMENT_COMPOSER_HREF = "/communication/announcements/new";

/**
 * A message the AI drafted (ACA-2434): the title and body as a card the person reads, edits in
 * place (Edit) and takes to the announcement composer (Use), with the audience and channels it
 * suggests. Labelled as an AI draft until edited; nothing is sent from the panel. Use shows only
 * to people the server lets create announcements (the composer re-checks; the server re-checks
 * the send).
 */
function DraftBlock({
  draft,
  onOpen,
}: {
  draft: AssistantMessageDraft;
  onOpen: (href: string) => void;
}) {
  const t = useT();
  const titleId = useId();
  const canSend = useCan({ resource: "announcements", action: "create" });
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const edited = title !== draft.title || body !== draft.body;
  const usable = title.trim().length > 0 && body.trim().length > 0;
  const use = () => {
    handOffAnnouncementDraft(
      prefillFromDraft({ title, body, audience: draft.audience, channels: draft.channels }),
    );
    onOpen(ANNOUNCEMENT_COMPOSER_HREF);
  };
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-surface border border-separator bg-surface p-3"
      data-testid="assistant-message-draft"
    >
      <p className="type-caption m-0 font-medium text-muted" id={titleId}>
        {t("console.assistant.draft.heading")}
      </p>
      {editing ? (
        <div className="flex flex-col gap-3">
          <TextField className="w-full" maxLength={120} value={title} onChange={setTitle}>
            <Label>{t("console.assistant.draft.title")}</Label>
            <Input />
          </TextField>
          <TextField className="w-full" maxLength={4000} value={body} onChange={setBody}>
            <Label>{t("console.assistant.draft.body")}</Label>
            <TextArea rows={8} />
          </TextField>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <h4 className="type-body m-0 font-semibold">{title}</h4>
          <p className="type-body m-0 whitespace-pre-line">{body}</p>
        </div>
      )}
      <dl className="m-0 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <dt className="type-small text-muted">{t("console.assistant.draft.audience")}</dt>
          {draft.audience.map((a) => (
            <dd key={a} className="m-0">
              <Chip size="sm" variant="soft">
                {t(`console.assistant.draft.persona.${a}`)}
              </Chip>
            </dd>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <dt className="type-small text-muted">{t("console.assistant.draft.channels")}</dt>
          {(["in_app", ...draft.channels] as const).map((c) => (
            <dd key={c} className="m-0">
              <Chip size="sm" variant="soft">
                {t(`console.ops.notifications.channel.${c}`)}
              </Chip>
            </dd>
          ))}
        </div>
      </dl>
      {edited ? null : <AiDraftLabel />}
      <div className="flex flex-wrap items-center gap-2">
        {canSend.data?.can === false ? null : (
          <Button
            className="min-h-11 gap-1.5 sm:min-h-9"
            isDisabled={!usable}
            size="sm"
            onPress={use}
          >
            <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("console.assistant.draft.use")}
          </Button>
        )}
        <Button
          aria-pressed={editing}
          className="min-h-11 gap-1.5 sm:min-h-9"
          size="sm"
          variant="secondary"
          onPress={() => setEditing((e) => !e)}
        >
          <Pencil aria-hidden className="size-4" />
          {editing ? t("console.assistant.draft.done") : t("console.assistant.draft.edit")}
        </Button>
      </div>
      <p className="type-small m-0 text-muted">{t("console.assistant.draft.hint")}</p>
    </section>
  );
}
