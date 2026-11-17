import {
  isApiError,
  type ChecklistAnswer,
  type ChecklistItem,
  type ChecklistSectionKey,
  type FieldDevice,
  type FileRef,
  type FindingSeverity,
  type SeverityRule,
  type TextRef,
  type VisitChecklist,
} from "@academorix/oversight-api";
import {
  useAnswerChecklistItem,
  useCloseVisit,
  useIntentKey,
  useRecordFinding,
} from "@academorix/oversight-api/react";
import {
  Camera,
  Check,
  CircleInfo,
  CircleMinus,
  Clock,
  CloudSlash,
  EyeSlash,
  FileText,
  OctagonXmark,
  Pencil,
  Picture,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Button, Checkbox } from "@heroui/react";
import { useState, type ComponentType, type ReactNode, type SVGProps } from "react";

import { ChoiceCards, CountedText } from "@/components/fields";
import { FileUpload } from "@/components/file-upload";
import { PersonAvatar, ToneChip } from "@/components/kit";
import { KpiTile, KpiTiles } from "@/components/kpi";
import { Notice } from "@/components/notice";
import { Picker } from "@/components/picker";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { isPersonRefusal } from "@/lib/person";
import { useTextRef } from "@/lib/text-ref";
import { photoNames, photoWrite } from "@/lib/visit-photos";

/*
 * Inspections in the field (design canvas, boards CcTabletChecklist, CcTabletFindingP1 / P2 and
 * CcInspectorApp): the parts the tablet's checklist and the inspector app share. Everything a
 * part shows arrived in the visit's checklist; nothing here counts children or decides who may
 * answer (`canAnswer` is the server's). A photo of a place is an uploaded file (`PhotoStep`): the
 * server's scan keeps no photo a person may be in.
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Tone = "success" | "warning" | "danger" | "accent" | "default";

const ANSWERS: readonly ChecklistAnswer[] = ["met", "not_met", "not_seen", "not_applicable"];
const SEVERITIES: readonly FindingSeverity[] = ["critical", "major", "minor"];
const NOTE_MAX = 500;
const WHAT_MAX = 500;

const SEVERITY: Record<FindingSeverity, { tone: Tone; icon: Icon }> = {
  critical: { tone: "danger", icon: OctagonXmark },
  major: { tone: "warning", icon: TriangleExclamation },
  minor: { tone: "default", icon: CircleInfo },
};

const ANSWER: Record<ChecklistAnswer, { tone: Tone; icon: Icon }> = {
  met: { tone: "success", icon: Check },
  not_met: { tone: "danger", icon: Xmark },
  not_seen: { tone: "default", icon: EyeSlash },
  not_applicable: { tone: "default", icon: CircleMinus },
};

/** The words of the field screens: an item, what an answer rests on, a section, a severity. */
export function useFieldWords() {
  const { t, td } = useI18n();
  const sentence = useTextRef();
  return {
    item: (textKey: string) => td(`oversight.field.item.${textKey}`, textKey),
    evidence: (ref: TextRef) => sentence("oversight.field.evidence.", ref),
    ask: (ref: TextRef) => sentence("oversight.field.ask.", ref),
    section: (key: ChecklistSectionKey) =>
      key === "open_findings"
        ? t("oversight.field.section.open_findings")
        : td(`oversight.pillar.${key}`, key),
    severity: (severity: FindingSeverity) => t(`oversight.finding.severity.${severity}`),
    answer: (answer: ChecklistAnswer) => t(`oversight.field.answer.${answer}`),
    kind: (kind: string) => td(`oversight.visit.kind.${kind}`, kind),
    /** A corrective action's title: one of its own, or a checklist item's (`item.<key>`). */
    title: (ref: TextRef) =>
      ref.key.startsWith("item.")
        ? td(`oversight.field.item.${ref.key.slice(5)}`, ref.key)
        : sentence("oversight.corrective.title.", ref),
    /** A sentence of a corrective action's story. */
    story: (ref: TextRef) => sentence("oversight.corrective.text.", ref),
  };
}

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

export function SeverityChip({ severity }: { severity: FindingSeverity }) {
  const t = useI18n().t;
  return (
    <ToneChip
      icon={SEVERITY[severity].icon}
      label={t(`oversight.finding.severity.${severity}`)}
      tone={SEVERITY[severity].tone}
    />
  );
}

export function AnswerChip({ answer }: { answer: ChecklistAnswer | null }) {
  const t = useI18n().t;
  if (answer === null)
    return <ToneChip icon={Clock} label={t("oversight.field.answer.none")} tone="default" />;
  return (
    <ToneChip
      icon={ANSWER[answer].icon}
      label={t(`oversight.field.answer.${answer}`)}
      tone={ANSWER[answer].tone}
    />
  );
}

/** The strip of a device that is offline: what waits on it. */
export function OfflineStrip({ device, strip = false }: { device: FieldDevice; strip?: boolean }) {
  const { t } = useI18n();
  if (!device.offline) return null;
  return (
    <Notice
      strip={strip}
      kind="warning"
      role="status"
      title={
        <span className="inline-flex items-center gap-1.5">
          <CloudSlash aria-hidden className="size-3.5" />
          {device.pending > 0
            ? t("oversight.field.offline.pending", { count: device.pending })
            : t("oversight.field.offline.none")}
        </span>
      }
    />
  );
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
    replyBy: (severity: FindingSeverity, day: string) => {
      const r = of(severity);
      const days = r?.replyDays ?? (r?.replyHours !== undefined ? Math.ceil(r.replyHours / 24) : 0);
      const d = new Date(`${day}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    },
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
 * Taking a photo (board CcTabletFinding, "Check the photo before you save it" and "Photo deleted").
 * The photo is sent through the one upload control (`FileUpload`, camera first): the server's check
 * (`photo_refused`) deletes a photo a person may be in and the sheet says so in the board's words; the
 * inspector also confirms that no person is in it before choosing one. A kept photo comes back as the
 * clean file (`FileRef`), which the answer or the finding names by its `fileId`.
 */
export function PhotoStep({
  purpose = "visit_photo",
  onSaved,
  onBack,
}: {
  /** A photo of a visit, or of a quick note. */
  purpose?: "visit_photo" | "quick_note_photo";
  /** The photo was kept: the clean file. */
  onSaved: (file: FileRef) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const [noPerson, setNoPerson] = useState(false);
  const [file, setFile] = useState<FileRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  // A new control after a refusal: the refused file's row is gone and the picture is chosen again.
  const [attempt, setAttempt] = useState(0);

  if (deleted)
    return (
      <div className="space-y-4">
        <Notice kind="danger" role="alert" title={t("oversight.field.photo.deleted.title")}>
          {t("oversight.field.photo.deleted.body")}
        </Notice>
        <p className="text-sm">{t("oversight.field.photo.deleted.why")}</p>
        <p className="text-sm text-muted">{t("oversight.field.photo.deleted.tip")}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="secondary" onPress={onBack}>
            {t("oversight.field.photo.back")}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onPress={() => {
              setDeleted(false);
              setFile(null);
              setNoPerson(false);
              setAttempt((v) => v + 1);
            }}
          >
            <Camera aria-hidden className="size-4" />
            {t("oversight.field.photo.again")}
          </Button>
        </div>
      </div>
    );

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
        key={attempt}
        isDisabled={!noPerson}
        label={t("oversight.field.photo.name.label")}
        purpose={purpose}
        onBusyChange={setBusy}
        onChange={setFile}
        onFailed={(reason) => {
          if (reason === "photo_refused") setDeleted(true);
        }}
      />
      <p className="text-xs text-muted">{t("oversight.field.photo.rule")}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button isDisabled={busy} size="sm" variant="secondary" onPress={onBack}>
          {t("oversight.field.photo.back")}
        </Button>
        <Button
          isDisabled={!noPerson || file === null || busy}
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
  inspectionId,
  item,
  canAnswer,
  compact = false,
  onRecordFinding,
  onAddPhoto,
}: {
  inspectionId: string;
  item: ChecklistItem;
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
  const message = useFieldError();
  const answer = useAnswerChecklistItem();
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState(item.note ?? "");
  const [notePerson, setNotePerson] = useState(false);
  const name = words.item(item.textKey);

  const send = (next: ChecklistAnswer, withNote?: string) => {
    setNotePerson(false);
    answer.mutate(
      {
        inspectionId,
        itemId: item.id,
        answer: next,
        note: withNote ?? item.note,
        ...photoWrite(item.photoList),
      },
      {
        onSuccess: () => setNoting(false),
        onError: (error) =>
          isPersonRefusal(error)
            ? setNotePerson(true)
            : notify.error(message(error, t("oversight.field.answer.failed"))),
      },
    );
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
            <ToneChip icon={FileText} label={t("oversight.field.fromRecords")} tone="default" />
          ) : null}
          {item.findingId ? (
            <ToneChip
              icon={TriangleExclamation}
              label={t("oversight.drawer.inspection.findings")}
              tone="warning"
            />
          ) : null}
          {item.pending ? (
            <ToneChip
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
          isDisabled={answer.isPending}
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
              isDisabled={answer.isPending}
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
              isPending={answer.isPending}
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
 * Keeps a photo on an item: the answer is sent again with the uploaded file added. The item's photos
 * are read one by one (`photoList`): each goes back by its file id, or by its name when it has no file
 * (`photoWrite`), so nothing depends on the order of the list.
 */
export function useAddItemPhoto(inspectionId: string) {
  const { t } = useI18n();
  const message = useFieldError();
  const answer = useAnswerChecklistItem();
  const intent = useIntentKey();
  return (item: ChecklistItem, file: FileRef, onDone: () => void) => {
    if (item.answer === null) return onDone();
    answer.mutate(
      {
        inspectionId,
        itemId: item.id,
        answer: item.answer,
        note: item.note,
        ...photoWrite(item.photoList, [file.fileId]),
      },
      {
        intentKey: intent,
        onSuccess: onDone,
        onError: (error) => notify.error(message(error, t("oversight.field.answer.failed"))),
      },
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
  itemId,
  onDone,
  onCancel,
  onDirty,
  frame,
}: {
  checklist: VisitChecklist;
  /** The item the finding is on; `null` lets the inspector choose one. */
  itemId: string | null;
  onDone: () => void;
  onCancel: () => void;
  onDirty?: (dirty: boolean) => void;
  frame: (body: ReactNode, footer: ReactNode) => ReactNode;
}) {
  const { t, td } = useI18n();
  const { n, longDate } = useFmt();
  const words = useFieldWords();
  const message = useFieldError();
  const record = useRecordFinding();
  // One key for this finding: a press after a failure nobody saw replays the first, never records twice.
  const intent = useIntentKey();
  const rules = useRuleLines(checklist.severityRules);
  const items = checklist.sections.flatMap((s) => s.items).filter((i) => !i.findingId);
  const [chosen, setChosen] = useState<string | null>(itemId);
  const [what, setWhat] = useState("");
  const [severity, setSeverity] = useState<FindingSeverity>("major");
  const [photos, setPhotos] = useState<FileRef[]>([]);
  const [taking, setTaking] = useState(false);
  const [errors, setErrors] = useState<ReadonlySet<"item" | "what">>(new Set());
  const [whatPerson, setWhatPerson] = useState(false);
  const item = checklist.sections.flatMap((s) => s.items).find((i) => i.id === chosen);
  const section = checklist.sections.find((s) => s.items.some((i) => i.id === chosen));
  const touch = () => onDirty?.(true);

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
    const missing = new Set<"item" | "what">();
    if (!chosen) missing.add("item");
    if (!what.trim()) missing.add("what");
    setErrors(missing);
    setWhatPerson(false);
    if (missing.size || !chosen) return;
    record.mutate(
      {
        inspectionId: checklist.inspection.id,
        itemId: chosen,
        severity,
        what: what.trim(),
        photoFileIds: photos.map((f) => f.fileId),
      },
      {
        intentKey: intent,
        onSuccess: () => {
          notify.success(t("oversight.field.finding.saved"));
          onDirty?.(false);
          onDone();
        },
        onError: (error) =>
          isPersonRefusal(error)
            ? setWhatPerson(true)
            : notify.error(message(error, t("oversight.field.finding.failed"))),
      },
    );
  };

  const body = (
    <div className="space-y-4">
      {itemId === null ? (
        <Picker
          isRequired
          errorMessage={errors.has("item") ? t("oversight.field.finding.error.item") : undefined}
          isInvalid={errors.has("item")}
          label={t("oversight.field.finding.item")}
          options={items.map((i) => ({ id: i.id, label: words.item(i.textKey) }))}
          value={chosen}
          onChange={(id) => {
            setChosen(id);
            touch();
          }}
        />
      ) : item ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">{words.item(item.textKey)}</p>
          <AnswerChip answer="not_met" />
        </div>
      ) : null}

      <CountedText
        counter={t("oversight.field.finding.whatCounter", {
          count: n(what.length),
          max: n(WHAT_MAX),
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
        max={WHAT_MAX}
        rows={4}
        value={what}
        onChange={(value) => {
          setWhat(value);
          setWhatPerson(false);
          touch();
        }}
      />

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

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted">{t("oversight.field.finding.replyBy")}</dt>
        <dd>
          <span className="block font-medium">
            {longDate(rules.replyBy(severity, checklist.inspection.date))}
          </span>
          <span className="block text-xs text-muted">{rules.fromPack(severity)}</span>
        </dd>
        {section && section.key !== "open_findings" ? (
          <>
            <dt className="text-muted">{t("oversight.field.finding.standard")}</dt>
            <dd className="text-muted">
              {t("oversight.field.finding.standardLine", {
                pillar: td(`oversight.pillar.${section.key}`, section.key),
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
      <Button isDisabled={record.isPending} size="sm" variant="secondary" onPress={onCancel}>
        {t("oversight.field.finding.cancel")}
      </Button>
      <Button isPending={record.isPending} size="sm" variant="primary" onPress={save}>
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
export function CloseForm({
  checklist,
  onDone,
  onCancel,
  onDirty,
  frame,
}: {
  checklist: VisitChecklist;
  onDone: () => void;
  onCancel: () => void;
  onDirty?: (dirty: boolean) => void;
  frame: (body: ReactNode, footer: ReactNode) => ReactNode;
}) {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const words = useFieldWords();
  const message = useFieldError();
  const close = useCloseVisit();
  const [signature, setSignature] = useState<"signed" | "declined">("signed");
  const [note, setNote] = useState("");
  const [notePerson, setNotePerson] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const all = checklist.sections.flatMap((s) => s.items);
  const counts = (a: ChecklistAnswer) => all.filter((i) => i.answer === a).length;
  const offline = checklist.device.offline;
  const academy = text(checklist.inspection.academy.name);

  const send = () => {
    setNotePerson(false);
    close.mutate(
      {
        inspectionId: checklist.inspection.id,
        signature,
        representativeNote: note.trim() || undefined,
      },
      {
        onSuccess: () => {
          notify.success(
            offline ? t("oversight.field.close.savedOffline") : t("oversight.field.close.sent"),
          );
          onDirty?.(false);
          onDone();
        },
        onError: (error) => {
          if (isPersonRefusal(error)) setNotePerson(true);
          else if (isApiError(error, "failed_precondition") && error.reason === "items_unanswered")
            setRefusal(t("oversight.field.close.error.items_unanswered"));
          else setRefusal(message(error, t("oversight.field.close.failed")));
        },
      },
    );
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

      <KpiTiles
        className="grid-cols-2 @min-[560px]:grid-cols-4"
        label={t("oversight.field.close.title")}
        layout="grid"
      >
        {ANSWERS.map((a) => (
          <KpiTile key={a} nested label={words.answer(a)} value={n(counts(a))} />
        ))}
      </KpiTiles>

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
        <ChoiceCards
          columns={2}
          label={t("oversight.field.close.signature.label")}
          options={[
            {
              id: "signed",
              label: t("oversight.field.close.signature.signed"),
              description: t("oversight.field.close.signature.signedHint"),
            },
            {
              id: "declined",
              label: t("oversight.field.close.signature.declined"),
              description: t("oversight.field.close.signature.declinedHint"),
            },
          ]}
          value={signature}
          onChange={(value) => {
            setSignature(value);
            onDirty?.(true);
          }}
        />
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

      {offline ? (
        <Notice kind="warning" role="note" title={t("oversight.field.close.offline")} />
      ) : null}
    </div>
  );

  const footer = (
    <>
      <Button isDisabled={close.isPending} size="sm" variant="secondary" onPress={onCancel}>
        {t("oversight.field.close.cancel")}
      </Button>
      <Button isPending={close.isPending} size="sm" variant="primary" onPress={send}>
        {offline ? t("oversight.field.close.sendOffline") : t("oversight.field.close.send")}
      </Button>
    </>
  );
  return frame(body, footer);
}

/** A closed visit's report: when, the counts, the findings and the signature. */
export function ClosedReport({ checklist }: { checklist: VisitChecklist }) {
  const { t } = useI18n();
  const { n, date } = useFmt();
  const words = useFieldWords();
  const report = checklist.report;
  if (!report) return null;
  return (
    <div className="space-y-4">
      <Notice
        kind={report.pending ? "warning" : "success"}
        role="status"
        title={t("oversight.field.closed.title", { time: report.closedAt })}
      >
        {report.pending ? t("oversight.field.closed.pending") : null}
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
      <p className="text-sm">
        {report.signature === "signed"
          ? t("oversight.field.closed.signed")
          : t("oversight.field.closed.declined")}
      </p>
      {report.representativeNote ? (
        <p className="text-sm text-muted">
          {t("oversight.field.closed.words", { words: report.representativeNote })}
        </p>
      ) : null}
    </div>
  );
}
