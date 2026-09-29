import { useOwnerSnapshot } from "@academorix/api/react";
import { currencyExponent, type Money } from "@academorix/domain";
import { KPI } from "@heroui-pro/react/kpi";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { StatTileSkeleton } from "../ui";
import { useReportsCan } from "./kit";

/*
 * The Overview's owner KPI row: attendance, collections, arrears and capacity — each
 * tile opens the report behind it. Money tiles appear only for `reports.finance`.
 */

const major = (m: Money) => m.amountMinor / 10 ** currencyExponent(m.currency);

function Tile({ href, children, label }: { href: string; children: ReactNode; label: string }) {
  return (
    <Link
      aria-label={`${label} — open the report`}
      className="block rounded-[var(--radius)] focus-visible:ring-2 focus-visible:ring-focus"
      to={href}
    >
      <KPI className="h-full transition-colors hover:bg-surface-secondary">{children}</KPI>
    </Link>
  );
}

export function OwnerKpis() {
  const can = useReportsCan();
  const q = useOwnerSnapshot(can.view);
  if (!can.view || q.isError) return null;
  const s = q.data;
  if (!s)
    return (
      <section aria-label="Academy KPIs" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <StatTileSkeleton key={i} />
        ))}
      </section>
    );
  const a = s.attendance;
  return (
    <section aria-label="Academy KPIs" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile href={a.href} label="Attendance">
        <KPI.Header>
          <KPI.Title>Attendance · 30 days</KPI.Title>
        </KPI.Header>
        <KPI.Content>
          {a.rate30d === null ? (
            <span className="text-2xl font-semibold">—</span>
          ) : (
            <KPI.Value style="percent" value={a.rate30d} />
          )}
          {a.delta !== null ? (
            <KPI.Trend trend={a.delta > 0 ? "up" : a.delta < 0 ? "down" : "neutral"}>
              {/* A signed number keeps its sign on the left in Arabic too ("+2", not "2+"). */}
              <bdi>
                {a.delta > 0 ? "+" : ""}
                {a.delta} pts
              </bdi>
            </KPI.Trend>
          ) : null}
        </KPI.Content>
        <KPI.Footer>
          <span className={a.atRisk ? "type-small text-danger" : "type-small text-muted"}>
            {a.atRisk
              ? `${a.atRisk} athlete${a.atRisk === 1 ? "" : "s"} at drop-out risk`
              : "Nobody at drop-out risk"}
          </span>
        </KPI.Footer>
      </Tile>

      {s.collections ? (
        <Tile href={s.collections.href} label="Collections">
          <KPI.Header>
            <KPI.Title>Collected this month</KPI.Title>
          </KPI.Header>
          <KPI.Content>
            <KPI.Value
              currency={s.collections.collectedThisMonth.currency}
              maximumFractionDigits={0}
              style="currency"
              value={major(s.collections.collectedThisMonth)}
            />
          </KPI.Content>
          <KPI.Footer>
            <span className="type-small text-muted">
              of{" "}
              {new Intl.NumberFormat("en", {
                style: "currency",
                currency: s.collections.invoicedThisMonth.currency,
                maximumFractionDigits: 0,
              }).format(major(s.collections.invoicedThisMonth))}{" "}
              invoiced
            </span>
          </KPI.Footer>
        </Tile>
      ) : null}

      {s.arrears ? (
        <Tile href={s.arrears.href} label="Arrears">
          <KPI.Header>
            <KPI.Title>Overdue</KPI.Title>
          </KPI.Header>
          <KPI.Content>
            <KPI.Value
              currency={s.arrears.total.currency}
              maximumFractionDigits={0}
              style="currency"
              value={major(s.arrears.total)}
            />
          </KPI.Content>
          <KPI.Footer>
            <span
              className={
                s.arrears.over60.amountMinor ? "type-small text-danger" : "type-small text-muted"
              }
            >
              {s.arrears.payers} payer{s.arrears.payers === 1 ? "" : "s"} ·{" "}
              {new Intl.NumberFormat("en", {
                style: "currency",
                currency: s.arrears.over60.currency,
                maximumFractionDigits: 0,
              }).format(major(s.arrears.over60))}{" "}
              over 60 days
            </span>
          </KPI.Footer>
        </Tile>
      ) : null}

      <Tile href={s.capacity.href} label="Capacity">
        <KPI.Header>
          <KPI.Title>Session occupancy · 4 weeks</KPI.Title>
        </KPI.Header>
        <KPI.Content>
          {s.capacity.occupancy === null ? (
            <span className="text-2xl font-semibold">—</span>
          ) : (
            <KPI.Value style="percent" value={s.capacity.occupancy} />
          )}
        </KPI.Content>
        {s.capacity.rosterFill !== null ? (
          <KPI.Progress value={Math.min(100, Math.round(s.capacity.rosterFill * 100))} />
        ) : null}
        <KPI.Footer>
          <span className="type-small text-muted">
            Squads {Math.round((s.capacity.rosterFill ?? 0) * 100)}% full · {s.capacity.fullSquads}{" "}
            at capacity
          </span>
        </KPI.Footer>
      </Tile>
    </section>
  );
}
