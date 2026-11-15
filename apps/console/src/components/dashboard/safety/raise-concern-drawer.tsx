import { notify } from "@/components/platform/notify";
import { useAdminAthletes, useRaiseConcern } from "@academorix/api/react";
import {
  CONCERN_CATEGORIES,
  fullName,
  type ConcernCategory,
  type ConcernSeverity,
  type Id,
} from "@academorix/domain";
import { Label, TextArea, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { useT } from "@/lib/i18n";

import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EntityCombobox, EnumCombobox } from "../pickers";
import { useSafetyLabels } from "./kit";

/*
 * "Raise a concern" for staff who can't read safeguarding cases (coaches): the concern goes
 * to the DSL rota; the person who raised it can't read the case back (by design).
 */

const SEVERITY_IDS: readonly ConcernSeverity[] = ["low", "medium", "high", "immediate_risk"];

export function RaiseConcernDrawer({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.care.safety.raiseConcern.title")}
      isOpen={isOpen}
      size="md"
      onOpenChange={onOpenChange}
    >
      <RaiseConcernForm />
    </OverlaySheet>
  );
}

/** Lives inside the sheet's layer, so a half-written concern asks before it is discarded. */
function RaiseConcernForm() {
  const layer = useOverlayLayer();
  const t = useT();
  const labels = useSafetyLabels();
  const severities = useMemo(
    () =>
      SEVERITY_IDS.map((id) => ({
        id,
        label: {
          low: t("console.care.safety.raiseConcern.severityLow"),
          medium: t("console.care.safety.raiseConcern.severityMedium"),
          high: t("console.care.safety.raiseConcern.severityHigh"),
          immediate_risk: t("console.care.safety.raiseConcern.severityImmediate"),
        }[id],
      })),
    [t],
  );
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
        onSuccess: (r) => {
          // Truthful receipt: with nobody on the safeguarding lead rota the concern has no reader
          // yet (the server's `noLead`); say so, whether the owner was told, and the emergency line.
          if (r.noLead)
            notify.warning(t("console.care.safety.raiseConcern.sentNoLead"), {
              description: r.ownerTold
                ? t("console.care.safety.raiseConcern.sentNoLeadOwnerTold")
                : t("console.care.safety.raiseConcern.sentNoLeadOwnerNotTold"),
            });
          else
            notify.success(t("console.care.safety.raiseConcern.sent"), {
              description: t("console.care.safety.raiseConcern.sentDescription"),
            });
          setAthleteId(null);
          setCategory(null);
          setSeverity("medium");
          setSummary("");
          layer.forceClose();
        },
        onError: (e) =>
          notify.danger(t("console.care.safety.raiseConcern.failed"), {
            description:
              e instanceof Error ? e.message : t("console.care.safety.raiseConcern.failedHint"),
          }),
      },
    );
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.care.safety.raiseConcern.send"),
        onPress: submit,
        isDisabled: !ready,
        isPending: raise.isPending,
      }}
      subtitle={t("console.care.safety.raiseConcern.subtitle")}
      title={t("console.care.safety.raiseConcern.title")}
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
          label={t("console.care.safety.raiseConcern.athlete")}
          options={(athletes.data ?? []).map((a) => ({
            id: a.athlete.id,
            label: fullName(a.athlete),
            description: a.teams.map((team) => team.name).join(", "),
          }))}
          placeholder={t("console.care.safety.raiseConcern.searchAthletes")}
          value={athleteId}
          onChange={setAthleteId}
        />
        <EnumCombobox
          isRequired
          label={t("console.care.safety.raiseConcern.category")}
          options={(Object.keys(CONCERN_CATEGORIES) as ConcernCategory[]).map((id) => ({
            id,
            label: labels.concernCategory(id),
          }))}
          value={category}
          onChange={setCategory}
        />
        <EnumCombobox
          isRequired
          label={t("console.care.safety.raiseConcern.urgency")}
          options={severities}
          value={severity}
          onChange={setSeverity}
        />
        <TextField isRequired value={summary} onChange={setSummary}>
          <Label>{t("console.care.safety.raiseConcern.whatHappened")}</Label>
          <TextArea
            placeholder={t("console.care.safety.raiseConcern.whatHappenedPlaceholder")}
            rows={5}
          />
        </TextField>
        <p className="type-small text-muted">
          {t("console.care.safety.raiseConcern.immediateDanger")}
        </p>
      </OverlayForm>
    </ResourceDrawer>
  );
}
