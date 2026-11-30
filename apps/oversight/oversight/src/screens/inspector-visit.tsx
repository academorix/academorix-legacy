import type { VisitChecklist } from "@academorix/oversight-api";
import { ArrowLeft, CloudSlash, Plus, TriangleExclamation } from "@gravity-ui/icons";
import { Button, ProgressBar } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { AmendSheet } from "@/components/checklist/amend-sheet";
import { TypedSections } from "@/components/checklist/typed-sections";
import { useAddEvidence } from "@/components/checklist/use-evidence";
import { useTypedChecklist } from "@/components/checklist/use-typed";
import { useChecklistWords } from "@/components/checklist/use-words";
import {
  ClosedReport,
  FindingForm,
  ItemCard,
  PhotoStep,
  useAddItemPhoto,
  useFieldWords,
  VisitCloseForm,
} from "@/components/field-kit/field-kit";
import { HandshakeFacts } from "@/components/handshake/handshake-facts";
import { HandshakeCard } from "@/components/handshake/inspector-handshake";
import { IconButton } from "@/components/kit-console/icon-button";
import { Loading, PersonAvatar, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { StartVisit } from "@/components/presence/start-visit";
import { IncidentSheet } from "@/components/visit-mode/incident-sheet";
import { ReportCard } from "@/components/visit-mode/report-card";
import { VisitModeBar } from "@/components/visit-mode/mode-bar";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useSessionContext } from "@/functions/session.function";
import {
  useVisitPackView,
  useVisitView,
  type PackView,
  type VisitView,
} from "@/components/inspector-outbox/inspector-outbox";

/*
 * A visit in the inspector app (board CcInspectorApp): the checklist section by section with the
 * four answers, the photo of a place, a finding, and signing off the visit. The pages are the
 * ones of the tablet (components/field-kit.tsx) set in one column; the form pages carry their
 * own bar and no tab bar. Who may answer is the server's (`canAnswer`).
 */

/** The bar of a page that pushes onto the tabs: back, and the page's title. */
export function PhoneBar({
  title,
  back,
  kicker,
}: {
  title: string;
  back: string;
  kicker?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <header className="mb-4 flex items-center gap-2">
      <IconButton label={t("oversight.inspector.back")} onPress={() => void navigate(back)}>
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
      </IconButton>
      <div className="min-w-0 flex-1">
        {kicker ? <p className="text-xs text-muted wrap-break-word">{kicker}</p> : null}
        <h1 className="type-section-title text-xl wrap-break-word">
          <bdi>{title}</bdi>
        </h1>
      </div>
    </header>
  );
}

/** Body and buttons of a form page: the buttons close the page, in the reach of a thumb. */
function formFrame(body: ReactNode, footer: ReactNode) {
  return (
    <div className="space-y-5">
      {body}
      {footer ? <div className="flex flex-wrap justify-end gap-2">{footer}</div> : null}
    </div>
  );
}

function BeforeVisit({ checklist }: { checklist: VisitChecklist }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const { items, fromRecords } = checklist.totals;
  const contact = checklist.contact;
  return (
    <div className="space-y-4">
      {contact ? (
        <section className="space-y-2 rounded-surface bg-surface p-3.5 shadow-surface">
          <h2 className="type-section-title">{t("oversight.field.contact.title")}</h2>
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
        </section>
      ) : null}
      <section className="space-y-1 rounded-surface bg-surface p-3.5 text-sm shadow-surface">
        <h2 className="type-section-title">
          {t("oversight.field.checklist.title", { count: items })}
        </h2>
        <p className="text-muted">
          {t("oversight.field.checklist.fromRecords", { count: n(fromRecords) })}
        </p>
      </section>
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
        </div>
      ) : (
        <Notice kind="info" role="note" title={t("oversight.field.readOnly")} />
      )}
    </div>
  );
}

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
  const { t } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const words = useFieldWords();
  const id = checklist.inspection.id;
  const [incident, setIncident] = useState(false);
  const typed = useTypedChecklist(checklist, pack.data, pendingItems);
  const { items, answered } = typed ? typed.progress : checklist.totals;
  const left = items - answered;
  return (
    <div className="space-y-4">
      <VisitModeBar checklist={checklist} />
      <HandshakeFacts handshake={checklist.handshake} />
      <ProgressBar
        aria-label={t("oversight.field.progress.label")}
        maxValue={items}
        size="sm"
        value={answered}
      >
        <span className="flex items-baseline justify-between gap-3 text-sm font-semibold">
          {t("oversight.field.progress", { answered: n(answered), items: n(items) })}
        </span>
        <ProgressBar.Track>
          <ProgressBar.Fill />
        </ProgressBar.Track>
      </ProgressBar>

      {pack.isPending ? (
        <Loading rows={5} />
      ) : typed ? (
        <TypedSections
          compact
          canAnswer={checklist.canAnswer}
          checklist={checklist}
          typed={typed}
          onAddEvidence={(itemKey) =>
            void navigate(`/inspector/visits/${id}/photo?item=${itemKey}&evidence=1`)
          }
          onRecordFinding={(itemKey) =>
            void navigate(`/inspector/visits/${id}/finding?item=${itemKey}`)
          }
        />
      ) : (
        checklist.sections.map((s) => (
          <section
            key={s.key}
            className="rounded-surface bg-surface p-3.5 shadow-surface"
            id={`section-${s.key}`}
          >
            <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="type-section-title">{words.section(s.key)}</h2>
              <span className="text-xs text-muted">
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
                  compact
                  canAnswer={checklist.canAnswer}
                  checklist={checklist}
                  item={item}
                  pending={pendingItems.has(item.id)}
                  onAddPhoto={(itemId) =>
                    void navigate(`/inspector/visits/${id}/photo?item=${itemId}`)
                  }
                  onRecordFinding={(itemId) =>
                    void navigate(`/inspector/visits/${id}/finding?item=${itemId}`)
                  }
                />
              ))}
            </ul>
          </section>
        ))
      )}

      {checklist.canAnswer ? (
        <div className="space-y-2">
          <Button
            fullWidth
            variant="secondary"
            onPress={() => void navigate(`/inspector/visits/${id}/finding`)}
          >
            <TriangleExclamation aria-hidden className="size-4" />
            {t("oversight.field.finding.record")}
          </Button>
          <Button
            fullWidth
            variant="secondary"
            onPress={() => void navigate(`/inspector/visits/${id}/finding?outside=1`)}
          >
            <Plus aria-hidden className="size-4" />
            {t("oversight.field.add.button")}
          </Button>
          <Button fullWidth variant="secondary" onPress={() => setIncident(true)}>
            <TriangleExclamation aria-hidden className="size-4" />
            {t("oversight.visitIncident.button")}
          </Button>
          {incident ? (
            <IncidentSheet checklist={checklist} onClose={() => setIncident(false)} />
          ) : null}
          <p className="text-center text-sm text-muted" role="status">
            {left > 0
              ? t("oversight.field.left", { count: left })
              : t("oversight.field.allAnswered", { count: n(items) })}
          </p>
          <Button
            fullWidth
            variant="primary"
            onPress={() => void navigate(`/inspector/visits/${id}/signoff`)}
          >
            {t("oversight.inspector.signOff")}
          </Button>
        </div>
      ) : null}
      <p className="text-xs text-muted">{t("oversight.field.photosOnly")}</p>
    </div>
  );
}

/** A closed visit: the report, and the items with their history; the visit's inspector can amend an answer with a reason. */
function ClosedVisit({
  checklist,
  pack,
  pending,
}: {
  checklist: VisitChecklist;
  pack: PackView;
  pending: boolean;
}) {
  const typed = useTypedChecklist(checklist, pack.data);
  const session = useSessionContext();
  const [amending, setAmending] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <ClosedReport checklist={checklist} pending={pending} />
      <ReportCard can={session.can} checklist={checklist} />
      {typed ? (
        <>
          <TypedSections
            compact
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
      ) : null}
    </div>
  );
}

/** Where the visit on screen comes from, when it is not the server's own answer of a moment ago. */
function Provenance({ view }: { view: VisitView }) {
  const { t } = useI18n();
  const { n } = useFmt();
  if (view.source !== "device" || view.age === null) return null;
  return (
    <StatusChip
      icon={CloudSlash}
      label={t(view.age.stale ? "oversight.field.pack.old" : "oversight.field.pack.fromPhone", {
        hours: n(view.age.hours),
      })}
      tone={view.age.stale ? "warning" : "default"}
    />
  );
}

export function InspectorVisitScreen() {
  const { t, text } = useI18n();
  const words = useFieldWords();
  const { inspectionId = "" } = useParams();
  const view = useVisitView(inspectionId);
  const pack = useVisitPackView(inspectionId);
  const data = view.data;
  return (
    <>
      <PhoneBar
        back="/inspector"
        kicker={data ? words.kind(data.inspection.kind) : undefined}
        title={data ? text(data.inspection.academy.name) : t("oversight.field.title")}
      />
      <QueryState query={view} rows={8}>
        {(visit) => (
          <div className="space-y-4">
            <Provenance view={view} />
            {view.overlay && view.overlay.unsent > 0 ? (
              <StatusChip
                icon={TriangleExclamation}
                label={t("oversight.field.waiting", { count: view.overlay.unsent })}
                tone={view.overlay.attention > 0 ? "danger" : "warning"}
              />
            ) : null}
            {visit.state === "not_started" ? (
              <BeforeVisit checklist={visit} />
            ) : visit.state === "in_progress" ? (
              <DuringVisit
                checklist={visit}
                pack={pack}
                pendingItems={view.overlay?.pendingItems ?? new Set()}
              />
            ) : (
              <ClosedVisit
                checklist={visit}
                pack={pack}
                pending={view.overlay?.closePending ?? false}
              />
            )}
          </div>
        )}
      </QueryState>
    </>
  );
}

/** A form page of a visit: the visit is read for the form, and the page closes back to it. */
function useVisitPage() {
  const { inspectionId = "" } = useParams();
  const navigate = useNavigate();
  const checklist = useVisitView(inspectionId);
  const pack = useVisitPackView(inspectionId);
  const back = `/inspector/visits/${inspectionId}`;
  return { inspectionId, checklist, pack, back, done: () => void navigate(back) };
}

export function InspectorFindingScreen() {
  const { t, text } = useI18n();
  const [params] = useSearchParams();
  const { checklist, pack, back, done } = useVisitPage();
  return (
    <>
      <PhoneBar
        back={back}
        kicker={checklist.data ? text(checklist.data.inspection.academy.name) : undefined}
        title={t(
          params.get("outside") === "1"
            ? "oversight.field.add.title"
            : "oversight.field.finding.record",
        )}
      />
      <QueryState query={checklist} rows={6}>
        {(visit) =>
          pack.isPending ? (
            <Loading rows={4} />
          ) : (
            <FindingPage
              done={done}
              itemId={params.get("item")}
              outside={params.get("outside") === "1"}
              pack={pack}
              visit={visit}
            />
          )
        }
      </QueryState>
    </>
  );
}

function FindingPage({
  visit,
  pack,
  itemId,
  outside,
  done,
}: {
  visit: VisitChecklist;
  pack: PackView;
  itemId: string | null;
  outside: boolean;
  done: () => void;
}) {
  const typed = useTypedChecklist(visit, pack.data);
  return (
    <FindingForm
      checklist={visit}
      frame={formFrame}
      itemId={itemId}
      outside={outside}
      typed={typed}
      onCancel={done}
      onDone={done}
    />
  );
}

function PhotoPage({
  visit,
  pack,
  itemId,
  evidence,
  done,
}: {
  visit: VisitChecklist;
  pack: PackView;
  itemId: string | null;
  /** The picture is evidence on an item of the pack (`attachEvidence`), not a photo of the older checklist. */
  evidence: boolean;
  done: () => void;
}) {
  const words = useChecklistWords();
  const addPhoto = useAddItemPhoto(visit);
  const addEvidence = useAddEvidence(visit);
  const typed = useTypedChecklist(visit, pack.data);
  const packItem = evidence && itemId ? typed?.byKey.get(itemId)?.item : undefined;
  const item = visit.sections.flatMap((s) => s.items).find((i) => i.id === itemId);
  return (
    <div className="space-y-3">
      {packItem ? (
        <p className="font-semibold">{words.itemName(packItem)}</p>
      ) : item ? (
        <p className="font-semibold">{words.item(item.textKey)}</p>
      ) : null}
      <PhotoStep
        onBack={done}
        onSaved={(file) =>
          packItem ? addEvidence(packItem, file, done) : item ? addPhoto(item, file, done) : done()
        }
      />
    </div>
  );
}

export function InspectorPhotoScreen() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const { checklist, pack, back, done } = useVisitPage();
  return (
    <>
      <PhoneBar back={back} title={t("oversight.field.photo.add")} />
      <QueryState query={checklist} rows={4}>
        {(visit) =>
          pack.isPending ? (
            <Loading rows={3} />
          ) : (
            <PhotoPage
              done={done}
              evidence={params.get("evidence") === "1"}
              itemId={params.get("item")}
              pack={pack}
              visit={visit}
            />
          )
        }
      </QueryState>
    </>
  );
}

export function InspectorSignOffScreen() {
  const { t } = useI18n();
  const { checklist, pack, back, done } = useVisitPage();
  return (
    <>
      <PhoneBar back={back} title={t("oversight.inspector.signOff")} />
      <QueryState query={checklist} rows={6}>
        {(visit) =>
          visit.state === "closed" ? (
            <ClosedReport checklist={visit} pending={checklist.overlay?.closePending ?? false} />
          ) : pack.isPending ? (
            <Loading rows={4} />
          ) : (
            <SignOffPage done={done} pack={pack} visit={visit} />
          )
        }
      </QueryState>
    </>
  );
}

function SignOffPage({
  visit,
  pack,
  done,
}: {
  visit: VisitChecklist;
  pack: PackView;
  done: () => void;
}) {
  const typed = useTypedChecklist(visit, pack.data);
  return (
    <VisitCloseForm
      checklist={visit}
      frame={formFrame}
      typed={typed}
      onCancel={done}
      onDone={done}
    />
  );
}
