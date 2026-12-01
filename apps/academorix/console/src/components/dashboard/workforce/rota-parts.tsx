import type {
  WorkforceOpenShift,
  WorkforcePlanFinding,
  WorkforcePlanSeverity,
  WorkforceShift,
} from "@academorix/api";
import {
  useAssignWorkforceShiftMutation,
  useCancelWorkforceShiftMutation,
} from "@academorix/api/react";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { AttentionChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { formatDate, formatTimeRange } from "../datetime";
import { OverlayForm, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EntityCombobox } from "../pickers";
import { ReasonDialog } from "../reason-dialog";
import { useStaffOptions } from "./kit";
import { FINDING_TEXT, holderOf } from "./rota-model";

/*
 * Shared parts of the duty rota screens (ACA-2485): the role word (the two cover roles the plan
 * check looks for are shown in the reader's language), a finding in words, a shift's state chips,
 * and the shift drawer that puts a person on a shift or cancels it. The server decides every
 * answer: who may be put on a shift (leave, availability, overlaps, venue reach) and whether a
 * write is allowed; a refusal comes back as a toast with the server's words.
 */

/** The role as people read it: the cover roles in the reader's language, the academy's words as written. */
export function useRoleLabel(): (role: string) => string {
  const t = useT();
  return (role: string) =>
    role === "first_aider"
      ? t("console.workforce.role.firstAider")
      : role === "safeguarding_lead"
        ? t("console.workforce.role.safeguardingLead")
        : role;
}

/** "Coach · 09:00–11:00 · Main pitch": a shift in one line, the role in the reader's words. */
export function useShiftLine(
  venues: ReadonlyMap<string, string>,
): (shift: Pick<WorkforceShift, "role" | "startsAt" | "endsAt" | "venueId">) => string {
  const roleLabel = useRoleLabel();
  return (s) =>
    [roleLabel(s.role), formatTimeRange(s.startsAt, s.endsAt), venues.get(s.venueId)]
      .filter(Boolean)
      .join(" · ");
}

export interface FindingContext {
  names: ReadonlyMap<string, string>;
  venues: ReadonlyMap<string, string>;
  shifts: ReadonlyMap<string, Pick<WorkforceShift, "startsAt" | "venueId">>;
  dayOf: (iso: string) => string;
}

/** A finding in words: who or where, and what is wrong; numbers are the server's. */
export function useFindingText(): (f: WorkforcePlanFinding, ctx: FindingContext) => string {
  const t = useT();
  return (f, ctx) => {
    const shift = f.shiftId ? ctx.shifts.get(f.shiftId) : undefined;
    const person = f.staffId
      ? (ctx.names.get(f.staffId) ?? t("console.workforce.someone"))
      : t("console.workforce.someone");
    const venue = shift
      ? (ctx.venues.get(shift.venueId) ?? t("console.workforce.unknownVenue"))
      : t("console.workforce.unknownVenue");
    const day = shift ? formatDate(ctx.dayOf(shift.startsAt)) : "";
    return t(FINDING_TEXT[f.kind], {
      person,
      venue,
      day,
      value: f.value ?? 0,
      limit: f.limit ?? 0,
    });
  };
}

/** A finding's weight: icon and word, never colour alone. */
export function SeverityChip({ severity }: { severity: WorkforcePlanSeverity }) {
  const t = useT();
  return severity === "block" ? (
    <AttentionChip label={t("console.workforce.plan.blocks")} status="blocked" />
  ) : (
    <AttentionChip label={t("console.workforce.plan.warns")} status="warning" />
  );
}

/** The draft tag (a kind, 4 px) and the state pill of a shift. */
export function ShiftChips({ shift }: { shift: Pick<WorkforceShift, "status" | "publishedAt"> }) {
  const t = useT();
  const status: { color: "danger" | "warning" | "success"; label: string } =
    shift.status === "cancelled"
      ? { color: "danger", label: t("console.workforce.rota.status.cancelled") }
      : shift.status === "open"
        ? { color: "warning", label: t("console.workforce.rota.status.open") }
        : { color: "success", label: t("console.workforce.rota.status.assigned") };
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {shift.publishedAt || shift.status === "cancelled" ? null : (
        <Chip className="rounded-control" size="sm" variant="tertiary">
          <Chip.Label>{t("console.workforce.rota.draft")}</Chip.Label>
        </Chip>
      )}
      <Chip color={status.color} size="sm" variant="soft">
        <Chip.Label>{status.label}</Chip.Label>
      </Chip>
    </span>
  );
}

const ASSIGN_FORM = "workforce-assign-shift";

/**
 * The shift drawer: who is on it, then (for a manager) put a person on it or cancel it. Assigning
 * someone else replaces who was there; the server refuses a person on leave, away or already on an
 * overlapping shift, and tells the people a published shift's change touches.
 */
export function ShiftDrawer({
  shift,
  venues,
  names,
  findings,
  findingContext,
  canManage,
}: {
  shift: WorkforceShift | WorkforceOpenShift;
  venues: ReadonlyMap<string, string>;
  names: ReadonlyMap<string, string>;
  findings: readonly WorkforcePlanFinding[];
  findingContext: FindingContext;
  canManage: boolean;
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const staff = useStaffOptions();
  const assign = useAssignWorkforceShiftMutation();
  const cancel = useCancelWorkforceShiftMutation();
  const line = useShiftLine(venues);
  const findingText = useFindingText();
  const holder = "assignments" in shift ? holderOf(shift) : null;
  const [staffId, setStaffId] = useState<string | null>(holder);
  const [cancelling, setCancelling] = useState(false);
  // When the drawer opened: a shift that has ended takes no one (the server refuses it too).
  const [openedAt] = useState(() => Date.now());
  const live = shift.status !== "cancelled" && Date.parse(shift.endsAt) > openedAt;
  const changed = staffId !== null && staffId !== holder;

  const save = () => {
    if (!staffId || !changed) return;
    assign.mutate(
      { id: shift.id, staffId },
      {
        onSuccess: () => {
          notify.success(
            t("console.workforce.shift.assigned", {
              name: names.get(staffId) ?? t("console.workforce.someone"),
            }),
          );
          layer.forceClose();
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <>
      <ResourceDrawer
        primary={
          canManage && live
            ? {
                label: holder
                  ? t("console.workforce.shift.reassign")
                  : t("console.workforce.shift.assign"),
                form: ASSIGN_FORM,
                isPending: assign.isPending,
                isDisabled: !changed || assign.isPending,
              }
            : undefined
        }
        secondary={
          canManage && live
            ? [
                {
                  label: t("console.workforce.shift.cancel"),
                  variant: "danger",
                  onPress: () => setCancelling(true),
                },
              ]
            : undefined
        }
        subtitle={formatDate(findingContext.dayOf(shift.startsAt))}
        title={line(shift)}
      >
        <OverlayForm className="space-y-5" id={ASSIGN_FORM} isDirty={changed} onSubmit={save}>
          <div className="flex flex-wrap items-center gap-2">
            <ShiftChips shift={shift} />
            {shift.offSite ? (
              <Chip className="rounded-control" size="sm" variant="tertiary">
                <Chip.Label>{t("console.workforce.shift.offSite")}</Chip.Label>
              </Chip>
            ) : null}
            {shift.remoteAllowed ? (
              <Chip className="rounded-control" size="sm" variant="tertiary">
                <Chip.Label>{t("console.workforce.shift.remote")}</Chip.Label>
              </Chip>
            ) : null}
          </div>
          <dl className="type-small grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted">{t("console.workforce.shift.who")}</dt>
            <dd>
              {holder
                ? (names.get(holder) ?? t("console.workforce.someone"))
                : t("console.workforce.rota.nobody")}
            </dd>
            {shift.note ? (
              <>
                <dt className="text-muted">{t("console.workforce.shift.note")}</dt>
                <dd className="break-words">{shift.note}</dd>
              </>
            ) : null}
          </dl>
          {findings.length > 0 ? (
            <section aria-labelledby="shift-findings" className="space-y-2">
              <h3 className="type-label" id="shift-findings">
                {t("console.workforce.plan.checksTitle")}
              </h3>
              <ul className="space-y-2">
                {findings.map((f, i) => (
                  <li
                    key={`${f.kind}:${f.staffId ?? ""}:${i}`}
                    className="space-y-1 rounded-surface border border-separator bg-surface p-3"
                  >
                    <SeverityChip severity={f.severity} />
                    <p className="type-small">{findingText(f, findingContext)}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {canManage && live ? (
            <EntityCombobox
              description={t("console.workforce.shift.assignHint")}
              emptyLabel={t("console.workforce.shift.noStaff")}
              isLoading={staff.isLoading}
              label={t("console.workforce.shift.person")}
              options={staff.options}
              value={staffId}
              onChange={setStaffId}
            />
          ) : null}
          {!live ? (
            <p className="type-small text-muted">
              {shift.status === "cancelled"
                ? t("console.workforce.shift.cancelledNote")
                : t("console.workforce.shift.endedNote")}
            </p>
          ) : null}
        </OverlayForm>
      </ResourceDrawer>
      <ReasonDialog
        body={t("console.workforce.shift.cancelBody")}
        confirmLabel={t("console.workforce.shift.cancelConfirm")}
        isOpen={cancelling}
        reasonHint={t("console.workforce.shift.cancelReasonHint")}
        reasonRequired={false}
        title={t("console.workforce.shift.cancelTitle")}
        onConfirm={(reason) =>
          cancel.mutateAsync({ id: shift.id, reason: reason.trim() || null }).then(() => {
            notify.success(t("console.workforce.shift.cancelled"));
            layer.forceClose();
          })
        }
        onOpenChange={setCancelling}
      />
    </>
  );
}

/** A small "Fix" press on a finding row: opens the shift it is about. */
export function OpenShiftButton({ onPress, label }: { onPress: () => void; label: string }) {
  const t = useT();
  return (
    <Button aria-label={label} size="sm" variant="secondary" onPress={onPress}>
      {t("console.workforce.plan.viewShift")}
    </Button>
  );
}
