import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useT } from "@/lib/i18n";
import type { AdminSportRow } from "@academorix/api";
import { TERMINOLOGY_KEYS, type SportKey, type Terminology } from "@academorix/domain";
import { ArrowLeft, Pencil } from "@gravity-ui/icons";
import { Button, Card, Chip, Skeleton } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { useMediaQuery } from "./crud/use-media-query";
import { PageTabs, useUrlView } from "./layout";

import { CustomFieldsPanel } from "./custom-fields";
import { GoalSettingsPanel } from "./development/goal-settings-panel";
import { CardStudio } from "./player-card";
import { useSportList } from "./refine";
import { AttributeSubset } from "./sports-attributes";
import { SportListItem } from "./sports-list-item";
import { SportsMap, capabilityLabel } from "./sports-map";
import { SportRulesPanel } from "./sports-rules-panel";
import { ViewOnlyNote } from "./structure-kit";
import { ErrorNote, Panel } from "./ui";
import { KpiStrip, MetricKpi } from "./analytics";
import { Notice } from "@/components/platform";

/*
 * Tenant sport overlay: switch sports on/off (inline — a toggle), relabel their words
 * (a route drawer at /settings/sports/:sportKey, routes/settings.tsx), pick the attribute subset
 * new assessments show (`activeAttributeKeys`, inline checkboxes), and read how the sport
 * scores (Rules, read-only). Plus the Map of every registry sport, the academy's
 * player-card setting: hide numbers on juniors' cards (`cardSettings.hideNumbersUnderAge`), and
 * the goals setting: active goals per athlete (`GoalSettingsPanel`), and the academy's own
 * enrollment fields (`CustomFieldsPanel`, row 2.52b).
 */

export const TERM_LABEL = {
  event: "console.sportsSettings.term.event",
  events: "console.sportsSettings.term.events",
  training: "console.sportsSettings.term.training",
  venue: "console.sportsSettings.term.venue",
  score: "console.sportsSettings.term.score",
  mvp: "console.sportsSettings.term.mvp",
  squad: "console.sportsSettings.term.squad",
  position: "console.sportsSettings.term.position",
} as const satisfies Record<keyof Terminology, AcademorixMessageKey>;

const TABS = ["sports", "map", "rules"] as const;

/** Settings → Sports & terminology: master-detail (list of sports, the picked one's tabs), the map and programme rules. */
export function SportsSettingsView() {
  const t = useT();
  const q = useSportList();
  const data = q.data;
  const enabled = data?.sports.filter((s) => s.enabled).length ?? 0;
  // The tab is in the address (?tab=map), so a reload or a shared link keeps it.
  const [tab, setTab] = useUrlView("tab", TABS, "sports");
  // The sport open in the detail; the Map's "Open" sets it and switches to the Sports tab.
  const [picked, setPicked] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      {/* The page header (icon, title, what it controls) is the settings one, in SportsInSettings. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-data text-muted">
          {data
            ? t("console.sportsSettings.enabledCount", { enabled, total: data.sports.length })
            : null}
        </p>
        {data && !data.canManage ? <ViewOnlyNote /> : null}
      </div>
      <p className="type-small max-w-2xl text-muted">{t("console.sportsSettings.behaviourNote")}</p>
      <PageTabs
        ariaLabel={t("settings.item.sports")}
        param={false}
        tabs={[
          { id: "sports", label: t("console.signup.academy.sports") },
          { id: "map", label: t("console.sportsMap.tab") },
          { id: "rules", label: t("console.sportsSettings.programmeRules") },
        ]}
        value={tab}
        onChange={setTab}
      >
        <PageTabs.Panel className="pt-4" id="sports">
          {q.isError ? (
            <Panel title={t("console.signup.academy.sports")}>
              <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
            </Panel>
          ) : !data ? (
            <div
              aria-busy="true"
              aria-label={t("console.common.loading.sports")}
              className="space-y-3"
              role="status"
            >
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          ) : (
            <SportsMasterDetail
              canManage={data.canManage}
              picked={picked}
              sports={data.sports}
              onPick={setPicked}
            />
          )}
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="map">
          <SportsMap
            loading={q.isPending}
            sports={data?.sports}
            onOpen={(key: SportKey) => {
              setPicked(key);
              setTab("sports");
            }}
          />
        </PageTabs.Panel>
        <PageTabs.Panel className="space-y-6 pt-4" id="rules">
          <CardStudio compact />
          <GoalSettingsPanel />
          <CustomFieldsPanel />
        </PageTabs.Panel>
      </PageTabs>
    </div>
  );
}

function SportsMasterDetail({
  sports,
  canManage,
  picked,
  onPick: setPicked,
}: {
  sports: readonly AdminSportRow[];
  canManage: boolean;
  picked: string | null;
  onPick: (key: string | null) => void;
}) {
  const t = useT();
  const wide = useMediaQuery("(min-width: 1024px)");
  // Wide: the first sport is always open. Narrow: list first, then push the detail.
  const key = picked ?? (wide ? (sports[0]?.sportKey ?? null) : null);
  const row = sports.find((s) => s.sportKey === key) ?? null;
  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      {wide || !row ? (
        <ul aria-label={t("console.signup.academy.sports")} className="space-y-1.5">
          {sports.map((s) => (
            <li key={s.sportKey}>
              <SportListItem
                canManage={canManage}
                row={s}
                selected={s.sportKey === key}
                onPick={() => setPicked(s.sportKey)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {row ? (
        <div className="min-w-0 space-y-3">
          {!wide ? (
            <Button size="sm" variant="ghost" onPress={() => setPicked(null)}>
              <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.signup.academy.sports")}
            </Button>
          ) : null}
          <SportDetail canManage={canManage} row={row} />
        </div>
      ) : null}
    </div>
  );
}

function SportDetail({ row, canManage }: { row: AdminSportRow; canManage: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const overridden = Object.keys(row.overrides).length;
  const blocked = row.enabled && row.disableBlockedReason !== null;
  return (
    <Card className="gap-4 p-4">
      <h2 className="type-h3">{row.name}</h2>
      <section
        aria-labelledby={`${row.sportKey}-overview`}
        className="space-y-4 border-t border-separator pt-4"
      >
        <h3 className="type-h4" id={`${row.sportKey}-overview`}>
          {t("console.sportsSettings.tab.overview")}
        </h3>
        {blocked ? (
          <Notice kind="info" title={t("console.sportsSettings.cantSwitchOff")}>
            {row.disableBlockedReason}
          </Notice>
        ) : null}
        <div>
          <p className="type-label mb-2 text-muted">{t("console.sportsSettings.capabilities")}</p>
          <ul className="flex flex-wrap gap-1.5">
            {row.capabilities.length ? (
              row.capabilities.map((c) => (
                <li key={c}>
                  <Chip size="sm" variant="soft">
                    <Chip.Label>{capabilityLabel(t, c)}</Chip.Label>
                  </Chip>
                </li>
              ))
            ) : (
              <li className="type-small text-muted">
                {t("console.sportsSettings.coreScheduling")}
              </li>
            )}
          </ul>
        </div>
        {/* Enrolled / teams on the KPI primitive (E23); the branch list stays a plain fact. */}
        <KpiStrip label={row.name}>
          <MetricKpi
            label={t("console.athletes.enrollments.enrolled")}
            value={row.activeEnrollments}
          />
          <MetricKpi label={t("console.analytics.coach.teams")} value={row.teamCount} />
        </KpiStrip>
        <div className="min-w-0 type-small">
          <p className="type-label text-muted">{t("console.plan.page.branches")}</p>
          <p className="mt-1">
            {row.branches.join(", ") || (
              <span className="text-muted">{t("console.athletes.list.none")}</span>
            )}
          </p>
        </div>
      </section>
      <section
        aria-labelledby={`${row.sportKey}-terminology`}
        className="space-y-4 border-t border-separator pt-4"
      >
        <h3 className="type-h4" id={`${row.sportKey}-terminology`}>
          {t("console.sportsSettings.tab.terminology")}
        </h3>
        <div className="flex items-center justify-between gap-2">
          <p className="type-label text-muted">
            {overridden
              ? t("console.sportsSettings.terminologyRelabelled", { count: overridden })
              : t("console.sportsSettings.terminology")}
          </p>
          {canManage ? (
            <Button
              size="sm"
              variant="ghost"
              onPress={() => void navigate(`/settings/sports/${row.sportKey}`)}
            >
              <Pencil aria-hidden className="size-3.5" />
              {t("console.sportsSettings.relabel")}
            </Button>
          ) : null}
        </div>
        <dl className="divide-y divide-separator type-small">
          {TERMINOLOGY_KEYS.map((k) => (
            <div key={k} className="flex justify-between gap-3 py-2">
              <dt className="text-muted">{t(TERM_LABEL[k])}</dt>
              <dd className={row.overrides[k] ? "font-semibold" : undefined}>
                {row.terminology[k]}
                {row.overrides[k] ? (
                  <span className="type-caption ms-2 font-normal text-muted">
                    {t("console.sportsSettings.relabelledFrom", { value: row.defaults[k] })}
                  </span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section
        aria-labelledby={`${row.sportKey}-assessment`}
        className="space-y-4 border-t border-separator pt-4"
      >
        <h3 className="type-h4" id={`${row.sportKey}-assessment`}>
          {t("console.sportsSettings.tab.assessment")}
        </h3>
        <AttributeSubset canManage={canManage} row={row} />
      </section>
      <section
        aria-labelledby={`${row.sportKey}-rules`}
        className="space-y-4 border-t border-separator pt-4"
      >
        <h3 className="type-h4" id={`${row.sportKey}-rules`}>
          {t("console.sportsSettings.tab.rules")}
        </h3>
        <SportRulesPanel sportKey={row.sportKey} />
      </section>
    </Card>
  );
}
