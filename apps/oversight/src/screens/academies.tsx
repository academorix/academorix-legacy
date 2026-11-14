import type {
  AcademiesQuery,
  Band,
  OversightSession,
  RegisterFigure,
  RegisterLicenceFilter,
  RegisterRow,
  RegisterSummary,
  ReportsThrough,
  SportKey,
} from "@academorix/oversight-api";
import { useAcademies, useRegisterSummary } from "@academorix/oversight-api/react";
import { CircleInfo, Clock } from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button, SearchField } from "@heroui/react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import { AcademiesSwitch } from "@/components/academies-switch";
import { GateChip, Ltr } from "@/components/case-kit";
import { DataTable, type Column } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { KpiTile, KpiTiles } from "@/components/kpi";
import {
  AsOfLine,
  BandChip,
  CountValue,
  InitialsTile,
  LicenceChip,
  QueryState,
  ToneChip,
  useFindingsText,
  useLicenceLine,
} from "@/components/kit";
import { ALL, ScopePicker, SPORTS, SportPicker } from "@/components/map-filters";
import { Picker } from "@/components/picker";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";

/*
 * The academies register (design canvas, board CcRegister): every academy inside the official's
 * reach, lowest band first. The figures of the head are the server's and each one filters the
 * list; the filters live in the address, so a link from the overview ("?status=expiring") lands
 * on the same list. Athletes are a count, never a list.
 */

const BANDS: readonly Band[] = ["meets", "improving", "below", "provisional", "none"];
const ROUTES: readonly ReportsThrough[] = ["academorix", "portal", "import"];
const STATUSES: readonly RegisterLicenceFilter[] = [
  "any_licensed",
  "licensed",
  "conditions",
  "expiring",
  "lapsed",
  "paused_or_suspended",
  "paused",
  "suspended",
  "revoked",
  "applicant",
];
const PAGE = 25;

const oneOf = <T extends string>(list: readonly T[], value: string | null): T | undefined =>
  list.find((x) => x === value);

/** The register's filters, read from and written to the address. */
function useRegisterFilters() {
  const [params, setParams] = useSearchParams();
  const filters = {
    q: params.get("q") ?? "",
    scope: params.get("scope") ?? undefined,
    sport: oneOf(SPORTS, params.get("sport")),
    band: oneOf(BANDS, params.get("band")),
    status: oneOf(STATUSES, params.get("status")),
    through: oneOf(ROUTES, params.get("through")),
  };
  const set = (changes: Record<string, string | null | undefined>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  return { filters, set };
}

function Figures({
  summary,
  band,
  status,
  onPick,
}: {
  summary: RegisterSummary;
  band: Band | undefined;
  status: RegisterLicenceFilter | undefined;
  onPick: (figure: RegisterFigure) => void;
}) {
  const { t, band: bandWord } = useI18n();
  const { n } = useFmt();
  const label = (f: RegisterFigure) =>
    f.key === "below" ? bandWord("below") : t(`oversight.register.figure.${f.key}`);
  return (
    <KpiTiles
      className="grid-cols-2 sm:grid-cols-4 xl:grid-cols-7"
      label={t("oversight.register.figures")}
      layout="grid"
    >
      {summary.figures.map((f) => (
        <KpiTile
          key={f.key}
          hint={t(`oversight.register.figureHint.${f.key}`, { detail: n(f.detail ?? 0) })}
          isSelected={(f.filter.band ?? undefined) === band && f.filter.licenceStatus === status}
          label={label(f)}
          value={n(f.count)}
          onPress={() => onPick(f)}
        />
      ))}
    </KpiTiles>
  );
}

function useColumns(): Column<RegisterRow>[] {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const names = useNames();
  const licenceLine = useLicenceLine();
  const findings = useFindingsText();
  return [
    {
      id: "academy",
      header: t("oversight.drawer.academy.label"),
      cell: (row) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <InitialsTile initials={row.initials} />
          <span className="min-w-0">
            <EntityLink className="font-semibold" entity={{ kind: "academy", id: row.academy.id }}>
              {text(row.academy.name)}
            </EntityLink>
            <span className="block text-xs font-normal text-muted">
              {row.place ? `${text(row.place)} · ` : ""}
              {names.office(row.officeId)}
            </span>
          </span>
        </span>
      ),
    },
    {
      id: "sports",
      header: t("oversight.drawer.sports"),
      cell: (row) => {
        const [first, ...rest] = row.sports;
        return (
          <span className="whitespace-nowrap">
            {first ? td(`oversight.sport.${first}`, first) : ""}
            {rest.length ? (
              <span className="text-muted">
                {" "}
                {t("oversight.register.more", { count: rest.length })}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      id: "athletes",
      header: t("oversight.overview.kpi.athletes"),
      align: "end",
      cell: (row) =>
        row.athletes ? <CountValue value={row.athletes} /> : t("oversight.drawer.noneYet"),
    },
    {
      id: "licence",
      header: t("oversight.register.col.licence"),
      cell: (row) => (
        <span className="block space-y-1">
          <LicenceChip status={row.licence.status} />
          <span className="block text-xs whitespace-nowrap text-muted">
            {licenceLine(row.licence)}
          </span>
          <span className="block text-xs text-muted">
            <Ltr>{row.licence.number}</Ltr>
          </span>
        </span>
      ),
    },
    {
      id: "band",
      header: t("oversight.register.col.band"),
      cell: (row) => (
        <span className="flex flex-col items-start gap-1">
          <BandChip band={row.band} score={row.score} />
          {row.gateFailed ? <GateChip failed /> : null}
          {row.selfDeclared ? (
            <ToneChip
              icon={CircleInfo}
              label={t("oversight.register.selfDeclared", { count: row.selfDeclaredItems ?? 0 })}
              tone="default"
            />
          ) : null}
          {row.figuresFrom ? (
            <ToneChip
              icon={Clock}
              label={t("oversight.register.from", { date: date(row.figuresFrom) })}
              tone="warning"
            />
          ) : null}
        </span>
      ),
    },
    {
      id: "inspection",
      header: t("oversight.drawer.lastInspection"),
      cell: (row) => (
        <span className="block space-y-0.5">
          <span className="block whitespace-nowrap">
            {row.lastInspection
              ? date(row.lastInspection.date)
              : t("oversight.register.neverVisited")}
          </span>
          <span className="block text-xs text-muted">
            {row.licence.status === "applicant"
              ? t("oversight.register.beforeLicence")
              : row.openFindings === 0
                ? t("oversight.register.noOpenFindings")
                : t("oversight.register.openFindings", {
                    findings: findings(row.openFindingsBySeverity),
                  })}
            {row.correctiveOverdue > 0
              ? ` · ${t("oversight.register.overdue", { count: n(row.correctiveOverdue) })}`
              : ""}
          </span>
        </span>
      ),
    },
    {
      id: "through",
      header: t("oversight.drawer.reportsThrough"),
      cell: (row) => td(`oversight.through.${row.reportsThrough}`, row.reportsThrough),
    },
  ];
}

export function AcademiesScreen({ session }: { session: OversightSession }) {
  const { t, td, band: bandWord } = useI18n();
  const { n } = useFmt();
  const { filters, set } = useRegisterFilters();
  const columns = useColumns();

  // Typing searches after a short pause; the address keeps the word.
  const [typed, setTyped] = useState(filters.q);
  useEffect(() => {
    if (typed === filters.q) return;
    const timer = setTimeout(() => set({ q: typed.trim() || null }), 300);
    return () => clearTimeout(timer);
    // `set` is new each render; the pause depends only on what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, filters.q]);

  // "Show more" asks for a longer first page of the same list; a changed filter starts over.
  const [limit, setLimit] = useState(PAGE);
  const signature = JSON.stringify(filters);
  useEffect(() => setLimit(PAGE), [signature]);

  const query: AcademiesQuery = {
    ...(filters.q ? { q: filters.q } : {}),
    ...(filters.scope ? { scope: filters.scope } : {}),
    ...(filters.sport ? { sport: filters.sport } : {}),
    ...(filters.band ? { band: filters.band } : {}),
    ...(filters.status ? { licenceStatus: filters.status } : {}),
    ...(filters.through ? { reportsThrough: filters.through } : {}),
    limit,
  };
  const summary = useRegisterSummary(filters.scope ? { scope: filters.scope } : {});
  const list = useAcademies(query);
  const filtered = Boolean(
    filters.q || filters.sport || filters.band || filters.status || filters.through,
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="type-page-title flex flex-wrap items-baseline gap-x-3">
            {t("oversight.nav.academies")}
            {summary.data ? <span className="text-muted">{n(summary.data.total)}</span> : null}
          </h1>
          {summary.data ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <span>
                {t("oversight.register.through", {
                  academorix: n(summary.data.reportsThrough.academorix),
                  portal: n(summary.data.reportsThrough.portal),
                  import: n(summary.data.reportsThrough.import),
                })}
              </span>
              <AsOfLine at={summary.data.workedOutAt} />
            </p>
          ) : null}
        </div>
        <AcademiesSwitch current="register" session={session} />
      </header>

      <QueryState query={summary} rows={2}>
        {(data) => (
          <Figures
            band={filters.band}
            status={filters.status}
            summary={data}
            onPick={(f) =>
              set({ band: f.filter.band ?? null, status: f.filter.licenceStatus ?? null })
            }
          />
        )}
      </QueryState>

      <div className="flex flex-wrap items-end gap-3">
        <SearchField
          aria-label={t("oversight.register.search")}
          className="w-full sm:w-72"
          value={typed}
          variant="secondary"
          onChange={setTyped}
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input
              className="text-base sm:text-sm"
              placeholder={t("oversight.register.search")}
            />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        <ScopePicker
          session={session}
          value={filters.scope ?? ALL}
          onChange={(scope) => set({ scope: scope === ALL ? null : scope })}
        />
        <SportPicker
          value={filters.sport ?? null}
          onChange={(sport: SportKey | null) => set({ sport })}
        />
        <Picker
          className="w-48"
          label={t("oversight.register.col.band")}
          options={[
            { id: ALL, label: t("oversight.register.allBands") },
            ...BANDS.map((b) => ({ id: b, label: bandWord(b) })),
          ]}
          value={filters.band ?? ALL}
          onChange={(id) => set({ band: id === null || id === ALL ? null : id })}
        />
        <Picker
          className="w-48"
          label={t("oversight.map.filter.through")}
          options={[
            { id: ALL, label: t("oversight.map.filter.allRoutes") },
            ...ROUTES.map((r) => ({ id: r, label: td(`oversight.through.${r}`, r) })),
          ]}
          value={filters.through ?? ALL}
          onChange={(id) => set({ through: id === null || id === ALL ? null : id })}
        />
        {filtered ? (
          <Button
            size="sm"
            variant="ghost"
            onPress={() => {
              setTyped("");
              set({ q: null, sport: null, band: null, status: null, through: null });
            }}
          >
            {t("oversight.register.clear")}
          </Button>
        ) : null}
      </div>

      <QueryState query={list} rows={8}>
        {(page) =>
          page.items.length ? (
            <section className="space-y-3">
              <DataTable
                caption={t("oversight.nav.academies")}
                columns={columns}
                getRowId={(row) => row.academy.id}
                minWidth={1040}
                rows={page.items}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted">
                  {t("oversight.register.listed", {
                    shown: n(page.items.length),
                    total: n(page.total),
                  })}
                </p>
                {page.nextCursor && limit < 100 ? (
                  <Button
                    isPending={list.isFetching}
                    size="sm"
                    variant="secondary"
                    onPress={() => setLimit((l) => Math.min(100, l + PAGE))}
                  >
                    {t("oversight.register.showMore")}
                  </Button>
                ) : null}
              </div>
            </section>
          ) : (
            <EmptyState>
              <EmptyState.Header>
                <EmptyState.Title>{t("oversight.register.empty.title")}</EmptyState.Title>
                <EmptyState.Description>
                  {page.total > 0
                    ? t("oversight.register.empty.counted", { total: n(page.total) })
                    : t("oversight.register.empty.body")}
                </EmptyState.Description>
              </EmptyState.Header>
            </EmptyState>
          )
        }
      </QueryState>
    </div>
  );
}
