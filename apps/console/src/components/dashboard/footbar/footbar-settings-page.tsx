import type { FootbarIntegrationOverview } from "@academorix/api";
import { useFootbarIntegration } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { ArrowLeft, CircleCheck, CircleInfo, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import { Link } from "react-router";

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

const SCOPE_LABEL: Record<FootbarIntegrationOverview["scope"], string> = {
  read_from_trackers: "Academy fleet",
  read: "Player-owned trackers",
};

export function FootbarSettingsPage() {
  const q = useFootbarIntegration();
  return (
    <SettingsPage
      description="Football wearable data from the academy's Footbar trackers."
      title="Footbar"
    >
      <p className="type-small -mt-3">
        <Link
          className="inline-flex items-center gap-1 text-link underline-offset-4 hover:underline"
          to="/settings/integrations"
        >
          <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" /> Integrations &amp; API
        </Link>
      </p>
      {q.isError ? (
        <SettingsCard title="Footbar">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </SettingsCard>
      ) : !q.data ? (
        <SettingsCard title="Footbar">
          <RowsSkeleton label="Loading Footbar integration" rows={6} />
        </SettingsCard>
      ) : (
        <Overview data={q.data} />
      )}
    </SettingsPage>
  );
}

function Overview({ data: d }: { data: FootbarIntegrationOverview }) {
  return (
    <>
      <SettingsCard
        flush
        helper="The app Academorix uses to read sessions from Footbar."
        title="App"
      >
        <SettingsRows>
          <SettingsRow
            label="Status"
            trailing={
              <Chip color="success" size="sm" variant="soft">
                <CircleCheck aria-hidden className="size-3" />
                <Chip.Label>Active</Chip.Label>
              </Chip>
            }
          />
          <SettingsRow label="Footbar app" value={d.appName} />
          <SettingsRow
            description={<code className="text-xs">{d.scope}</code>}
            label="Scope"
            value={SCOPE_LABEL[d.scope]}
          />
          <SettingsRow label="Footbar tier" value={TIER_LABEL[d.tier]} />
        </SettingsRows>
      </SettingsCard>

      <SettingsCard
        helper="What the academy-fleet scope means for players and data."
        title="How it works"
      >
        <ul className="list-disc space-y-1.5 ps-5 text-sm">
          <li>The academy lends its own Footbar trackers to players.</li>
          <li>
            The first time a player wears one, Footbar sends them a push to consent to sharing with
            the academy.
          </li>
          <li>
            Only sessions recorded on academy trackers reach Academorix — a player&apos;s own
            tracker stays private.
          </li>
          <li>One Academorix Footbar app serves every academy; tokens never leave the server.</li>
          <li>
            Measured data never changes a PlayerCard on its own: rating suggestions wait for a
            coach.
          </li>
        </ul>
      </SettingsCard>

      <SettingsCard flush helper={d.fleet.note} title="Fleet">
        <SettingsRows>
          <SettingsRow
            label="Trackers"
            value={<span className="tabular-nums">{d.fleet.trackers}</span>}
          />
          <SettingsRow
            label="Fleet registration"
            trailing={
              d.fleet.registered ? (
                <Chip color="success" size="sm" variant="soft">
                  <CircleCheck aria-hidden className="size-3" />
                  <Chip.Label>Registered</Chip.Label>
                </Chip>
              ) : (
                <Chip color="warning" size="sm" variant="soft">
                  <TriangleExclamation aria-hidden className="size-3" />
                  <Chip.Label>Not registered</Chip.Label>
                </Chip>
              )
            }
          />
        </SettingsRows>
      </SettingsCard>

      <BudgetCard budget={d.budget} tier={d.tier} />

      <SettingsCard flush title="Webhook">
        <SettingsRows>
          <SettingsRow
            description={d.webhook.note}
            label="Session delivery"
            trailing={
              d.webhook.status === "healthy" ? (
                <Chip color="success" size="sm" variant="soft">
                  <CircleCheck aria-hidden className="size-3" />
                  <Chip.Label>Healthy</Chip.Label>
                </Chip>
              ) : d.webhook.status === "failing" ? (
                <Chip color="danger" size="sm" variant="soft">
                  <TriangleExclamation aria-hidden className="size-3" />
                  <Chip.Label>Failing</Chip.Label>
                </Chip>
              ) : (
                <Chip size="sm" variant="soft">
                  <Clock aria-hidden className="size-3" />
                  <Chip.Label>Not configured — ships with the backend</Chip.Label>
                </Chip>
              )
            }
          />
          {d.webhook.lastDeliveryAt ? (
            <SettingsRow
              label="Last delivery"
              value={`${formatDate(d.webhook.lastDeliveryAt)} ${formatTime(d.webhook.lastDeliveryAt)}`}
            />
          ) : null}
        </SettingsRows>
      </SettingsCard>

      <SettingsCard flush title="Match timelines & suggestions">
        <SettingsRows>
          <SettingsRow
            description="Full per-match timeline (speed bands, accelerations, shots, game phases), fetched by a coach or admin after confirming the cost."
            label="EPTS price per match"
            value={<span className="tabular-nums">{formatMoney(d.eptsPricePerUnit)}</span>}
          />
          <SettingsRow
            description="Rating changes Footbar data suggests — a coach approves or rejects each one."
            label="Pending suggestions"
            to="/development/suggestions"
            value={<span className="tabular-nums">{d.pendingSuggestions}</span>}
          />
          <SettingsRow label="Team load report" to="/development/team-load" />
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
  const pct = b.ratio === null ? null : Math.min(100, Math.round(b.ratio * 100));
  const alert = b.level === "warning" || b.level === "exhausted";
  return (
    <SettingsCard
      helper={`Footbar's ${TIER_LABEL[tier]} tier caps database requests per week; Starter lifts the weekly cap.`}
      title="Weekly requests"
    >
      {b.cap === null ? (
        <p className="text-sm tabular-nums">
          {b.used} requests this week · no weekly cap on this tier
        </p>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="tabular-nums">
              <span className="text-xl font-semibold">{b.used}</span>
              <span className="text-muted"> / {b.cap} requests</span>
            </p>
            <p className="type-small text-muted tabular-nums">
              {pct}% used · resets {formatShortDate(b.resetsAt)}
            </p>
          </div>
          <div
            aria-label="Weekly Footbar requests used"
            aria-valuemax={b.cap}
            aria-valuemin={0}
            aria-valuenow={b.used}
            aria-valuetext={`${b.used} of ${b.cap} requests (${pct}%)`}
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
              title={`Alert at ${Math.round(b.alertAt * 100)}%`}
            />
          </div>
          {alert ? (
            <p className="flex items-start gap-2 text-sm text-warning" role="status">
              <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                <strong>{b.level === "exhausted" ? "Limit reached." : "Warning."}</strong>{" "}
                {b.level === "exhausted"
                  ? "New sessions wait until the weekly reset."
                  : `Over ${Math.round(b.alertAt * 100)}% of this week's requests are used.`}
              </span>
            </p>
          ) : (
            <p className="type-small flex items-center gap-1.5 text-muted">
              <CircleInfo aria-hidden className="size-3.5" />
              You&apos;ll see a warning at {Math.round(b.alertAt * 100)}%.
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
  return (
    <SettingsCard
      flush
      helper={`${counts.connected} connected · ${counts.needs_reconnect} need reconnecting · ${counts.revoked} disconnected`}
      title="Players"
    >
      {connections.length === 0 ? (
        <EmptyNote title="No players yet">
          Players appear after they wear an academy tracker and consent in the Footbar app.
        </EmptyNote>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Players linked to Footbar</caption>
            <thead>
              <tr className="type-label text-muted">
                <th className="px-4 py-2 text-start font-semibold sm:px-5" scope="col">
                  Player
                </th>
                <th className="px-2 py-2 text-start font-semibold" scope="col">
                  Status
                </th>
                <th className="px-2 py-2 text-start font-semibold" scope="col">
                  Last sync
                </th>
                <th className="px-4 py-2 text-end font-semibold sm:px-5" scope="col">
                  Sessions
                </th>
              </tr>
            </thead>
            <tbody>
              {connections.map((c) => (
                <tr key={c.athleteId} className="border-t border-separator align-top">
                  <th className="px-4 py-2.5 text-start font-normal sm:px-5" scope="row">
                    <Link
                      className="font-medium underline-offset-4 hover:underline"
                      to={`/athletes/${c.athleteId}`}
                    >
                      {c.athleteName}
                    </Link>
                    <span className="type-small block text-muted">{c.teamName ?? "No team"}</span>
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
