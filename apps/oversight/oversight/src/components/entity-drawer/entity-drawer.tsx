import type {
  AcademyEntity,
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
import { Button } from "@heroui/react";
import { useCallback, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/kit-console/empty-state";
import {
  CaseStepChip,
  CaseTimeline,
  DeadlineLine,
  GateChip,
  Ltr,
  OfficialLine,
  useCaseWords,
} from "@/components/case-kit/case-kit";
import { AlertDrawerBody, AlertDrawerFooter } from "@/components/alert-drawer/alert-drawer";
import {
  AssignAlertSheet,
  DismissAlertSheet,
  useAlertsWords,
} from "@/components/alert-kit/alert-kit";
import { OverlaySheet } from "@/components/overlay/overlay";
import { PublicRegisterLink } from "@/components/public-register-link/public-register-link";
import {
  RequirementDrawerBody,
  RequirementDrawerFooter,
} from "@/components/requirement-drawer/requirement-drawer";
import { EntityLink } from "@/components/entity-link/entity-link";
import { NotOnMapNotice, NotOnMapRow } from "@/components/location-ask/location-ask";
import {
  BandChip,
  BandsBar,
  CountValue,
  Fact,
  Facts,
  PersonAvatar,
  LicenceChip,
  Loading,
  LoadError,
  PillarBars,
  RateValue,
  SafetyValue,
  useFindingsText,
  useLicenceLine,
  VisitChip,
} from "@/components/kit/kit";
import { Stat } from "@/components/kpi/kpi";
import { RequestStatusChip, useRequestWords } from "@/components/request-kit/request-kit";
import { RecordPagerControl } from "@/components/kit-console/record-pager";
import { DetailsHead } from "@/components/work-surface/selection-aside";
import { RECORD_LISTS, useDrawers } from "@/functions/drawer.function";
import { useSurfaceActive } from "@/functions/surface-selection.function";
import { redirectsToAside } from "@/functions/work-surface.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { useTextRef } from "@/functions/text-ref.function";
import { isBuilt } from "@/functions/nav.function";
import { RequestFacts, RequestPeople } from "@/screens/request";
import { Code } from "@/components/public-layout/public-layout";
import { TextBlock } from "@/components/text-block/text-block";

/*
 * Entity drawers (design direction: press anything, get its drawer). The stack is in the
 * address (`lib/drawer.ts`), up to three deep, each layer an `OverlaySheet` stacked on the one
 * before: one scrim for the stack (over a map too), the layer underneath steps back and goes
 * inert, and Escape, the close button and the scrim close the top layer only.
 * Each layer asks the server for its entity; one outside the official's reach or role is
 * `not_found` and shows as a plain state.
 */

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
    <ul className="divide-y divide-separator rounded-control bg-surface-secondary">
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
          {row.onMap ? null : <NotOnMapRow row={row} />}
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
            <Code>{e.licence.number}</Code>{" "}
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
            <NotOnMapNotice rows={e.academies.items} />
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
            {td(`oversight.visit.kind.${e.visitKind ?? e.inspectionKind}`, e.inspectionKind)}
          </span>
        </div>
        <Facts>
          <Fact label={t("oversight.drawer.inspection.number")}>
            <Ltr>{e.number}</Ltr>
          </Fact>
          {e.packVersion !== undefined ? (
            <Fact label={t("oversight.drawer.inspection.pack")}>
              {t("oversight.drawer.inspection.packVersion", { version: n(e.packVersion) })}
            </Fact>
          ) : null}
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
              <PersonAvatar person={e.inspector} size="sm" />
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
        <TextBlock className="text-sm">{words.reason(e)}</TextBlock>
        <RequestPeople r={e} />
        <p className="text-xs text-muted">{t("oversight.drawer.request.note")}</p>
      </Section>
    </>
  );
}

function useTitle() {
  const { t, text } = useI18n();
  const alertWords = useAlertsWords();
  const words = useCaseWords();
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
          title: alertWords.title(e),
          // The number is Latin: isolated, so it keeps its own direction in Arabic.
          kicker: `${t("oversight.drawer.alert.label")} \u2066${e.number}\u2069${
            e.academy ? ` · ${text(e.academy.name)}` : ""
          }`,
        };
      case "inspection":
        return { title: text(e.academy.name), kicker: t("oversight.drawer.inspection.label") };
      case "case":
        return { title: e.id, kicker: t("oversight.drawer.case.label") };
      case "request":
        return { title: e.id, kicker: t("oversight.drawer.request.label") };
      case "requirement":
        return {
          title: words.standard(e.standardKey),
          kicker: `${t("oversight.drawer.requirement.label")} · ${text(e.academy.name)}`,
        };
      default:
        return { title: t("oversight.drawer.unavailable.title"), kicker: "" };
    }
  };
}

function Missing() {
  const { t } = useI18n();
  return (
    <EmptyState
      title={t("oversight.drawer.notFound.title")}
      why={t("oversight.drawer.notFound.body")}
    />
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
      return <AlertDrawerBody e={e} />;
    case "inspection":
      return <InspectionBody e={e} />;
    case "case":
      return <CaseBody e={e} />;
    case "request":
      return <RequestBody e={e} />;
    case "requirement":
      return <RequirementDrawerBody e={e} />;
    default:
      return <Missing />;
  }
}

/** The full page of a record, when it has one in this build and the server lets it open. */
function fullPageOf(data: EntityView | undefined): string | null {
  return data?.kind === "academy" && data.can.openPage
    ? `/academies/${data.academy.id}`
    : data?.kind === "case" && data.can.openPage
      ? `/cases/${encodeURIComponent(data.id)}`
      : data?.kind === "request" && data.can.openPage
        ? `/requests/${encodeURIComponent(data.id)}`
        : null;
}

/** One layer of the stack, and the layer above it stacked on it. */
function Layer({ depth }: { depth: number }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { stack, closeFrom, replaceAt } = useDrawers();
  // On a work surface the details of its own records are in its aside, never in a drawer.
  const onSurface = useSurfaceActive();
  const stacked: EntityRef | undefined = stack[depth];
  const ref: EntityRef | undefined =
    onSurface && stacked && redirectsToAside(stacked) ? undefined : stacked;
  // A drawer opened from a list steps through that list as it is filtered and sorted now.
  const list = depth === 0 && ref ? RECORD_LISTS[ref.kind as keyof typeof RECORD_LISTS] : undefined;
  const kind = ref?.kind;
  const move = useCallback(
    (id: string) => {
      if (kind) replaceAt(depth, { kind, id });
    },
    [kind, depth, replaceAt],
  );
  const entity = useEntity(ref ?? null);
  const titleOf = useTitle();
  // An alert's two sheets stack on its drawer: the written reason, and who takes it.
  const [sheet, setSheet] = useState<"dismiss" | "assign" | null>(null);
  if (!ref) return null;

  const head = entity.data ? titleOf(entity.data) : null;
  const missing = entity.isError && isApiError(entity.error, "not_found");
  const data = entity.data;
  // The full page of the thing, when it has one in this build and the server lets it open.
  const page = fullPageOf(data);
  // Escape, the close button, the scrim and Back all close one level: this one.
  const close = () => closeFrom(depth);

  const alert = data?.kind === "alert" ? data : null;
  const caseId = alert?.detail.story.find((x) => x.opens?.kind === "case")?.opens?.id;
  return (
    <OverlaySheet
      above={stack.length - 1 - depth + (sheet ? 1 : 0)}
      footer={
        alert ? (
          <AlertDrawerFooter
            e={alert}
            onAssign={() => setSheet("assign")}
            onDismiss={() => setSheet("dismiss")}
          />
        ) : data?.kind === "requirement" ? (
          <RequirementDrawerFooter e={data} />
        ) : page && isBuilt(page) ? (
          <Button size="sm" variant="primary" onPress={() => void navigate(page)}>
            {t("oversight.drawer.openPage")}
          </Button>
        ) : undefined
      }
      heading={
        head && (data?.kind === "case" || data?.kind === "request") ? (
          // A case's title is its number: Latin, so it keeps its own direction.
          <bdi dir="ltr">{head.title}</bdi>
        ) : undefined
      }
      headerActions={
        list && ref ? (
          <RecordPagerControl
            isDisabled={stack.length - 1 > depth}
            spec={{ list, id: ref.id, onMove: move }}
          />
        ) : undefined
      }
      kicker={head?.kicker ?? ""}
      level={depth}
      stacked={
        <>
          <Layer depth={depth + 1} />
          {alert && sheet === "dismiss" ? (
            <DismissAlertSheet
              alert={alert}
              caseId={caseId}
              level={depth + 1}
              total={depth + 1}
              onBack={() => setSheet(null)}
              onClose={() => setSheet(null)}
            />
          ) : null}
          {alert && sheet === "assign" ? (
            <AssignAlertSheet
              alert={alert}
              current={alert.assignedTo?.id ?? null}
              level={depth + 1}
              onClose={() => setSheet(null)}
            />
          ) : null}
        </>
      }
      // The title follows what the read did: the record's own title, then (after a failed read)
      // the error's, never "Loading" over an answer that is not coming. A record the official may
      // not see (or that is not there) is "Not available" for both, so the title tells nothing of
      // whether it exists; its body says "Nothing to show here".
      title={
        head?.title ??
        (missing
          ? t("oversight.drawer.unavailable.title")
          : entity.isError
            ? t("oversight.state.error.title")
            : t("oversight.drawer.loading"))
      }
      width="standard"
      onBack={depth > 0 ? close : undefined}
      onClose={close}
    >
      {entity.data ? (
        <Body e={entity.data} />
      ) : missing ? (
        <Missing />
      ) : entity.isError ? (
        <LoadError error={entity.error} onRetry={() => void entity.refetch()} />
      ) : (
        <Loading rows={6} />
      )}
    </OverlaySheet>
  );
}

/** Mounted once in the shell: draws whatever drawers the address names. */
export function EntityDrawers() {
  return <Layer depth={0} />;
}

/**
 * The same record a drawer holds, drawn in a work surface's aside (UI standard W7): its head with
 * the button that clears the choice, the same body, and "Open the full record". The links inside
 * (an academy's area, its office, its visit) choose that thing in the same aside.
 */
export function EntityDetails({
  entityRef,
  onClear,
}: {
  entityRef: EntityRef;
  onClear: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const entity = useEntity(entityRef);
  const titleOf = useTitle();
  const head = entity.data ? titleOf(entity.data) : null;
  const missing = entity.isError && isApiError(entity.error, "not_found");
  const page = fullPageOf(entity.data);
  return (
    <div className="space-y-4">
      <DetailsHead
        clearLabel={t("oversight.surface.details.clear")}
        kicker={head?.kicker}
        title={
          head?.title ??
          (missing
            ? t("oversight.drawer.unavailable.title")
            : entity.isError
              ? t("oversight.state.error.title")
              : t("oversight.drawer.loading"))
        }
        onClear={onClear}
      />
      {entity.data ? (
        <Body e={entity.data} />
      ) : missing ? (
        <Missing />
      ) : entity.isError ? (
        <LoadError error={entity.error} onRetry={() => void entity.refetch()} />
      ) : (
        <Loading rows={6} />
      )}
      {page && isBuilt(page) ? (
        <Button fullWidth size="sm" variant="secondary" onPress={() => void navigate(page)}>
          {t("oversight.surface.openRecord")}
        </Button>
      ) : null}
    </div>
  );
}
