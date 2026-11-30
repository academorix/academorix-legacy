import type { CampaignDetail } from "@academorix/api";
import {
  useApproveCampaign,
  useCampaign,
  useCancelCampaign,
  useMarketingSettings,
  useMarketingTemplates,
} from "@academorix/api/react";
import { campaignEditable, MARKETING_LOCALES, type Id } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { CircleInfo, Pencil } from "@gravity-ui/icons";
import { Button, Card, Tabs } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { HistoryTab } from "@/components/dashboard/audit/history-tab";
import { useT } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";

import { ErrorNote, PageHeader, Panel, DetailSkeleton } from "../ui";
import { CampaignResultsPanel } from "./campaign-wizard/results";
import { ChannelPreviews } from "./content-editor";
import {
  CampaignStateChip,
  useChannelList,
  useErrorText,
  useFormatDateTime,
  useFormatNumber,
  useMarketingPolicy,
  useTrackCampaign,
} from "./shared";
import { Notice } from "@/components/platform";

/*
 * /marketing/campaigns/:campaignId — one campaign: facts, the next send times (already out of
 * quiet hours), approval (an approver other than the requester — the server enforces it,
 * 2.6), cancel before the send time (2.8), the content previews, the results (5.1) and its
 * Activity (audit history).
 */
export function CampaignDetailRoute() {
  const { campaignId } = useParams();
  const t = useT();
  const q = useCampaign(campaignId as Id<"campaign">);
  if (q.isError)
    return (
      <div className="space-y-6">
        <PageHeader title={t("marketing.campaign.detailTitle")} />
        <Card>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      </div>
    );
  if (!q.data) return <DetailSkeleton label={t("marketing.campaign.loading")} rows={6} />;
  return <CampaignDetailView campaign={q.data} />;
}

function CampaignDetailView({ campaign: c }: { campaign: CampaignDetail }) {
  const t = useT();
  const navigate = useNavigate();
  const errorText = useErrorText();
  const track = useTrackCampaign();
  const policy = useMarketingPolicy();
  const when = useFormatDateTime(policy.timezone);
  const n = useFormatNumber();
  const channels = useChannelList();
  const settings = useMarketingSettings();
  const templates = useMarketingTemplates();
  const { tenant } = useTenant();
  const approve = useApproveCampaign();
  const cancel = useCancelCampaign();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [locale, setLocale] = useState<"en" | "ar">("en");
  const academy = settings.data?.emailFromName || tenant?.name || t("common.academy");

  const doApprove = async () => {
    try {
      const next = await approve.mutateAsync({ campaignId: c.id, version: c.version });
      track({
        state: next.state,
        channels: next.channels,
        recipients: next.recipients,
        approvalRequired: next.approvalRequired,
      });
      notify.success(t("marketing.campaign.approved"));
    } catch (e) {
      notify.danger(t("marketing.campaign.approveFailed"), { description: errorText(e) });
    }
  };
  const doCancel = async () => {
    try {
      const next = await cancel.mutateAsync({ campaignId: c.id, version: c.version });
      track({
        state: next.state,
        channels: next.channels,
        recipients: next.recipients,
        approvalRequired: next.approvalRequired,
      });
      setConfirmCancel(false);
      notify.success(t("marketing.campaign.cancelled"));
    } catch (e) {
      notify.danger(t("marketing.campaign.cancelFailed"), { description: errorText(e) });
    }
  };

  const facts: { label: string; value: ReactNode }[] = [
    {
      label: t("marketing.campaign.kindLabel"),
      value: t(`marketing.campaign.kind.${c.kind}`),
    },
    { label: t("marketing.wizard.step.audience"), value: c.audienceLabel },
    { label: t("marketing.results.recipients"), value: n(c.recipients) },
    { label: t("marketing.wizard.step.channels"), value: channels(c.channels) },
    {
      label: t("marketing.campaign.createdBy"),
      value: `${c.createdByName} · ${when(c.createdAt)}`,
    },
    {
      label: t("marketing.wizard.template"),
      value:
        templates.data?.items.find((x) => x.id === c.templateId)?.name ??
        t("marketing.wizard.noTemplate"),
    },
  ];
  if (c.approvalRequired)
    facts.push({
      label: t("marketing.campaign.approval"),
      value: c.approvedByName
        ? t("marketing.campaign.approvedBy", {
            name: c.approvedByName,
            time: c.approvedAt ? when(c.approvedAt) : "—",
          })
        : t("marketing.campaign.approvalPending", { requester: c.requestedByName ?? "—" }),
    });
  if (c.abTest)
    facts.push({
      label: t("marketing.campaign.abTest"),
      value: t(c.abTest.winner ? "marketing.campaign.abWinner" : "marketing.campaign.abPending", {
        metric: t(`marketing.ab.metricName.${c.abTest.metric}`),
        percent: c.abTest.testPercent,
        hours: c.abTest.waitHours,
        winner: (c.abTest.winner ?? "").toUpperCase(),
        time: c.abTest.decideAt ? when(c.abTest.decideAt) : "—",
      }),
    });
  if (c.cancelledAt)
    facts.push({ label: t("marketing.state.cancelled"), value: when(c.cancelledAt) });

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <Link className="type-small font-medium text-link" to="/marketing/campaigns">
              {t("marketing.wizard.backToCampaigns")}
            </Link>
            {c.can.edit && campaignEditable(c.state) ? (
              <Button
                variant="secondary"
                onPress={() => void navigate(`/marketing/campaigns/${c.id}/edit`)}
              >
                <Pencil aria-hidden className="size-4" />
                {t("marketing.campaign.edit")}
              </Button>
            ) : null}
            {c.can.approve && c.state === "awaiting_approval" ? (
              <Button isPending={approve.isPending} onPress={() => void doApprove()}>
                {t("marketing.campaign.approve")}
              </Button>
            ) : null}
            {c.can.cancel && !confirmCancel ? (
              <Button variant="danger-soft" onPress={() => setConfirmCancel(true)}>
                {t("marketing.campaign.cancel")}
              </Button>
            ) : null}
          </>
        }
        description={<CampaignStateChip state={c.state} />}
        title={c.name}
      />

      {confirmCancel ? (
        <div role="alertdialog" aria-label={t("marketing.campaign.cancelConfirmTitle")}>
          <Notice
            kind="danger"
            actions={
              <>
                <Button size="sm" variant="secondary" onPress={() => setConfirmCancel(false)}>
                  {t("marketing.campaign.keep")}
                </Button>
                <Button
                  isPending={cancel.isPending}
                  size="sm"
                  variant="danger"
                  onPress={() => void doCancel()}
                >
                  {t("marketing.campaign.cancelConfirmAction")}
                </Button>
              </>
            }
          >
            {t("marketing.campaign.cancelConfirm")}
          </Notice>
        </div>
      ) : null}

      {c.state === "awaiting_approval" ? (
        <Notice kind="warning" icon={CircleInfo}>
          {t("marketing.campaign.approverRule", { requester: c.requestedByName ?? "—" })}
        </Notice>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        <Panel title={t("marketing.campaign.details")}>
          <dl className="grid gap-3 sm:grid-cols-2">
            {facts.map((f) => (
              <div key={f.label} className="rounded-surface border border-separator bg-surface p-3">
                <dt className="type-label text-muted">{f.label}</dt>
                <dd className="mt-1 type-small font-medium [overflow-wrap:anywhere]">{f.value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel title={t("marketing.schedule.nextSends")}>
          {c.nextSendTimes.length ? (
            <ol className="space-y-1 type-data tabular-nums">
              {c.nextSendTimes.map((iso) => (
                <li key={iso}>
                  <time dateTime={iso}>{when(iso)}</time>
                </li>
              ))}
            </ol>
          ) : (
            <p className="type-small text-muted">
              {c.sentAt
                ? t("marketing.campaign.sentAt", { time: when(c.sentAt) })
                : t("marketing.schedule.noTimes")}
            </p>
          )}
          <p className="type-small mt-2 text-muted">
            {t("marketing.schedule.quietHours", {
              start: policy.quietHours.start,
              end: policy.quietHours.end,
              timezone: policy.timezone,
            })}
          </p>
        </Panel>
      </div>

      <Panel title={t("marketing.wizard.step.results")}>
        <CampaignResultsPanel
          campaignId={c.id}
          live={c.state === "sending" || c.state === "scheduled"}
          timeZone={policy.timezone}
        />
      </Panel>

      <Panel title={t("marketing.wizard.step.content")}>
        <Tabs selectedKey={locale} onSelectionChange={(k) => setLocale(String(k) as "en" | "ar")}>
          <Tabs.ListContainer>
            <Tabs.List aria-label={t("marketing.content.languages")} className="w-max">
              {MARKETING_LOCALES.map((l) => (
                <Tabs.Tab key={l} id={l}>
                  {t(`marketing.locale.${l}`)}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
        <div className="mt-4 max-w-xl">
          <ChannelPreviews
            academyName={academy}
            channels={c.channels}
            content={c.content}
            fields={templates.data?.fields ?? []}
            locale={locale}
          />
        </div>
      </Panel>

      {/* Activity (spec 056 §14): who created, edited, approved, scheduled or cancelled it. */}
      <Panel title={t("console.activity.title")}>
        <HistoryTab id={c.id} targetType="campaign" title={t("console.activity.title")} />
      </Panel>
    </div>
  );
}
