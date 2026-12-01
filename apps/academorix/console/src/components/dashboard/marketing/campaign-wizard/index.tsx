import type { CampaignDetail, CampaignKind, TestSendResult } from "@academorix/api";
import {
  useAudiences,
  useCampaign,
  useCreateCampaign,
  useMarketingAudiencePreview,
  useMarketingSettings,
  useMarketingTemplates,
  useScheduleCampaign,
  useTestSendCampaign,
  useUpdateCampaign,
} from "@academorix/api/react";
import {
  campaignEditable,
  emptyAudience,
  MAX_SINGLE_SEND_RECIPIENTS,
  sendTimes,
  validateContent,
  validateSchedule,
  type AbTest,
  type AbVariantKey,
  type AudienceFilters,
  type CampaignSchedule,
  type Id,
  type MarketingChannel,
  type MarketingContent,
  type MarketingLocale,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";
import { Button, Card, Input, Label, TextField } from "@heroui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";

import { useI18n, useT } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";

import { ProgressTabs, type ProgressStep } from "#components/dashboard/drawer/index";
import { EnumCombobox } from "#components/dashboard/pickers/index";
import { ErrorNote, PageHeader, RowsSkeleton } from "#components/dashboard/ui";
import { ContentEditor } from "../content-editor";
import {
  useChannelList,
  useErrorText,
  useFormatDateTime,
  useFormatNumber,
  useMarketingPolicy,
  useTrackCampaign,
} from "../shared";
import { AbTestStep, abTestOk } from "./ab-test-step";
import { CampaignResultsPanel } from "./results";
import {
  AudienceStep,
  ChannelsStep,
  ConfirmSummary,
  ScheduleStep,
  TestSendPanel,
  useChannelAvailability,
  ValidationPanel,
} from "./steps";
import { campaignChecks, canSend } from "./validation";

/*
 * The campaign wizard (2.1): Audience → Channels → Content → Schedule → Confirm → Results.
 * A single send (2.9) skips the audience step: its audience is the household's guardians
 * (≤ 10, still consent-checked by the server). The campaign is saved as a draft when the
 * content step is left, then updated and scheduled with its `version` (optimistic
 * concurrency). Recipients, exclusions and the approval rule always come from the server.
 */

/** Router state for a single send started from a household (never in the URL). */
export interface SingleSendSeed {
  userIds: string[];
  /** The household's name, for the page title. */
  label: string;
}

type StepId =
  | "audience"
  | "channels"
  | "content"
  | "abTest"
  | "validation"
  | "schedule"
  | "confirm"
  | "results";

interface Draft {
  name: string;
  audienceMode: "saved" | "filters";
  audienceId: string | null;
  filters: AudienceFilters;
  channels: MarketingChannel[];
  templateId: string | null;
  content: MarketingContent;
  schedule: CampaignSchedule;
  /** A/B test (bulk only, row 2.74); null = none. */
  abTest: AbTest | null;
}

const EMPTY_CONTENT: MarketingContent = { default: {} };

/** /marketing/campaigns/new (optionally with a single-send seed in router state). */
export function NewCampaignRoute() {
  const location = useLocation();
  const seed = (location.state as { single?: SingleSendSeed } | null)?.single ?? null;
  return <CampaignWizard key={seed ? "single" : "bulk"} initial={null} single={seed} />;
}

/** /marketing/campaigns/:campaignId/edit — continue a draft (or one awaiting approval). */
export function EditCampaignRoute() {
  const { campaignId } = useParams();
  const t = useT();
  const q = useCampaign(campaignId as Id<"campaign">);
  if (q.isError)
    return (
      <Card>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <RowsSkeleton label={t("marketing.campaign.loading")} rows={6} />;
  if (!campaignEditable(q.data.state) || !q.data.can.edit)
    return <Navigate replace to={`/marketing/campaigns/${q.data.id}`} />;
  return <CampaignWizard key={q.data.id} initial={q.data} single={null} />;
}

function CampaignWizard({
  initial,
  single,
}: {
  initial: CampaignDetail | null;
  single: SingleSendSeed | null;
}) {
  const t = useT();
  const { locale: uiLocale } = useI18n();
  const navigate = useNavigate();
  const errorText = useErrorText();
  const track = useTrackCampaign();
  const channelList = useChannelList();
  const n = useFormatNumber();
  const policy = useMarketingPolicy();
  const when = useFormatDateTime(policy.timezone);
  const settings = useMarketingSettings();
  const { tenant } = useTenant();
  const audiences = useAudiences();
  const templates = useMarketingTemplates();
  const availability = useChannelAvailability();
  const create = useCreateCampaign();
  const update = useUpdateCampaign();
  const schedule = useScheduleCampaign();
  const testSend = useTestSendCampaign();

  const kind: CampaignKind = initial?.kind ?? (single ? "single" : "bulk");
  const singleFilters = useMemo<AudienceFilters | null>(
    () =>
      kind !== "single"
        ? null
        : single
          ? { ...emptyAudience(), userIds: single.userIds.slice(0, MAX_SINGLE_SEND_RECIPIENTS) }
          : (initial?.audience ?? emptyAudience()),
    [kind, single, initial],
  );

  const [draft, setDraft] = useState<Draft>(() => ({
    name:
      initial?.name ??
      (single
        ? t("marketing.wizard.singleName", { household: single.label })
        : t("marketing.wizard.defaultName", {
            date: new Intl.DateTimeFormat(uiLocale, { dateStyle: "medium" }).format(new Date()),
          })),
    audienceMode: initial?.audienceId ? "saved" : "filters",
    audienceId: initial?.audienceId ?? null,
    filters: initial?.audience ?? emptyAudience(),
    channels: [...(initial?.channels ?? ["email"])],
    templateId: initial?.templateId ?? null,
    content: initial?.content ?? EMPTY_CONTENT,
    schedule: initial?.schedule ?? { kind: "now" },
    abTest: initial?.abTest
      ? {
          variants: initial.abTest.variants,
          testPercent: initial.abTest.testPercent,
          metric: initial.abTest.metric,
          waitHours: initial.abTest.waitHours,
        }
      : null,
  }));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const [saved, setSaved] = useState<CampaignDetail | null>(initial);
  const savedPayload = useRef<string | null>(null);
  const [testLocale, setTestLocale] = useState<MarketingLocale>(uiLocale === "ar" ? "ar" : "en");
  const [testResult, setTestResult] = useState<TestSendResult | null>(null);
  const [testVariant, setTestVariant] = useState<AbVariantKey>("a");
  const [busy, setBusy] = useState(false);

  const steps: StepId[] =
    kind === "single"
      ? ["channels", "content", "validation", "schedule", "confirm", "results"]
      : [
          "audience",
          "channels",
          "content",
          "abTest",
          "validation",
          "schedule",
          "confirm",
          "results",
        ];
  const [index, setIndex] = useState(0);
  const step = steps[index]!;

  const savedAudience = audiences.data?.items.find((a) => a.id === draft.audienceId) ?? null;
  const effectiveFilters: AudienceFilters | null =
    singleFilters ??
    (draft.audienceMode === "saved" ? (savedAudience?.filters ?? null) : draft.filters);
  const preview = useMarketingAudiencePreview(
    effectiveFilters && draft.channels.length
      ? { filters: effectiveFilters, channels: draft.channels }
      : null,
  );

  const channelsOk =
    draft.channels.length > 0 && draft.channels.every((c) => availability[c].available);
  const contentOk = draft.name.trim().length > 0 && validateContent(draft.content).length === 0;
  const scheduleOk = validateSchedule(draft.schedule, new Date()).length === 0;
  const checks = campaignChecks({
    preview: preview.data,
    channels: draft.channels,
    content: draft.content,
  });
  const checksOk = canSend(checks);
  const valid: Record<StepId, boolean> = {
    audience:
      kind === "single" || (draft.audienceMode === "saved" ? Boolean(draft.audienceId) : true),
    channels: channelsOk,
    content: contentOk,
    abTest: abTestOk(draft.abTest, draft.channels),
    validation: checksOk,
    schedule: scheduleOk,
    confirm: saved !== null && saved.state !== "draft",
    results: true,
  };
  const progress: ProgressStep[] = steps.map((id, i) => ({
    id,
    title: t(`marketing.wizard.step.${id}`),
    status: i < index && valid[id] ? "completed" : i === index ? "in-progress" : "not-started",
  }));

  const payload = () => ({
    name: draft.name.trim(),
    channels: draft.channels,
    templateId: draft.templateId,
    content: draft.content,
    ...(kind === "bulk" ? { abTest: draft.abTest } : {}),
    ...(kind === "single"
      ? { audienceId: null, audience: singleFilters }
      : draft.audienceMode === "saved"
        ? { audienceId: draft.audienceId, audience: null }
        : { audienceId: null, audience: draft.filters }),
  });

  /** Create the draft, or update it when it changed since the last save. */
  const persist = async (): Promise<CampaignDetail> => {
    const p = payload();
    const key = JSON.stringify(p);
    if (!saved) {
      const created = await create.mutateAsync({ ...p, kind });
      savedPayload.current = key;
      setSaved(created);
      track({
        state: created.state,
        channels: created.channels,
        recipients: created.recipients,
        bucket: preview.data?.bucket,
        approvalRequired: created.approvalRequired,
      });
      return created;
    }
    if (savedPayload.current === key || !campaignEditable(saved.state)) return saved;
    const next = await update.mutateAsync({ campaignId: saved.id, version: saved.version, ...p });
    savedPayload.current = key;
    setSaved(next);
    return next;
  };
  useEffect(() => {
    if (initial) savedPayload.current = JSON.stringify(payload());
    // Only the loaded campaign is the baseline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const guarded = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify.danger(t("marketing.wizard.saveFailed"), { description: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const next = () =>
    void guarded(async () => {
      if (step === "content" || (saved && index > steps.indexOf("content"))) await persist();
      setIndex((i) => Math.min(i + 1, steps.length - 1));
    });

  const saveDraft = () =>
    void guarded(async () => {
      await persist();
      notify.success(t("marketing.wizard.draftSaved"));
    });

  const runTest = () =>
    void guarded(async () => {
      const c = await persist();
      setTestResult(
        await testSend.mutateAsync({
          campaignId: c.id,
          channels: draft.channels,
          locale: testLocale,
          ...(draft.abTest ? { variant: testVariant } : {}),
        }),
      );
    });

  const send = () =>
    void guarded(async () => {
      const c = await persist();
      const result = await schedule.mutateAsync({
        campaignId: c.id,
        version: c.version,
        schedule: draft.schedule,
      });
      setSaved(result);
      track({
        state: result.state,
        channels: result.channels,
        recipients: result.recipients,
        bucket: preview.data?.bucket,
        approvalRequired: result.approvalRequired,
      });
      notify.success(
        result.state === "awaiting_approval"
          ? t("marketing.wizard.sentForApproval")
          : t("marketing.wizard.scheduled"),
      );
      setIndex(steps.indexOf("results"));
    });

  const academy = settings.data?.emailFromName || tenant?.name || t("common.academy");
  const firstSend = scheduleOk ? sendTimes(draft.schedule, policy, new Date(), 1)[0] : undefined;
  const templateOptions = (templates.data?.items ?? []).filter(
    (tpl) => !tpl.channels.length || tpl.channels.some((c) => draft.channels.includes(c)),
  );
  const title =
    kind === "single"
      ? t("marketing.wizard.singleTitle")
      : initial
        ? t("marketing.wizard.editTitle")
        : t("marketing.wizard.newTitle");
  const locked = step === "results";

  return (
    <div className="space-y-6">
      <title>{`${title} · Academorix Console`}</title>
      <PageHeader
        actions={
          <Link className="type-small font-medium text-link" to="/marketing/campaigns">
            {t("marketing.wizard.backToCampaigns")}
          </Link>
        }
        description={
          kind === "single" && single
            ? t("marketing.wizard.singleDescription", {
                household: single.label,
                count: singleFilters?.userIds?.length ?? 0,
              })
            : t("marketing.wizard.description")
        }
        title={title}
      />

      <Card className="space-y-5 p-4 sm:p-5">
        <TextField
          isDisabled={locked}
          isRequired
          className="max-w-md"
          value={draft.name}
          onChange={(v) => set("name", v)}
        >
          <Label>{t("marketing.wizard.name")}</Label>
          <Input maxLength={120} />
        </TextField>

        <ProgressTabs
          current={index}
          label={t("marketing.wizard.progress")}
          steps={progress}
          onSelect={(i) => !locked && setIndex(i)}
        />

        <div className="min-h-[240px]">
          {step === "audience" ? (
            audiences.isError ? (
              <ErrorNote error={audiences.error} onRetry={() => void audiences.refetch()} />
            ) : (
              <AudienceStep
                audienceId={draft.audienceId}
                audiences={audiences.data?.items ?? []}
                effectiveFilters={effectiveFilters}
                filters={draft.filters}
                mode={draft.audienceMode}
                onAudienceId={(id) => set("audienceId", id)}
                onFilters={(f) => set("filters", f)}
                onMode={(m) => set("audienceMode", m)}
              />
            )
          ) : step === "channels" ? (
            <ChannelsStep value={draft.channels} onChange={(c) => set("channels", c)} />
          ) : step === "content" ? (
            <ContentEditor
              academyName={academy}
              channels={draft.channels}
              fields={templates.data?.fields ?? []}
              toolbar={
                <EnumCombobox
                  clearable
                  className="max-w-md"
                  description={t("marketing.wizard.templateHint")}
                  label={t("marketing.wizard.template")}
                  options={templateOptions.map((tpl) => ({ id: tpl.id, label: tpl.name }))}
                  placeholder={t("marketing.wizard.noTemplate")}
                  value={draft.templateId}
                  onChange={(id) => {
                    const tpl = templates.data?.items.find((x) => x.id === id);
                    setDraft((d) => ({
                      ...d,
                      templateId: id,
                      content: tpl ? structuredClone(tpl.content) : d.content,
                    }));
                  }}
                />
              }
              value={draft.content}
              onChange={(c) => set("content", c)}
            />
          ) : step === "abTest" ? (
            <AbTestStep
              academyName={academy}
              channels={draft.channels}
              content={draft.content}
              fields={templates.data?.fields ?? []}
              value={draft.abTest}
              onChange={(ab) =>
                setDraft((d) => ({
                  ...d,
                  abTest: ab,
                  // An A/B test is sent once: a weekly schedule falls back to "now".
                  schedule: ab && d.schedule.kind === "weekly" ? { kind: "now" } : d.schedule,
                }))
              }
            />
          ) : step === "validation" ? (
            <ValidationPanel checks={checks} />
          ) : step === "schedule" ? (
            <ScheduleStep
              allowWeekly={kind !== "single" && !draft.abTest}
              policy={policy}
              value={draft.schedule}
              onChange={(s) => set("schedule", s)}
            />
          ) : step === "confirm" ? (
            <div className="space-y-5">
              <ConfirmSummary
                preview={preview.data}
                rows={[
                  { label: t("marketing.wizard.name"), value: draft.name },
                  {
                    label: t("marketing.wizard.step.audience"),
                    value:
                      kind === "single"
                        ? (single?.label ?? initial?.audienceLabel ?? "—")
                        : (savedAudience?.name ?? preview.data?.description ?? "—"),
                  },
                  {
                    label: t("marketing.results.recipients"),
                    value: preview.data ? n(preview.data.recipients) : "…",
                  },
                  {
                    label: t("marketing.wizard.step.channels"),
                    value: channelList(draft.channels),
                  },
                  {
                    label: t("marketing.wizard.step.schedule"),
                    value: firstSend
                      ? `${t(`marketing.schedule.kind.${draft.schedule.kind}`)} · ${when(firstSend)}`
                      : t(`marketing.schedule.kind.${draft.schedule.kind}`),
                  },
                  ...(draft.abTest
                    ? [
                        {
                          label: t("marketing.wizard.step.abTest"),
                          value: t("marketing.ab.summary", {
                            variants: draft.abTest.variants.length,
                            share: draft.abTest.testPercent,
                            metric: t(`marketing.ab.metricName.${draft.abTest.metric}`),
                            hours: draft.abTest.waitHours,
                          }),
                        },
                      ]
                    : []),
                  {
                    label: t("marketing.wizard.template"),
                    value:
                      templates.data?.items.find((x) => x.id === draft.templateId)?.name ??
                      t("marketing.wizard.noTemplate"),
                  },
                ]}
                threshold={policy.approvalThreshold}
              />
              {draft.abTest ? (
                <EnumCombobox
                  className="max-w-xs"
                  label={t("marketing.ab.testVariant")}
                  options={draft.abTest.variants.map((v) => ({
                    id: v.key,
                    label: t("marketing.ab.variant", { key: v.key.toUpperCase() }),
                  }))}
                  value={testVariant}
                  onChange={(id) => id && setTestVariant(id as AbVariantKey)}
                />
              ) : null}
              <TestSendPanel
                locale={testLocale}
                pending={busy && testSend.isPending}
                result={testResult}
                onLocale={setTestLocale}
                onSend={runTest}
              />
            </div>
          ) : saved ? (
            <div className="space-y-4">
              <p className="type-small">
                {saved.state === "awaiting_approval"
                  ? t("marketing.wizard.awaitingApprovalNote", {
                      requester: saved.requestedByName ?? "—",
                    })
                  : t("marketing.wizard.resultsNote")}{" "}
                <Link className="text-link" to={`/marketing/campaigns/${saved.id}`}>
                  {t("marketing.wizard.openCampaign")}
                </Link>
              </p>
              <CampaignResultsPanel
                campaignId={saved.id}
                live={saved.state === "sending" || saved.state === "scheduled"}
                timeZone={policy.timezone}
              />
            </div>
          ) : null}
        </div>

        {locked ? null : (
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
            <div className="flex flex-wrap gap-2">
              <Button
                isDisabled={index === 0 || busy}
                variant="secondary"
                onPress={() => setIndex((i) => Math.max(0, i - 1))}
              >
                <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("marketing.wizard.back")}
              </Button>
              {index >= steps.indexOf("content") ? (
                <Button isDisabled={!contentOk || busy} variant="tertiary" onPress={saveDraft}>
                  {t("marketing.wizard.saveDraft")}
                </Button>
              ) : null}
            </div>
            {step === "confirm" ? (
              <Button
                isDisabled={
                  !(
                    valid.audience &&
                    channelsOk &&
                    contentOk &&
                    valid.abTest &&
                    checksOk &&
                    scheduleOk
                  ) || busy
                }
                isPending={busy && schedule.isPending}
                onPress={send}
              >
                {preview.data?.approvalRequired
                  ? t("marketing.wizard.requestApproval")
                  : draft.schedule.kind === "now"
                    ? t("marketing.wizard.sendNow")
                    : t("marketing.wizard.schedule")}
              </Button>
            ) : (
              <Button isDisabled={!valid[step] || busy} isPending={busy} onPress={next}>
                {t("marketing.wizard.next")}
                <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Button>
            )}
          </footer>
        )}
        {locked ? (
          <footer className="flex justify-end border-t border-separator pt-4">
            <Button variant="secondary" onPress={() => void navigate("/marketing/campaigns")}>
              {t("marketing.wizard.done")}
            </Button>
          </footer>
        ) : null}
      </Card>
    </div>
  );
}
