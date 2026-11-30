import type { AcademyActivity, AcademyPage, OversightSession } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useAcademy, useAddAcademyNote } from "@academorix/oversight-api/react";
import {
  Briefcase,
  ChartColumn,
  CircleExclamation,
  Clock,
  Ellipsis,
  FileText,
  Link as LinkIcon,
  ListCheck,
  Paperclip,
  Pencil,
  ShieldCheck,
} from "@gravity-ui/icons";
import { Timeline } from "@heroui-pro/react/timeline";
import { Button, Dropdown, FieldError, Input, Label, Tabs, TextField } from "@heroui/react";
import { lazy, Suspense, useState, type ComponentType, type SVGProps } from "react";
import { useNavigate, useParams } from "react-router";

import { PublicRegisterLink } from "@/components/public-register-link/public-register-link";

import {
  CredentialChip,
  PremisesChip,
  RequirementChip,
} from "@/components/academy-kit/academy-kit";
import { CaseOpenSheet } from "@/components/case-open-sheet/case-open-sheet";
import { MenuButton } from "@/components/menu-button/menu-button";
import { Ltr, useCaseWords } from "@/components/case-kit/case-kit";
import { EntityLink } from "@/components/entity-link/entity-link";
import {
  AsOfLine,
  BandChip,
  CountValue,
  Fact,
  Facts,
  OrgTile,
  PersonAvatar,
  PersonLine,
  LicenceChip,
  Loading,
  Panel,
  PillarBars,
  useFindingsText,
  useLicenceLine,
} from "@/components/kit/kit";
import { Stat } from "@/components/kpi/kpi";
import { Notice } from "@/components/notice/notice";
import { PlanInspectionSheet } from "@/components/plan-inspection-sheet/plan-inspection-sheet";
import { ErrorState } from "@/components/kit-console/error-state";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * One academy (design canvas, boards CcAcademy, CcScorecard, CcAcademyPeople): the head with its
 * licence and band, then Overview, Scorecard and People. The tab is part of the address. Adults
 * are named for the coach register; athletes are a count, never a list.
 */

const ScorecardTab = lazy(async () => ({
  default: (await import("./academy-scorecard")).ScorecardTab,
}));
const PeopleTab = lazy(async () => ({ default: (await import("./academy-people")).PeopleTab }));
const LicenceTab = lazy(async () => ({ default: (await import("./academy-licence")).LicenceTab }));
const FacilitiesTab = lazy(async () => ({
  default: (await import("./academy-licence")).FacilitiesTab,
}));
const SharedTab = lazy(async () => ({ default: (await import("./academy-shared")).SharedTab }));
const InspectionsTab = lazy(async () => ({
  default: (await import("./academy-visits")).InspectionsTab,
}));
const CasesTab = lazy(async () => ({ default: (await import("./academy-visits")).CasesTab }));

const TABS = [
  "overview",
  "scorecard",
  "licence",
  "people",
  "facilities",
  "inspections",
  "cases",
  "shared",
] as const;
type Tab = (typeof TABS)[number];
/** What an academy added in the demo has: its head, licence and activity, and the two lists. */
const ADDED_TABS: readonly Tab[] = ["overview", "inspections", "cases"];

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

function Head({
  page,
  session,
  onPlan,
  onOpenCase,
}: {
  page: AcademyPage;
  session: OversightSession;
  onPlan: () => void;
  onOpenCase: () => void;
}) {
  const { t, td, text } = useI18n();
  const { list } = useFmt();
  const names = useNames();
  const navigate = useNavigate();
  const licenceLine = useLicenceLine();
  return (
    <header className="space-y-3">
      <SubPageHeader
        actions={
          <>
            <MenuButton
              label={t("oversight.academy.moreFor")}
              renderTrigger={(open) => (
                <Button
                  aria-label={t("oversight.academy.moreFor")}
                  size="sm"
                  variant="ghost"
                  onPress={open}
                >
                  <Ellipsis aria-hidden className="size-4" />
                  {t("oversight.academy.more")}
                </Button>
              )}
              onAction={(key) => {
                if (key === "open-case") onOpenCase();
                else if (key === "compare")
                  void navigate(`/academies/compare?ids=${encodeURIComponent(page.academy.id)}`);
              }}
            >
              {page.can.openCase ? (
                <Dropdown.Item id="open-case" textValue={t("oversight.openCase.action")}>
                  <Label>{t("oversight.openCase.action")}</Label>
                </Dropdown.Item>
              ) : null}
              <Dropdown.Item id="compare" textValue={t("oversight.compare.rowAction")}>
                <Label>{t("oversight.compare.rowAction")}</Label>
              </Dropdown.Item>
            </MenuButton>
            {page.can.requestRecords ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => void navigate(`/requests/new?academy=${page.academy.id}`)}
              >
                {t("oversight.academy.requestRecords")}
              </Button>
            ) : null}
            {page.can.planInspection ? (
              <Button size="sm" variant="primary" onPress={onPlan}>
                {t("oversight.plan.action")}
              </Button>
            ) : null}
          </>
        }
        className="flex-wrap"
        fallback={session.can.sections.includes("academies") ? "/academies" : "/"}
        title={text(page.academy.name)}
      />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <OrgTile initials={page.initials} size="lg" />
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <LicenceChip status={page.licence.status} />
              <span className="text-sm text-muted">{licenceLine(page.licence)}</span>
              <BandChip band={page.band} score={page.score} />
            </div>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {page.areaIds.map((id) => (
                <EntityLink key={id} entity={{ kind: "area", id }}>
                  {names.area(id)}
                </EntityLink>
              ))}
              <EntityLink entity={{ kind: "office", id: page.officeId }}>
                {names.office(page.officeId)}
              </EntityLink>
            </p>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              <Ltr>{page.licence.number}</Ltr>
              <span>· {t("oversight.drawer.branches", { count: page.branches.length })}</span>
              {page.athletes ? (
                <span>
                  · <CountValue value={page.athletes} /> {t("oversight.map.athletes")}
                </span>
              ) : null}
              <span>· {list(page.sports.map((s) => td(`oversight.sport.${s}`, s)))}</span>
              <span>
                · {t("oversight.drawer.reportsThrough")}{" "}
                {td(`oversight.through.${page.reportsThrough}`, page.reportsThrough)}
              </span>
              <AsOfLine at={page.workedOutAt} />
            </p>
            <p className="text-sm">
              <PublicRegisterLink
                licenceNumber={page.licence.number}
                name={text(page.academy.name)}
              />
            </p>
          </div>
        </div>
      </div>
    </header>
  );
}

const ACTIVITY: Record<AcademyActivity["kind"], Icon> = {
  figures_received: ChartColumn,
  inspection_planned: ListCheck,
  inspection_done: ListCheck,
  credential_expired: CircleExclamation,
  evidence_sent: Paperclip,
  case_step: Briefcase,
  licence_renewed: ShieldCheck,
  report_late: Clock,
  application_received: FileText,
  linked: LinkIcon,
  official_note: Pencil,
};

/**
 * "Add a note for officials" (board CcAcademy, under Activity): one field, and under it who sees
 * it. The server keeps the note on the academy's record for the authority's officials only and
 * refuses what it can recognise as a person; the academy never sees it.
 */
function NoteBox({ page, session }: { page: AcademyPage; session: OversightSession }) {
  const { t } = useI18n();
  const add = useAddAcademyNote();
  const [note, setNote] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [person, setPerson] = useState(false);
  const authority = session.authority.shortName;
  if (!page.can.addNote) return null;
  const submit = () => {
    setInvalid(false);
    setPerson(false);
    add.mutate(
      { academyId: page.academy.id, note },
      {
        onSuccess: () => {
          setNote("");
          notify.success(t("oversight.academy.note.added"));
        },
        onError: (error) => {
          if (isPersonRefusal(error)) setPerson(true);
          else if (isApiError(error, "invalid_argument")) setInvalid(true);
          else notify.error(t("oversight.academy.note.error.generic"));
        },
      },
    );
  };
  return (
    <form
      noValidate
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <TextField
        fullWidth
        isInvalid={invalid || person}
        maxLength={500}
        value={note}
        onChange={(value) => {
          setNote(value);
          if (invalid) setInvalid(false);
          if (person) setPerson(false);
        }}
      >
        <Label className="sr-only">{t("oversight.academy.note.label", { authority })}</Label>
        <div className="flex items-start gap-2">
          <Input
            className="min-w-0 flex-1 text-base sm:text-sm"
            placeholder={t("oversight.academy.note.placeholder", { authority })}
          />
          <Button isPending={add.isPending} size="sm" type="submit" variant="secondary">
            {t("oversight.academy.note.add")}
          </Button>
        </div>
        {person ? <FieldError>{t("oversight.person.refused")}</FieldError> : null}
        {invalid ? <FieldError>{t("oversight.academy.note.error.note")}</FieldError> : null}
      </TextField>
      <p className="text-xs text-muted">{t("oversight.academy.note.hint", { authority })}</p>
    </form>
  );
}

function Activity({ items }: { items: readonly AcademyActivity[] }) {
  const { t, td, text } = useI18n();
  const { date, time } = useFmt();
  const sentence = useTextRef();
  if (!items.length)
    return <p className="text-sm text-muted">{t("oversight.academy.noActivity")}</p>;
  return (
    <Timeline aria-label={t("oversight.academy.activity")} density="compact" size="sm">
      {items.map((item) => {
        const Glyph = ACTIVITY[item.kind];
        const p = item.params;
        const words = sentence(
          "oversight.activity.",
          { key: item.kind, params: p },
          {
            ...(typeof p.through === "string"
              ? { through: td(`oversight.through.${p.through}`, p.through) }
              : {}),
            ...(typeof p.credential === "string"
              ? { credential: td(`oversight.credential.${p.credential}`, p.credential) }
              : {}),
            ...(typeof p.step === "string"
              ? { step: td(`oversight.case.entry.${p.step}`, p.step) }
              : {}),
          },
        );
        return (
          <Timeline.Item key={item.id} align="start">
            <Timeline.Marker aria-hidden="true">
              <Glyph className="size-3.5" />
            </Timeline.Marker>
            <Timeline.Content>
              <div className="space-y-0.5 pb-2 text-sm">
                <p className="font-medium">
                  {item.opens ? <EntityLink entity={item.opens}>{words}</EntityLink> : words}
                </p>
                {item.note ? <p className="whitespace-pre-wrap">{item.note}</p> : null}
                <p className="text-xs text-muted">
                  {date(item.at)} <span dir="ltr">{time(item.at)}</span>
                  {item.by ? ` · ${t("oversight.activity.by", { name: text(item.by.name) })}` : ""}
                </p>
              </div>
            </Timeline.Content>
          </Timeline.Item>
        );
      })}
    </Timeline>
  );
}

function Overview({
  page,
  session,
  onTab,
}: {
  page: AcademyPage;
  session: OversightSession;
  onTab: (tab: Tab) => void;
}) {
  const { t, td, text } = useI18n();
  const { n, date, list } = useFmt();
  const names = useNames();
  const licenceLine = useLicenceLine();
  const findings = useFindingsText();
  const words = useCaseWords();
  const sentence = useTextRef();
  const r = page.requirements;
  const branchName = (id: string | undefined) => {
    const b = page.branches.find((x) => x.id === id);
    return b ? text(b.name) : "";
  };
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel
        aside={
          <Button size="sm" variant="secondary" onPress={() => onTab("scorecard")}>
            {t("oversight.academy.openScorecard")}
          </Button>
        }
        title={t("oversight.drawer.scorecard")}
      >
        <div className="mb-4 flex flex-wrap items-center gap-3">
          {page.score !== null ? (
            <span className="type-figure text-4xl leading-none">{n(page.score)}</span>
          ) : null}
          <BandChip band={page.band} />
        </div>
        {page.pillars ? (
          <PillarBars pillars={page.pillars} />
        ) : (
          <p className="text-sm text-muted">
            {page.provisional
              ? t("oversight.drawer.provisional", {
                  days: page.provisional.daysOfData,
                  date: date(page.provisional.scoreOn),
                })
              : t("oversight.drawer.noScore")}
          </p>
        )}
      </Panel>

      <Panel
        aside={
          <span className="text-xs text-muted">
            {t("oversight.academy.pack", { version: r.packVersion, total: n(r.total) })}
          </span>
        }
        title={t("oversight.academy.requirements")}
      >
        <div className="grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-4">
          <Stat label={t("oversight.requirement.status.approved")} value={n(r.approved)} />
          <Stat label={t("oversight.requirement.status.needs_academy")} value={n(r.needsAcademy)} />
          <Stat label={t("oversight.requirement.status.in_review")} value={n(r.inReview)} />
          <Stat label={t("oversight.requirement.status.not_yet")} value={n(r.notYet)} />
        </div>
        {r.open.length ? (
          <ul className="mt-4 divide-y divide-separator border-t border-separator">
            {r.open.map((o) => (
              <li key={o.id}>
                {/* Board CcEntityDrawersP1: the row opens the requirement's drawer. */}
                <EntityLink
                  block
                  className="px-1 py-2.5"
                  entity={{ kind: "requirement", id: o.id }}
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 text-sm">
                      <span className="block font-medium">{words.standard(o.standardKey)}</span>
                      <span className="block text-xs text-muted">
                        {[
                          t(`oversight.pillar.${o.pillar}`),
                          t(`oversight.source.${o.source}`),
                          branchName(o.branchId),
                          o.detail ? sentence("oversight.requirementDetail.", o.detail) : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <RequirementChip status={o.status} />
                  </span>
                </EntityLink>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-muted">{t("oversight.academy.requirementsDone")}</p>
        )}
      </Panel>

      <Panel
        aside={
          page.staff ? (
            <Button size="sm" variant="secondary" onPress={() => onTab("people")}>
              {t("oversight.academy.openPeople")}
            </Button>
          ) : null
        }
        title={t("oversight.academy.tab.people")}
      >
        {page.staff ? (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat
                hint={t("oversight.people.staffHint")}
                label={t("oversight.drawer.staff")}
                value={n(page.staff.total)}
              />
              <Stat
                hint={t("oversight.people.verifiedHint", { total: n(page.staff.total) })}
                label={t("oversight.people.verified")}
                value={n(page.staff.fullyVerified)}
              />
              <Stat
                hint={t("oversight.register.figureHint.expiring", { detail: 0 })}
                label={t("oversight.register.figure.expiring")}
                value={n(page.staff.expiring)}
              />
              <Stat
                hint={t("oversight.people.notVerifiedHint")}
                label={t("oversight.people.notVerified")}
                value={n(page.staff.notVerified)}
              />
            </div>
            {page.staff.attention.length ? (
              <ul className="mt-4 divide-y divide-separator border-t border-separator">
                {page.staff.attention.map((s) => (
                  <li
                    key={`${s.staffId}-${s.credential}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <PersonAvatar person={s} />
                      <span className="min-w-0">
                        <span className="block font-medium">{text(s.name)}</span>
                        <span className="block text-xs text-muted">
                          {[
                            td(`oversight.staffRole.${s.roleKey}`, s.roleKey),
                            branchName(s.branchId),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1 text-xs text-muted">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span>{td(`oversight.credential.${s.credential}`, s.credential)}</span>
                        <CredentialChip status={s.status} />
                      </span>
                      <span>
                        {s.date ? date(s.date) : ""}
                        {s.maskedReference ? (
                          <>
                            {" · "}
                            {t("oversight.people.refEnding")} <Ltr>{s.maskedReference}</Ltr>
                          </>
                        ) : null}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-3 text-xs text-muted">{t("oversight.people.namedNote")}</p>
          </>
        ) : (
          <p className="text-sm text-muted">{t("oversight.people.empty")}</p>
        )}
      </Panel>

      <Panel title={t("oversight.register.col.licence")}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <LicenceChip status={page.licence.status} />
          <span className="text-sm text-muted">{licenceLine(page.licence)}</span>
        </div>
        {page.licence.measure ? (
          <div className="mb-3">
            <Notice kind="warning" title={words.measure(page.licence.measure)}>
              {page.licence.measure.appealInProgress ? t("oversight.academy.appeal") : null}
              {page.licence.measure.caseId ? (
                <>
                  {" "}
                  <EntityLink entity={{ kind: "case", id: page.licence.measure.caseId }}>
                    <Ltr>{page.licence.measure.caseId}</Ltr>
                  </EntityLink>
                </>
              ) : null}
            </Notice>
          </div>
        ) : null}
        <Facts>
          <Fact label={t("oversight.drawer.licenceNumber")}>
            <Ltr>{page.licence.number}</Ltr>
          </Fact>
          {page.licence.issuedBy ? (
            <Fact label={t("oversight.academy.issuedBy")}>
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{names.office(page.licence.issuedBy.officeId)}</span>
                <PersonLine person={page.licence.issuedBy.official} />
              </span>
            </Fact>
          ) : null}
          <Fact label={t("oversight.academy.conditions")}>
            {page.licence.conditions.length
              ? list(page.licence.conditions.map((c) => sentence("oversight.licenceCondition.", c)))
              : t("oversight.academy.none")}
          </Fact>
          {page.licence.firstIssued ? (
            <Fact label={t("oversight.academy.firstIssued")}>
              {date(page.licence.firstIssued)} ·{" "}
              {t("oversight.academy.renewed", {
                count: page.licence.history.filter((h) => h.kind === "renewal").length,
              })}
            </Fact>
          ) : null}
        </Facts>
        {page.licence.registryCheckedOn ? (
          <p className="mt-3 text-xs text-muted">
            {t("oversight.academy.registryChecked", { date: date(page.licence.registryCheckedOn) })}
          </p>
        ) : null}
      </Panel>

      <Panel title={t("oversight.drawer.branches", { count: page.branches.length })}>
        <ul className="divide-y divide-separator">
          {page.branches.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span className="min-w-0 text-sm">
                <span className="block font-medium">{text(b.name)}</span>
                <span className="block text-xs text-muted">
                  <EntityLink entity={{ kind: "area", id: b.areaId }}>
                    {names.area(b.areaId)}
                  </EntityLink>
                  {" · "}
                  {list(b.sports.map((s) => td(`oversight.sport.${s}`, s)))}
                </span>
              </span>
              <PremisesChip status={b.premises.status} />
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title={t("oversight.nav.inspections")}>
        <Facts>
          <Fact label={t("oversight.drawer.nextInspection")}>
            {page.nextInspection ? (
              <>
                <EntityLink entity={{ kind: "inspection", id: page.nextInspection.id }}>
                  {date(page.nextInspection.date)} ·{" "}
                  <span dir="ltr">{page.nextInspection.time}</span> ·{" "}
                  {td(`oversight.visit.kind.${page.nextInspection.kind}`, page.nextInspection.kind)}
                </EntityLink>
                <span className="block text-xs text-muted">
                  {[
                    branchName(page.nextInspection.branchId),
                    text(page.nextInspection.inspector.name),
                    t("oversight.academy.onFile", {
                      onFile: n(page.nextInspection.checklist.onFile),
                      items: n(page.nextInspection.checklist.items),
                    }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </>
            ) : (
              t("oversight.drawer.nonePlanned")
            )}
          </Fact>
          <Fact label={t("oversight.drawer.lastInspection")}>
            {page.lastInspection ? (
              <>
                <EntityLink entity={{ kind: "inspection", id: page.lastInspection.id }}>
                  {date(page.lastInspection.date)} ·{" "}
                  {td(`oversight.visit.kind.${page.lastInspection.kind}`, page.lastInspection.kind)}
                </EntityLink>
                <span className="block text-xs text-muted">
                  {[
                    branchName(page.lastInspection.branchId),
                    findings(page.lastInspection.findings),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </>
            ) : (
              t("oversight.drawer.noneYet")
            )}
          </Fact>
          <Fact label={t("oversight.wall.findings")}>{n(page.counts.openFindings)}</Fact>
          {page.counts.cases !== null ? (
            <Fact label={t("oversight.wall.cases")}>{n(page.counts.cases)}</Fact>
          ) : null}
        </Facts>
      </Panel>

      <Panel className="xl:col-span-2" title={t("oversight.academy.activity")}>
        <div className="space-y-4">
          <NoteBox page={page} session={session} />
          <Activity items={page.activity} />
        </div>
      </Panel>
    </div>
  );
}

export function AcademyScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const params = useParams();
  const academyId = params.academyId ?? "";
  const page = useAcademy(academyId || null);
  const routeSheet = useRouteSheet();
  const planning = routeSheet.sheet?.name === "plan-inspection";
  const opening = routeSheet.sheet?.name === "open-case";
  const go = (next: Tab) =>
    void navigate(`/academies/${academyId}${next === "overview" ? "" : `/${next}`}`);

  if (page.data === undefined) {
    if (page.isError)
      return (
        <PageShell variant="list">
          <SubPageHeader fallback="/academies" title={t("oversight.nav.academies")} />
          <ErrorState error={page.error} onRetry={() => void page.refetch()} />
        </PageShell>
      );
    return <Loading rows={8} />;
  }
  const data = page.data;
  // An academy added in the demo has only its head and two lists; a role without the cases
  // section has no Cases tab (the server sends `null` for its count).
  const shown = TABS.filter(
    (x) =>
      (!data.addedHere || ADDED_TABS.includes(x)) && (x !== "cases" || data.counts.cases !== null),
  );
  const tab: Tab = shown.find((x) => x === params.tab) ?? "overview";
  const count = (x: Tab) =>
    x === "inspections" ? data.counts.inspections : x === "cases" ? data.counts.cases : null;

  return (
    <PageShell variant="list">
      <Head
        page={data}
        session={session}
        onOpenCase={() => routeSheet.open("open-case", academyId)}
        onPlan={() => routeSheet.open("plan-inspection", academyId)}
      />
      <Tabs selectedKey={tab} onSelectionChange={(key) => go(key as Tab)}>
        <Tabs.ListContainer className="max-w-full overflow-x-auto">
          <Tabs.List aria-label={t("oversight.academy.tabs")}>
            {shown.map((x) => (
              <Tabs.Tab key={x} id={x}>
                {t(`oversight.academy.tab.${x}`)}
                {count(x) !== null ? (
                  <span className="ms-1 text-muted tabular-nums">{n(count(x) ?? 0)}</span>
                ) : null}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="px-0 pt-4" id={tab}>
          <Suspense fallback={<Loading rows={6} />}>
            {tab === "overview" ? (
              <>
                {data.addedHere ? (
                  <div className="mb-4">
                    <Notice kind="info" role="note" title={t("oversight.addAcademy.limited")} />
                  </div>
                ) : null}
                <Overview page={data} session={session} onTab={go} />
              </>
            ) : tab === "inspections" ? (
              <InspectionsTab page={data} session={session} />
            ) : tab === "cases" ? (
              <CasesTab page={data} />
            ) : tab === "scorecard" ? (
              <ScorecardTab academyId={academyId} />
            ) : tab === "licence" ? (
              <LicenceTab page={data} />
            ) : tab === "facilities" ? (
              <FacilitiesTab page={data} />
            ) : tab === "shared" ? (
              <SharedTab page={data} />
            ) : (
              <PeopleTab page={data} />
            )}
          </Suspense>
        </Tabs.Panel>
      </Tabs>
      {planning && data.can.planInspection ? (
        <PlanInspectionSheet academyId={academyId} onClose={routeSheet.close} />
      ) : null}
      {opening && data.can.openCase ? (
        <CaseOpenSheet academyId={academyId} session={session} onClose={routeSheet.close} />
      ) : null}
    </PageShell>
  );
}
