import { useCampaigns, useMarketingOverview } from "@academorix/api/react";
import { CAMPAIGN_STATES, type CampaignState } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import { ALL } from "../filters";
import { EnumCombobox } from "../pickers";
import { EmptyNote, ErrorNote, PageHeader, RowsSkeleton } from "../ui";
import {
  CampaignStateChip,
  Metric,
  useChannelList,
  useFormatDateTime,
  useFormatNumber,
  useMarketingPolicy,
  useMayManageMarketing,
} from "./shared";

/*
 * /marketing/campaigns — every campaign and single send (2.1): state chip (icon + word),
 * channels, audience, recipients, results summary; the overview counts sit in the header.
 * Rows open /marketing/campaigns/:campaignId; "New campaign" opens the wizard.
 */
export function CampaignsView() {
  const t = useT();
  const navigate = useNavigate();
  const mayManage = useMayManageMarketing();
  const policy = useMarketingPolicy();
  const when = useFormatDateTime(policy.timezone);
  const n = useFormatNumber();
  const channels = useChannelList();
  const [state, setState] = useState<string>(ALL);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const q = useCampaigns({
    ...(state !== ALL ? { state: state as CampaignState } : {}),
    ...(cursor ? { cursor } : {}),
    limit: 30,
  });
  const overview = useMarketingOverview();

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          mayManage ? (
            <Button onPress={() => void navigate("/marketing/campaigns/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.campaign.new")}
            </Button>
          ) : null
        }
        description={t("marketing.campaign.pageDescription")}
        title={t("marketing.campaign.pageTitle")}
      />

      {overview.data ? (
        <section
          aria-label={t("marketing.overview.title")}
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          <Metric
            label={t("marketing.overview.scheduled")}
            value={n(overview.data.campaigns.scheduled)}
          />
          <Metric
            label={t("marketing.overview.awaitingApproval")}
            value={n(overview.data.campaigns.awaitingApproval)}
          />
          <Metric
            label={t("marketing.overview.sentThisMonth")}
            value={n(overview.data.campaigns.sentThisMonth)}
          />
        </section>
      ) : null}

      <Card className="gap-0 p-0">
        <div className="flex flex-wrap items-end gap-3 border-b border-separator px-4 py-3">
          <EnumCombobox
            allLabel={t("marketing.campaign.allStates")}
            className="w-56"
            label={t("marketing.campaign.state")}
            options={CAMPAIGN_STATES.map((s) => ({ id: s, label: t(`marketing.state.${s}`) }))}
            value={state}
            onChange={(v) => {
              setState(v ?? ALL);
              setCursor(undefined);
            }}
          />
        </div>
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="p-4">
            <RowsSkeleton label={t("marketing.campaign.loading")} rows={5} />
          </div>
        ) : q.data.items.length === 0 ? (
          <EmptyNote illustration="onboarding" title={t("marketing.campaign.empty")}>
            {t("marketing.campaign.emptyHint")}
          </EmptyNote>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <caption className="sr-only">{t("marketing.campaign.pageTitle")}</caption>
              <thead>
                <tr className="border-b border-separator text-xs text-muted">
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.campaign.name")}
                  </th>
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.campaign.state")}
                  </th>
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.wizard.step.channels")}
                  </th>
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.wizard.step.audience")}
                  </th>
                  <th className="px-4 py-2 text-end font-medium" scope="col">
                    {t("marketing.results.recipients")}
                  </th>
                  <th className="px-4 py-2 text-end font-medium" scope="col">
                    {t("marketing.campaign.results")}
                  </th>
                  <th className="px-4 py-2 text-end font-medium" scope="col">
                    {t("marketing.campaign.when")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((c) => {
                  const at = c.sentAt ?? c.sendAt;
                  return (
                    <tr key={c.id} className="border-b border-separator last:border-b-0">
                      <th className="px-4 py-2.5 text-start font-medium" scope="row">
                        <Link className="text-link" to={`/marketing/campaigns/${c.id}`}>
                          {c.name}
                        </Link>
                        <span className="type-small block font-normal text-muted">
                          {c.kind === "single"
                            ? t("marketing.campaign.kind.single")
                            : t("marketing.campaign.kind.bulk")}{" "}
                          · {c.createdByName}
                        </span>
                      </th>
                      <td className="px-4 py-2.5">
                        <CampaignStateChip state={c.state} />
                      </td>
                      <td className="px-4 py-2.5 text-muted">{channels(c.channels)}</td>
                      <td className="px-4 py-2.5 text-muted">{c.audienceLabel}</td>
                      <td className="px-4 py-2.5 text-end tabular-nums">{n(c.recipients)}</td>
                      <td className="px-4 py-2.5 text-end text-muted tabular-nums">
                        {c.state === "sent" || c.state === "sending" || c.results.sent > 0
                          ? t("marketing.campaign.resultsSummary", {
                              sent: n(c.results.sent),
                              opened: n(c.results.opened),
                              clicked: n(c.results.clicked),
                            })
                          : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-end text-muted">
                        {at ? <time dateTime={at}>{when(at)}</time> : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {q.data?.nextCursor || cursor ? (
          <div className="flex justify-end gap-2 border-t border-separator px-4 py-3">
            {cursor ? (
              <Button size="sm" variant="secondary" onPress={() => setCursor(undefined)}>
                {t("marketing.common.firstPage")}
              </Button>
            ) : null}
            {q.data?.nextCursor ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => setCursor(q.data?.nextCursor ?? undefined)}
              >
                {t("marketing.common.nextPage")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
