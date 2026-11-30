import type {
  AcademyDocument,
  AcademyPage,
  FacilityBranch,
  PillarKey,
  RecordPerson,
} from "@academorix/oversight-api";
import {
  useAcademyDocuments,
  useAcademyFacilities,
  useCheckLicenceRegistry,
  useOpenAcademyDocument,
  useSession,
} from "@academorix/oversight-api/react";
import { Check, CircleCheck, Clock, FileText, Magnifier } from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Timeline } from "@heroui-pro/react/timeline";
import { Button } from "@heroui/react";
import { useState } from "react";

import { PremisesChip } from "@/components/academy-kit/academy-kit";
import { Ltr, useCaseWords } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { EntityLink } from "@/components/entity-link/entity-link";
import { EmptyState } from "@/components/kit-console/empty-state";
import {
  CountValue,
  Fact,
  Facts,
  LicenceChip,
  PersonLine,
  Panel,
  QueryState,
} from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { LazyOversightMap, type MapPin } from "@/components/map";
import { Picker } from "@/components/picker/picker";
import { useLinkWords, useSignedLink } from "@/components/signed-link/signed-link";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { useTextRef } from "@/functions/text-ref.function";
import { Notice } from "@/components/notice/notice";

/*
 * The academy page's Licence and documents tab and its Facilities tab (design canvas, board
 * CcAcademyLicence). The licence record and its renewals are the page's own answer; the documents
 * are the server's, filtered by the server, and a document opens only through a recorded signed
 * link, never as a file in the page. Nothing here is a figure about a child.
 */

const ALL = "all";
const PILLARS: readonly PillarKey[] = [
  "licensing",
  "people",
  "safeguarding",
  "health_safety",
  "facilities",
  "financial",
  "family",
];

function useDocumentWords() {
  const { t, td } = useI18n();
  const sentence = useTextRef();
  return {
    title: (d: Pick<AcademyDocument, "kind" | "version">) =>
      td(`oversight.docKind.${d.kind}`, d.kind, { version: d.version ?? 0 }),
    note: (d: AcademyDocument) => (d.note ? sentence("oversight.documentNote.", d.note) : ""),
    pillar: (key: PillarKey) => t(`oversight.pillar.${key}`),
  };
}

export function DocStatusChip({ status }: { status: AcademyDocument["status"] }) {
  const { t } = useI18n();
  const look = {
    approved: { tone: "success", icon: CircleCheck },
    in_review: { tone: "accent", icon: Magnifier },
    replaced: { tone: "default", icon: Clock },
    missing: { tone: "danger", icon: FileText },
  } as const;
  return (
    <StatusChip
      icon={look[status].icon}
      label={t(`oversight.docStatus.${status}`)}
      tone={look[status].tone}
    />
  );
}

function SentBy({ date, by }: { date?: string; by?: RecordPerson }) {
  const { t } = useI18n();
  const { date: fmt } = useFmt();
  if (!date) return <span className="text-muted">{t("oversight.record.documents.notYet")}</span>;
  return (
    <span className="block space-y-0.5">
      <span className="block whitespace-nowrap">{fmt(date)}</span>
      {by ? <PersonLine person={by} /> : null}
    </span>
  );
}

/*
 * The table cells that draw more than a word are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and formats where it is drawn.
 */

function DocumentCell({ row }: { row: AcademyDocument }) {
  const { text } = useI18n();
  const words = useDocumentWords();
  return (
    <span className="block space-y-0.5">
      <span className="block font-medium">{words.title(row)}</span>
      <span className="block text-xs font-normal text-muted">
        {[words.note(row), row.issuedBy ? text(row.issuedBy) : ""].filter(Boolean).join(" · ")}
      </span>
    </span>
  );
}
const documentOf = (d: AcademyDocument) => <DocumentCell row={d} />;

function DocumentForCell({ row }: { row: AcademyDocument }) {
  const words = useDocumentWords();
  return <span className="text-sm">{words.pillar(row.pillar)}</span>;
}
const documentForOf = (d: AcademyDocument) => <DocumentForCell row={d} />;

function DocumentBranchCell({
  row,
  branches,
}: {
  row: AcademyDocument;
  branches: AcademyPage["branches"];
}) {
  const { t, text } = useI18n();
  const id = row.branchId;
  return (
    <span className="text-sm">
      {id === null
        ? t("oversight.record.documents.allBranches")
        : text(branches.find((b) => b.id === id)?.name ?? { en: "" })}
    </span>
  );
}
// The branches are the page's, so the cell is made for them once per page.
const documentBranchOf = (branches: AcademyPage["branches"]) => (d: AcademyDocument) => (
  <DocumentBranchCell branches={branches} row={d} />
);

const documentStatusOf = (d: AcademyDocument) => <DocStatusChip status={d.status} />;

function ValidToCell({ row }: { row: AcademyDocument }) {
  const { t } = useI18n();
  const { date } = useFmt();
  return (
    <span className="block space-y-0.5 text-sm">
      <span className="block whitespace-nowrap">
        {row.validTo
          ? date(row.validTo)
          : row.reviewBy
            ? t("oversight.record.documents.reviewBy", { date: date(row.reviewBy) })
            : row.endedOn
              ? t("oversight.record.documents.ended", { date: date(row.endedOn) })
              : t("oversight.record.documents.notYet")}
      </span>
      {row.expiresInDays !== undefined ? (
        <span className="block text-xs text-warning-text">
          {t("oversight.record.documents.expiresIn", { days: row.expiresInDays })}
        </span>
      ) : null}
    </span>
  );
}
const validToOf = (d: AcademyDocument) => <ValidToCell row={d} />;

const sentByOf = (d: AcademyDocument) => <SentBy by={d.sentBy} date={d.sentOn} />;

/** What the "Open" button of a row needs from the page: the one opening, the signed link, which row is opening. */
interface OpenDocumentContext {
  opening: ReturnType<typeof useOpenAcademyDocument>;
  link: ReturnType<typeof useSignedLink>;
  openId: string | null;
  setOpenId: (id: string) => void;
  academyId: string;
}

function OpenDocumentCell({
  row,
  context,
}: {
  row: AcademyDocument;
  context: OpenDocumentContext;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useDocumentWords();
  const { opening, link, openId, setOpenId, academyId } = context;
  return row.canOpen ? (
    <Button
      aria-label={t("oversight.record.documents.openFor", { title: words.title(row) })}
      isPending={opening.isPending && openId === row.id}
      size="sm"
      variant="secondary"
      onPress={() => {
        setOpenId(row.id);
        opening.mutate(
          { academyId, documentId: row.id },
          {
            onSuccess: (result) => {
              notify.success(
                t("oversight.record.documents.opened", {
                  minutes: n(Math.round(result.lastsSeconds / 60)),
                }),
              );
              if (result.fileId) void link.open(result.fileId);
            },
            onError: () => notify.error(t("oversight.record.documents.openError")),
          },
        );
      }}
    >
      {t("oversight.record.documents.open")}
    </Button>
  ) : null;
}
// What opening needs is the page's, so the cell is made for it once per page.
const openDocumentOf = (context: OpenDocumentContext) => (d: AcademyDocument) => (
  <OpenDocumentCell context={context} row={d} />
);

function Documents({ page }: { page: AcademyPage }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const words = useDocumentWords();
  const session = useSession();
  const [pillar, setPillar] = useState<string>(ALL);
  const [show, setShow] = useState<"all" | "current">("all");
  const opening = useOpenAcademyDocument();
  // The opening is recorded first; its file is then opened through a signed link in a new tab.
  const link = useSignedLink();
  const linkWords = useLinkWords();
  const [openId, setOpenId] = useState<string | null>(null);
  const docs = useAcademyDocuments({
    academyId: page.academy.id,
    ...(pillar !== ALL ? { pillar: pillar as PillarKey } : {}),
    show,
  });
  const authority = session.data?.authority.shortName ?? "";

  const columns: SummaryColumn<AcademyDocument>[] = [
    { id: "document", header: t("oversight.record.documents.col.document"), cell: documentOf },
    { id: "for", header: t("oversight.record.documents.col.for"), cell: documentForOf },
    {
      id: "branch",
      header: t("oversight.record.documents.col.branch"),
      cell: documentBranchOf(page.branches),
    },
    { id: "status", header: t("oversight.record.documents.col.status"), cell: documentStatusOf },
    { id: "validTo", header: t("oversight.record.documents.col.validTo"), cell: validToOf },
    { id: "sent", header: t("oversight.record.documents.col.sent"), cell: sentByOf },
    {
      id: "open",
      header: t("oversight.record.documents.col.open"),
      align: "end",
      cell: openDocumentOf({
        opening,
        link,
        openId,
        setOpenId,
        academyId: page.academy.id,
      }),
    },
  ];

  return (
    <Panel
      aside={
        docs.data ? (
          <span className="text-xl leading-none type-figure">
            {n(docs.data.counts.current + docs.data.counts.replaced)}
          </span>
        ) : null
      }
      className="xl:col-span-2"
      title={t("oversight.record.documents.title")}
    >
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="min-w-48">
          <Picker
            label={t("oversight.record.documents.for")}
            options={[
              { id: ALL, label: t("oversight.record.documents.allStandards") },
              ...(docs.data?.pillars ?? PILLARS).map((p) => ({ id: p, label: words.pillar(p) })),
            ]}
            value={pillar}
            onChange={(id) => setPillar(id ?? ALL)}
          />
        </div>
        <Segment
          aria-label={t("oversight.record.documents.show")}
          selectedKey={show}
          size="sm"
          onSelectionChange={(key) => setShow(key === "current" ? "current" : "all")}
        >
          <Segment.Item id="all">{t("oversight.record.documents.showAll")}</Segment.Item>
          <Segment.Item id="current">{t("oversight.record.documents.showCurrent")}</Segment.Item>
        </Segment>
      </div>
      <p
        aria-live="polite"
        className={link.state.phase === "failed" ? "mb-3 text-xs text-danger" : "sr-only"}
        role="status"
      >
        {linkWords(link.state)}
      </p>
      {docs.data ? (
        <p className="mb-3 text-xs text-muted">
          {t("oversight.record.documents.note", {
            minutes: n(Math.round(docs.data.linkSeconds / 60)),
            academy: text(page.academy.name),
            authority,
          })}
        </p>
      ) : null}
      <QueryState query={docs} rows={5}>
        {(data) =>
          data.items.length ? (
            <>
              <SummaryTable
                caption={t("oversight.record.documents.title")}
                columns={columns}
                getRowId={(d) => d.id}
                minWidth={860}
                rows={data.items}
              />
              <p className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-muted">
                <span>
                  {t("oversight.record.documents.foot", {
                    current: n(data.counts.current),
                    replaced: data.counts.replaced,
                  })}
                </span>
                <span>{t("oversight.record.documents.footNote", { authority })}</span>
              </p>
            </>
          ) : (
            <EmptyState
              title={t("oversight.record.documents.empty")}
              icon={<FileText aria-hidden className="size-5" />}
            />
          )
        }
      </QueryState>
    </Panel>
  );
}

export function LicenceTab({ page }: { page: AcademyPage }) {
  const { t, td, text } = useI18n();
  const { date, list } = useFmt();
  const names = useNames();
  const caseWords = useCaseWords();
  const session = useSession();
  const sentence = useTextRef();
  const check = useCheckLicenceRegistry();
  const lic = page.licence;
  const ages = session.data?.profile.ages;
  const renewals = lic.history;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel title={t("oversight.record.licence.title")}>
        <Facts>
          <Fact label={t("oversight.drawer.licenceNumber")}>
            <Ltr>{lic.number}</Ltr>
          </Fact>
          <Fact label={t("oversight.register.col.licence")}>
            <span className="inline-flex flex-wrap items-center gap-2">
              <LicenceChip status={lic.status} />
              <span className="text-sm text-muted">
                {lic.measure
                  ? caseWords.measure(lic.measure)
                  : t("oversight.record.licence.noMeasure")}
              </span>
            </span>
          </Fact>
          <Fact label={t("oversight.record.licence.valid")}>
            {lic.validFrom && lic.validTo
              ? t("oversight.record.licence.validRange", {
                  from: date(lic.validFrom),
                  to: date(lic.validTo),
                })
              : lic.validTo
                ? t("oversight.licence.validTo", { date: date(lic.validTo) })
                : t("oversight.academy.none")}
          </Fact>
          <Fact label={t("oversight.academy.conditions")}>
            {lic.conditions.length
              ? list(lic.conditions.map((c) => sentence("oversight.licenceCondition.", c)))
              : t("oversight.academy.none")}
          </Fact>
          <Fact label={t("oversight.record.licence.sports")}>
            {list(page.sports.map((s) => td(`oversight.sport.${s}`, s)))}
          </Fact>
          {ages ? (
            <Fact label={t("oversight.record.licence.ages")}>
              {t("oversight.record.licence.agesRange", { from: ages.from, to: ages.to })}
            </Fact>
          ) : null}
          <Fact label={t("oversight.record.licence.branches")}>
            {t("oversight.drawer.branches", { count: page.branches.length })} ·{" "}
            {list([...new Set(page.branches.map((b) => names.area(b.areaId)))])}
          </Fact>
          {lic.issuedBy ? (
            <Fact label={t("oversight.academy.issuedBy")}>
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{names.office(lic.issuedBy.officeId)}</span>
                <PersonLine person={lic.issuedBy.official} />
              </span>
            </Fact>
          ) : null}
        </Facts>
        {lic.registryCheckedOn ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-control bg-surface-secondary p-3">
            <p className="min-w-0 text-sm">
              <Check aria-hidden className="me-1.5 inline size-4 text-success" />
              {t("oversight.academy.registryChecked", { date: date(lic.registryCheckedOn) })}
              {". "}
              {t("oversight.record.licence.matches")}
            </p>
            <Button
              isPending={check.isPending}
              size="sm"
              variant="secondary"
              onPress={() =>
                check.mutate(
                  { academyId: page.academy.id },
                  {
                    onSuccess: () => notify.success(t("oversight.record.licence.checked")),
                    onError: () => notify.error(t("oversight.record.licence.checkError")),
                  },
                )
              }
            >
              {t("oversight.record.licence.check")}
            </Button>
          </div>
        ) : null}
      </Panel>

      <Panel title={t("oversight.record.renewals.title")}>
        {renewals.length ? (
          <>
            <Timeline aria-label={t("oversight.record.renewals.title")} density="compact" size="sm">
              {renewals.map((r) => (
                <Timeline.Item key={`${r.kind}-${r.on}`} align="start">
                  <Timeline.Marker aria-hidden="true">
                    <Clock className="size-3.5" />
                  </Timeline.Marker>
                  <Timeline.Content>
                    <div className="space-y-0.5 pb-2 text-sm">
                      <p className="font-medium">
                        {r.kind === "first_issue"
                          ? t("oversight.record.renewals.firstIssued")
                          : t("oversight.record.renewals.renewedTo", { date: date(r.validTo) })}
                      </p>
                      <p className="text-xs text-muted">
                        {[
                          date(r.on),
                          r.by ? text(r.by.name) : "",
                          r.applicationNumber
                            ? t("oversight.record.renewals.application", {
                                number: r.applicationNumber,
                              })
                            : "",
                          r.note
                            ? [
                                sentence("oversight.renewalNote.", r.note, {
                                  date: String(r.note.params?.date ?? "")
                                    ? date(String(r.note.params?.date))
                                    : "",
                                }),
                                r.branchId
                                  ? text(
                                      page.branches.find((b) => b.id === r.branchId)?.name ?? {
                                        en: "",
                                      },
                                    )
                                  : "",
                              ]
                                .filter(Boolean)
                                .join(": ")
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </Timeline.Content>
                </Timeline.Item>
              ))}
            </Timeline>
            {lic.nextRenewalOpens ? (
              <p className="mt-2 text-sm text-muted">
                {t("oversight.record.renewals.next", { date: date(lic.nextRenewalOpens) })}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted">{t("oversight.record.renewals.empty")}</p>
        )}
      </Panel>

      <Documents page={page} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Facilities
// ---------------------------------------------------------------------------------------------

function Branch({ b }: { b: FacilityBranch }) {
  const { t, td, text } = useI18n();
  const { date, list } = useFmt();
  const names = useNames();
  const sentence = useTextRef();
  const sports = list(b.sports.map((s) => td(`oversight.sport.${s}`, s)));
  const kindOf = (k: string) => td(`oversight.visit.kind.${k}`, k);
  return (
    <section className="space-y-3 rounded-surface bg-surface p-4 shadow-surface sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="type-section-title text-base">{text(b.name)}</h3>
          <p className="text-sm text-muted">
            {t("oversight.record.facilities.branch", {
              place: names.area(b.areaId),
              sports,
            })}
            {b.athletes ? (
              <>
                {" · "}
                <CountValue value={b.athletes} /> {t("oversight.map.athletes")}
              </>
            ) : null}
          </p>
        </div>
        <PremisesChip status={b.premises.status} />
      </header>
      <p className="text-sm">
        {b.premises.status === "approved" && b.premises.validTo
          ? t("oversight.licence.validTo", { date: date(b.premises.validTo) })
          : b.premises.status === "missing"
            ? t("oversight.documentNote.no_approval_yet")
            : null}
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {b.facilities.map((f) => (
          <li key={`${f.key}-${f.sport ?? ""}`}>
            {td(`oversight.facility.${f.key}`, f.key, {
              count: f.count,
              sport: f.sport ? td(`oversight.sport.${f.sport}`, f.sport) : "",
            })}
          </li>
        ))}
      </ul>
      {b.checks ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{t(`oversight.facilityCheck.title.${b.checks.kind}`)}</span>
          <StatusChip
            icon={b.checks.status === "met" ? CircleCheck : Clock}
            label={t(`oversight.facilityCheck.status.${b.checks.status}`)}
            tone={b.checks.status === "met" ? "success" : "warning"}
          />
          <span className="text-muted">{sentence("oversight.facilityCheck.", b.checks.note)}</span>
        </p>
      ) : null}
      <Facts>
        <Fact label={t("oversight.drawer.lastInspection")}>
          {b.lastInspection ? (
            <EntityLink entity={{ kind: "inspection", id: b.lastInspection.id }}>
              {date(b.lastInspection.date)}
            </EntityLink>
          ) : (
            t("oversight.register.neverVisited")
          )}
        </Fact>
        <Fact label={t("oversight.drawer.nextInspection")}>
          {b.nextInspection ? (
            <EntityLink entity={{ kind: "inspection", id: b.nextInspection.id }}>
              {date(b.nextInspection.date)} · <span dir="ltr">{b.nextInspection.time}</span> ·{" "}
              {kindOf(b.nextInspection.kind)}
            </EntityLink>
          ) : (
            t("oversight.drawer.nonePlanned")
          )}
        </Fact>
      </Facts>
      {b.approval ? (
        <Notice
          title={t("oversight.record.facilities.sentBy", {
            date: date(b.approval.sentOn),
            name: text(b.approval.by.name),
            official: text(b.approval.reviewer.name),
          })}
        />
      ) : null}
    </section>
  );
}

export function FacilitiesTab({ page }: { page: AcademyPage }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const session = useSession();
  const facilities = useAcademyFacilities(page.academy.id);
  return (
    <QueryState query={facilities} rows={5}>
      {(data) => {
        const pins: MapPin[] = data.branches.map((b) => ({
          id: b.id,
          at: b.at,
          kind: "venue",
          pressable: false,
          label: `${text(b.name)} · ${t(`oversight.premises.${b.premises.status}`)}`,
        }));
        return (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              {t("oversight.record.facilities.summary", {
                approved: n(data.summary.approved),
                inReview: n(data.summary.inReview),
                missing: n(data.summary.missing),
              })}
            </p>
            {session.data && pins.length ? (
              <div className="h-64 overflow-hidden rounded-surface" dir="ltr">
                <LazyOversightMap
                  ariaLabel={t("oversight.record.facilities.mapLabel", {
                    academy: text(page.academy.name),
                  })}
                  pins={pins}
                  view={session.data.profile.map}
                />
              </div>
            ) : null}
            {data.branches.length ? (
              <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
                {data.branches.map((b) => (
                  <Branch key={b.id} b={b} />
                ))}
              </div>
            ) : (
              <EmptyState title={t("oversight.record.facilities.empty")} />
            )}
          </div>
        );
      }}
    </QueryState>
  );
}
