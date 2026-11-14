import type {
  AcademyEntity,
  AlertEntity,
  CaseEntity,
  EntityRef,
  EntityView,
  InspectionEntity,
  MapAcademyRow,
  PlaceEntity,
  RequestEntity,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useEntity } from "@academorix/oversight-api/react";
import { ArrowLeft, Xmark } from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import {
  CaseStepChip,
  CaseTimeline,
  DeadlineLine,
  GateChip,
  Ltr,
  OfficialLine,
  useCaseWords,
} from "@/components/case-kit";
import { PublicRegisterLink } from "@/components/public-register-link";
import { EntityLink } from "@/components/entity-link";
import {
  BandChip,
  BandsBar,
  CountValue,
  Fact,
  Facts,
  InitialsTile,
  LevelChip,
  LicenceChip,
  Loading,
  LoadError,
  PillarBars,
  RateValue,
  SafetyValue,
  Stat,
  useFindingsText,
  useLicenceLine,
  VisitChip,
} from "@/components/kit";
import { RequestStatusChip, useRequestWords } from "@/components/request-kit";
import { useDrawers } from "@/lib/drawer";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useAlertText, useNames } from "@/lib/names";
import { useTextRef } from "@/lib/text-ref";
import { isBuilt } from "@/lib/nav";
import { RequestFacts, RequestPeople } from "@/screens/request";

/*
 * Entity drawers (design direction: press anything, get its drawer). The stack is in the
 * address (`lib/drawer.ts`), up to three deep, on the HeroUI Pro Sheet: the first is a Sheet, each
 * next one a nested Sheet inside it, so the one below recedes and Escape closes the top only.
 * Each layer asks the server for its entity; one outside the official's reach or role is
 * `not_found` and shows as a plain state.
 */

const WIDTH = 760;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-separator pt-4 first:border-t-0 first:pt-0">
      <h3 className="type-section-title text-base">{title}</h3>
      {children}
    </section>
  );
}

function AcademyRows({ rows }: { rows: readonly MapAcademyRow[] }) {
  const { text, td } = useI18n();
  const names = useNames();
  return (
    <ul className="divide-y divide-separator rounded-md bg-surface-secondary">
      {rows.map((row) => (
        <li key={row.academy.id}>
          <EntityLink
            block
            className="px-3 py-2.5"
            entity={{ kind: "academy", id: row.academy.id }}
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                <span className="block font-semibold">{text(row.academy.name)}</span>
                <span className="block text-xs text-muted">
                  {row.place ? text(row.place) : names.area(row.areaId)} ·{" "}
                  {row.sports.map((s) => td(`oversight.sport.${s}`, s)).join(", ")}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                <BandChip band={row.band} score={row.score} />
                <LicenceChip status={row.licence.status} />
              </span>
            </span>
          </EntityLink>
        </li>
      ))}
    </ul>
  );
}

function AcademyBody({ e }: { e: AcademyEntity }) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const names = useNames();
  const licenceLine = useLicenceLine();
  const findings = useFindingsText();
  return (
    <>
      <Section title={t("oversight.drawer.academy.summary")}>
        <div className="flex flex-wrap items-center gap-2">
          <BandChip band={e.band} score={e.score} />
          <LicenceChip status={e.licence.status} />
          <span className="text-sm text-muted">{licenceLine(e.licence)}</span>
        </div>
        <Facts>
          <Fact label={t("oversight.drawer.licenceNumber")}>
            <span dir="ltr">{e.licence.number}</span>{" "}
            <PublicRegisterLink
              className="ms-1"
              licenceNumber={e.licence.number}
              name={text(e.academy.name)}
            />
          </Fact>
          <Fact label={t("oversight.drawer.where")}>
            <EntityLink entity={{ kind: "area", id: e.areaId }}>
              {e.place ? `${text(e.place)} · ${names.area(e.areaId)}` : names.area(e.areaId)}
            </EntityLink>
            {" · "}
            <EntityLink entity={{ kind: "office", id: e.officeId }}>
              {names.office(e.officeId)}
            </EntityLink>
          </Fact>
          <Fact label={t("oversight.drawer.sports")}>
            {e.sports.map((s) => td(`oversight.sport.${s}`, s)).join(", ")}
          </Fact>
          <Fact label={t("oversight.overview.kpi.athletes")}>
            {e.athletes ? <CountValue value={e.athletes} /> : t("oversight.drawer.noneYet")}
          </Fact>
          <Fact label={t("oversight.drawer.reportsThrough")}>
            {td(`oversight.through.${e.reportsThrough}`, e.reportsThrough)}
            {e.selfDeclared ? ` · ${t("oversight.drawer.selfDeclared")}` : ""}
            {e.figuresFrom
              ? ` · ${t("oversight.drawer.figuresFrom", { date: date(e.figuresFrom) })}`
              : ""}
          </Fact>
          {e.staff ? (
            <Fact label={t("oversight.drawer.staff")}>
              {t("oversight.drawer.staffLine", {
                total: n(e.staff.total),
                verified: n(e.staff.fullyVerified),
              })}
            </Fact>
          ) : null}
        </Facts>
      </Section>

      <Section title={t("oversight.drawer.scorecard")}>
        {e.pillars ? (
          <PillarBars pillars={e.pillars} />
        ) : (
          <p className="text-sm text-muted">
            {e.provisional
              ? t("oversight.drawer.provisional", {
                  days: e.provisional.daysOfData,
                  date: date(e.provisional.scoreOn),
                })
              : t("oversight.drawer.noScore")}
          </p>
        )}
      </Section>

      <Section title={t("oversight.drawer.work")}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label={t("oversight.wall.findings")} value={n(e.open.findings)} />
          <Stat label={t("oversight.wall.cases")} value={n(e.open.cases)} />
          <Stat label={t("oversight.drawer.requests")} value={n(e.open.requests)} />
          <Stat
            hint={t("oversight.drawer.incidentsHint")}
            label={t("oversight.drawer.incidents")}
            value={<SafetyValue value={e.incidents12Months} />}
          />
        </div>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-4">
          {(["injury", "illness", "behaviour", "nearMiss"] as const).map((kind) => (
            <li key={kind} className="flex items-center justify-between gap-2">
              <span className="text-muted">{t(`oversight.incident.kind.${kind}`)}</span>
              <span className="font-semibold">
                <SafetyValue value={e.incidentsByKind[kind]} />
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">{t("oversight.drawer.incidentsNote")}</p>
        <Facts>
          <Fact label={t("oversight.drawer.lastInspection")}>
            {e.lastInspection ? (
              e.lastInspection.id ? (
                <EntityLink entity={{ kind: "inspection", id: e.lastInspection.id }}>
                  {date(e.lastInspection.date)} · {findings(e.lastInspection.findings)}
                </EntityLink>
              ) : (
                `${date(e.lastInspection.date)} · ${findings(e.lastInspection.findings)}`
              )
            ) : (
              t("oversight.drawer.noneYet")
            )}
          </Fact>
          <Fact label={t("oversight.drawer.nextInspection")}>
            {e.nextInspection ? (
              <EntityLink entity={{ kind: "inspection", id: e.nextInspection.id }}>
                {date(e.nextInspection.date)} · <span dir="ltr">{e.nextInspection.time}</span> ·{" "}
                {td(`oversight.visit.kind.${e.nextInspection.kind}`, e.nextInspection.kind)}
              </EntityLink>
            ) : (
              t("oversight.drawer.nonePlanned")
            )}
          </Fact>
        </Facts>
      </Section>

      <Section title={t("oversight.drawer.branches", { count: e.branches.length })}>
        <ul className="space-y-1.5 text-sm">
          {e.branches.map((b) => (
            <li key={b.id} className="flex flex-wrap items-baseline justify-between gap-2">
              <span>{text(b.name)}</span>
              <EntityLink className="text-muted" entity={{ kind: "area", id: b.areaId }}>
                {names.area(b.areaId)}
              </EntityLink>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function PlaceBody({ e }: { e: PlaceEntity }) {
  const { t } = useI18n();
  const { n, pct } = useFmt();
  const names = useNames();
  const f = e.figures;
  return (
    <>
      <Section title={t("oversight.drawer.place.figures")}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat
            hint={t("oversight.drawer.place.licensedHint", {
              count_licensed: n(f.licensed),
              expiring: n(f.expiringIn30Days),
            })}
            label={t("oversight.overview.kpi.academies")}
            value={n(f.academies)}
          />
          <Stat
            label={t("oversight.overview.kpi.athletes")}
            value={<CountValue value={f.athletes} />}
          />
          <Stat label={t("oversight.overview.kpi.median")} value={n(f.medianScore)} />
          <Stat label={t("oversight.wall.staffVerified")} value={pct(f.staffVerifiedPct)} />
        </div>
        <BandsBar mix={f.bands} />
      </Section>
      <Section title={t("oversight.drawer.work")}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label={t("oversight.wall.alerts")} value={n(f.openAlerts)} />
          <Stat label={t("oversight.drawer.place.inspectionsDue")} value={n(f.inspectionsDue)} />
          <Stat label={t("oversight.wall.findings")} value={n(f.openFindings)} />
          <Stat label={t("oversight.wall.cases")} value={n(f.openCases)} />
        </div>
      </Section>
      <Section title={t("oversight.drawer.place.safety")}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Stat
            hint={t("oversight.wall.last30")}
            label={t("oversight.overview.incidents")}
            value={<SafetyValue value={f.incidents30Days} />}
          />
          <Stat
            hint={t("oversight.wall.concernsHint")}
            label={t("oversight.wall.concerns")}
            value={<SafetyValue value={f.concerns30Days} />}
          />
          <Stat
            hint={t("oversight.heat.unit.per1000Children")}
            label={t("oversight.heat.metric.participation")}
            value={
              e.participation.kind === "value" ? (
                n(e.participation.per1000)
              ) : (
                <RateValue value={{ kind: "tooFew" }} />
              )
            }
          />
        </div>
      </Section>
      {e.kind === "office" && e.areaIds ? (
        <Section title={t("oversight.drawer.place.areas")}>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
            {e.areaIds.map((id) => (
              <li key={id}>
                <EntityLink entity={{ kind: "area", id }}>{names.area(id)}</EntityLink>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {e.kind === "area" && e.officeId ? (
        <Section title={t("oversight.drawer.place.office")}>
          <EntityLink className="text-sm" entity={{ kind: "office", id: e.officeId }}>
            {names.office(e.officeId)}
          </EntityLink>
        </Section>
      ) : null}
      <Section title={t("oversight.drawer.place.academies", { total: n(e.academies.total) })}>
        {e.academies.items.length ? (
          <>
            <AcademyRows rows={e.academies.items} />
            <p className="text-xs text-muted">
              {t("oversight.drawer.place.academiesNote", {
                shown: e.academies.items.length,
                total: n(e.academies.total),
              })}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">{t("oversight.drawer.place.noNamed")}</p>
        )}
      </Section>
    </>
  );
}

function AlertBody({ e }: { e: AlertEntity }) {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const names = useNames();
  const words = useAlertText();
  const { detail } = words({ ...e, canOpen: true, pinned: false });
  return (
    <>
      <Section title={t("oversight.drawer.alert.what")}>
        <div className="flex flex-wrap items-center gap-2">
          <LevelChip level={e.level} />
          <span className="text-sm">{detail}</span>
        </div>
        <Facts>
          {e.academy ? (
            <Fact label={t("oversight.drawer.academy.label")}>
              <EntityLink entity={{ kind: "academy", id: e.academy.id }}>
                {text(e.academy.name)}
              </EntityLink>
            </Fact>
          ) : null}
          {e.areaId ? (
            <Fact label={t("oversight.drawer.where")}>
              <EntityLink entity={{ kind: "area", id: e.areaId }}>
                {names.area(e.areaId)}
              </EntityLink>
            </Fact>
          ) : null}
          <Fact label={t("oversight.drawer.alert.since")}>
            {date(e.since)} · <span dir="ltr">{time(e.since)}</span>
          </Fact>
          <Fact label={t("oversight.drawer.alert.assigned")}>
            {e.assignedTo ? text(e.assignedTo.name) : t("oversight.drawer.alert.unassigned")}
          </Fact>
        </Facts>
      </Section>
      <Section title={t("oversight.drawer.alert.next")}>
        <p className="text-sm text-muted">{t("oversight.drawer.alert.nextNote")}</p>
      </Section>
    </>
  );
}

function InspectionBody({ e }: { e: InspectionEntity }) {
  const { t, td, text } = useI18n();
  const { date, n } = useFmt();
  const names = useNames();
  const findings = useFindingsText();
  return (
    <>
      <Section title={t("oversight.drawer.inspection.visit")}>
        <div className="flex flex-wrap items-center gap-2">
          <VisitChip status={e.status} />
          <span className="text-sm">
            {td(`oversight.visit.kind.${e.inspectionKind}`, e.inspectionKind)}
          </span>
        </div>
        <Facts>
          <Fact label={t("oversight.drawer.inspection.number")}>
            <Ltr>{e.number}</Ltr>
          </Fact>
          <Fact label={t("oversight.drawer.academy.label")}>
            <EntityLink entity={{ kind: "academy", id: e.academy.id }}>
              {text(e.academy.name)}
            </EntityLink>
          </Fact>
          <Fact label={t("oversight.drawer.inspection.branch")}>
            {text(e.branch.name)} ·{" "}
            <EntityLink entity={{ kind: "area", id: e.branch.areaId }}>
              {names.area(e.branch.areaId)}
            </EntityLink>
          </Fact>
          <Fact label={t("oversight.drawer.inspection.when")}>
            {date(e.date)} · <span dir="ltr">{e.time}</span>
          </Fact>
          <Fact label={t("oversight.drawer.inspection.inspector")}>
            <span className="inline-flex items-center gap-2">
              <InitialsTile initials={e.inspector.initials} size="sm" />
              {text(e.inspector.name)}
            </span>
          </Fact>
        </Facts>
        {e.noticeToAcademy ? null : (
          <p className="text-xs text-muted">{t("oversight.drawer.inspection.noNotice")}</p>
        )}
      </Section>
      <Section title={t("oversight.drawer.inspection.result")}>
        <Facts>
          <Fact label={t("oversight.drawer.inspection.findings")}>
            {e.status === "done" ? findings(e.findings) : t("oversight.drawer.inspection.notYet")}
          </Fact>
          <Fact label={t("oversight.drawer.inspection.checklist")}>
            {t("oversight.drawer.inspection.checklistLine", {
              items: n(e.checklist.items),
              onFile: n(e.checklist.onFile),
            })}
          </Fact>
        </Facts>
      </Section>
    </>
  );
}

function CaseBody({ e }: { e: CaseEntity }) {
  const { t, text } = useI18n();
  const { date, n } = useFmt();
  const names = useNames();
  const words = useCaseWords();
  const sentence = useTextRef();
  return (
    <>
      <Section title={t("oversight.drawer.case.stands")}>
        <p className="text-sm font-medium">{words.title(e.titleKey)}</p>
        <div className="flex flex-wrap items-center gap-2">
          <CaseStepChip step={e.step} />
          {e.ladderStep && e.ladderStep !== e.step ? <CaseStepChip step={e.ladderStep} /> : null}
          {e.measure ? <span className="text-sm">{words.measure(e.measure)}</span> : null}
        </div>
        <Facts>
          <Fact label={t("oversight.drawer.academy.label")}>
            <EntityLink entity={{ kind: "academy", id: e.academy.id }}>
              {text(e.academy.name)}
            </EntityLink>
          </Fact>
          <Fact label={t("oversight.academy.standing")}>
            <span className="flex flex-wrap items-center gap-1.5">
              <BandChip band={e.academyStanding.band} score={e.academyStanding.score} />
              <LicenceChip status={e.academyStanding.licenceStatus} />
              <Ltr>{e.academyStanding.licenceNumber}</Ltr>
            </span>
          </Fact>
          <Fact label={t("oversight.drawer.where")}>
            <EntityLink entity={{ kind: "area", id: e.areaId }}>
              {e.place ? `${text(e.place)} · ${names.area(e.areaId)}` : names.area(e.areaId)}
            </EntityLink>
            {" · "}
            <EntityLink entity={{ kind: "office", id: e.officeId }}>
              {names.office(e.officeId)}
            </EntityLink>
          </Fact>
          <Fact label={t("oversight.cases.col.standard")}>
            <span className="flex flex-wrap items-center gap-1.5">
              {words.standard(e.standardKey)}
              {e.gate ? <GateChip failed={e.academyStanding.gateFailed} /> : null}
            </span>
            <span className="block text-xs text-muted">{t(`oversight.pillar.${e.pillar}`)}</span>
          </Fact>
          <Fact label={t("oversight.cases.col.opened")}>
            {date(e.opened)} · {words.origin(e.origin)}
          </Fact>
          <Fact label={t("oversight.cases.col.deadline")}>
            {e.nextDeadline ? (
              <DeadlineLine deadline={e.nextDeadline} />
            ) : (
              t("oversight.case.noDeadline")
            )}
            {e.note ? (
              <span className="block text-xs text-muted">
                {sentence("oversight.caseNote.", e.note)}
              </span>
            ) : null}
          </Fact>
          <Fact label={t("oversight.cases.col.owner")}>
            <OfficialLine official={e.owner} />
          </Fact>
        </Facts>
      </Section>
      <Section title={t("oversight.drawer.case.latest", { count: n(e.latest.length) })}>
        <CaseTimeline entries={e.latest} label={t("oversight.case.timeline")} />
        <p className="text-xs text-muted">{t("oversight.case.neverAChild")}</p>
      </Section>
    </>
  );
}

/** A named record request: where it stands. The record itself is never in a drawer. */
function RequestBody({ e }: { e: RequestEntity }) {
  const { t } = useI18n();
  const words = useRequestWords();
  return (
    <>
      <Section title={t("oversight.drawer.request.summary")}>
        <div className="flex flex-wrap items-center gap-2">
          <RequestStatusChip status={e.status} />
          <span className="text-sm">{words.kind(e.recordKind)}</span>
        </div>
        <RequestFacts r={e} />
      </Section>
      <Section title={t("oversight.request.reason")}>
        <p className="rounded-md bg-surface-secondary px-3 py-2 text-sm whitespace-pre-wrap">
          {words.reason(e)}
        </p>
        <RequestPeople r={e} />
        <p className="text-xs text-muted">{t("oversight.drawer.request.note")}</p>
      </Section>
    </>
  );
}

function useTitle() {
  const { t, text } = useI18n();
  const words = useAlertText();
  return (e: EntityView): { title: string; kicker: string } => {
    switch (e.kind) {
      case "academy":
        return { title: text(e.academy.name), kicker: t("oversight.drawer.academy.label") };
      case "area":
        return { title: text(e.name), kicker: t("oversight.drawer.area.label") };
      case "office":
        return { title: text(e.name), kicker: t("oversight.drawer.office.label") };
      case "alert":
        return {
          title: words({ ...e, canOpen: true, pinned: false }).title,
          kicker: t("oversight.drawer.alert.label"),
        };
      case "inspection":
        return { title: text(e.academy.name), kicker: t("oversight.drawer.inspection.label") };
      case "case":
        return { title: e.id, kicker: t("oversight.drawer.case.label") };
      case "request":
        return { title: e.id, kicker: t("oversight.drawer.request.label") };
      default:
        return { title: t("oversight.drawer.notFound.title"), kicker: "" };
    }
  };
}

function Missing() {
  const { t } = useI18n();
  return (
    <EmptyState>
      <EmptyState.Header>
        <EmptyState.Title>{t("oversight.drawer.notFound.title")}</EmptyState.Title>
        <EmptyState.Description>{t("oversight.drawer.notFound.body")}</EmptyState.Description>
      </EmptyState.Header>
    </EmptyState>
  );
}

function Body({ e }: { e: EntityView }) {
  switch (e.kind) {
    case "academy":
      return <AcademyBody e={e} />;
    case "area":
    case "office":
      return <PlaceBody e={e} />;
    case "alert":
      return <AlertBody e={e} />;
    case "inspection":
      return <InspectionBody e={e} />;
    case "case":
      return <CaseBody e={e} />;
    case "request":
      return <RequestBody e={e} />;
    default:
      return <Missing />;
  }
}

/** One layer of the stack, and the layer above it nested inside. */
function Layer({ depth }: { depth: number }) {
  const { t, dir } = useI18n();
  const navigate = useNavigate();
  const { stack, closeFrom } = useDrawers();
  const overMap = useLocation().pathname.startsWith("/map");
  const ref: EntityRef | undefined = stack[depth];
  const entity = useEntity(ref ?? null);
  const titleOf = useTitle();
  if (!ref) return null;

  const Root = depth === 0 ? Sheet : Sheet.NestedRoot;
  // Layers above this one: it recedes behind them, dimmed and out of reach, peeking out a little.
  const above = stack.length - 1 - depth;
  const head = entity.data ? titleOf(entity.data) : null;
  const missing = entity.isError && isApiError(entity.error, "not_found");
  const data = entity.data;
  // The full page of the thing, when it has one in this build and the server lets it open.
  const page =
    data?.kind === "academy" && data.can.openPage
      ? `/academies/${data.academy.id}`
      : data?.kind === "case" && data.can.openPage
        ? `/cases/${encodeURIComponent(data.id)}`
        : data?.kind === "request" && data.can.openPage
          ? `/requests/${encodeURIComponent(data.id)}`
          : null;

  return (
    <Root
      isDetached
      isOpen
      placement={dir === "rtl" ? "left" : "right"}
      onOpenChange={(open: boolean) => {
        if (!open) closeFrom(depth);
      }}
    >
      {/* Each layer paints over the one below it, whatever order their portals mounted in. */}
      <Sheet.Backdrop
        style={{ zIndex: 1000 + depth }}
        // Over a map the page is not dimmed, so the map stays readable beside the drawer.
        variant={depth === 0 && !overMap ? "opaque" : "transparent"}
      >
        <Sheet.Content
          className="h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] transition-[margin] duration-300"
          style={{
            width: `min(${WIDTH}px, calc(100vw - ${24 * (depth + 1)}px - 1rem))`,
            marginInlineEnd: above > 0 ? `${28 * above}px` : undefined,
          }}
        >
          <Sheet.Dialog
            aria-label={head?.title ?? t("oversight.drawer.loading")}
            className={
              above > 0
                ? "pointer-events-none flex h-full flex-col opacity-70 shadow-overlay brightness-90"
                : "flex h-full flex-col shadow-overlay"
            }
            inert={above > 0 || undefined}
          >
            <Sheet.Header className="flex flex-row items-start justify-between gap-3 border-b border-separator p-4">
              <div className="flex min-w-0 items-start gap-2">
                {depth > 0 ? (
                  <Button
                    isIconOnly
                    aria-label={t("oversight.drawer.back")}
                    size="sm"
                    variant="ghost"
                    onPress={() => closeFrom(depth)}
                  >
                    <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                  </Button>
                ) : null}
                <div className="min-w-0">
                  <p className="text-xs text-muted">{head?.kicker ?? ""}</p>
                  <Sheet.Heading className="type-section-title truncate text-xl">
                    {head ? (
                      // A case's title is its number: Latin, so it keeps its own direction.
                      <bdi
                        dir={data?.kind === "case" || data?.kind === "request" ? "ltr" : undefined}
                      >
                        {head.title}
                      </bdi>
                    ) : (
                      t("oversight.drawer.loading")
                    )}
                  </Sheet.Heading>
                </div>
              </div>
              <Button
                isIconOnly
                aria-label={t("oversight.drawer.close")}
                size="sm"
                variant="ghost"
                onPress={() => closeFrom(0)}
              >
                <Xmark aria-hidden className="size-4" />
              </Button>
            </Sheet.Header>
            <Sheet.Body className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              {entity.data ? (
                <Body e={entity.data} />
              ) : missing ? (
                <Missing />
              ) : entity.isError ? (
                <LoadError onRetry={() => void entity.refetch()} />
              ) : (
                <Loading rows={6} />
              )}
            </Sheet.Body>
            {page && isBuilt(page) ? (
              <Sheet.Footer className="border-t border-separator p-4">
                <Button size="sm" variant="primary" onPress={() => void navigate(page)}>
                  {t("oversight.drawer.openPage")}
                </Button>
              </Sheet.Footer>
            ) : null}
            <Layer depth={depth + 1} />
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Root>
  );
}

/** Mounted once in the shell: draws whatever drawers the address names. */
export function EntityDrawers() {
  return <Layer depth={0} />;
}
