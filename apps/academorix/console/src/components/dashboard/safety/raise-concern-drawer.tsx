import { isApiError } from "@academorix/api";
import { useAdminAthletes, useRaiseConcern } from "@academorix/api/react";
import {
  CONCERN_CATEGORIES,
  fullName,
  type ConcernCategory,
  type ConcernSeverity,
  type Id,
} from "@academorix/domain";
import {
  RAISE_CONCERN_DEFAULTS,
  raiseConcernForm,
  type RaiseConcernContext,
} from "@academorix/forms/schemas";
import { useMemo } from "react";

import { SchemaForm, type FieldBindings } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { useSafetyLabels } from "./kit";

/*
 * "Raise a concern" for staff who can't read safeguarding cases (coaches): the concern goes
 * to the DSL rota; the person who raised it can't read the case back (by design). Rendered by
 * SchemaForm from `raiseConcernForm` (ACA-166): the same four fields, the same `useRaiseConcern`
 * write and the same receipts.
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
  const athletes = useAdminAthletes();
  const raise = useRaiseConcern();

  const form = useMemo(
    () =>
      raiseConcernForm({
        athlete: t("console.care.safety.raiseConcern.athlete"),
        athletePlaceholder: t("console.care.safety.raiseConcern.searchAthletes"),
        category: t("console.care.safety.raiseConcern.category"),
        urgency: t("console.care.safety.raiseConcern.urgency"),
        whatHappened: t("console.care.safety.raiseConcern.whatHappened"),
        whatHappenedPlaceholder: t("console.care.safety.raiseConcern.whatHappenedPlaceholder"),
        athleteRequired: t("console.care.safety.raiseConcern.athleteRequired"),
        categoryRequired: t("console.care.safety.raiseConcern.categoryRequired"),
        urgencyRequired: t("console.care.safety.raiseConcern.urgencyRequired"),
        summaryTooShort: t("console.care.safety.raiseConcern.summaryTooShort"),
      }),
    [t],
  );

  const athleteOptions = useMemo(
    () =>
      (athletes.data ?? []).map((a) => ({
        id: a.athlete.id,
        label: fullName(a.athlete),
        description: a.teams.map((team) => team.name).join(", "),
      })),
    [athletes.data],
  );

  const ctx = useMemo<RaiseConcernContext>(
    () => ({
      athletes: athleteOptions,
      categories: (Object.keys(CONCERN_CATEGORIES) as ConcernCategory[]).map((id) => ({
        id,
        label: labels.concernCategory(id),
      })),
      urgencies: SEVERITY_IDS.map((id) => ({
        id,
        label: {
          low: t("console.care.safety.raiseConcern.severityLow"),
          medium: t("console.care.safety.raiseConcern.severityMedium"),
          high: t("console.care.safety.raiseConcern.severityHigh"),
          immediate_risk: t("console.care.safety.raiseConcern.severityImmediate"),
        }[id],
      })),
    }),
    [athleteOptions, labels, t],
  );

  // The athlete is a record: the console's searchable picker over the caller's athletes.
  const bindings = useMemo<FieldBindings>(
    () => ({
      athleteId: { as: "entity", options: athleteOptions, isLoading: athletes.isPending },
    }),
    [athleteOptions, athletes.isPending],
  );

  return (
    <ResourceDrawer
      hideCancel
      subtitle={t("console.care.safety.raiseConcern.subtitle")}
      title={t("console.care.safety.raiseConcern.title")}
    >
      <div className="space-y-4">
        {/* The emergency line comes before the form: danger now means the emergency services first. */}
        <p className="type-small text-muted">
          {t("console.care.safety.raiseConcern.immediateDanger")}
        </p>
        <SchemaForm
          bindings={bindings}
          ctx={ctx}
          defaultValues={RAISE_CONCERN_DEFAULTS}
          form={form}
          id="raise-concern-form"
          submitLabel={t("console.care.safety.raiseConcern.send")}
          title={t("console.care.safety.raiseConcern.title")}
          onCancel={() => layer.forceClose()}
          onDone={(result) => {
            const r = result as { noLead?: boolean; ownerTold?: boolean };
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
            layer.forceClose();
          }}
          onSubmit={async (v) => {
            try {
              return await raise.mutateAsync({
                idempotencyKey: crypto.randomUUID(),
                athleteId: v.athleteId as Id<"athlete">,
                category: v.category as ConcernCategory,
                severity: v.severity as ConcernSeverity,
                summary: v.summary,
              });
            } catch (e) {
              // Field errors land on the inputs; anything else keeps this form's own words.
              if (isApiError(e, "invalid_argument") && e.details.length) throw e;
              notify.danger(t("console.care.safety.raiseConcern.failed"), {
                description:
                  e instanceof Error ? e.message : t("console.care.safety.raiseConcern.failedHint"),
              });
              // Already said: SchemaForm stays quiet for a "cancelled" refusal.
              throw Object.assign(new Error("cancelled"), { code: "cancelled" });
            }
          }}
        />
      </div>
    </ResourceDrawer>
  );
}
