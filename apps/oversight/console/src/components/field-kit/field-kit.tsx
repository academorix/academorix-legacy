import {
  isApiError,
  type ChecklistAnswer,
  type ChecklistItem,
  type FindingSeverity,
  type SeverityRule,
  type VisitChecklist,
} from "@academorix/oversight-api";
import { holdsAPerson } from "@academorix/oversight-api/privacy";
import { useIntentKey } from "@academorix/oversight-api/react";
import {
  Camera,
  Check,
  CircleInfo,
  CloudSlash,
  FileText,
  Pencil,
  Picture,
  TriangleExclamation,
  ClockArrowRotateLeft,
} from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Button, Checkbox } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { AnswerChip, SeverityChip } from "@/components/checklist/chips";
import { ClosePreview, useClosePreview } from "@/components/checklist/close-preview";
import { IntegrityField } from "@/components/checklist/integrity-line";
import { HandshakeFacts } from "@/components/handshake/handshake-facts";
import { ReceiptSection, useReceiptDraft } from "@/components/handshake/receipt-section";
import { SeverityFromPack, type RaiseDraft } from "@/components/checklist/severity-pick";
import type { TypedView } from "@/components/checklist/use-typed";
import { useChecklistWords, useFieldWords } from "@/components/checklist/use-words";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { FileUpload } from "@/components/file-upload/file-upload";
import { useProofStep } from "@/components/presence/use-presence";
import { PersonAvatar } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { Notice } from "@/components/notice/notice";
import { Picker } from "@/components/picker/picker";
import { SwitchRow } from "@/components/settings/switch-row";
import { useFmt } from "@/functions/format.function";
import {
  emptyIntegrity,
  integrityOf,
  integrityProblem,
  type IntegrityDraft,
} from "@/functions/integrity-line.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  pickedPhoto,
  useOutbox,
  useVisitWrites,
} from "@/components/inspector-outbox/inspector-outbox";
import { notify } from "@/components/notify/notify";
import {
  composeWhat,
  RAISE_REASON_MAX,
  RAISE_REASON_MIN,
  whatBudget,
} from "@/functions/checklist-items.function";
import { replyByDay } from "@/functions/visit-overlay.function";
import { photoNames } from "@/functions/visit-photos.function";

/*
 * Inspections in the field (design canvas, boards CcTabletChecklist, CcTabletFindingP1 / P2 and
 * CcInspectorApp): the parts the tablet's checklist and the inspector app share. Everything a
 * part shows arrived in the visit's checklist; nothing here counts children or decides who may
 * answer (`canAnswer` is the server's). A photo of a place is an uploaded file (`PhotoStep`): the
 * server's scan keeps no photo a person may be in.
 */

export { AnswerChip, SeverityChip, useFieldWords };
// The one segmented control of the checklist (Pro kit): the typed answer controls take it from here.
export { Segment };

const ANSWERS: readonly ChecklistAnswer[] = ["met", "not_met", "not_seen", "not_applicable"];
const SEVERITIES: readonly FindingSeverity[] = ["critical", "major", "minor"];
const NOTE_MAX = 500;

/** What the server refused, as a catalogue message; `fallback` when it gave no reason. */
export function useFieldError() {
  const { t, td } = useI18n();
  return (error: unknown, fallback: string) => {
    if (isApiError(error, "failed_precondition") && error.reason)
      return td(`oversight.field.error.${error.reason}`, fallback);
    if (isApiError(error, "permission_denied")) return t("oversight.field.error.permission_denied");
    return fallback;
  };
}

/** How long the academy has to reply to a finding of a severity, from the pack's rules. */
function useRuleLines(rules: readonly SeverityRule[]) {
  const { t } = useI18n();
  const { n } = useFmt();
  const of = (severity: FindingSeverity) => rules.find((r) => r.severity === severity);
  const word = (severity: FindingSeverity) => t(`oversight.finding.severity.${severity}`);
  return {
    rule: (severity: FindingSeverity) => {
      const r = of(severity);
      if (r?.replyHours !== undefined)
        return t("oversight.field.finding.rule.hours", {
          severity: word(severity),
          hours: n(r.replyHours),
        });
      if (r?.replyDays !== undefined)
        return t("oversight.field.finding.rule.days", {
          severity: word(severity),
          days: n(r.replyDays),
        });
      return "";
    },
    fromPack: (severity: FindingSeverity) => {
      const r = of(severity);
      if (r?.replyHours !== undefined)
        return t("oversight.field.finding.fromPack.hours", {
          severity: word(severity),
          hours: n(r.replyHours),
        });
      if (r?.replyDays !== undefined)
        return t("oversight.field.finding.fromPack.days", {
          severity: word(severity),
          days: n(r.replyDays),
        });
      return "";
    },
    /** The day a reply is due when the finding is recorded on `day`. */
    replyBy: (severity: FindingSeverity, day: string) => replyByDay(rules, severity, day),
  };
}

/** File names of photos of places, as a short list. */
export function PhotoList({ photos, label }: { photos: readonly string[]; label: string }) {
  if (!photos.length) return null;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1.5">
      {photos.map((name) => (
        <li
          key={name}
          className="inline-flex max-w-full items-center gap-1.5 rounded-control bg-surface-secondary px-2 py-1 text-xs"
        >
          <Picture aria-hidden className="size-3.5 shrink-0 text-muted" />
          <bdi className="truncate">{name}</bdi>
        </li>
      ))}
    </ul>
  );
}

/**
 * Taking a photo (board CcTabletFinding, "Check the photo before you save it"). The photo goes through the
 * one upload control (`FileUpload`, camera first) in its kept form: the file is checked against the
 * purpose's limits and stays on this device, and goes up (hash, signed ticket, bytes, scan) after the answer
 * or finding it belongs to, with or without a connection (the outbox, `lib/inspector-outbox.tsx`). The server's
 * check deletes a photo a person may be in; the Outbox then says so in the board's words ("Photo deleted")
 * and the item goes without it. The inspector also confirms that no person is in it before choosing one.
 */
export function PhotoStep({
  purpose = "visit_photo",
  onSaved,
  onBack,
}: {
  /** A photo of a visit, or of a quick note. */
  purpose?: "visit_photo" | "quick_note_photo";
  /** The photo was kept on this device: the bytes, as chosen. */
  onSaved: (file: File) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const [noPerson, setNoPerson] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-semibold">{t("oversight.field.photo.check.title")}</h3>
        <p className="text-sm text-muted">{t("oversight.field.photo.check.body")}</p>
      </div>
      <Checkbox
        className="flex-row items-start gap-2.5"
        isSelected={noPerson}
        onChange={setNoPerson}
      >
        <Checkbox.Content className="items-start">
          <Checkbox.Control className="mt-1">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="flex min-w-0 flex-col items-start gap-0.5">
            <span className="block text-sm font-medium">{t("oversight.field.photo.noPerson")}</span>
            <span className="block text-xs text-muted">
              {t("oversight.field.photo.noPersonHint")}
            </span>
          </span>
        </Checkbox.Content>
      </Checkbox>
      <FileUpload
        deferred
        isDisabled={!noPerson}
        label={t("oversight.field.photo.name.label")}
        purpose={purpose}
        onPicked={setFile}
      />
      <p className="text-xs text-muted">{t("oversight.field.photo.rule")}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" onPress={onBack}>
          {t("oversight.field.photo.back")}
        </Button>
        <Button
          isDisabled={!noPerson || file === null}
          size="sm"
          variant="primary"
          onPress={() => file && onSaved(file)}
        >
          {t("oversight.field.photo.save")}
        </Button>
      </div>
    </div>
  );
}

/**
 * One item of the checklist: its words, what the answer rests on, the four answers, and (once
 * answered) a note, photos of the place and a finding.
 */
export function ItemCard({
  checklist,
  item,
  pending = false,
  canAnswer,
  compact = false,
  onRecordFinding,
  onAddPhoto,
}: {
  checklist: VisitChecklist;
  item: ChecklistItem;
  /** The answer, note or a photo of this item waits on this device. */
  pending?: boolean;
  /** The caller is the visit's inspector and the visit is under way. */
  canAnswer: boolean;
  /** The phone: short answer words, everything in one column. */
  compact?: boolean;
  onRecordFinding: (itemId: string) => void;
  onAddPhoto: (itemId: string) => void;
}) {
  const { t } = useI18n();
  const { date, n } = useFmt();
  const words = useFieldWords();
  const writes = useVisitWrites();
  const [saving, setSaving] = useState(false);
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState(item.note ?? "");
  const [notePerson, setNotePerson] = useState(false);
  const name = words.item(item.textKey);

  // An answer is written on this device first and sent in order (the outbox): it shows at once and says
  // "On this device, not sent yet" until the server has it.
  const send = (next: ChecklistAnswer, withNote?: string) => {
    if (!writes || saving) return;
    setNotePerson(false);
    if (withNote && holdsAPerson(withNote)) {
      setNotePerson(true);
      return;
    }
    setSaving(true);
    writes
      .answer(checklist, item, {
        answer: next,
        ...(withNote !== undefined ? { note: withNote } : {}),
      })
      .then(
        () => setNoting(false),
        () => notify.error(t("oversight.field.answer.failed")),
      )
      .finally(() => setSaving(false));
  };

  return (
    <li className="space-y-2.5 py-3.5 first:pt-0 last:pb-0" id={`item-${item.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold">{name}</p>
          {item.evidence ? (
            <p className="text-xs text-muted">{words.evidence(item.evidence)}</p>
          ) : null}
          {item.recheck ? (
            <div className="space-y-0.5 text-xs text-muted">
              <p className="flex flex-wrap items-center gap-1.5">
                <SeverityChip severity={item.recheck.severity} />
                {t("oversight.field.recheck.raised", {
                  date: date(item.recheck.raisedOn),
                  replyBy: date(item.recheck.replyBy),
                })}
              </p>
              <p>
                {item.recheck.reply
                  ? t("oversight.field.recheck.reply", {
                      date: date(item.recheck.reply.on),
                      text: words.story(item.recheck.reply.text),
                    })
                  : t("oversight.field.recheck.noReply")}
              </p>
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {item.fromRecords ? (
            <StatusChip icon={FileText} label={t("oversight.field.fromRecords")} tone="default" />
          ) : null}
          {item.recordedBeforeEvidenceRule ? (
            <span title={t("oversight.field.beforeEvidenceRuleHint")}>
              <StatusChip
                icon={ClockArrowRotateLeft}
                label={t("oversight.field.beforeEvidenceRule")}
                tone="default"
              />
            </span>
          ) : null}
          {item.findingId ? (
            <StatusChip
              icon={TriangleExclamation}
              label={t("oversight.drawer.inspection.findings")}
              tone="warning"
            />
          ) : null}
          {pending ? (
            <StatusChip
              icon={CloudSlash}
              label={t("oversight.field.answer.pending")}
              tone="default"
            />
          ) : null}
          {canAnswer ? null : <AnswerChip answer={item.answer} />}
        </div>
      </div>

      {canAnswer ? (
        <Segment
          aria-label={t("oversight.field.answer.label", { item: name })}
          className={compact ? "w-full" : undefined}
          isDisabled={saving || writes === null}
          selectedKey={item.answer}
          size="sm"
          onSelectionChange={(key) => {
            const next = ANSWERS.find((a) => a === key);
            if (next && next !== item.answer) send(next);
          }}
        >
          {ANSWERS.map((a) => (
            <Segment.Item key={a} aria-label={words.answer(a)} id={a}>
              {item.answer === a ? <Check aria-hidden className="size-3.5 shrink-0" /> : null}
              {compact && a === "not_applicable"
                ? t("oversight.field.answer.short.not_applicable")
                : words.answer(a)}
            </Segment.Item>
          ))}
        </Segment>
      ) : null}

      {item.ask ? (
        <p className="flex items-start gap-1.5 text-xs">
          <CircleInfo aria-hidden className="mt-1 size-3.5 shrink-0 text-muted" />
          {words.ask(item.ask)}
        </p>
      ) : null}
      {item.note && !noting ? <p className="text-sm">{item.note}</p> : null}
      <PhotoList
        label={t("oversight.field.photo.list", { item: name })}
        photos={photoNames(item.photoList)}
      />
      {item.photoList.length ? (
        <p className="sr-only">
          {t("oversight.field.photo.count", { count: photoNames(item.photoList).length })}
        </p>
      ) : null}

      {canAnswer && item.answer !== null && noting ? (
        <div className="space-y-2">
          <CountedText
            counter={t("oversight.field.note.counter", { count: n(note.length), max: n(NOTE_MAX) })}
            description={t("oversight.field.note.hint")}
            errorMessage={notePerson ? t("oversight.person.refused") : undefined}
            isRequired={false}
            label={t("oversight.field.note.label", { item: name })}
            max={NOTE_MAX}
            rows={3}
            value={note}
            onChange={(v) => {
              setNote(v);
              setNotePerson(false);
            }}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              isDisabled={saving}
              size="sm"
              variant="secondary"
              onPress={() => {
                setNote(item.note ?? "");
                setNoting(false);
              }}
            >
              {t("oversight.overlay.cancel")}
            </Button>
            <Button
              isPending={saving}
              size="sm"
              variant="secondary"
              onPress={() => item.answer && send(item.answer, note.trim())}
            >
              {t("oversight.field.note.save")}
            </Button>
          </div>
        </div>
      ) : null}

      {canAnswer && item.answer !== null && !noting ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onPress={() => setNoting(true)}>
            <Pencil aria-hidden className="size-4" />
            {t("oversight.field.note.add")}
          </Button>
          {item.source === "on_site" ? (
            <Button size="sm" variant="ghost" onPress={() => onAddPhoto(item.id)}>
              <Camera aria-hidden className="size-4" />
              {t("oversight.field.photo.add")}
            </Button>
          ) : null}
          {item.findingId ? null : (
            <Button
              aria-label={t("oversight.field.finding.recordFor", { item: name })}
              size="sm"
              variant="ghost"
              onPress={() => onRecordFinding(item.id)}
            >
              <TriangleExclamation aria-hidden className="size-4" />
              {t("oversight.field.finding.record")}
            </Button>
          )}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Keeps a photo on an item: the answer is written again with the photo beside it, in the outbox. The photo
 * goes up after the answer's turn comes (hash, ticket, bytes, scan) and the answer then names the clean file;
 * the item's other photos go back by their file id, or by name when they have no file (`photoWrite`), so
 * nothing depends on the order of the list.
 */
export function useAddItemPhoto(checklist: VisitChecklist) {
  const { t } = useI18n();
  const writes = useVisitWrites();
  return (item: ChecklistItem, file: File, onDone: () => void) => {
    if (item.answer === null || !writes) return onDone();
    void pickedPhoto(file)
      .then((photo) => writes.answer(checklist, item, { answer: item.answer!, photos: [photo] }))
      .then(
        () => {
          notify.success(t("oversight.field.photo.queued"));
          onDone();
        },
        () => notify.error(t("oversight.field.answer.failed")),
      );
  };
}

/**
 * Recording a finding (board CcTabletFinding): the item, what the inspector saw, the severity
 * with what the pack asks of the academy, the standard, and photos of the place. `frame` puts
 * the fields and the two buttons where the host wants them (a sheet's body and foot, a page).
 */
export function FindingForm({
  checklist,
  typed = null,
  itemId,
  outside = false,
  onDone,
  onCancel,
  onDirty,
  frame,
}: {
  checklist: VisitChecklist;
  /** The visit's typed checklist: with it the severity is the pack's and can only be raised. */
  typed?: TypedView | null;
  /** The item the finding is on; `null` lets the inspector choose one. */
  itemId: string | null;
  /**
   * "+ Add": something seen that is not on the checklist. No item: the inspector says which standard it belongs to
   * (or "something else", which a supervisor places), the severity is theirs, and two ticks say whether it was
   * fixed while there and whether the academy was told.
   */
  outside?: boolean;
  onDone: () => void;
  onCancel: () => void;
  onDirty?: (dirty: boolean) => void;
  frame: (body: ReactNode, footer: ReactNode) => ReactNode;
}) {
  const { t, td } = useI18n();
  const { n, longDate } = useFmt();
  const words = useFieldWords();
  const writes = useVisitWrites();
  const [saving, setSaving] = useState(false);
  // One key for this finding: a press repeated before the page closes is the same finding, never two.
  const intent = useIntentKey();
  const rules = useRuleLines(checklist.severityRules);
  const cw = useChecklistWords();
  // With the visit's pack the items are the pack's; without it, the older checklist's.
  const items = typed
    ? typed.states
        .filter((s) => !s.findingId)
        .map((s) => ({ id: s.item.key, label: cw.itemName(s.item) }))
    : checklist.sections
        .flatMap((s) => s.items)
        .filter((i) => !i.findingId)
        .map((i) => ({ id: i.id, label: words.item(i.textKey) }));
  const [chosen, setChosen] = useState<string | null>(itemId);
  // "+ Add": the standard the finding belongs to, the visit's own or "other" (placed by a supervisor).
  const [standard, setStandard] = useState<string | null>(null);
  const [fixedWhileThere, setFixedWhileThere] = useState(false);
  const [academyTold, setAcademyTold] = useState(false);
  const standards = outside
    ? [...new Set((typed ? typed.states.map((s) => s.item.standardKey) : []).filter(Boolean))].map(
        (key) => ({
          id: key,
          label: td(`oversight.standard.${key}`, key),
        }),
      )
    : [];
  const [what, setWhat] = useState("");
  const [severity, setSeverity] = useState<FindingSeverity>("major");
  // The pack's severity is what is written; the inspector can only propose a raise, with a reason.
  const [raise, setRaise] = useState<RaiseDraft>({ to: null, reason: "" });
  const [raiseProblem, setRaiseProblem] = useState<"short" | "long" | "person" | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [taking, setTaking] = useState(false);
  const [errors, setErrors] = useState<ReadonlySet<"item" | "what" | "standard">>(new Set());
  const [whatPerson, setWhatPerson] = useState(false);
  const typedState = typed && chosen ? typed.byKey.get(chosen) : undefined;
  const packItem = typedState?.item;
  const item = checklist.sections.flatMap((s) => s.items).find((i) => i.id === chosen);
  const sectionKey = typedState
    ? typedState.section
    : checklist.sections.find((s) => s.items.some((i) => i.id === chosen))?.key;
  const itemName = packItem ? cw.itemName(packItem) : item ? words.item(item.textKey) : null;
  const touch = () => onDirty?.(true);
  // What is written: the pack's severity, or the raised one with its reason under the finding's words.
  const written: FindingSeverity = packItem ? (raise.to ?? packItem.severity) : severity;
  const raiseLine = raise.to
    ? { lead: t("oversight.checklist.severity.raisedLead"), reason: raise.reason }
    : null;
  const budget = whatBudget(raiseLine);

  if (taking)
    return frame(
      <PhotoStep
        onBack={() => setTaking(false)}
        onSaved={(file) => {
          setPhotos((list) => [...list, file]);
          setTaking(false);
          touch();
        }}
      />,
      null,
    );

  const save = () => {
    const missing = new Set<"item" | "what" | "standard">();
    if (outside) {
      if (!standard) missing.add("standard");
    } else if (!chosen) missing.add("item");
    if (!what.trim()) missing.add("what");
    setErrors(missing);
    setWhatPerson(false);
    if (missing.size || (!outside && !chosen)) return;
    if (holdsAPerson(what)) {
      setWhatPerson(true);
      return;
    }
    setRaiseProblem(null);
    if (raise.to) {
      const reason = raise.reason.trim();
      const found =
        reason.length < RAISE_REASON_MIN
          ? "short"
          : reason.length > RAISE_REASON_MAX
            ? "long"
            : holdsAPerson(reason)
              ? "person"
              : null;
      setRaiseProblem(found);
      if (found) return;
    }
    if (what.trim().length > budget) {
      setErrors(new Set(["what"]));
      return;
    }
    if (outside) {
      if (!standard || !writes || saving) return;
      setSaving(true);
      // Written on this device and sent in order, its photos after it (the outbox), like every finding.
      void Promise.all(photos.map(pickedPhoto))
        .then((picked) =>
          writes.addition(checklist, {
            standardKey: standard,
            severity,
            what: composeWhat(what, null),
            fixedWhileThere,
            academyTold,
            photos: picked,
            key: intent.key,
          }),
        )
        .then(
          () => {
            intent.renew();
            notify.success(t("oversight.field.finding.queued"));
            onDirty?.(false);
            onDone();
          },
          () => notify.error(t("oversight.field.finding.failed")),
        )
        .finally(() => setSaving(false));
      return;
    }
    // A finding is on an item of the older checklist, or on an item only the pack has (then its words are the pack's).
    const target =
      item ??
      (packItem
        ? { id: packItem.key, textKey: packItem.textKey ?? "", label: packItem.text }
        : undefined);
    if (!target || !writes || saving) return;
    setSaving(true);
    // The finding is written on this device and sent in order, its photos after it (the outbox).
    void Promise.all(photos.map(pickedPhoto))
      .then((picked) =>
        writes.finding(checklist, target, {
          severity: written,
          what: composeWhat(what, raiseLine),
          photos: picked,
          key: intent.key,
          ...(typed ? { packVersionId: typed.pack.packRef.packVersionId } : {}),
          ...(packItem && raise.to ? { raised: true } : {}),
        }),
      )
      .then(
        () => {
          intent.renew();
          notify.success(t("oversight.field.finding.queued"));
          onDirty?.(false);
          onDone();
        },
        () => notify.error(t("oversight.field.finding.failed")),
      )
      .finally(() => setSaving(false));
  };

  const body = (
    <div className="space-y-4">
      {outside ? (
        <Picker
          isRequired
          errorMessage={
            errors.has("standard") ? t("oversight.field.add.error.standard") : undefined
          }
          isInvalid={errors.has("standard")}
          label={t("oversight.field.add.standard")}
          options={[...standards, { id: "other", label: t("oversight.field.add.other") }]}
          value={standard}
          onChange={(id) => {
            setStandard(id);
            touch();
          }}
        />
      ) : itemId === null ? (
        <Picker
          isRequired
          errorMessage={errors.has("item") ? t("oversight.field.finding.error.item") : undefined}
          isInvalid={errors.has("item")}
          label={t("oversight.field.finding.item")}
          options={items}
          value={chosen}
          onChange={(id) => {
            setChosen(id);
            setRaise({ to: null, reason: "" });
            touch();
          }}
        />
      ) : itemName ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">{itemName}</p>
          <AnswerChip answer="not_met" />
        </div>
      ) : null}

      <CountedText
        counter={t("oversight.field.finding.whatCounter", {
          count: n(what.length),
          max: n(budget),
        })}
        description={t("oversight.field.finding.whatHint")}
        errorMessage={
          whatPerson
            ? t("oversight.person.refused")
            : errors.has("what")
              ? t("oversight.field.finding.error.what")
              : undefined
        }
        label={t("oversight.field.finding.what")}
        max={budget}
        rows={4}
        value={what}
        onChange={(value) => {
          setWhat(value);
          setWhatPerson(false);
          touch();
        }}
      />

      {packItem && !outside ? (
        <SeverityFromPack
          item={packItem}
          raise={raise}
          reasonError={
            raiseProblem === "short"
              ? t("oversight.checklist.severity.error.short", { min: n(RAISE_REASON_MIN) })
              : raiseProblem === "long"
                ? t("oversight.checklist.problem.text_long")
                : raiseProblem === "person"
                  ? t("oversight.person.refused")
                  : undefined
          }
          ruleLine={rules.rule}
          onRaise={(next) => {
            setRaise(next);
            setRaiseProblem(null);
            touch();
          }}
        />
      ) : (
        <>
          <ChoiceCards
            columns={3}
            label={t("oversight.field.finding.severity")}
            options={SEVERITIES.map((s) => ({ id: s, label: words.severity(s) }))}
            value={severity}
            onChange={(value) => {
              setSeverity(value);
              touch();
            }}
          />
          <p className="text-sm text-muted">{rules.rule(severity)}</p>
        </>
      )}

      {outside ? (
        <div className="space-y-3">
          <SwitchRow
            isSelected={fixedWhileThere}
            label={t("oversight.field.add.fixed")}
            onChange={(on) => {
              setFixedWhileThere(on);
              touch();
            }}
          />
          <SwitchRow
            isSelected={academyTold}
            label={t("oversight.field.add.told")}
            onChange={(on) => {
              setAcademyTold(on);
              touch();
            }}
          />
        </div>
      ) : null}

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted">{t("oversight.field.finding.replyBy")}</dt>
        <dd>
          <span className="block font-medium">
            {longDate(rules.replyBy(written, checklist.inspection.date))}
          </span>
          <span className="block text-xs text-muted">{rules.fromPack(written)}</span>
        </dd>
        {sectionKey && sectionKey !== "open_findings" ? (
          <>
            <dt className="text-muted">{t("oversight.field.finding.standard")}</dt>
            <dd className="text-muted">
              {t("oversight.field.finding.standardLine", {
                pillar: td(`oversight.pillar.${sectionKey}`, sectionKey),
                version: checklist.packVersion,
              })}
            </dd>
          </>
        ) : null}
      </dl>

      <div className="space-y-2">
        <p className="text-sm font-medium">{t("oversight.field.finding.photos")}</p>
        {photos.length ? (
          <PhotoList
            label={t("oversight.field.finding.photos")}
            photos={photos.map((f) => f.name)}
          />
        ) : (
          <p className="text-sm text-muted">{t("oversight.field.photo.none")}</p>
        )}
        <Button size="sm" variant="secondary" onPress={() => setTaking(true)}>
          <Camera aria-hidden className="size-4" />
          {t("oversight.field.photo.take")}
        </Button>
        <p className="text-xs text-muted">{t("oversight.field.photo.rule")}</p>
      </div>
    </div>
  );

  const footer = (
    <>
      <Button isDisabled={saving} size="sm" variant="secondary" onPress={onCancel}>
        {t("oversight.field.finding.cancel")}
      </Button>
      <Button
        isDisabled={writes === null}
        isPending={saving}
        size="sm"
        variant="primary"
        onPress={save}
      >
        {t("oversight.field.finding.save")}
      </Button>
    </>
  );
  return frame(body, footer);
}

/**
 * Closing the visit (board CcTabletFinding, "Close the visit"): the counts, what the report
 * says, the academy's representative signing or declining, and sending.
 */
interface CloseFormProps {
  checklist: VisitChecklist;
  onDone: () => void;
  onCancel: () => void;
  onDirty?: (dirty: boolean) => void;
  frame: (body: ReactNode, footer: ReactNode) => ReactNode;
}

/**
 * Closing a visit: with the visit's typed checklist the sheet opens with the close preview (what is open, the
 * evidence and reasons missing, the findings) and asks for the integrity line; without it, the older form.
 */
export function VisitCloseForm({
  typed = null,
  ...props
}: CloseFormProps & { typed?: TypedView | null }) {
  return typed ? <TypedClose {...props} typed={typed} /> : <CloseForm {...props} />;
}

function TypedClose(props: CloseFormProps & { typed: TypedView }) {
  const view = useClosePreview(props.checklist, props.typed);
  return <CloseForm {...props} preview={view} />;
}

function CloseForm({
  checklist,
  typed,
  preview,
  onDone,
  onCancel,
  onDirty,
  frame,
}: CloseFormProps & {
  typed?: TypedView;
  preview?: ReturnType<typeof useClosePreview>;
}) {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const words = useFieldWords();
  const writes = useVisitWrites();
  const outbox = useOutbox();
  const proof = useProofStep(checklist, "close");
  const [saving, setSaving] = useState(false);
  // One key for this sign-off: a press repeated before the page closes is the same sign-off, never two.
  const intent = useIntentKey();
  // What the academy did at the close (`components/handshake/receipt-section.tsx`).
  const receipt = useReceiptDraft();
  const [note, setNote] = useState("");
  const [notePerson, setNotePerson] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [integrity, setIntegrity] = useState<IntegrityDraft>(emptyIntegrity);
  const [integrityShown, setIntegrityShown] = useState(false);
  const all = checklist.sections.flatMap((s) => s.items);
  const counts = (a: ChecklistAnswer) => all.filter((i) => i.answer === a).length;
  const offline = outbox.ready && !outbox.online;
  const academy = text(checklist.inspection.academy.name);

  const send = () => {
    setNotePerson(false);
    setRefusal(null);
    // What the server would refuse is told here at once: every item has an answer before a visit is closed
    // (and, with the pack, every item its evidence and its reason).
    if (preview ? !preview.preview.canClose : all.some((i) => i.answer === null)) {
      setRefusal(
        t(
          preview
            ? "oversight.checklist.preview.blockedNotice"
            : "oversight.field.close.error.items_unanswered",
        ),
      );
      return;
    }
    setIntegrityShown(true);
    if (typed && integrityProblem(integrity)) return;
    if (note.trim() && holdsAPerson(note)) {
      setNotePerson(true);
      return;
    }
    // What the academy did (received, declined, refused to sign) and, when it signed on this phone, who held it.
    const part = receipt.resolve();
    if (!part) return;
    if (!writes || saving) return;
    setSaving(true);
    // The stamp of the close (the place and time of leaving) goes with the sign-off when the presence lock is on; it
    // never stops the close. The sign-off is written on this device and sent in order, after everything it closes.
    void proof()
      .then((step) =>
        writes
          .close(checklist, {
            signature: part.signature,
            receipt: part.receipt,
            ...(part.representative ? { representative: part.representative } : {}),
            ...(part.handPhone ? { handPhone: true } : {}),
            ...(note.trim() ? { representativeNote: note.trim() } : {}),
            ...(typed && integrityOf(integrity) ? { integrity: integrityOf(integrity)! } : {}),
            key: intent.key,
            ...(step.link ? { stamp: step.link } : {}),
          })
          .then(() => step),
      )
      .then(
        (step) => {
          intent.renew();
          notify.success(
            offline ? t("oversight.field.close.savedOffline") : t("oversight.field.close.queued"),
          );
          if (step.skipped && step.skipped !== "lock_off")
            notify.info(t(`oversight.presence.proof.skipped.${step.skipped}`));
          onDirty?.(false);
          onDone();
        },
        () => setRefusal(t("oversight.field.close.failed")),
      )
      .finally(() => setSaving(false));
  };

  const body = (
    <div className="space-y-5">
      <p className="text-sm text-muted">
        {t("oversight.field.close.line", {
          academy,
          kind: words.kind(checklist.inspection.kind),
          name: text(checklist.inspection.inspector.name),
        })}
      </p>
      {refusal ? <Notice kind="danger" role="alert" title={refusal} /> : null}

      {typed && preview ? (
        <ClosePreview typed={typed} view={preview} onJump={onCancel} />
      ) : (
        <KpiTiles
          className="grid-cols-2 @min-[560px]:grid-cols-4"
          label={t("oversight.field.close.title")}
          layout="grid"
        >
          {ANSWERS.map((a) => (
            <KpiTile key={a} nested label={words.answer(a)} value={n(counts(a))} />
          ))}
        </KpiTiles>
      )}

      <section className="space-y-2">
        <h3 className="font-semibold">{t("oversight.field.close.report")}</h3>
        <ul className="divide-y divide-separator text-sm">
          {checklist.findings.map((f) => (
            <li key={f.id} className="space-y-1 py-2.5">
              <p className="flex flex-wrap items-center gap-2">
                <SeverityChip severity={f.severity} />
                <span className="font-medium">
                  {t("oversight.field.finding.new", { item: words.item(f.textKey) })}
                </span>
              </p>
              <p>{f.what}</p>
              <p className="text-xs text-muted">
                {photoNames(f.photoList).length
                  ? t("oversight.field.close.finding.replyByPhotos", {
                      date: date(f.replyBy),
                      photos: t("oversight.field.photo.count", {
                        count: photoNames(f.photoList).length,
                      }),
                    })
                  : t("oversight.field.close.finding.replyBy", { date: date(f.replyBy) })}
              </p>
            </li>
          ))}
          {all
            .filter((i) => i.recheck || i.answer === "not_seen")
            .map((i) => (
              <li key={i.id} className="space-y-1 py-2.5">
                <p className="flex flex-wrap items-center gap-2">
                  <AnswerChip answer={i.answer} />
                  <span className="font-medium">{words.item(i.textKey)}</span>
                </p>
                {i.recheck ? (
                  <p className="text-xs text-muted">
                    {i.answer === "met"
                      ? t("oversight.field.close.recheck.closes", {
                          date: date(i.recheck.raisedOn),
                        })
                      : t("oversight.field.close.recheck.stays", {
                          date: date(i.recheck.raisedOn),
                        })}
                  </p>
                ) : i.ask ? (
                  <p className="text-xs text-muted">{words.ask(i.ask)}</p>
                ) : null}
              </li>
            ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h3 className="font-semibold">{t("oversight.field.close.rep")}</h3>
        {checklist.contact ? (
          <div className="flex items-center gap-2.5">
            <PersonAvatar person={checklist.contact} />
            <span className="min-w-0 text-sm">
              <span className="block font-medium">{text(checklist.contact.name)}</span>
              <span className="block text-xs text-muted">
                {t("oversight.field.close.repRole", { academy })}
              </span>
            </span>
          </div>
        ) : null}
        <ReceiptSection checklist={checklist} receipt={receipt} onDirty={onDirty} />
        <CountedText
          counter={t("oversight.field.close.wordsCounter", { count: n(note.length), max: n(300) })}
          description={t("oversight.field.close.wordsHint")}
          errorMessage={notePerson ? t("oversight.person.refused") : undefined}
          isRequired={false}
          label={t("oversight.field.close.words")}
          max={300}
          rows={2}
          value={note}
          onChange={(value) => {
            setNote(value);
            setNotePerson(false);
            onDirty?.(true);
          }}
        />
      </section>

      {typed ? (
        <IntegrityField
          problem={integrityShown ? integrityProblem(integrity) : null}
          value={integrity}
          onChange={(next) => {
            setIntegrity(next);
            onDirty?.(true);
          }}
        />
      ) : null}

      {offline ? (
        <Notice kind="warning" role="note" title={t("oversight.field.close.offline")} />
      ) : null}
    </div>
  );

  const footer = (
    <>
      <Button isDisabled={saving} size="sm" variant="secondary" onPress={onCancel}>
        {t("oversight.field.close.cancel")}
      </Button>
      <Button
        isDisabled={writes === null}
        isPending={saving}
        size="sm"
        variant="primary"
        onPress={send}
      >
        {offline ? t("oversight.field.close.sendOffline") : t("oversight.field.close.send")}
      </Button>
    </>
  );
  return frame(body, footer);
}

/** A closed visit's report: when, the counts, the findings and the signature. */
export function ClosedReport({
  checklist,
  pending = false,
}: {
  checklist: VisitChecklist;
  /** The sign-off is on this device and has not been sent yet. */
  pending?: boolean;
}) {
  const { t } = useI18n();
  const { n, date } = useFmt();
  const words = useFieldWords();
  const report = checklist.report;
  if (!report) return null;
  return (
    <div className="space-y-4">
      <Notice
        kind={pending ? "warning" : "success"}
        role="status"
        title={t("oversight.field.closed.title", { time: report.closedAt })}
      >
        {pending ? t("oversight.field.closed.pending") : null}
      </Notice>
      <KpiTiles
        className="grid-cols-2 @min-[560px]:grid-cols-4"
        label={t("oversight.field.close.report")}
        layout="grid"
      >
        {ANSWERS.map((a) => (
          <KpiTile key={a} nested label={words.answer(a)} value={n(report.counts[a])} />
        ))}
      </KpiTiles>
      {checklist.findings.length ? (
        <ul className="divide-y divide-separator text-sm">
          {checklist.findings.map((f) => (
            <li key={f.id} className="space-y-1 py-2.5">
              <p className="flex flex-wrap items-center gap-2">
                <SeverityChip severity={f.severity} />
                <span className="font-medium">{words.item(f.textKey)}</span>
              </p>
              <p>{f.what}</p>
              <p className="text-xs text-muted">
                {t("oversight.field.close.finding.replyBy", { date: date(f.replyBy) })}
              </p>
              <PhotoList
                label={t("oversight.field.photo.list", { item: words.item(f.textKey) })}
                photos={photoNames(f.photoList)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {report.receipt ? null : (
        <p className="text-sm">
          {report.signature === "signed"
            ? t("oversight.field.closed.signed")
            : t("oversight.field.closed.declined")}
        </p>
      )}
      <HandshakeFacts handshake={checklist.handshake} report={report} />
      {report.representativeNote ? (
        <p className="text-sm text-muted">
          {t("oversight.field.closed.words", { words: report.representativeNote })}
        </p>
      ) : null}
    </div>
  );
}
