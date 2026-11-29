import {
  useAudiences,
  useCampaigns,
  useMarketingOverview,
  useReferrals,
} from "@academorix/api/react";
import { MARKETING_CHANNELS } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { Kpi, KpiGroup, KpiGroupSkeleton } from "@/components/platform/kpi";
import { useT } from "@/components/i18n/i18n";

import { ErrorNote, PageHeader } from "../ui";
import {
  audienceSizes,
  consentRows,
  isDenied,
  latestResults,
  nextScheduled,
  percent,
} from "./overview-model";
import {
  CampaignStateChip,
  useChannelLabel,
  useChannelList,
  useFormatDateTime,
  useFormatNumber,
  useMarketingPolicy,
  useMayManageMarketing,
} from "./shared";

/*
 * /marketing (R1-95) — the academy's marketing at a glance: what is scheduled and waiting,
 * how the latest sends did, how many people can be reached per channel, audience sizes and
 * referrals. Counts only, never a family. Staff without `marketing.view` get the server's
 * refusal as a "no access" state, not a hidden page.
 */

const AREAS = [
  { to: "/marketing/campaigns", label: "nav.item.marketing-campaigns" },
  { to: "/marketing/audiences", label: "nav.item.marketing-audiences" },
  { to: "/marketing/templates", label: "nav.item.marketing-templates" },
  { to: "/marketing/automations", label: "nav.item.marketing-automations" },
  { to: "/marketing/reports", label: "nav.item.marketing-reports" },
  { to: "/marketing/referrals", label: "nav.item.marketing-referrals" },
  { to: "/marketing/consent", label: "marketing.overview.area.consent" },
  { to: "/marketing/short-links", label: "nav.item.marketing-short-links" },
  { to: "/marketing/in-app", label: "nav.item.marketing-in-app" },
  { to: "/marketing/settings", label: "nav.item.marketing-settings" },
] as const;

export function MarketingOverviewView() {
  const t = useT();
  const n = useFormatNumber();
  const policy = useMarketingPolicy();
  const when = useFormatDateTime(policy.timezone);
  const channel = useChannelLabel();
  const channelList = useChannelList();
  const mayManage = useMayManageMarketing();
  const navigate = useNavigate();
  const [now] = useState(() => new Date());

  const overview = useMarketingOverview();
  const scheduled = useCampaigns({ state: "scheduled", limit: 100 });
  const audiences = useAudiences();
  const referrals = useReferrals({ limit: 1 });

  const denied = isDenied(overview.error);
  const results = useMemo(() => latestResults(overview.data?.latest ?? []), [overview.data]);
  const next = useMemo(
    () => nextScheduled(scheduled.data?.items ?? [], now),
    [scheduled.data, now],
  );
  const sizes = useMemo(() => audienceSizes(audiences.data?.items ?? []), [audiences.data]);
  const consent = useMemo(
    () => consentRows(overview.data?.consentedRecipients ?? {}, MARKETING_CHANNELS),
    [overview.data],
  );

  const pct = (v: number | null) => (v === null ? null : `${n(v)}%`);
  const state = overview.isPending
    ? "loading"
    : denied
      ? "no-access"
      : overview.isError
        ? "failed"
        : "ready";
  const retry = () => void overview.refetch();

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          mayManage ? (
            <Button variant="primary" onPress={() => navigate("/marketing/campaigns/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.campaign.new")}
            </Button>
          ) : null
        }
        description={t("marketing.overview.description")}
        title={t("marketing.overview.title")}
      />

      {overview.isError && !denied ? <ErrorNote error={overview.error} onRetry={retry} /> : null}

      {overview.isPending ? (
        <KpiGroupSkeleton count={4} label={t("marketing.overview.kpis")} />
      ) : (
        <KpiGroup label={t("marketing.overview.kpis")}>
          <Kpi
            href="/marketing/campaigns"
            label={t("marketing.overview.scheduled")}
            onRetry={retry}
            state={state}
            value={overview.data ? n(overview.data.campaigns.scheduled) : null}
          />
          <Kpi
            href="/marketing/campaigns"
            label={t("marketing.overview.awaiting")}
            onRetry={retry}
            state={state}
            value={overview.data ? n(overview.data.campaigns.awaitingApproval) : null}
          />
          <Kpi
            href="/marketing/reports"
            label={t("marketing.overview.sentThisMonth")}
            onRetry={retry}
            state={state}
            value={overview.data ? n(overview.data.campaigns.sentThisMonth) : null}
          />
          <Kpi
            detail={t("marketing.overview.openRateNote")}
            emptyNote={t("marketing.overview.noResults")}
            href="/marketing/reports"
            label={t("marketing.overview.openRate")}
            onRetry={retry}
            state={state}
            value={pct(results.openRate)}
          />
          <Kpi
            href="/marketing/referrals"
            label={t("marketing.overview.referrals")}
            onRetry={retry}
            state={
              referrals.isPending
                ? "loading"
                : isDenied(referrals.error)
                  ? "no-access"
                  : referrals.isError
                    ? "failed"
                    : "ready"
            }
            value={referrals.data ? n(referrals.data.totals.qualified) : null}
          />
        </KpiGroup>
      )}

      {denied ? (
        <EmptyState
          title={t("marketing.overview.noAccess")}
          why={t("marketing.overview.noAccessWhy")}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <Card.Header>
              <Card.Title>{t("marketing.overview.next")}</Card.Title>
            </Card.Header>
            <Card.Content className="space-y-2">
              {scheduled.isError ? (
                <ErrorNote error={scheduled.error} onRetry={() => void scheduled.refetch()} />
              ) : next ? (
                <>
                  <Link className="text-link font-semibold" to={`/marketing/campaigns/${next.id}`}>
                    {next.name}
                  </Link>
                  <p className="type-small text-muted">
                    {next.sendAt ? when(next.sendAt) : null} · {channelList(next.channels)} ·{" "}
                    {t("marketing.overview.recipients", { count: n(next.recipients) })}
                  </p>
                </>
              ) : (
                <p className="text-muted">{t("marketing.overview.nextNone")}</p>
              )}
            </Card.Content>
          </Card>

          <Card>
            <Card.Header>
              <Card.Title>{t("marketing.overview.reach")}</Card.Title>
            </Card.Header>
            <Card.Content>
              {consent.length === 0 ? (
                <p className="text-muted">{t("marketing.overview.reachNone")}</p>
              ) : (
                <ul className="space-y-1">
                  {consent.map((r) => (
                    <li className="flex justify-between gap-3" key={r.channel}>
                      <span>{channel(r.channel)}</span>
                      <span className="font-semibold tabular-nums">{n(r.count)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="type-small mt-2 text-muted">
                <Link className="text-link" to="/marketing/consent">
                  {t("marketing.overview.area.consent")}
                </Link>
              </p>
            </Card.Content>
          </Card>

          <Card>
            <Card.Header>
              <Card.Title>{t("marketing.overview.latest")}</Card.Title>
            </Card.Header>
            <Card.Content>
              {(overview.data?.latest.length ?? 0) === 0 ? (
                <p className="text-muted">{t("marketing.overview.noResults")}</p>
              ) : (
                <ul className="space-y-2">
                  {overview.data?.latest.map((c) => (
                    <li className="flex items-center justify-between gap-3" key={c.id}>
                      <div className="min-w-0">
                        <Link
                          className="text-link block truncate font-semibold"
                          to={`/marketing/campaigns/${c.id}`}
                        >
                          {c.name}
                        </Link>
                        <span className="type-small text-muted">
                          {pct(percent(c.results.opened, c.results.delivered)) ?? "—"}{" "}
                          {t("marketing.overview.opened")}
                        </span>
                      </div>
                      <CampaignStateChip state={c.state} />
                    </li>
                  ))}
                </ul>
              )}
            </Card.Content>
          </Card>

          <Card>
            <Card.Header>
              <Card.Title>{t("marketing.overview.audiences")}</Card.Title>
            </Card.Header>
            <Card.Content>
              {audiences.isError ? (
                <ErrorNote error={audiences.error} onRetry={() => void audiences.refetch()} />
              ) : sizes.total === 0 ? (
                <p className="text-muted">{t("marketing.overview.audiencesNone")}</p>
              ) : (
                <ul className="space-y-1">
                  {sizes.top.map((a) => (
                    <li className="flex justify-between gap-3" key={a.id}>
                      <Link className="text-link truncate" to={`/marketing/audiences/${a.id}`}>
                        {a.name}
                      </Link>
                      <span className="tabular-nums">
                        {a.lastCount === null ? "—" : n(a.lastCount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card.Content>
          </Card>
        </div>
      )}

      <nav aria-label={t("marketing.overview.areas")}>
        <ul className="flex flex-wrap gap-2">
          {AREAS.map((a) => (
            <li key={a.to}>
              <Link
                className="text-link inline-block rounded-control bg-surface px-3 py-2"
                to={a.to}
              >
                {t(a.label)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
