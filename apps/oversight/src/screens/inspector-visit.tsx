import type { VisitChecklist } from "@academorix/oversight-api";
import { useIntentKey } from "@academorix/oversight-api/react";
import { ArrowLeft, CloudSlash, TriangleExclamation } from "@gravity-ui/icons";
import { Button, ProgressBar } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import {
  ClosedReport,
  CloseForm,
  FindingForm,
  ItemCard,
  PhotoStep,
  useAddItemPhoto,
  useFieldWords,
} from "@/components/field-kit";
import { IconButton } from "@/components/kit-console/icon-button";
import { PersonAvatar, QueryState, ToneChip } from "@/components/kit";
import { Notice } from "@/components/notice";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useVisitView, useVisitWrites, type VisitView } from "@/lib/inspector-outbox";
import { notify } from "@/lib/notify";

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
  const writes = useVisitWrites();
  const [saving, setSaving] = useState(false);
  // One key for the arrival: a press repeated before the page changes is the same arrival.
  const intent = useIntentKey();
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
          <Button
            fullWidth
            isDisabled={checklist.startBlocked !== undefined || writes === null}
            isPending={saving}
            variant="primary"
            onPress={() => {
              if (!writes || saving) return;
              setSaving(true);
              // The arrival is written on this device and sent at once, or when the connection is back.
              void writes
                .start(checklist, intent.key)
                .then(
                  () => intent.renew(),
                  () => notify.error(t("oversight.field.start.failed")),
                )
                .finally(() => setSaving(false));
            }}
          >
            {t("oversight.field.start")}
          </Button>
        </div>
      ) : (
        <Notice kind="info" role="note" title={t("oversight.field.readOnly")} />
      )}
    </div>
  );
}

function DuringVisit({
  checklist,
  pendingItems,
}: {
  checklist: VisitChecklist;
  pendingItems: ReadonlySet<string>;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const words = useFieldWords();
  const id = checklist.inspection.id;
  const { items, answered } = checklist.totals;
  const left = items - answered;
  return (
    <div className="space-y-4">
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

      {checklist.sections.map((s) => (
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
      ))}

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

/** Where the visit on screen comes from, when it is not the server's own answer of a moment ago. */
function Provenance({ view }: { view: VisitView }) {
  const { t } = useI18n();
  const { n } = useFmt();
  if (view.source !== "device" || view.age === null) return null;
  return (
    <ToneChip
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
              <ToneChip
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
                pendingItems={view.overlay?.pendingItems ?? new Set()}
              />
            ) : (
              <ClosedReport checklist={visit} pending={view.overlay?.closePending ?? false} />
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
  const back = `/inspector/visits/${inspectionId}`;
  return { inspectionId, checklist, back, done: () => void navigate(back) };
}

export function InspectorFindingScreen() {
  const { t, text } = useI18n();
  const [params] = useSearchParams();
  const { checklist, back, done } = useVisitPage();
  return (
    <>
      <PhoneBar
        back={back}
        kicker={checklist.data ? text(checklist.data.inspection.academy.name) : undefined}
        title={t("oversight.field.finding.record")}
      />
      <QueryState query={checklist} rows={6}>
        {(visit) => (
          <FindingForm
            checklist={visit}
            frame={formFrame}
            itemId={params.get("item")}
            onCancel={done}
            onDone={done}
          />
        )}
      </QueryState>
    </>
  );
}

function PhotoPage({
  visit,
  itemId,
  done,
}: {
  visit: VisitChecklist;
  itemId: string | null;
  done: () => void;
}) {
  const words = useFieldWords();
  const addPhoto = useAddItemPhoto(visit);
  const item = visit.sections.flatMap((s) => s.items).find((i) => i.id === itemId);
  return (
    <div className="space-y-3">
      {item ? <p className="font-semibold">{words.item(item.textKey)}</p> : null}
      <PhotoStep onBack={done} onSaved={(file) => (item ? addPhoto(item, file, done) : done())} />
    </div>
  );
}

export function InspectorPhotoScreen() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const { checklist, back, done } = useVisitPage();
  return (
    <>
      <PhoneBar back={back} title={t("oversight.field.photo.add")} />
      <QueryState query={checklist} rows={4}>
        {(visit) => <PhotoPage done={done} itemId={params.get("item")} visit={visit} />}
      </QueryState>
    </>
  );
}

export function InspectorSignOffScreen() {
  const { t } = useI18n();
  const { checklist, back, done } = useVisitPage();
  return (
    <>
      <PhoneBar back={back} title={t("oversight.inspector.signOff")} />
      <QueryState query={checklist} rows={6}>
        {(visit) =>
          visit.state === "closed" ? (
            <ClosedReport checklist={visit} pending={checklist.overlay?.closePending ?? false} />
          ) : (
            <CloseForm checklist={visit} frame={formFrame} onCancel={done} onDone={done} />
          )
        }
      </QueryState>
    </>
  );
}
