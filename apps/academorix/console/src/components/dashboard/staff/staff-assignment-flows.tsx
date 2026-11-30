import { notify } from "@/components/platform/notify";
import {
  useAdminStaff,
  useAdminStructure,
  useAssignStaff,
  useRequestStaffTransfer,
  useStaffAssignments,
} from "@academorix/api/react";
import type { Id, StaffAssignmentRole } from "@academorix/domain";
import { STAFF_ASSIGNMENT_ROLES } from "@academorix/domain";
import { useMemo } from "react";
import { useParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { today } from "../athletes/register-flow";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { useStaffLabels } from "./staff-labels";
import { staffListPath, staffProfilePath } from "./staff-paths";

/*
 * Staff / Coaches → Assign to a branch and Transfer (`/people/staff/:id/assign`, `…/transfer`,
 * and the same under `/people/coaches`): step drawers over the 360 profile. A first assignment is
 * one step; a transfer to another branch is where → when → review. Both are requests: the
 * server decides who may make them, and a transfer is then approved or declined from the
 * Branches tab (`staff-assignments-tab.tsx`). The staff member is told once a transfer is
 * approved, which the review says before it is sent.
 */

const asRole = (v: string): StaffAssignmentRole =>
  STAFF_ASSIGNMENT_ROLES.find((x) => x === v) ?? "coach";

interface AssignValues extends Record<string, unknown> {
  idempotencyKey: string;
  branchScopeId: string | null;
  role: string;
  date: string | null;
  reason: string;
}

interface AssignData {
  branches: readonly { id: string; label: string }[];
  /** The current branch, left out of a transfer's choices. */
  currentBranchId: string | null;
  currentRole: StaffAssignmentRole | null;
  currentFrom: string | null;
}

function useAssignData(staffId: Id<"staff"> | null) {
  const structure = useAdminStructure();
  const assignments = useStaffAssignments(staffId ? { staffId } : null);
  const data: AssignData | undefined = useMemo(
    () =>
      structure.data && assignments.data
        ? {
            branches: structure.data.organizations
              .flatMap((o) => o.branches)
              .map((b) => ({ id: b.branch.scopeId as string, label: b.branch.name }))
              .sort((a, b) => a.label.localeCompare(b.label)),
            currentBranchId: assignments.data.current?.branchScopeId ?? null,
            currentRole: assignments.data.current?.role ?? null,
            currentFrom: assignments.data.current?.effectiveFrom ?? null,
          }
        : undefined,
    [structure.data, assignments.data],
  );
  return data;
}

function useBase(coaches: boolean) {
  const { id } = useParams();
  return { id, base: id ? staffProfilePath(id, coaches) : staffListPath(coaches) };
}

function useFlowLabels() {
  const t = useT();
  const l = useStaffLabels();
  return {
    roleOptions: STAFF_ASSIGNMENT_ROLES.map((x) => ({ id: x as string, label: l.title(x) })),
    t,
  };
}

export function StaffAssignRoute({ coaches = false }: { coaches?: boolean }) {
  const { t, roleOptions } = useFlowLabels();
  const { id, base } = useBase(coaches);
  const staffId = (id ?? null) as Id<"staff"> | null;
  const staff = useAdminStaff();
  const row = staff.data?.find((r) => r.staff.id === id);
  const data = useAssignData(staffId);
  const assign = useAssignStaff();
  const flow = defineCreateFlow<AssignValues, AssignData>({
    id: "m8.staff.assign",
    resource: "branches",
    tier: "drawer",
    module: "M8",
    title: t("console.staff.assignments.assign.title"),
    description: t("console.staff.assignments.assign.description"),
    submitLabel: t("console.staff.assignments.assign.submit"),
    review: false,
    draft: false,
    initialValues: () => ({
      idempotencyKey: crypto.randomUUID(),
      branchScopeId: null,
      role: row?.staff.title ?? "coach",
      date: today(),
      reason: "",
    }),
    steps: [
      {
        id: "branch",
        title: t("console.staff.assignments.assign.step"),
        fields: (d) => [
          {
            name: "branchScopeId",
            label: t("console.staff.assignments.branch"),
            kind: "select",
            required: true,
            wide: true,
            options: d.branches,
          },
          {
            name: "role",
            label: t("console.staff.assignments.role"),
            kind: "select",
            required: true,
            options: roleOptions,
          },
          {
            name: "date",
            label: t("console.staff.assignments.from"),
            kind: "date",
            required: true,
          },
        ],
        validate: (v): Record<string, string> => ({
          ...(v.branchScopeId
            ? {}
            : { branchScopeId: t("console.staff.assignments.branchRequired") }),
          ...(v.date ? {} : { date: t("console.staff.assignments.dateRequired") }),
        }),
      },
    ],
  });
  return (
    <CreateFlow
      data={data}
      flow={flow}
      prev={base}
      recordKey={id}
      subtitle={row?.staff.displayName}
      onSubmit={async (v) => {
        if (!staffId) return;
        await assign.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          staffId,
          branchScopeId: v.branchScopeId as Id<"scope">,
          role: asRole(v.role),
          effectiveFrom: v.date as string,
        });
        notify.success(t("console.staff.assignments.assign.done"));
        return { to: base };
      }}
    />
  );
}

export function StaffTransferRoute({ coaches = false }: { coaches?: boolean }) {
  const { t, roleOptions } = useFlowLabels();
  const { id, base } = useBase(coaches);
  const staffId = (id ?? null) as Id<"staff"> | null;
  const staff = useAdminStaff();
  const row = staff.data?.find((r) => r.staff.id === id);
  const data = useAssignData(staffId);
  const request = useRequestStaffTransfer();
  const name = row?.staff.displayName ?? "";
  const flow = defineCreateFlow<AssignValues, AssignData>({
    id: "m8.staff.transfer",
    resource: "branches",
    tier: "drawer",
    module: "M8",
    title: t("console.staff.assignments.transfer.title"),
    description: t("console.staff.assignments.transfer.description"),
    submitLabel: t("console.staff.assignments.transfer.submit"),
    review: true,
    initialValues: (d) => ({
      idempotencyKey: crypto.randomUUID(),
      branchScopeId: null,
      role: d.currentRole ?? row?.staff.title ?? "coach",
      date: null,
      reason: "",
    }),
    steps: [
      {
        id: "to",
        title: t("console.staff.assignments.transfer.to"),
        description: t("console.staff.assignments.transfer.toHint"),
        fields: (d) => [
          {
            name: "branchScopeId",
            label: t("console.staff.assignments.transfer.newBranch"),
            kind: "select",
            required: true,
            wide: true,
            options: d.branches.filter((b) => b.id !== d.currentBranchId),
          },
          {
            name: "role",
            label: t("console.staff.assignments.role"),
            kind: "select",
            required: true,
            options: roleOptions,
          },
        ],
        validate: (v): Record<string, string> =>
          v.branchScopeId ? {} : { branchScopeId: t("console.staff.assignments.branchRequired") },
      },
      {
        id: "when",
        title: t("console.staff.assignments.transfer.when"),
        description: t("console.staff.assignments.transfer.whenHint", { name }),
        fields: () => [
          {
            name: "date",
            label: t("console.staff.assignments.transfer.effectiveOn"),
            kind: "date",
            required: true,
            description: t("console.staff.assignments.transfer.effectiveOnHint"),
          },
          {
            name: "reason",
            label: t("console.staff.assignments.transfer.reason"),
            kind: "textarea",
            required: true,
            wide: true,
          },
        ],
        validate: (v, d): Record<string, string> => ({
          ...(!v.date
            ? { date: t("console.staff.assignments.dateRequired") }
            : v.date < today()
              ? { date: t("console.staff.assignments.transfer.datePast") }
              : d.currentFrom && v.date <= d.currentFrom
                ? { date: t("console.staff.assignments.transfer.dateBeforeStart") }
                : {}),
          ...(!v.reason.trim()
            ? { reason: t("console.staff.assignments.transfer.reasonRequired") }
            : v.reason.trim().length > 200
              ? { reason: t("console.staff.assignments.transfer.reasonLong") }
              : {}),
        }),
        summarize: (v, d) => [
          {
            label: t("console.staff.assignments.transfer.newBranch"),
            value: d.branches.find((b) => b.id === v.branchScopeId)?.label ?? "",
          },
          {
            label: t("console.staff.assignments.transfer.effectiveOn"),
            value: v.date ? formatDate(v.date) : "",
          },
          { label: t("console.staff.assignments.transfer.told"), value: name },
        ],
      },
    ],
  });
  return (
    <CreateFlow
      data={data}
      flow={flow}
      prev={base}
      recordKey={id}
      subtitle={name || undefined}
      onSubmit={async (v) => {
        if (!staffId) return;
        await request.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          staffId,
          toBranchScopeId: v.branchScopeId as Id<"scope">,
          role: asRole(v.role),
          effectiveOn: v.date as string,
          reason: v.reason.trim(),
        });
        notify.success(t("console.staff.assignments.transfer.requested"));
        return { to: base };
      }}
    />
  );
}
