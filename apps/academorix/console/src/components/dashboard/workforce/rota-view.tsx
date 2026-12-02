import type { WorkforcePlanFinding, WorkforceShift } from "@academorix/api";
import {
  useAdminStaff,
  useInfiniteWorkforceShifts,
  useWorkforcePlanCheck,
} from "@academorix/api/react";
import { avatarRoleFor, type AvatarRole } from "@academorix/domain";
import {
  CircleExclamation,
  LayoutCellsLarge,
  PaperPlane,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router";

import { Kpi, KpiGroup } from "@/components/platform/kpi";
import { PageState } from "@/components/platform/page-states";
import { Pressable } from "@/components/platform/pressable";
import { DayField } from "@/components/platform/day-field";
import { useT } from "@/components/i18n/i18n";

import {
  academyToday,
  formatDate,
  formatShortDate,
  formatTimeRange,
  formatWeekday,
} from "../datetime";
import { OverlaySheet } from "../drawer";
import { DateNav, PageShell } from "../layout";
import { EnumCombobox } from "../pickers";
import { StaffAvatar } from "../staff-avatar";
import {
  isIsoDate,
  today,
  useCanManageWorkforce,
  useHoursText,
  useStaffNames,
  useVenueNames,
} from "./kit";
import { AddShiftForm, ApplyTemplateForm, PublishForm } from "./rota-forms";
import {
  buildRotaGrid,
  findingsByShift,
  rotaCounts,
  shiftDate,
  weekDays,
  worstSeverity,
} from "./rota-model";
import {
  OpenShiftButton,
  SeverityChip,
  ShiftDrawer,
  useFindingText,
  useRoleLabel,
  type FindingContext,
} from "./rota-parts";

/*
 * Workforce → Duty rota (`/workforce/rota`, ACA-2485, board RotaPlan): the planner. Seven days from
 * a start day (`?from=`, default today; `?venue=`), one row per person on a shift and a row of open
 * shifts, the rota's figures, and the plan check's findings for the week. A manager adds a shift,
 * builds the week from a shift template, opens a shift to put a person on it or cancel it, and
 * publishes the week's drafts. Every layer has an address: `?layer=add|apply|publish`,
 * `?shift=<id>`, `?template=<id>` with `layer=apply`.
 *
 * The server decides everything that matters: the venues the person reaches, the findings (a BLOCK
 * is never published past; warnings need a manager's reason, audited), who may take a shift. The
 * manage buttons only hide what a viewer could not use; the server still refuses it.
 */

const DAYS = 7;
/** One planner row: the person, then the seven days. */
const ROW = "grid grid-cols-[12rem_repeat(7,minmax(0,1fr))] items-start";
type Layer = "add" | "apply" | "publish";
const LAYERS: readonly Layer[] = ["add", "apply", "publish"];
const isLayer = (v: string | null): v is Layer => v !== null && LAYERS.some((l) => l === v);

/** The academy's local date of an instant. */
const dayOf = (iso: string) => academyToday(new Date(iso));

export function WorkforceRotaView() {
  const t = useT();
  const canManage = useCanManageWorkforce();
  const [params, setParams] = useSearchParams();
  const asked = params.get("from");
  const from = isIsoDate(asked) ? asked : today();
  const venue = params.get("venue");
  const layerParam = params.get("layer");
  const layer = canManage && isLayer(layerParam) ? layerParam : null;
  const shiftParam = params.get("shift");
  const days = useMemo(() => weekDays(from, DAYS), [from]);
  const to = shiftDate(from, DAYS - 1);
  const venues = useVenueNames();
  const names = useStaffNames();
  const roles = useAvatarRoles();
  const hoursText = useHoursText();
  const findingText = useFindingText();

  // A day either side, so a shift that starts in the evening of the day before is still read; the
  // grid keeps only the shifts whose academy-local day is a column.
  const shifts = useInfiniteWorkforceShifts({
    from: `${shiftDate(from, -1)}T00:00:00Z`,
    to: `${shiftDate(from, DAYS + 1)}T00:00:00Z`,
    venueId: venue ?? undefined,
    limit: 100,
  });
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = shifts;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const all = useMemo(() => (shifts.data?.pages ?? []).flatMap((p) => p.items), [shifts.data]);
  const inWeek = useMemo(() => {
    const cols = new Set(days);
    return all.filter((s) => cols.has(dayOf(s.startsAt)));
  }, [all, days]);
  const plan = useWorkforcePlanCheck({ from, to, venueId: venue ?? undefined });

  const nameOf = (id: string) => names.get(id) ?? t("console.workforce.someone");
  const grid = useMemo(
    () => buildRotaGrid(inWeek, days, dayOf, (id) => names.get(id) ?? id),
    [inWeek, days, names],
  );
  const counts = rotaCounts(inWeek);
  const byShift = useMemo(() => findingsByShift(plan.data?.findings ?? []), [plan.data]);
  const shiftsById = useMemo(() => new Map(all.map((s) => [s.id, s])), [all]);
  const findingContext: FindingContext = {
    names,
    venues: venues.names,
    shifts: shiftsById,
    dayOf,
  };
  const drafts = inWeek.filter((s) => s.status !== "cancelled" && s.publishedAt === null);
  const opened = shiftParam ? shiftsById.get(shiftParam) : undefined;

  const setParam = (changes: Record<string, string | null>) =>
    setParams(
      (p) => {
        const out = new URLSearchParams(p);
        for (const [k, v] of Object.entries(changes)) {
          if (v) out.set(k, v);
          else out.delete(k);
        }
        return out;
      },
      { replace: true },
    );
  const goTo = (day: string) => setParam({ from: day === today() ? null : day });
  const openShift = (id: string) => setParam({ shift: id, layer: null });

  const loading = shifts.isPending || hasNextPage;
  const kpiState = shifts.isPending ? "loading" : shifts.error ? "failed" : undefined;
  const planState = plan.isPending ? "loading" : plan.error ? "failed" : undefined;

  return (
    <PageShell
      actions={
        canManage ? (
          <>
            <Button variant="secondary" onPress={() => setParam({ layer: "apply", shift: null })}>
              <LayoutCellsLarge aria-hidden className="size-4" />
              {t("console.workforce.plan.build")}
            </Button>
            <Button variant="secondary" onPress={() => setParam({ layer: "add", shift: null })}>
              <Plus aria-hidden className="size-4" />
              {t("console.workforce.plan.addShift")}
            </Button>
            <Button variant="primary" onPress={() => setParam({ layer: "publish", shift: null })}>
              <PaperPlane aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.workforce.plan.publish")}
            </Button>
          </>
        ) : null
      }
      description={t("console.workforce.plan.hint")}
      title={t("console.workforce.rota.title")}
      variant="list"
    >
      <div className="space-y-5">
        <KpiGroup label={t("console.workforce.plan.kpis")}>
          <Kpi
            detail={t("console.workforce.plan.filledDetail", { filled: counts.filled })}
            label={t("console.workforce.plan.shifts")}
            state={kpiState}
            value={shifts.data ? String(counts.total) : null}
            onRetry={() => void shifts.refetch()}
          />
          <Kpi
            detail={
              counts.open > 0
                ? t("console.workforce.plan.openDetail")
                : t("console.workforce.plan.openNone")
            }
            href="/workforce/open-shifts"
            label={t("console.workforce.plan.openShifts")}
            state={kpiState}
            tone={counts.open > 0 ? "warning" : undefined}
            value={shifts.data ? String(counts.open) : null}
            onRetry={() => void shifts.refetch()}
          />
          <Kpi
            detail={
              counts.drafts > 0
                ? t("console.workforce.plan.draftsDetail")
                : t("console.workforce.plan.draftsNone")
            }
            label={t("console.workforce.plan.drafts")}
            state={kpiState}
            tone={counts.drafts > 0 ? "warning" : undefined}
            value={shifts.data ? String(counts.drafts) : null}
            onRetry={() => void shifts.refetch()}
          />
          <Kpi
            detail={
              plan.data
                ? t("console.workforce.plan.checksDetail", {
                    blocks: plan.data.blocks,
                    warnings: plan.data.warnings,
                  })
                : undefined
            }
            label={t("console.workforce.plan.checks")}
            state={planState}
            tone={
              plan.data && plan.data.blocks > 0
                ? "danger"
                : plan.data && plan.data.warnings > 0
                  ? "warning"
                  : undefined
            }
            value={plan.data ? String(plan.data.findings.length) : null}
            onRetry={() => void plan.refetch()}
          />
        </KpiGroup>

        <div className="flex flex-wrap items-end gap-3">
          <DateNav
            label={t("console.workforce.plan.week", { from: formatDate(from), to: formatDate(to) })}
            nextLabel={t("console.workforce.plan.nextWeek")}
            prevLabel={t("console.workforce.plan.prevWeek")}
            onNext={() => goTo(shiftDate(from, DAYS))}
            onPrev={() => goTo(shiftDate(from, -DAYS))}
            onToday={() => goTo(today())}
          />
          <div className="w-48">
            <DayField
              label={t("console.workforce.rota.from")}
              value={from}
              onChange={(v) => (isIsoDate(v) ? goTo(v) : undefined)}
            />
          </div>
          <div className="w-56">
            <EnumCombobox
              allLabel={t("console.workforce.allVenues")}
              isLoading={venues.isLoading}
              label={t("console.workforce.venue")}
              options={venues.options}
              value={venue}
              onChange={(v) => setParam({ venue: v && v !== "all" ? v : null })}
            />
          </div>
        </div>

        <PageState
          count={shifts.data ? inWeek.length : undefined}
          empty={{
            title: t("console.workforce.rota.empty"),
            why: t("console.workforce.plan.emptyHint", {
              from: formatDate(from),
              to: formatDate(to),
            }),
            action: canManage ? (
              <Button variant="secondary" onPress={() => setParam({ layer: "apply" })}>
                {t("console.workforce.plan.build")}
              </Button>
            ) : undefined,
          }}
          error={shifts.error}
          isPending={loading}
          label={t("console.workforce.rota.loading")}
          rows={6}
          onRetry={() => void shifts.refetch()}
        >
          {/* Wide screens: the week as a grid, one row per person (a calendar, not a record list). */}
          <div
            aria-label={t("console.workforce.plan.gridCaption", {
              from: formatDate(from),
              to: formatDate(to),
            })}
            className="hidden overflow-hidden rounded-surface border border-separator bg-surface lg:block"
            role="table"
          >
            <div role="rowgroup">
              <div className={clsx(ROW, "border-b border-separator")} role="row">
                <div className="type-label px-3 py-2 text-start text-muted" role="columnheader">
                  {t("console.workforce.plan.staff")}
                </div>
                {days.map((d) => (
                  <div
                    key={d}
                    aria-current={d === today() ? "date" : undefined}
                    className="type-label px-2 py-2 text-start text-muted"
                    role="columnheader"
                  >
                    <span className="block">{formatWeekday(new Date(`${d}T12:00:00Z`))}</span>
                    <span className={clsx("type-data", d === today() && "text-foreground")}>
                      {formatShortDate(d)}
                    </span>
                    {d === today() ? (
                      <span className="sr-only"> {t("console.workforce.plan.today")}</span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
            <div role="rowgroup">
              {grid.rows.map((row) => (
                <div
                  key={row.staffId}
                  className={clsx(ROW, "border-b border-separator")}
                  role="row"
                >
                  <div className="px-3 py-3" role="rowheader">
                    <span className="flex items-center gap-2">
                      <StaffAvatar
                        decorative
                        className="size-8"
                        name={nameOf(row.staffId)}
                        role={roles.get(row.staffId) ?? "coach"}
                        seed={row.staffId}
                        userId={row.staffId}
                      />
                      <span className="min-w-0">
                        <span className="type-small block truncate font-semibold">
                          <bdi>{nameOf(row.staffId)}</bdi>
                        </span>
                        <span className="type-small block text-muted">
                          {t("console.workforce.plan.rowDetail", {
                            count: row.shifts,
                            hours: hoursText(row.minutes),
                          })}
                        </span>
                      </span>
                    </span>
                  </div>
                  {days.map((d) => (
                    <div key={d} className="min-w-0 px-1.5 py-2" role="cell">
                      <ShiftStack
                        findings={byShift}
                        shifts={row.cells.get(d) ?? []}
                        venues={venues.names}
                        onOpen={openShift}
                      />
                    </div>
                  ))}
                </div>
              ))}
              <div className={ROW} role="row">
                <div className="px-3 py-3" role="rowheader">
                  <span className="type-small block font-semibold">
                    {t("console.workforce.plan.openRow")}
                  </span>
                  <span className="type-small block text-muted">
                    {t("console.workforce.plan.openRowDetail", { count: grid.openCount })}
                  </span>
                </div>
                {days.map((d) => (
                  <div key={d} className="min-w-0 px-1.5 py-2" role="cell">
                    <ShiftStack
                      findings={byShift}
                      shifts={grid.open.get(d) ?? []}
                      venues={venues.names}
                      onOpen={openShift}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Narrow screens: day by day. */}
          <div className="space-y-5 lg:hidden">
            {days.map((d) => {
              const list = inWeek
                .filter((s) => dayOf(s.startsAt) === d)
                .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
              return (
                <section key={d} aria-labelledby={`rota-day-${d}`} className="space-y-2">
                  <h2 className="type-label text-muted" id={`rota-day-${d}`}>
                    {formatDate(d)}
                  </h2>
                  {list.length === 0 ? (
                    <p className="type-small text-muted">{t("console.workforce.rota.noShifts")}</p>
                  ) : (
                    <ul className="space-y-1 rounded-surface border border-separator bg-surface p-1.5">
                      {list.map((s) => (
                        <li key={s.id}>
                          <ShiftCard
                            findings={byShift.get(s.id) ?? []}
                            person={holderName(
                              s,
                              names,
                              t("console.workforce.someone"),
                              t("console.workforce.rota.nobody"),
                            )}
                            shift={s}
                            venues={venues.names}
                            onOpen={openShift}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </PageState>

        <section
          aria-labelledby="rota-checks"
          className="space-y-3 rounded-surface border border-separator bg-surface p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="type-heading-sm" id="rota-checks">
              {t("console.workforce.plan.checksTitle")}
            </h2>
            {plan.data ? (
              <p className="type-small text-muted">
                {t("console.workforce.plan.rules", {
                  rest: plan.data.minRestHours,
                  weekly: plan.data.maxWeeklyHours,
                })}
              </p>
            ) : null}
          </div>
          <PageState
            count={plan.data ? plan.data.findings.length : undefined}
            empty={{
              title: t("console.workforce.plan.noFindings"),
              why: t("console.workforce.plan.noFindingsHint"),
            }}
            error={plan.error}
            isPending={plan.isPending}
            label={t("console.workforce.plan.checking")}
            rows={3}
            onRetry={() => void plan.refetch()}
          >
            {plan.data && !plan.data.credentialsChecked ? (
              <p className="type-small mb-3 text-warning-text">
                {t("console.workforce.plan.unchecked")}
              </p>
            ) : null}
            <ul className="grid gap-2 md:grid-cols-2">
              {(plan.data?.findings ?? []).map((f, i) => (
                <FindingRow
                  key={`${f.kind}:${f.shiftId ?? ""}:${f.staffId ?? ""}:${i}`}
                  finding={f}
                  shift={f.shiftId ? shiftsById.get(f.shiftId) : undefined}
                  text={findingText(f, findingContext)}
                  venues={venues.names}
                  onOpen={openShift}
                />
              ))}
            </ul>
          </PageState>
        </section>
      </div>

      <OverlaySheet
        ariaLabel={t("console.workforce.shift.addTitle")}
        isOpen={layer === "add"}
        size="md"
        onOpenChange={(open) => !open && setParam({ layer: null })}
      >
        {layer === "add" ? (
          <AddShiftForm day={from} names={names} venueId={venue} venues={venues.options} />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.workforce.apply.title")}
        isOpen={layer === "apply"}
        size="md"
        onOpenChange={(open) => !open && setParam({ layer: null, template: null })}
      >
        {layer === "apply" ? (
          <ApplyTemplateForm from={from} templateId={params.get("template")} />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.workforce.publish.title")}
        isOpen={layer === "publish"}
        size="md"
        onOpenChange={(open) => !open && setParam({ layer: null })}
      >
        {layer === "publish" ? (
          <PublishForm
            drafts={drafts}
            findingContext={findingContext}
            from={from}
            to={to}
            venueId={venue}
          />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.workforce.shift.title")}
        isOpen={opened !== undefined}
        size="md"
        onOpenChange={(open) => !open && setParam({ shift: null })}
      >
        {opened ? (
          <ShiftDrawer
            canManage={canManage}
            findingContext={findingContext}
            findings={byShift.get(opened.id) ?? []}
            names={names}
            shift={opened}
            venues={venues.names}
          />
        ) : null}
      </OverlaySheet>
    </PageShell>
  );
}

function holderName(
  s: WorkforceShift,
  names: ReadonlyMap<string, string>,
  someone: string,
  nobody: string,
): string {
  const live = s.assignments.find((a) => a.status !== "released" && a.staffId);
  return live?.staffId ? (names.get(live.staffId) ?? someone) : nobody;
}

function ShiftStack({
  shifts,
  findings,
  venues,
  onOpen,
}: {
  shifts: readonly WorkforceShift[];
  findings: ReadonlyMap<string, WorkforcePlanFinding[]>;
  venues: ReadonlyMap<string, string>;
  onOpen: (id: string) => void;
}) {
  if (shifts.length === 0) return null;
  return (
    <ul className="space-y-1">
      {shifts.map((s) => (
        <li key={s.id}>
          <ShiftCard
            findings={findings.get(s.id) ?? []}
            person={null}
            shift={s}
            venues={venues}
            onOpen={onOpen}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * A shift on the planner: role, time and venue; the start edge and a word say its state (filled,
 * open, cancelled; a finding's weight), a dashed edge and the word "Draft" say it is not published.
 * The whole card is one press target that opens the shift; its name reads every word on it.
 */
function ShiftCard({
  shift: s,
  findings,
  person,
  venues,
  onOpen,
}: {
  shift: WorkforceShift;
  findings: readonly WorkforcePlanFinding[];
  /** The holder's name on the day list; the grid's row already names them. */
  person: string | null;
  venues: ReadonlyMap<string, string>;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const roleLabel = useRoleLabel();
  const worst = worstSeverity(findings);
  const draft = s.publishedAt === null && s.status !== "cancelled";
  const where = venues.get(s.venueId);
  const state =
    s.status === "cancelled"
      ? t("console.workforce.rota.status.cancelled")
      : s.status === "open"
        ? t("console.workforce.rota.status.open")
        : null;
  const weight =
    worst === "block"
      ? t("console.workforce.plan.cardBlocks", { count: findings.length })
      : worst === "warn"
        ? t("console.workforce.plan.cardWarns", { count: findings.length })
        : null;
  const words = [
    roleLabel(s.role),
    formatTimeRange(s.startsAt, s.endsAt),
    where,
    person,
    state,
    draft ? t("console.workforce.rota.draft") : null,
    weight,
  ]
    .filter(Boolean)
    .join(", ");
  const edge =
    s.status === "cancelled" || worst === "block" || s.status === "open"
      ? "border-s-danger"
      : worst === "warn"
        ? "border-s-warning"
        : "border-s-success";
  return (
    <Pressable
      aria-label={words}
      className={clsx(
        "block w-full rounded-control border border-s-[3px] border-separator bg-surface-secondary px-2 py-1.5 text-start data-[hovered=true]:bg-surface-tertiary",
        draft ? "border-dashed" : "border-solid",
        s.status === "cancelled" && "opacity-70",
        edge,
      )}
      onPress={() => onOpen(s.id)}
    >
      <span className="type-small block truncate font-semibold">{roleLabel(s.role)}</span>
      <span className="type-small type-data block text-muted">
        {formatTimeRange(s.startsAt, s.endsAt)}
      </span>
      {where ? <span className="type-small block truncate text-muted">{where}</span> : null}
      {person ? <span className="type-small block truncate">{person}</span> : null}
      {draft || state || worst ? (
        <span className="mt-1 flex flex-wrap items-center gap-1">
          {worst === "block" ? (
            <span className="type-small inline-flex items-center gap-0.5 text-danger">
              <CircleExclamation aria-hidden className="size-3.5" />
              {findings.length}
            </span>
          ) : worst === "warn" ? (
            <span className="type-small inline-flex items-center gap-0.5 text-warning-text">
              <TriangleExclamation aria-hidden className="size-3.5" />
              {findings.length}
            </span>
          ) : null}
          {state ? <span className="type-small text-danger">{state}</span> : null}
          {draft ? (
            <span className="type-small text-muted">{t("console.workforce.rota.draft")}</span>
          ) : null}
        </span>
      ) : null}
    </Pressable>
  );
}

function FindingRow({
  finding: f,
  shift,
  text,
  venues,
  onOpen,
}: {
  finding: WorkforcePlanFinding;
  shift: WorkforceShift | undefined;
  text: string;
  venues: ReadonlyMap<string, string>;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const roleLabel = useRoleLabel();
  return (
    <li className="flex items-start justify-between gap-3 rounded-surface border border-separator bg-surface-secondary p-3">
      <div className="min-w-0 space-y-1">
        <SeverityChip severity={f.severity} />
        <p className="type-small">{text}</p>
        {shift ? (
          <p className="type-small text-muted">
            {[
              formatDate(dayOf(shift.startsAt)),
              roleLabel(shift.role),
              formatTimeRange(shift.startsAt, shift.endsAt),
              venues.get(shift.venueId),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}
      </div>
      {shift ? (
        <OpenShiftButton
          label={t("console.workforce.plan.viewShiftA11y", { text })}
          onPress={() => onOpen(shift.id)}
        />
      ) : null}
    </li>
  );
}

/** user id → the figure their character takes (from their staff title). */
function useAvatarRoles(): ReadonlyMap<string, AvatarRole> {
  const staff = useAdminStaff();
  return useMemo(
    () =>
      new Map<string, AvatarRole>(
        (staff.data ?? []).map((r) => [r.staff.userId, avatarRoleFor(r.staff.title)]),
      ),
    [staff.data],
  );
}
