import type {
  AcademyPersonRole,
  AttemptedVisit,
  FileRef,
  PlaceProposal,
  VisitChecklist,
} from "@academorix/oversight-api";
import {
  useIntentKey,
  useProposeVisitPlace,
  useRecordAttemptedVisit,
  useReportVisitException,
} from "@academorix/oversight-api/react";
import { Button, Description, FieldError, Input, TextField } from "@heroui/react";
import { useState } from "react";

import {
  PhotoField,
  ReadingLine,
  WayDone,
  WayFrame,
  useWayFail,
} from "@/components/presence/way-parts";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { FieldLabel } from "@/components/field-label/field-label";
import { Picker } from "@/components/picker/picker";
import { Notice } from "@/components/notice/notice";
import { readPlaceOnce, type PlaceReading } from "@/functions/device-place.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { NAME_GIVEN_MAX, NOTE_MAX, noteProblemOf } from "@/functions/presence.function";
import { useDistanceWords } from "@/components/presence/place-line";

/*
 * The ways through the lock that REPORT what the inspector found, each a call of its own (spec 12.3):
 *   "It is not here"      the right place from where the inspector stands, with a photo of the new sign
 *   nobody there          what was found and a photo of the gate; the academy's attempts are counted
 *   permanently closed    a photo of the place; a licensing officer decides what the register says, never the system
 *   entry refused         by whom (a role) and a note; a refusal is a finding in itself
 * A photo of a place is never of a person: the upload refuses one that may show somebody and keeps nothing.
 * Free text is a note about the place, never a person.
 */

interface FormProps {
  checklist: VisitChecklist;
  onDone: () => void;
  onBack: () => void;
}

function Buttons({
  busy,
  disabled,
  onBack,
  onSend,
  label,
}: {
  busy: boolean;
  disabled?: boolean;
  onBack: () => void;
  onSend: () => void;
  label: string;
}) {
  const { t } = useI18n();
  return (
    <>
      <Button isDisabled={busy} size="sm" variant="secondary" onPress={onBack}>
        {t("oversight.presence.way.back")}
      </Button>
      <Button isDisabled={disabled} isPending={busy} size="sm" variant="primary" onPress={onSend}>
        {label}
      </Button>
    </>
  );
}

/** "It is not here": proposes the right place with a photo of the new sign; the office decides. */
export function ProposePlaceForm({ checklist, onDone, onBack }: FormProps) {
  const { t } = useI18n();
  const words = useDistanceWords();
  const propose = useProposeVisitPlace();
  const intent = useIntentKey();
  const fail = useWayFail();
  const [reading, setReading] = useState<PlaceReading | null>(null);
  const [placing, setPlacing] = useState(false);
  const [photo, setPhoto] = useState<FileRef | null>(null);
  const [uploading, setUploading] = useState(false);
  const [missing, setMissing] = useState<"place" | "photo" | null>(null);
  const [made, setMade] = useState<PlaceProposal | null>(null);

  const read = () => {
    setPlacing(true);
    setMissing(null);
    void readPlaceOnce()
      .then(setReading)
      .finally(() => setPlacing(false));
  };

  const send = () => {
    if (reading?.kind !== "place") return setMissing("place");
    if (!photo) return setMissing("photo");
    propose.mutate(
      { inspectionId: checklist.inspection.id, place: reading.place, signFileId: photo.fileId },
      {
        intentKey: intent,
        onSuccess: (proposal) => {
          intent.renew();
          setMade(proposal);
        },
        onError: (error) => void fail(error),
      },
    );
  };

  if (made)
    return (
      <WayDone title={t("oversight.presence.propose.done")} onDone={onDone}>
        {t("oversight.presence.propose.doneWhy", { distance: words(made.distanceM) })}
      </WayDone>
    );
  return (
    <WayFrame
      actions={
        <Buttons
          busy={propose.isPending}
          disabled={uploading}
          label={t("oversight.presence.propose.send")}
          onBack={onBack}
          onSend={send}
        />
      }
    >
      <p className="text-sm text-muted">{t("oversight.presence.propose.why")}</p>
      <section className="space-y-2">
        <Button isPending={placing} size="sm" variant="secondary" onPress={read}>
          {t("oversight.presence.place.use")}
        </Button>
        <ReadingLine reading={reading} />
        {missing === "place" ? (
          <p className="text-sm text-danger" role="alert">
            {t("oversight.presence.place.needed")}
          </p>
        ) : null}
      </section>
      <PhotoField
        error={missing === "photo" ? t("oversight.presence.photo.needed") : undefined}
        hint={t("oversight.presence.propose.photoHint")}
        label={t("oversight.presence.propose.photo")}
        onBusyChange={setUploading}
        onChange={(f) => {
          setPhoto(f);
          setMissing(null);
        }}
      />
    </WayFrame>
  );
}

const ATTEMPT_REASONS = ["closed_gate", "nobody_there", "locked"] as const;

/** Nobody there, or closed at this hour: an attempted visit, counted for the academy. */
export function AttemptForm({ checklist, onDone, onBack }: FormProps) {
  const { t } = useI18n();
  const { n } = useFmt();
  const record = useRecordAttemptedVisit();
  const intent = useIntentKey();
  const fail = useWayFail();
  const [reason, setReason] = useState<(typeof ATTEMPT_REASONS)[number] | null>(null);
  const [photo, setPhoto] = useState<FileRef | null>(null);
  const [uploading, setUploading] = useState(false);
  const [missing, setMissing] = useState<"reason" | "photo" | null>(null);
  const [made, setMade] = useState<AttemptedVisit | null>(null);

  const send = () => {
    if (!reason) return setMissing("reason");
    if (!photo) return setMissing("photo");
    record.mutate(
      { inspectionId: checklist.inspection.id, reason, gateFileId: photo.fileId },
      {
        intentKey: intent,
        onSuccess: (attempt) => {
          intent.renew();
          setMade(attempt);
        },
        onError: (error) => void fail(error),
      },
    );
  };

  if (made)
    return (
      <WayDone title={t("oversight.presence.attempt.done")} onDone={onDone}>
        <span className="block">
          {t("oversight.presence.attempt.count", {
            count: n(made.attempts),
            before: n(made.attemptsBeforeNotice),
          })}
        </span>
        {made.noticeSent ? (
          <span className="block">{t("oversight.presence.attempt.notice")}</span>
        ) : null}
        {made.revisitSuggested ? (
          <span className="block">{t("oversight.presence.attempt.revisit")}</span>
        ) : null}
      </WayDone>
    );
  return (
    <WayFrame
      actions={
        <Buttons
          busy={record.isPending}
          disabled={uploading}
          label={t("oversight.presence.attempt.send")}
          onBack={onBack}
          onSend={send}
        />
      }
    >
      <p className="text-sm text-muted">{t("oversight.presence.attempt.why")}</p>
      <ChoiceCards
        label={t("oversight.presence.attempt.found")}
        options={ATTEMPT_REASONS.map((id) => ({
          id,
          label: t(`oversight.presence.attempt.reason.${id}`),
        }))}
        value={reason}
        onChange={(id) => {
          setReason(id);
          setMissing(null);
        }}
      />
      {missing === "reason" ? (
        <p className="text-sm text-danger" role="alert">
          {t("oversight.presence.attempt.reasonNeeded")}
        </p>
      ) : null}
      <PhotoField
        error={missing === "photo" ? t("oversight.presence.photo.needed") : undefined}
        hint={t("oversight.presence.attempt.photoHint")}
        label={t("oversight.presence.attempt.photo")}
        onBusyChange={setUploading}
        onChange={(f) => {
          setPhoto(f);
          setMissing(null);
        }}
      />
    </WayFrame>
  );
}

/** The place appears permanently closed: a photo, an optional note, then a licensing officer decides. */
export function ClosedForm({ checklist, onDone, onBack }: FormProps) {
  const { t } = useI18n();
  const { n } = useFmt();
  const report = useReportVisitException();
  const intent = useIntentKey();
  const fail = useWayFail();
  const [photo, setPhoto] = useState<FileRef | null>(null);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<ReturnType<typeof noteProblemOf> | "photo">(null);
  const [done, setDone] = useState(false);

  const send = () => {
    const found = noteProblemOf(note);
    if (found) return setProblem(found);
    if (!photo) return setProblem("photo");
    report.mutate(
      {
        inspectionId: checklist.inspection.id,
        kind: "appears_permanently_closed",
        evidenceFileId: photo.fileId,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        intentKey: intent,
        onSuccess: () => {
          intent.renew();
          setDone(true);
        },
        onError: (error) => {
          const failure = fail(error, ["person"]);
          if (failure?.kind === "person") setProblem("person");
        },
      },
    );
  };

  if (done)
    return (
      <WayDone title={t("oversight.presence.closed.done")} onDone={onDone}>
        {t("oversight.presence.closed.doneWhy")}
      </WayDone>
    );
  return (
    <WayFrame
      actions={
        <Buttons
          busy={report.isPending}
          disabled={uploading}
          label={t("oversight.presence.closed.send")}
          onBack={onBack}
          onSend={send}
        />
      }
    >
      <p className="text-sm text-muted">{t("oversight.presence.closed.why")}</p>
      <PhotoField
        error={problem === "photo" ? t("oversight.presence.photo.needed") : undefined}
        hint={t("oversight.presence.closed.photoHint")}
        label={t("oversight.presence.closed.photo")}
        onBusyChange={setUploading}
        onChange={(f) => {
          setPhoto(f);
          setProblem(null);
        }}
      />
      <CountedText
        counter={t("oversight.presence.note.counter", { count: n(note.length), max: n(NOTE_MAX) })}
        errorMessage={noteMessage(problem, t, n)}
        isRequired={false}
        label={t("oversight.presence.note.label")}
        max={NOTE_MAX}
        rows={3}
        value={note}
        onChange={(v) => {
          setNote(v);
          setProblem(null);
        }}
      />
    </WayFrame>
  );
}

const ROLES: readonly AcademyPersonRole[] = [
  "owner",
  "manager",
  "coach",
  "reception",
  "security",
  "other",
];

/** Entry refused or the visit obstructed: by whom (a role), when, a note. A refusal is a finding in itself. */
export function RefusedForm({ checklist, onDone, onBack }: FormProps) {
  const { t } = useI18n();
  const { n } = useFmt();
  const report = useReportVisitException();
  const intent = useIntentKey();
  const fail = useWayFail();
  const [role, setRole] = useState<AcademyPersonRole | null>(null);
  const [note, setNote] = useState("");
  const [given, setGiven] = useState("");
  const [givenProblem, setGivenProblem] = useState<ReturnType<typeof noteProblemOf>>(null);
  const [problem, setProblem] = useState<ReturnType<typeof noteProblemOf> | "role">(null);
  const [done, setDone] = useState(false);

  const send = () => {
    if (!role) return setProblem("role");
    const found = noteProblemOf(note);
    if (found) return setProblem(found);
    // The name as given is an adult's and optional: short, and the same refusal of a person as every free text.
    const foundName = noteProblemOf(given, NAME_GIVEN_MAX);
    if (foundName) return setGivenProblem(foundName);
    report.mutate(
      {
        inspectionId: checklist.inspection.id,
        kind: "entry_refused",
        refusedByRole: role,
        ...(given.trim() ? { nameAsGiven: given.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        intentKey: intent,
        onSuccess: () => {
          intent.renew();
          setDone(true);
        },
        onError: (error) => {
          const failure = fail(error, ["person"]);
          if (failure?.kind === "person") {
            // Which field held a person is the server's word; the name is the shorter, the note the longer.
            if (failure.fields.includes("nameAsGiven")) setGivenProblem("person");
            else setProblem("person");
          }
        },
      },
    );
  };

  if (done)
    return (
      <WayDone title={t("oversight.presence.refusedForm.done")} onDone={onDone}>
        {t("oversight.presence.refusedForm.doneWhy")}
      </WayDone>
    );
  return (
    <WayFrame
      actions={
        <Buttons
          busy={report.isPending}
          label={t("oversight.presence.refusedForm.send")}
          onBack={onBack}
          onSend={send}
        />
      }
    >
      <p className="text-sm text-muted">{t("oversight.presence.refusedForm.why")}</p>
      <Notice kind="info" role="note" title={t("oversight.presence.refusedForm.noNames")} />
      <Picker
        isRequired
        errorMessage={t("oversight.presence.refusedForm.roleNeeded")}
        isInvalid={problem === "role"}
        label={t("oversight.presence.refusedForm.role")}
        options={ROLES.map((id) => ({ id, label: t(`oversight.presence.role.${id}`) }))}
        value={role}
        onChange={(id) => {
          setRole(ROLES.find((r) => r === id) ?? null);
          setProblem(null);
        }}
      />
      <TextField
        className="w-full"
        isInvalid={givenProblem !== null}
        maxLength={NAME_GIVEN_MAX}
        value={given}
        onChange={(v) => {
          setGiven(v);
          setGivenProblem(null);
        }}
      >
        <FieldLabel optional>{t("oversight.presence.refusedForm.name")}</FieldLabel>
        <Input className="text-base sm:text-sm" />
        <Description>{t("oversight.presence.refusedForm.nameHint")}</Description>
        {givenProblem ? (
          <FieldError>
            {givenProblem === "person"
              ? t("oversight.person.refused")
              : t("oversight.presence.refusedForm.nameLong", { max: n(NAME_GIVEN_MAX) })}
          </FieldError>
        ) : null}
      </TextField>
      <CountedText
        counter={t("oversight.presence.note.counter", { count: n(note.length), max: n(NOTE_MAX) })}
        errorMessage={noteMessage(problem, t, n)}
        isRequired={false}
        label={t("oversight.presence.note.label")}
        max={NOTE_MAX}
        rows={3}
        value={note}
        onChange={(v) => {
          setNote(v);
          setProblem(null);
        }}
      />
    </WayFrame>
  );
}

function noteMessage(
  problem: string | null,
  t: ReturnType<typeof useI18n>["t"],
  n: (v: number) => string,
): string | undefined {
  if (problem === "person") return t("oversight.person.refused");
  if (problem === "long") return t("oversight.presence.note.long", { max: n(NOTE_MAX) });
  return undefined;
}
