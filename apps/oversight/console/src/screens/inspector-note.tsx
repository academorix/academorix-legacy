import type { QuickNoteTarget } from "@academorix/oversight-api";
import { holdsAPerson } from "@academorix/oversight-api/privacy";
import { useIntentKey, useSession } from "@academorix/oversight-api/react";
import { Camera, CircleCheck, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { CountedText } from "@/components/fields/fields";
import { PhotoStep } from "@/components/field-kit/field-kit";
import { OptionalMark } from "@/components/field-label/field-label";
import { QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Picker } from "@/components/picker/picker";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  pickedPhoto,
  useOutbox,
  useQuickNotesView,
  useVisitWrites,
} from "@/components/inspector-outbox/inspector-outbox";
import { notify } from "@/components/notify/notify";

import { PhoneBar } from "./inspector-visit";

/*
 * The quick note (design canvas, board CcInspectorPhone): a few words and one photo of a place,
 * put on the record of one of the inspector's own visits without opening its checklist. The page
 * carries its own bar and no tab bar. The photo goes through the one upload control, camera first,
 * with the same check as every photo of a visit, and the note names it by its `fileId`; nothing here
 * can hold a child's name, and the words beside the field say so. Which visits a note can go on, and whether it waits on the
 * phone (`pending`), are the server's.
 */

const TEXT_MAX = 500;

function NoteForm({
  targets,
  start,
}: {
  targets: readonly QuickNoteTarget[];
  /** The visit the picker starts on. */
  start: string | null;
}) {
  const { t, text } = useI18n();
  const { n, day } = useFmt();
  const navigate = useNavigate();
  const writes = useVisitWrites();
  const outbox = useOutbox();
  const [saving, setSaving] = useState(false);
  const session = useSession();
  const [visit, setVisit] = useState<string | null>(
    start && targets.some((x) => x.inspectionId === start)
      ? start
      : ((targets.find((x) => x.onSite) ?? targets[0])?.inspectionId ?? null),
  );
  const [body, setBody] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  // One key for this note: a press after a failure nobody saw replays the first, never saves twice.
  const intent = useIntentKey();
  const [taking, setTaking] = useState(false);
  const [errors, setErrors] = useState<ReadonlySet<"visit" | "text">>(new Set());
  const [person, setPerson] = useState(false);

  if (taking && visit)
    return (
      <PhotoStep
        purpose="quick_note_photo"
        onBack={() => setTaking(false)}
        onSaved={(file) => {
          setPhoto(file);
          setTaking(false);
        }}
      />
    );

  const options = targets.map((x) => ({
    id: x.inspectionId,
    label: x.today
      ? t("oversight.inspector.note.visitToday", {
          academy: text(x.academy.name),
          time: x.time,
        })
      : t("oversight.inspector.note.visitLater", {
          academy: text(x.academy.name),
          date: day(x.date),
          time: x.time,
        }),
    textValue: text(x.academy.name),
  }));

  const submit = () => {
    const missing = new Set<"visit" | "text">();
    if (!visit) missing.add("visit");
    if (!body.trim()) missing.add("text");
    setErrors(missing);
    setPerson(false);
    if (missing.size || !visit) return;
    if (holdsAPerson(body)) {
      setPerson(true);
      return;
    }
    const target = targets.find((x) => x.inspectionId === visit);
    if (!target || !writes || saving) return;
    setSaving(true);
    // The note is written on this device and sent in order, its photo after it (the outbox).
    void (photo ? pickedPhoto(photo) : Promise.resolve(undefined))
      .then((picked) =>
        writes.note(target, {
          text: body.trim(),
          ...(picked ? { photo: picked } : {}),
          key: intent.key,
        }),
      )
      .then(
        () => {
          intent.renew();
          notify.success(
            outbox.online
              ? t("oversight.inspector.note.saved")
              : t("oversight.inspector.note.savedOffline"),
          );
          void navigate("/inspector");
        },
        () => notify.error(t("oversight.inspector.note.failed")),
      )
      .finally(() => setSaving(false));
  };

  return (
    <div className="space-y-5">
      <Picker
        isRequired
        errorMessage={errors.has("visit") ? t("oversight.inspector.note.error.visit") : undefined}
        isInvalid={errors.has("visit")}
        label={t("oversight.inspector.note.visit")}
        options={options}
        value={visit}
        onChange={(id) => {
          setVisit(id);
          setErrors(new Set());
        }}
      />

      <CountedText
        counter={t("oversight.inspector.note.counter", { count: n(body.length), max: n(TEXT_MAX) })}
        description={t("oversight.inspector.note.textHint")}
        errorMessage={
          person
            ? t("oversight.person.refused")
            : errors.has("text")
              ? t("oversight.inspector.note.error.text")
              : undefined
        }
        label={t("oversight.inspector.note.text")}
        max={TEXT_MAX}
        rows={5}
        value={body}
        onChange={(value) => {
          setBody(value);
          setPerson(false);
          if (value.trim()) setErrors(new Set());
        }}
      />

      <section aria-labelledby="note-photo" className="space-y-2">
        <h2 className="text-sm font-medium" id="note-photo">
          {t("oversight.inspector.note.photo")}
          <OptionalMark />
        </h2>
        {photo ? (
          <div className="space-y-2 rounded-surface bg-surface p-3 shadow-surface">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <StatusChip
                icon={CircleCheck}
                label={t("oversight.inspector.note.photo.checked")}
                tone="success"
              />
              <bdi className="min-w-0 truncate">{photo.name}</bdi>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onPress={() => setTaking(true)}>
                <Camera aria-hidden className="size-4" />
                {t("oversight.inspector.note.photo.again")}
              </Button>
              <Button size="sm" variant="ghost" onPress={() => setPhoto(null)}>
                <Xmark aria-hidden className="size-4" />
                {t("oversight.inspector.note.photo.remove")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted">{t("oversight.inspector.note.photo.none")}</p>
            <Button
              isDisabled={!visit}
              size="sm"
              variant="secondary"
              onPress={() => setTaking(true)}
            >
              <Camera aria-hidden className="size-4" />
              {t("oversight.inspector.note.photo.add")}
            </Button>
          </div>
        )}
        <p className="text-xs text-muted">{t("oversight.inspector.note.photo.rule")}</p>
      </section>

      <div className="space-y-2">
        <Button
          fullWidth
          isDisabled={writes === null}
          isPending={saving}
          variant="primary"
          onPress={submit}
        >
          {t("oversight.inspector.note.save")}
        </Button>
        <p className="text-center text-xs text-muted">
          {t("oversight.inspector.note.goes", {
            authority: session.data?.authority.shortName ?? "",
          })}
        </p>
      </div>
    </div>
  );
}

export function InspectorNoteScreen() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const notes = useQuickNotesView();
  return (
    <>
      <PhoneBar back="/inspector" title={t("oversight.inspector.note.title")} />
      <QueryState query={notes} rows={5}>
        {(data) =>
          data.targets.length ? (
            <NoteForm start={params.get("visit")} targets={data.targets} />
          ) : (
            <p className="text-sm text-muted">{t("oversight.inspector.note.noVisits")}</p>
          )
        }
      </QueryState>
    </>
  );
}
