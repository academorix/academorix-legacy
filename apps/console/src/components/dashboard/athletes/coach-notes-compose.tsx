import { isApiError, type AdminAthleteDetail, type CoachNoteVisibility } from "@academorix/api";
import { useAddCoachNote } from "@academorix/api/react";
import { fullName, type Id } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useId, useMemo, useRef, useState } from "react";

import { notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { Field } from "../crud/resource-form";
import type { FormField, FormValues } from "../crud/types";
import {
  OverlayForm,
  ResourceDrawer,
  StackedDrawer,
  useOverlayLayer,
  useStackedOverlay,
} from "../drawer";
import { FitSegment } from "../layout/fit-segment";
import {
  activeTeams,
  canSubmit,
  defaultTeamId,
  guardianNames,
  noteInput,
  type NoteTeam,
} from "./coach-notes-model";
import { NoteShareDialog } from "./coach-notes-share-dialog";

/*
 * Athlete record → Notes → "Add note" (the contract's `addCoachNote`, offered only where the
 * server's list answer says `canAdd`). A route-less drawer stacked over the athlete's: team (asked
 * only when the athlete is on more than one), the note, who can read it and an optional period.
 * A note saved as "Shared with family" notifies the guardians, so saving it first goes through the
 * same confirmation as sharing an existing note (`NoteShareDialog`, which names them). The note's
 * length limit is the server's: its own sentence comes back in a toast, nothing is counted here.
 * Coaches write on the team they coach; the server refuses a team the caller has no grant on.
 */

const STACK_ID = "coach-note-add";
const FORM_ID = "coach-note-form";

export function CoachNoteCompose({ detail: d }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const stack = useStackedOverlay();
  const [session, setSession] = useState(0);
  const teams = useMemo(() => activeTeams(d.enrollments), [d.enrollments]);
  // A note is written on a team the athlete is on now: with none there is nothing to offer.
  if (teams.length === 0) return null;
  return (
    <>
      <Button
        className="min-h-11 sm:min-h-9"
        variant="primary"
        onPress={() => {
          setSession((s) => s + 1);
          stack.setIsOpen(STACK_ID, true);
        }}
      >
        <Plus aria-hidden className="size-4" />
        {t("console.coachNotes.addNote")}
      </Button>
      <StackedDrawer ariaLabel={t("console.coachNotes.add.title")} id={STACK_ID} size="md">
        <ComposeForm key={session} detail={d} teams={teams} />
      </StackedDrawer>
    </>
  );
}

function ComposeForm({ detail: d, teams }: { detail: AdminAthleteDetail; teams: NoteTeam[] }) {
  const t = useT();
  const layer = useOverlayLayer();
  const add = useAddCoachNote();
  const groupId = useId();
  const athleteName = fullName(d.athlete);
  const names = useMemo(() => guardianNames(d.guardians), [d.guardians]);
  const [teamId, setTeamId] = useState<string | null>(defaultTeamId(teams));
  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState<CoachNoteVisibility>("coach_only");
  const [period, setPeriod] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** Set once the server has the note: closing the confirmation then closes the drawer too. */
  const saved = useRef(false);

  const team = teams.find((x) => x.id === teamId);

  const save = async () => {
    await add.mutateAsync({
      athleteId: d.athlete.id,
      teamId: teamId as Id<"team">,
      visibility,
      ...noteInput({ body, period }),
    });
    saved.current = true;
    notify.success(
      t(
        visibility === "family"
          ? "console.coachNotes.savedFamily"
          : "console.coachNotes.savedCoach",
      ),
    );
  };

  const submit = async () => {
    setTried(true);
    if (!canSubmit({ body, teamId })) return;
    if (visibility === "family") {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      await save();
      layer.forceClose();
    } catch (e) {
      notify.apiError(e);
    } finally {
      setBusy(false);
    }
  };

  const fields: Record<"team" | "body" | "period", FormField<FormValues>> = {
    team: {
      name: "team",
      label: t("console.coachNotes.add.team"),
      kind: "select",
      options: [],
      teams,
      required: true,
    },
    body: {
      name: "body",
      label: t("console.coachNotes.add.body"),
      kind: "textarea",
      placeholder: t("console.coachNotes.add.bodyPlaceholder"),
      required: true,
    },
    period: {
      name: "period",
      label: t("console.coachNotes.add.period"),
      description: t("console.coachNotes.add.periodHint"),
      kind: "text",
      placeholder: team?.seasonName,
    },
  };

  return (
    <ResourceDrawer
      primary={{ label: t("console.coachNotes.add.save"), form: FORM_ID, isPending: busy }}
      subtitle={<bdi dir="auto">{athleteName}</bdi>}
      title={t("console.coachNotes.add.title")}
    >
      <OverlayForm
        id={FORM_ID}
        isDirty={body.trim() !== "" || period.trim() !== ""}
        onSubmit={() => void submit()}
      >
        <div className="space-y-5">
          {teams.length > 1 ? (
            <Field
              error={
                tried && teamId === null ? t("console.coachNotes.add.teamRequired") : undefined
              }
              field={fields.team}
              value={teamId}
              onBlur={() => undefined}
              onChange={(v) => setTeamId(typeof v === "string" ? v : null)}
            />
          ) : null}
          <Field
            error={
              tried && body.trim() === "" ? t("console.coachNotes.add.bodyRequired") : undefined
            }
            field={fields.body}
            value={body}
            onBlur={() => undefined}
            onChange={(v) => setBody(typeof v === "string" ? v : "")}
          />
          <div className="space-y-2" role="group" aria-labelledby={groupId}>
            <p className="type-small font-medium" id={groupId}>
              {t("console.coachNotes.add.visibility")}
            </p>
            <FitSegment
              ariaLabel={t("console.coachNotes.add.visibility")}
              fullWidth
              options={[
                { id: "coach_only", label: t("console.coachNotes.visibility.coachOnly") },
                { id: "family", label: t("console.coachNotes.visibility.family") },
              ]}
              size="md"
              value={visibility}
              onChange={(v) => setVisibility(v as CoachNoteVisibility)}
            />
            <p className="type-small text-muted">
              {visibility === "family"
                ? t("console.coachNotes.add.visibilityHint.family", { athlete: athleteName })
                : t("console.coachNotes.add.visibilityHint.coach")}
            </p>
          </div>
          <Field
            field={fields.period}
            value={period}
            onBlur={() => undefined}
            onChange={(v) => setPeriod(typeof v === "string" ? v : "")}
          />
        </div>
      </OverlayForm>
      <NoteShareDialog
        run={async () => {
          try {
            await save();
          } catch (e) {
            if (!isApiError(e, "aborted")) throw e;
            notify.apiError(e);
          }
        }}
        target={confirming ? { athleteName, guardianNames: names, toShare: true } : null}
        onClose={() => {
          setConfirming(false);
          if (saved.current) layer.forceClose();
        }}
      />
    </ResourceDrawer>
  );
}
