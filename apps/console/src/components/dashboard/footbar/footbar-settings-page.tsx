import type { FootbarIntegrationOverview } from "@academorix/api";
import { useFootbarIntegration } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { ArrowLeft, CircleCheck, CircleInfo, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";

import { formatDate, formatShortDate, formatTime } from "../format";
import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "../settings/kit";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";
import { ConnectionChip } from "./chips";
import { TIER_LABEL } from "./epts";

/*
 * /settings/integrations/footbar — the academy's Footbar integration. One Academorix
 * Footbar app serves every academy with the `read_from_trackers` scope (the academy
 * fleet). Read-only: status, fleet, connected players, the weekly request budget, the
 * webhook (placeholder until the backend), the EPTS price and the suggestion queue.
 */

const SCOPE_LABEL: Record<FootbarIntegrationOverview["scope"], AcademorixMessageKey> = {
  read_from_trackers: "console.development.footbar.settings.scope.fleet",
  read: "console.development.footbar.settings.scope.playerOwned",
};

export function FootbarSettingsPage() {
  const t = useT();
  const q = useFootbarIntegration();
  return (
    <SettingsPage
      description={t("console.development.footbar.settings.description")}
      title="Footbar"
    >
      <p className="type-small -mt-3">
        <Link
          className="inline-flex items-center gap-1 text-link underline-offset-4 hover:underline"
          to="/settings/integrations"
        >
          <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />{" "}
          {t("console.development.footbar.settings.backToIntegrations")}
        </Link>
      </p>
      {q.isError ? (
        <SettingsCard title="Footbar">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </SettingsCard>
      ) : !q.data ? (
        <SettingsCard title="Footbar">
          <RowsSkeleton label={t("console.development.footbar.settings.loading")} rows={6} />
        </SettingsCard>
      ) : (
        <Overview data={q.data} />
      )}
    </SettingsPage>
  );
}

function Overview({ data: d }: { data: FootbarIntegrationOverview }) {
  const t = useT();
  return (
    <>
      <SettingsCard
        flush
        helper={t("console.development.footbar.settings.appHelper")}
        title={t("console.development.footbar.settings.app")}
      >
        <SettingsRows>
          <SettingsRow
            label={t("console.development.footbar.settings.status")}
            trailing={
              <Chip color="success" size="sm" variant="soft">
                <CircleCheck aria-hidden className="size-3" />
                <Chip.Label>{t("console.development.footbar.settings.active")}</Chip.Label>
              </Chip>
            }
          />
          <SettingsRow
            label={t("console.development.footbar.settings.footbarApp")}
            value={d.appName}
          />
          <SettingsRow
            description={<code className="text-xs">{d.scope}</code>}
            label={t("console.development.footbar.settings.scope")}
            value={t(SCOPE_LABEL[d.scope])}
          />
          <SettingsRow
            label={t("console.development.footbar.settings.tier")}
            value={TIER_LABEL[d.tier]}
          />
        </SettingsRows>
      </SettingsCard>

      <SettingsCard
        helper={t("console.development.footbar.settings.howHelper")}
        title={t("console.development.footbar.settings.how")}
      >
        <ul className="list-disc space-y-1.5 ps-5 text-sm">
          <li>{t("console.development.footbar.settings.how1")}</li>
          <li>{t("console.development.footbar.settings.how2")}</li>
          <li>{t("console.development.footbar.settings.how3")}</li>
          <li>{t("console.development.footbar.settings.how4")}</li>
          <li>{t("console.development.footbar.settings.how5")}</li>
        </ul>
      </SettingsCard>

      <SettingsCard
        flush
        helper={d.fleet.note}
        title={t("console.development.footbar.settings.fleet")}
      >
        <SettingsRows>
          <SettingsRow
            label={t("console.development.footbar.settings.trackers")}
            value={<span className="tabular-nums">{d.fleet.trackers}</span>}
          />
          <SettingsRow
            label={t("console.development.footbar.settings.fleetRegistration")}
            trailing={
              d.fleet.registered ? (
                <Chip color="success" size="sm" variant="soft">
                  <CircleCheck aria-hidden className="size-3" />
                  <Chip.Label>{t("console.development.footbar.settings.registered")}</Chip.Label>
                </Chip>
              ) : (
                <Chip color="warning" size="sm" variant="soft">
                  <TriangleExclamation aria-hidden className="size-3" />
                  <Chip.Label>{t("console.development.footbar.settings.notRegistered")}</Chip.Label>
                </Chip>
              )
            }
          />
        </SettingsRows>
      </SettingsCard>

      <BudgetCard budget={d.budget} tier={d.tier} />

      <SettingsCard flush title={t("console.development.footbar.settings.webhook")}>
        <SettingsRows>
          <SettingsRow
            description={d.webhook.note}
            label={t("console.development.footbar.settings.sessionDelivery")}
            trailing={
              d.webhook.status === "healthy" ? (
                <Chip color="success" size="sm" variant="soft">
                  <CircleCheck aria-hidden className="size-3" />
                  <Chip.Label>{t("console.development.footbar.settings.healthy")}</Chip.Label>
                </Chip>
              ) : d.webhook.status === "failing" ? (
                <Chip color="danger" size="sm" variant="soft">
                  <TriangleExclamation aria-hidden className="size-3" />
                  <Chip.Label>{t("console.development.footbar.settings.failing")}</Chip.Label>
                </Chip>
              ) : (
                <Chip size="sm" variant="soft">
                  <Clock aria-hidden className="size-3" />
                  <Chip.Label>{t("console.development.footbar.settings.notConfigured")}</Chip.Label>
                </Chip>
              )
            }
          />
          {d.webhook.lastDeliveryAt ? (
            <SettingsRow
              label={t("console.development.footbar.settings.lastDelivery")}
              value={`${formatDate(d.webhook.lastDeliveryAt)} ${formatTime(d.webhook.lastDeliveryAt)}`}
            />
          ) : null}
        </SettingsRows>
      </SettingsCard>

      <SettingsCard flush title={t("console.development.footbar.settings.timelinesTitle")}>
        <SettingsRows>
          <SettingsRow
            description={t("console.development.footbar.settings.eptsHelper")}
            label={t("console.development.footbar.settings.eptsPrice")}
            value={<span className="tabular-nums">{formatMoney(d.eptsPricePerUnit)}</span>}
          />
          <SettingsRow
            description={t("console.development.footbar.settings.pendingHelper")}
            label={t("console.development.footbar.settings.pending")}
            to="/development/suggestions"
            value={<span className="tabular-nums">{d.pendingSuggestions}</span>}
          />
          <SettingsRow
            label={t("console.development.footbar.settings.teamLoad")}
            to="/development/team-load"
          />
        </SettingsRows>
      </SettingsCard>

      <PlayersCard connections={d.connections} counts={d.counts} />
    </>
  );
}

function BudgetCard({
  budget: b,
  tier,
}: {
  budget: FootbarIntegrationOverview["budget"];
  tier: FootbarIntegrationOverview["tier"];
}) {
  const t = useT();
  const pct = b.ratio === null ? null : Math.min(100, Math.round(b.ratio * 100));
  const alert = b.level === "warning" || b.level === "exhausted";
  return (
    <SettingsCard
      helper={t("console.development.footbar.settings.budgetHelper", { tier: TIER_LABEL[tier] })}
      title={t("console.development.footbar.settings.weeklyRequests")}
    >
      {b.cap === null ? (
        <p className="text-sm tabular-nums">
          {t("console.development.footbar.settings.noCap", { count: b.used })}
        </p>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="tabular-nums">
              <span className="text-xl font-semibold">{b.used}</span>
              <span className="text-muted">
                {" "}
                / {t("console.development.footbar.settings.ofCap", { count: b.cap })}
              </span>
            </p>
            <p className="type-small text-muted tabular-nums">
              {t("console.development.footbar.settings.usedResets", {
                pct,
                date: formatShortDate(b.resetsAt),
              })}
            </p>
          </div>
          <div
            aria-label={t("console.development.footbar.settings.meterLabel")}
            aria-valuemax={b.cap}
            aria-valuemin={0}
            aria-valuenow={b.used}
            aria-valuetext={t("console.development.footbar.settings.meterValue", {
              used: b.used,
              cap: b.cap,
              pct,
            })}
            className="relative h-2 overflow-hidden rounded-full bg-surface-secondary"
            role="meter"
          >
            <div
              className={clsx("h-full rounded-full", alert ? "bg-warning" : "bg-success")}
              style={{ width: `${pct}%` }}
            />
            <div
              aria-hidden
              className="absolute inset-y-0 w-px bg-foreground/40"
              style={{ insetInlineStart: `${Math.round(b.alertAt * 100)}%` }}
              title={t("console.development.footbar.settings.alertAt", {
                pct: Math.round(b.alertAt * 100),
              })}
            />
          </div>
          {alert ? (
            <p className="flex items-start gap-2 text-sm text-warning" role="status">
              <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                <strong>
                  {b.level === "exhausted"
                    ? t("console.development.footbar.settings.limitReached")
                    : t("console.development.footbar.settings.warning")}
                </strong>{" "}
                {b.level === "exhausted"
                  ? t("console.development.footbar.settings.waitReset")
                  : t("console.development.footbar.settings.overAlert", {
                      pct: Math.round(b.alertAt * 100),
                    })}
              </span>
            </p>
          ) : (
            <p className="type-small flex items-center gap-1.5 text-muted">
              <CircleInfo aria-hidden className="size-3.5" />
              {t("console.development.footbar.settings.warnAt", {
                pct: Math.round(b.alertAt * 100),
              })}
            </p>
          )}
        </div>
      )}
    </SettingsCard>
  );
}

function PlayersCard({
  connections,
  counts,
}: {
  connections: FootbarIntegrationOverview["connections"];
  counts: FootbarIntegrationOverview["counts"];
}) {
  const t = useT();
  return (
    <SettingsCard
      flush
      helper={t("console.development.footbar.settings.playersHelper", {
        connected: counts.connected,
        reconnect: counts.needs_reconnect,
        revoked: counts.revoked,
      })}
      title={t("console.development.footbar.settings.players")}
    >
      {connections.length === 0 ? (
        <EmptyNote title={t("console.development.footbar.settings.noPlayers")}>
          {t("console.development.footbar.settings.noPlayersBody")}
        </EmptyNote>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">
              {t("console.development.footbar.settings.playersCaption")}
            </caption>
            <thead>
              <tr className="type-label text-muted">
                <th className="px-4 py-2 text-start font-semibold sm:px-5" scope="col">
                  {t("console.development.footbar.settings.colPlayer")}
                </th>
                <th className="px-2 py-2 text-start font-semibold" scope="col">
                  {t("console.development.footbar.settings.colStatus")}
                </th>
                <th className="px-2 py-2 text-start font-semibold" scope="col">
                  {t("console.development.footbar.settings.colLastSync")}
                </th>
                <th className="px-4 py-2 text-end font-semibold sm:px-5" scope="col">
                  {t("console.development.footbar.settings.colSessions")}
                </th>
              </tr>
            </thead>
            <tbody>
              {connections.map((c) => (
                <tr key={c.athleteId} className="border-t border-separator align-top">
                  <th className="px-4 py-2.5 text-start font-normal sm:px-5" scope="row">
                    <Link
                      className="font-medium underline-offset-4 hover:underline"
                      to={`/people/athletes/${c.athleteId}`}
                    >
                      {c.athleteName}
                    </Link>
                    <span className="type-small block text-muted">
                      {c.teamName ?? t("console.development.footbar.settings.noTeam")}
                    </span>
                  </th>
                  <td className="px-2 py-2.5">
                    <ConnectionChip status={c.status} />
                    {c.statusReason && c.status !== "connected" ? (
                      <span className="type-small mt-1 block max-w-56 text-muted">
                        {c.statusReason}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-2.5 text-muted tabular-nums">
                    {c.lastSyncAt
                      ? `${formatShortDate(c.lastSyncAt)} ${formatTime(c.lastSyncAt)}`
                      : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-end tabular-nums sm:px-5">{c.sessions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SettingsCard>
  );
}
