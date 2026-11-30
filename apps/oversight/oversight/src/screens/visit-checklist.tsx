import type { OversightSession, VisitChecklist } from "@academorix/oversight-api";
import { Layers, ListCheck, Lock, Plus, TriangleExclamation } from "@gravity-ui/icons";
import { Button, ListBox, ProgressBar } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { useParams } from "react-router";

import { AmendSheet } from "@/components/checklist/amend-sheet";
import { TypedSections } from "@/components/checklist/typed-sections";
import { useAddEvidence } from "@/components/checklist/use-evidence";
import { useTypedChecklist } from "@/components/checklist/use-typed";
import {
  ClosedReport,
  FindingForm,
  ItemCard,
  PhotoStep,
  SeverityChip,
  useAddItemPhoto,
  useFieldWords,
  VisitCloseForm,
} from "@/components/field-kit/field-kit";
import { useChecklistWords } from "@/components/checklist/use-words";
import { InspectorNotices } from "@/components/inspector-status/inspector-status";
import {
  BandChip,
  LicenceChip,
  OrgTile,
  Panel,
  Loading,
  PersonAvatar,
  QueryState,
} from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { Notice } from "@/components/notice/notice";
import { HandshakeFacts } from "@/components/handshake/handshake-facts";
import { HandshakeCard } from "@/components/handshake/inspector-handshake";
import { IncidentSheet } from "@/components/visit-mode/incident-sheet";
import { ReportCard } from "@/components/visit-mode/report-card";
import { VisitTimelineSection } from "@/components/visit-mode/visit-timeline";
import { VisitModeBar } from "@/components/visit-mode/mode-bar";
import { StartVisit } from "@/components/presence/start-visit";
import { OverlaySheet } from "@/components/overlay/overlay";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  useOutbox,
  useVisitPackView,
  useVisitView,
  type PackView,
  type VisitView,
} from "@/components/inspector-outbox/inspector-outbox";
import { useNames } from "@/functions/names.function";
import { Code } from "@/components/public-layout/public-layout";

/*
 * The inspector's tablet (design canvas, boards CcTabletChecklist and CcTabletFindingP1 / P2):
 * before the visit, who meets the inspector and what is re-checked; during it, the checklist by
 * section with the four answers; then a finding, a photo of the place and closing the visit.
 * Nothing about a child is on the checklist. Who may answer is the server's (`canAnswer`): any
 * other official in reach reads the same visit without the controls.
 */

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();

/** The device's own panel: what it holds of this visit while there is no connection, and how old it is. */
function DevicePanel({ view }: { view: VisitView }) {
  const { t } = useI18n();
  const { n, time } = useFmt();
  const checklist = view.data;
  if (!checklist) return null;
  const readAt = view.dataUpdatedAt > 0 ? time(new Date(view.dataUpdatedAt).toISOString()) : null;
  return (
    <Panel
      aside={
        readAt ? (
          <span className="text-xs text-muted">
            {t("oversight.field.device.downloaded", { time: readAt })}
          </span>
        ) : undefined
      }
      title={t(
        view.source === "device"
          ? "oversight.field.pack.fromPhoneTitle"
          : "oversight.field.device.ready",
      )}
    >
      <div className="space-y-2 text-sm">
        <p>
          {t("oversight.field.device.holdsVisit", {
            items: n(checklist.totals.items),
            findings: n(checklist.totals.openFindings),
          })}
        </p>
        <p className="flex items-start gap-1.5 text-muted">
          <Lock aria-hidden className="mt-1 size-3.5 shrink-0" />
          {t("oversight.field.device.noChildren")}
        </p>
        <p className="text-muted">{t("oversight.field.device.staff")}</p>
      </div>
    </Panel>
  );
}

/** The academy's head on the visit: its tile, licence, band and where the visit is. */
function VisitHead({ checklist }: { checklist: VisitChecklist }) {
  const { t, text } = useI18n();
  const { date, n } = useFmt();
  const names = useNames();
  const words = useFieldWords();
  const visit = checklist.inspection;
  const licence = checklist.academy.licence;
  return (
    <div className="flex flex-wrap items-start gap-3">
      <OrgTile initials={initialsOf(visit.academy.name.en)} size="lg" />
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <LicenceChip status={licence.status} />
          {licence.validTo ? (
            <span className="text-xs text-muted">{date(licence.validTo)}</span>
          ) : null}
          <BandChip band={checklist.academy.band} score={checklist.academy.score} />
          <StatusChip
            icon={ListCheck}
            label={words.kind(checklist.visitKind ?? visit.visitKind ?? visit.kind)}
            tone="default"
          />
          {checklist.pack?.version !== undefined ? (
            <StatusChip
              icon={Layers}
              label={t("oversight.visit.packVersion", { version: n(checklist.pack.version) })}
              tone="default"
            />
          ) : null}
        </div>
        <p className="text-sm text-muted">
          {[text(visit.branch.name), names.area(visit.branch.areaId)].filter(Boolean).join(" · ")}
          {" · "}
          <Code>{licence.number}</Code>
        </p>
      </div>
    </div>
  );
}

/** Before the visit starts (board CcTabletChecklist, the first screen). */
function BeforeVisit({ view, checklist }: { view: VisitView; checklist: VisitChecklist }) {
  const { t, text } = useI18n();
  const { date, longDate, n } = useFmt();
  const words = useFieldWords();
  const visit = checklist.inspection;
  const rechecks = checklist.sections
    .flatMap((s) => s.items)
    .filter((i) => i.recheck !== undefined);
  const contact = checklist.contact;
  const { items, fromRecords, openFindings } = checklist.totals;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <DevicePanel view={view} />
      <section className="space-y-5 rounded-surface bg-surface p-4 shadow-surface sm:p-5">
        <VisitHead checklist={checklist} />

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <h2 className="type-section-title">{t("oversight.field.contact.title")}</h2>
            {contact ? (
              <div className="flex items-center gap-2.5">
                <PersonAvatar person={contact} />
                <span className="min-w-0 text-sm">
                  <span className="block font-medium">{text(contact.name)}</span>
                  <span className="block text-xs text-muted">
                    {t("oversight.field.contact.owner")}
                    {contact.phone ? (
                      <>
                        {" · "}
                        <bdi dir="ltr">{contact.phone}</bdi>
                      </>
                    ) : null}
                  </span>
                </span>
              </div>
            ) : (
              <p className="text-sm text-muted">{t("oversight.field.contact.none")}</p>
            )}
          </div>
          <div className="space-y-1">
            <h2 className="type-section-title">{t("oversight.field.visit.title")}</h2>
            <p className="text-sm">
              <span className="font-semibold" dir="ltr">
                {visit.time}
              </span>
              {checklist.moved
                ? ` · ${t("oversight.field.visit.moved", { from: checklist.moved.from })}`
                : ` · ${longDate(visit.date)}`}
            </p>
            <p className="text-xs text-muted">
              {checklist.academyToldOn
                ? checklist.noticeWorkingDays !== undefined
                  ? t("oversight.field.visit.told", {
                      date: date(checklist.academyToldOn),
                      days: checklist.noticeWorkingDays,
                    })
                  : t("oversight.field.visit.toldPlain", { date: date(checklist.academyToldOn) })
                : t("oversight.field.visit.notTold")}
            </p>
          </div>
        </div>

        {rechecks.length ? (
          <div className="space-y-2">
            <h2 className="type-section-title flex items-center gap-2">
              {t("oversight.field.recheck.title")}
              <span className="text-muted">{n(rechecks.length)}</span>
            </h2>
            <ul className="divide-y divide-separator text-sm">
              {rechecks.map((i) =>
                i.recheck ? (
                  <li key={i.id} className="space-y-1 py-2.5">
                    <p className="flex flex-wrap items-center gap-2">
                      <SeverityChip severity={i.recheck.severity} />
                      <span className="font-medium">{words.item(i.textKey)}</span>
                    </p>
                    <p className="text-xs text-muted">
                      {t("oversight.field.recheck.raised", {
                        date: date(i.recheck.raisedOn),
                        replyBy: date(i.recheck.replyBy),
                      })}
                    </p>
                    <p className="text-xs text-muted">
                      {i.recheck.reply
                        ? t("oversight.field.recheck.reply", {
                            date: date(i.recheck.reply.on),
                            text: words.story(i.recheck.reply.text),
                          })
                        : t("oversight.field.recheck.noReply")}
                    </p>
                  </li>
                ) : null,
              )}
            </ul>
          </div>
        ) : null}

        <div className="space-y-1">
          <h2 className="type-section-title">
            {t("oversight.field.checklist.title", { count: items })}
          </h2>
          {openFindings > 0 ? (
            <p className="text-sm">
              {t("oversight.field.checklist.split", {
                findings: openFindings,
                sample: items - openFindings,
              })}
            </p>
          ) : null}
          <p className="text-sm text-muted">
            {t("oversight.field.checklist.fromRecords", { count: n(fromRecords) })}
          </p>
        </div>

        {checklist.canAnswer ? (
          <div className="space-y-2">
            {checklist.startBlocked ? (
              <Notice
                kind="info"
                role="note"
                title={t(`oversight.field.start.blocked.${checklist.startBlocked}`)}
              />
            ) : null}
            <HandshakeCard checklist={checklist} phase="start" />
            <StartVisit checklist={checklist} />
            <p className="text-xs text-muted">
              {contact
                ? t("oversight.field.start.note", { name: text(contact.name) })
                : t("oversight.field.start.noteNoContact")}
            </p>
          </div>
        ) : (
          <Notice kind="info" role="note" title={t("oversight.field.readOnly")} />
        )}
      </section>
    </div>
  );
}

type Open =
  | { kind: "finding"; itemId: string | null; outside?: boolean }
  | { kind: "photo"; itemId: string }
  | { kind: "evidence"; itemKey: string }
  | { kind: "close" }
  | { kind: "incident" }
  | null;

/*
 * The two sheets' frames are components of their own, defined once here (a component defined inside a screen
 * is a new component on every render). Each takes what the screen knows (the unsaved flag, the academy's name,
 * the way out) as props, from a small function made per render.
 */

function FindingFrame({
  body,
  footer,
  dirty,
  kicker,
  outside,
  onClose,
}: {
  body: ReactNode;
  footer: ReactNode;
  dirty: boolean;
  kicker: string;
  outside: boolean | undefined;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <OverlaySheet
      dirty={dirty}
      footer={footer}
      kicker={kicker}
      title={t(outside ? "oversight.field.add.title" : "oversight.field.finding.record")}
      onClose={onClose}
    >
      {body}
    </OverlaySheet>
  );
}
const findingFrameOf =
  (dirty: boolean, kicker: string, outside: boolean | undefined, onClose: () => void) =>
  (body: ReactNode, footer: ReactNode) => (
    <FindingFrame
      body={body}
      dirty={dirty}
      footer={footer}
      kicker={kicker}
      outside={outside}
      onClose={onClose}
    />
  );

function CloseFrame({
  body,
  footer,
  dirty,
  onClose,
}: {
  body: ReactNode;
  footer: ReactNode;
  dirty: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <OverlaySheet
      dirty={dirty}
      footer={footer}
      title={t("oversight.field.close.title")}
      width="standard"
      onClose={onClose}
    >
      {body}
    </OverlaySheet>
  );
}
const closeFrameOf =
  (dirty: boolean, onClose: () => void) => (body: ReactNode, footer: ReactNode) => (
    <CloseFrame body={body} dirty={dirty} footer={footer} onClose={onClose} />
  );

/** The checklist during the visit (board CcTabletChecklist, the second screen). */
function DuringVisit({
  checklist,
  pack,
  pendingItems,
}: {
  checklist: VisitChecklist;
  /** The visit's pinned pack: its items are answered by type. While it is read the list waits; without it, the four answers. */
  pack: PackView;
  pendingItems: ReadonlySet<string>;
}) {
  const { t, text } = useI18n();
  const { n, pct } = useFmt();
  const words = useChecklistWords();
  const visit = checklist.inspection;
  const [open, setOpen] = useState<Open>(null);
  const [dirty, setDirty] = useState(false);
  const addPhoto = useAddItemPhoto(checklist);
  const addEvidence = useAddEvidence(checklist);
  const typed = useTypedChecklist(checklist, pack.data, pendingItems);
  const { items, answered } = typed ? typed.progress : checklist.totals;
  const left = items - answered;
  const canAnswer = checklist.canAnswer;
  const all = checklist.sections.flatMap((s) => s.items);
  const close = () => {
    setOpen(null);
    setDirty(false);
  };
  const photoItem = open?.kind === "photo" ? all.find((i) => i.id === open.itemId) : undefined;
  const evidenceItem = open?.kind === "evidence" ? typed?.byKey.get(open.itemKey)?.item : undefined;
  // The sections the side list names: the pack's with the pack, the older checklist's without it.
  const sectionList = typed
    ? typed.sections.map((s) => ({ key: s.key, answered: s.answered, items: s.items.length }))
    : checklist.sections.map((s) => ({
        key: s.key,
        answered: s.items.filter((i) => i.answer !== null).length,
        items: s.items.length,
      }));

  return (
    <div className="space-y-4">
      {canAnswer ? <VisitModeBar checklist={checklist} /> : null}
      <HandshakeFacts handshake={checklist.handshake} />
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-surface bg-surface p-4 shadow-surface">
        <div className="min-w-0 space-y-2">
          <p className="text-sm text-muted">
            {t("oversight.field.startedLine", {
              kind: words.kind(checklist.visitKind ?? visit.visitKind ?? visit.kind),
              time: checklist.startedAt ?? visit.time,
              name: text(visit.inspector.name),
            })}
          </p>
          <ProgressBar
            aria-label={t("oversight.field.progress.label")}
            className="w-64 max-w-full"
            maxValue={items}
            size="sm"
            value={answered}
          >
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold">
                {t("oversight.field.progress", { answered: n(answered), items: n(items) })}
              </span>
              <span className="text-muted">{pct(items ? (answered / items) * 100 : 0)}</span>
            </span>
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        </div>
        {canAnswer ? (
          <Button
            size="sm"
            variant="secondary"
            onPress={() => setOpen({ kind: "finding", itemId: null })}
          >
            <TriangleExclamation aria-hidden className="size-4" />
            {t("oversight.field.finding.record")}
          </Button>
        ) : null}
        {canAnswer ? (
          <Button
            size="sm"
            variant="secondary"
            onPress={() => setOpen({ kind: "finding", itemId: null, outside: true })}
          >
            <Plus aria-hidden className="size-4" />
            {t("oversight.field.add.button")}
          </Button>
        ) : null}
        {canAnswer ? (
          <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "incident" })}>
            <TriangleExclamation aria-hidden className="size-4" />
            {t("oversight.visitIncident.button")}
          </Button>
        ) : null}
      </section>

      {canAnswer ? null : <Notice kind="info" role="note" title={t("oversight.field.readOnly")} />}

      <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
          <nav
            aria-label={t("oversight.field.sections.label")}
            className="flex flex-col gap-1 rounded-surface bg-surface p-1.5 shadow-surface"
          >
            <ListBox
              aria-label={t("oversight.field.sections.label")}
              selectionMode="none"
              onAction={(key) =>
                document
                  .getElementById(`section-${String(key)}`)
                  ?.scrollIntoView({ block: "start", behavior: "auto" })
              }
            >
              {sectionList.map((s) => (
                <ListBox.Item
                  key={s.key}
                  id={s.key}
                  className="flex min-h-10 items-center justify-between gap-3 px-2.5 text-sm"
                  textValue={words.section(s.key)}
                >
                  <span className="min-w-0 font-medium wrap-break-word">
                    {words.section(s.key)}
                  </span>
                  <span className="shrink-0 text-xs text-muted">
                    {t("oversight.field.section.count", {
                      answered: n(s.answered),
                      items: n(s.items),
                    })}
                  </span>
                </ListBox.Item>
              ))}
            </ListBox>
          </nav>
          <p className="text-xs text-muted">{t("oversight.field.photosOnly")}</p>
        </aside>

        <div className="space-y-4">
          {pack.isPending ? (
            <Loading rows={6} />
          ) : typed ? (
            <TypedSections
              canAnswer={canAnswer}
              checklist={checklist}
              typed={typed}
              onAddEvidence={(itemKey) => setOpen({ kind: "evidence", itemKey })}
              onRecordFinding={(itemKey) => setOpen({ kind: "finding", itemId: itemKey })}
            />
          ) : (
            checklist.sections.map((s) => (
              <section
                key={s.key}
                className="scroll-mt-24 rounded-surface bg-surface p-4 shadow-surface sm:p-5"
                id={`section-${s.key}`}
              >
                <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="type-section-title">{words.section(s.key)}</h2>
                  <span className="text-sm text-muted">
                    {t("oversight.field.section.count", {
                      answered: n(s.items.filter((i) => i.answer !== null).length),
                      items: n(s.items.length),
                    })}
                  </span>
                </header>
                <ul className="divide-y divide-separator">
                  {s.items.map((item) => (
                    <ItemCard
                      key={item.id}
                      canAnswer={canAnswer}
                      checklist={checklist}
                      item={item}
                      pending={pendingItems.has(item.id)}
                      onAddPhoto={(itemId) => setOpen({ kind: "photo", itemId })}
                      onRecordFinding={(itemId) => setOpen({ kind: "finding", itemId })}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}

          {canAnswer ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-surface bg-surface p-4 shadow-surface">
              <p className="text-sm text-muted" role="status">
                {left > 0
                  ? t("oversight.field.left", { count: left })
                  : t("oversight.field.allAnswered", { count: n(items) })}
              </p>
              <Button size="sm" variant="primary" onPress={() => setOpen({ kind: "close" })}>
                {t("oversight.field.review")}
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {open?.kind === "finding" ? (
        <FindingForm
          checklist={checklist}
          typed={typed}
          frame={findingFrameOf(dirty, text(visit.academy.name), open.outside, close)}
          itemId={open.itemId}
          outside={open.outside ?? false}
          onCancel={close}
          onDirty={setDirty}
          onDone={close}
        />
      ) : null}
      {open?.kind === "incident" ? (
        <IncidentSheet checklist={checklist} kicker={text(visit.academy.name)} onClose={close} />
      ) : null}
      {open?.kind === "photo" && photoItem ? (
        <OverlaySheet
          kicker={words.item(photoItem.textKey)}
          title={t("oversight.field.photo.add")}
          onClose={close}
        >
          <PhotoStep onBack={close} onSaved={(file) => addPhoto(photoItem, file, close)} />
        </OverlaySheet>
      ) : null}
      {open?.kind === "evidence" && evidenceItem ? (
        <OverlaySheet
          kicker={words.itemName(evidenceItem)}
          title={t("oversight.checklist.evidence.add")}
          onClose={close}
        >
          <PhotoStep onBack={close} onSaved={(file) => addEvidence(evidenceItem, file, close)} />
        </OverlaySheet>
      ) : null}
      {open?.kind === "close" ? (
        <VisitCloseForm
          checklist={checklist}
          typed={typed}
          frame={closeFrameOf(dirty, close)}
          onCancel={close}
          onDirty={setDirty}
          onDone={close}
        />
      ) : null}
    </div>
  );
}

function AfterVisit({
  checklist,
  pack,
  pending,
}: {
  checklist: VisitChecklist;
  pack: PackView;
  pending: boolean;
}) {
  const { t } = useI18n();
  const typed = useTypedChecklist(checklist, pack.data);
  const [amending, setAmending] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <section className="space-y-5 rounded-surface bg-surface p-4 shadow-surface sm:p-5">
        <VisitHead checklist={checklist} />
        <ClosedReport checklist={checklist} pending={pending} />
      </section>
      {typed ? (
        <>
          <TypedSections
            canAnswer={false}
            checklist={checklist}
            typed={typed}
            onAddEvidence={() => {}}
            onAmend={checklist.canAnswer ? setAmending : undefined}
            onRecordFinding={() => {}}
          />
          {amending ? (
            <AmendSheet
              checklist={checklist}
              itemKey={amending}
              typed={typed}
              onClose={() => setAmending(null)}
            />
          ) : null}
        </>
      ) : (
        <Panel title={t("oversight.field.title")}>
          <ul className="divide-y divide-separator">
            {checklist.sections
              .flatMap((s) => s.items)
              .map((item) => (
                <ItemCard
                  key={item.id}
                  canAnswer={false}
                  checklist={checklist}
                  item={item}
                  onAddPhoto={() => {}}
                  onRecordFinding={() => {}}
                />
              ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

export function VisitChecklistScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { inspectionId = "" } = useParams();
  const view = useVisitView(inspectionId);
  // The pack is read for the visit's inspector and for the officials who review visits; the others see the older rows.
  const pack = useVisitPackView(
    session.can.conductInspections || session.can.reviewVisits ? inspectionId : "",
  );
  const outbox = useOutbox();
  // An inspector's writes go through the outbox: the page waits until it has read the device's storage.
  const waiting = session.can.conductInspections && !outbox.ready;
  return (
    <PageShell variant="list">
      <SubPageHeader
        fallback="/inspections/route"
        title={view.data ? text(view.data.inspection.academy.name) : t("oversight.field.title")}
      />
      {waiting ? (
        <Loading rows={8} />
      ) : (
        <QueryState query={view} rows={8}>
          {(data) => (
            <div className="space-y-4">
              {session.can.conductInspections ? <InspectorNotices /> : null}
              {data.state === "not_started" ? (
                <BeforeVisit checklist={data} view={view} />
              ) : data.state === "in_progress" ? (
                <DuringVisit
                  checklist={data}
                  pack={pack}
                  pendingItems={view.overlay?.pendingItems ?? new Set()}
                />
              ) : (
                <>
                  <AfterVisit
                    checklist={data}
                    pack={pack}
                    pending={view.overlay?.closePending ?? false}
                  />
                  <ReportCard checklist={data} can={session.can} />
                </>
              )}
            </div>
          )}
        </QueryState>
      )}
      {session.can.reviewVisits && inspectionId ? (
        <VisitTimelineSection inspectionId={inspectionId} />
      ) : null}
    </PageShell>
  );
}
