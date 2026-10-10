import { useAdminAthletes, useRaiseConcern } from "@academorix/api/react";
import {
  CONCERN_CATEGORIES,
  fullName,
  type ConcernCategory,
  type ConcernSeverity,
  type Id,
} from "@academorix/domain";
import { Label, TextArea, TextField } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useState } from "react";

import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EntityCombobox, EnumCombobox } from "../pickers";

/*
 * "Raise a concern" for staff who can't read safeguarding cases (coaches): the concern goes
 * to the DSL rota; the person who raised it can't read the case back (by design).
 */

const SEVERITIES: readonly { id: ConcernSeverity; label: string }[] = [
  { id: "low", label: "Low — worth noting" },
  { id: "medium", label: "Medium — needs a look this week" },
  { id: "high", label: "High — needs a look today" },
  { id: "immediate_risk", label: "Immediate risk — also call the DSL now" },
];

export function RaiseConcernDrawer({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <OverlaySheet ariaLabel="Raise a concern" isOpen={isOpen} size="md" onOpenChange={onOpenChange}>
      <RaiseConcernForm />
    </OverlaySheet>
  );
}

/** Lives inside the sheet's layer, so a half-written concern asks before it is discarded. */
function RaiseConcernForm() {
  const layer = useOverlayLayer();
  const athletes = useAdminAthletes();
  const raise = useRaiseConcern();
  const [athleteId, setAthleteId] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [severity, setSeverity] = useState<string | null>("medium");
  const [summary, setSummary] = useState("");
  const ready = Boolean(athleteId && category && severity && summary.trim().length >= 10);
  const isDirty =
    athleteId !== null || category !== null || severity !== "medium" || summary.trim() !== "";

  const submit = () => {
    if (!ready) return;
    raise.mutate(
      {
        idempotencyKey: crypto.randomUUID(),
        athleteId: athleteId as Id<"athlete">,
        category: category as ConcernCategory,
        severity: severity as ConcernSeverity,
        summary: summary.trim(),
      },
      {
        onSuccess: () => {
          notify.success("Concern sent to the safeguarding lead", {
            description: "They'll follow it up. You won't see the case — that's by design.",
          });
          setAthleteId(null);
          setCategory(null);
          setSeverity("medium");
          setSummary("");
          layer.forceClose();
        },
        onError: (e) =>
          notify.danger("Couldn't send the concern", {
            description: e instanceof Error ? e.message : "Try again, or call the DSL.",
          }),
      },
    );
  };

  return (
    <ResourceDrawer
      primary={{
        label: "Send to the DSL",
        onPress: submit,
        isDisabled: !ready,
        isPending: raise.isPending,
      }}
      subtitle="Goes straight to the designated safeguarding lead."
      title="Raise a concern"
    >
      <OverlayForm
        className="space-y-4"
        id="raise-concern-form"
        isDirty={isDirty}
        onSubmit={submit}
      >
        <EntityCombobox
          isRequired
          isLoading={athletes.isPending}
          label="Athlete"
          options={(athletes.data ?? []).map((a) => ({
            id: a.athlete.id,
            label: fullName(a.athlete),
            description: a.teams.map((t) => t.name).join(", "),
          }))}
          placeholder="Search your athletes"
          value={athleteId}
          onChange={setAthleteId}
        />
        <EnumCombobox
          isRequired
          label="What is it about?"
          options={Object.entries(CONCERN_CATEGORIES).map(([id, label]) => ({ id, label }))}
          value={category}
          onChange={setCategory}
        />
        <EnumCombobox
          isRequired
          label="How urgent?"
          options={SEVERITIES}
          value={severity}
          onChange={setSeverity}
        />
        <TextField isRequired value={summary} onChange={setSummary}>
          <Label>What happened</Label>
          <TextArea placeholder="What you saw or were told, when, and who was there." rows={5} />
        </TextField>
        <p className="type-small text-muted">
          If a child is in immediate danger, call the emergency services first.
        </p>
      </OverlayForm>
    </ResourceDrawer>
  );
}
