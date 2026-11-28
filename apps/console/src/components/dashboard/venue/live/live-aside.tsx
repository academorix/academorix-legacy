import type { VenueLiveShape } from "@academorix/api";
import { kindOf, liveLabel, type Space, type VenueLive } from "@academorix/venue";
import { ArrowUpRightFromSquare, Xmark } from "@gravity-ui/icons";
import { Button, Chip, Tabs } from "@heroui/react";
import { KPIGroup } from "@heroui-pro/react/kpi-group";

import { MetricKpi } from "@/components/dashboard/analytics/metric-kpi";
import { formatTime, formatTimeRange } from "@/components/dashboard/datetime";
import { useT } from "@/lib/i18n";

import { BuildingPanel, type BuildingPanelProps } from "./live-building";
import { STATUS_COLOR } from "./live-list";
import { countText, HIRED_LINE, lineText, type LineWords, type Words } from "./live-state";

/*
 * The aside (W5, W7): Now (the figures of the moment), Details (the chosen space: what is on, what comes
 * next, a way to the full record) and Building (V13: lights, gates, AC and pool through the venue's providers,
 * status only). Counts and names of what is on only; a hire never names the hirer.
 */

export type AsideTab = "now" | "details" | "building";

export interface LiveAsideProps {
  tab: AsideTab;
  onTab(tab: AsideTab): void;
  data: VenueLiveShape | undefined;
  live: VenueLive | null;
  words: Words;
  lineWords: LineWords;
  counted: boolean;
  /** "Now" or the moment shown ("17:30"), in the academy's clock. */
  momentLabel: string;
  space: Space | null;
  levelName: string | null;
  /** The venue is an academy venue the person can open the facility record of. */
  onOpenRecord(): void;
  onClear(): void;
  /** The venue and moment the Building tab reads. */
  venueId: BuildingPanelProps["venueId"];
  at: string;
}

export function LiveAside(p: LiveAsideProps) {
  const t = useT();
  return (
    <Tabs
      className="flex min-h-0 flex-1 flex-col"
      selectedKey={p.tab}
      onSelectionChange={(k) => p.onTab(k as AsideTab)}
    >
      <Tabs.List aria-label={t("console.venue.aside")} className="h-12 shrink-0 px-2">
        <Tabs.Tab id="now">{t("console.venue.tab.now")}</Tabs.Tab>
        <Tabs.Tab id="details">{t("console.venue.tab.details")}</Tabs.Tab>
        <Tabs.Tab id="building">{t("console.venue.tab.building")}</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="now">
        <NowPanel {...p} />
      </Tabs.Panel>
      <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="details">
        <DetailsPanel {...p} />
      </Tabs.Panel>
      <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="building">
        {p.tab === "building" ? (
          <BuildingPanel at={p.at} selectedSpaceId={p.space?.id ?? null} venueId={p.venueId} />
        ) : null}
      </Tabs.Panel>
    </Tabs>
  );
}

function NowPanel(p: LiveAsideProps) {
  const t = useT();
  const totals = p.data?.totals;
  return (
    <div className="flex flex-col gap-4 pt-2">
      <p className="type-small text-muted">
        {t("console.venue.now.moment", { moment: p.momentLabel })}
      </p>
      <KPIGroup
        aria-label={t("console.venue.now.figures")}
        className="grid grid-cols-2 gap-px bg-separator"
        role="group"
      >
        <MetricKpi
          display={
            totals
              ? p.counted
                ? t("console.venue.kpi.inValue", { arrived: totals.in, expected: totals.expected })
                : String(totals.expected)
              : undefined
          }
          label={p.counted ? t("console.venue.kpi.in") : t("console.venue.kpi.expected")}
          value={totals ? totals.expected : undefined}
        />
        <MetricKpi
          label={t("console.venue.kpi.sessions")}
          value={totals ? totals.sessions : undefined}
        />
        <MetricKpi label={t("console.venue.kpi.hires")} value={totals ? totals.hires : undefined} />
        <MetricKpi
          label={t("console.venue.kpi.clashes")}
          tone={totals && totals.clashes > 0 ? "danger" : undefined}
          value={totals ? totals.clashes : undefined}
        />
      </KPIGroup>
      {p.data ? (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 type-small">
          <dt className="text-muted">{t("console.venue.now.lights")}</dt>
          <dd className="tabular-nums">{p.data.lightsOn.length}</dd>
          <dt className="text-muted">{t("console.venue.now.updated")}</dt>
          <dd className="tabular-nums">{formatTime(p.data.updatedAt)}</dd>
        </dl>
      ) : null}
      {!p.counted && p.data ? (
        <p className="type-small text-muted">{t("console.venue.now.checkInsLater")}</p>
      ) : null}
    </div>
  );
}

function DetailsPanel(p: LiveAsideProps) {
  const t = useT();
  const row = p.space ? p.data?.spaces[p.space.id] : undefined;
  if (!p.space)
    return <p className="pt-4 type-small text-muted">{t("console.venue.details.choose")}</p>;
  const l = liveLabel(p.space.id, p.live);
  const line = lineText(row?.line, p.lineWords);
  const counts = countText(row?.count, p.counted, t);
  return (
    <div className="flex flex-col gap-4 pt-2" data-testid="space-details">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h3 className="truncate type-heading-sm">{p.space.name}</h3>
          <span className="type-caption text-muted">
            {[p.levelName, kindOf(p.space.kind).label, `${p.space.rect[2]} x ${p.space.rect[3]} m`]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        <Button
          isIconOnly
          aria-label={t("console.venue.details.clear")}
          size="sm"
          variant="ghost"
          onPress={p.onClear}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </div>

      <section className="flex flex-col gap-2" aria-label={t("console.venue.details.status")}>
        <div className="flex items-center gap-2">
          <Chip color={STATUS_COLOR[l.word]} size="sm" variant="soft">
            <Chip.Label>{p.words[l.word]}</Chip.Label>
          </Chip>
          {row?.startsAt && row.endsAt && l.word !== "free" ? (
            <span className="type-small tabular-nums text-muted">
              {formatTimeRange(row.startsAt, row.endsAt)}
            </span>
          ) : null}
        </div>
        {line && l.word !== "closed" && l.word !== "clash" ? (
          <p className="type-body">{line}</p>
        ) : null}
        {counts ? <p className="type-small text-muted">{counts}</p> : null}
        {l.word === "free" ? (
          <p className="type-small text-muted">{t("console.venue.details.free")}</p>
        ) : null}
        {l.word === "clash" ? (
          <p className="type-small text-danger">{t("console.venue.details.clash")}</p>
        ) : null}
      </section>

      <section className="flex flex-col gap-2" aria-label={t("console.venue.details.upcoming")}>
        <h4 className="type-label">{t("console.venue.details.upcoming")}</h4>
        {row && row.upcoming.length ? (
          <ul className="flex flex-col divide-y divide-separator">
            {row.upcoming.map((u) => (
              <li key={`${u.kind}-${u.startsAt}`} className="flex flex-col gap-0.5 py-2">
                <span className="type-small tabular-nums">
                  {formatTimeRange(u.startsAt, u.endsAt)}
                </span>
                <span className="type-caption text-muted">
                  {[
                    t(`console.venue.upcoming.${u.kind}`),
                    u.line === HIRED_LINE ? null : lineText(u.line, p.lineWords),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-small text-muted">{t("console.venue.details.nothingNext")}</p>
        )}
      </section>

      <Button className="self-start" size="sm" variant="secondary" onPress={p.onOpenRecord}>
        {t("console.venue.details.openRecord")}
        <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
    </div>
  );
}
