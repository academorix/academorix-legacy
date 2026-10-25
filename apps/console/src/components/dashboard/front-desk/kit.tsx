import { formatTime } from "../format";
import type { ReceptionSession, VisitorView } from "@academorix/api";
import { useEffectiveSettings } from "@academorix/api/react";
import {
  APPROVAL_KINDS,
  ARRIVAL_STATE_LABELS,
  deskBranches,
  deskBranchShown,
  VISITOR_FLAG_LABELS,
  type ApprovalKind,
  type ArrivalState,
  type VisitorFlag,
} from "@academorix/domain";
import { roleCan, type AcademorixPermission } from "@academorix/iam";
import {
  ArrowRightFromSquare,
  Check,
  CircleCheck,
  Clock,
  Person,
  ShieldExclamation,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useScopeLabel } from "@academorix/tenancy";
import { useMemo, useState } from "react";

import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

import { ALL, EnumCombobox } from "../pickers";

/*
 * Front desk (M9) shared bits: the permission hook (iam over the console role — the server
 * re-checks every call), arrival / visitor / approval pills. Status is soft chip + icon +
 * word, never colour alone; "success" renders in the brand's status teal.
 */

export interface DeskAllowed {
  can: boolean;
  reason: string;
}

/** Catalog suffix of the "Your role can't …" reason per permission. */
const VERB: Partial<Record<AcademorixPermission, string>> = {
  "reception.use": "receptionUse",
  "reception.checkin": "receptionCheckin",
  "visitors.manage": "visitorsManage",
  "approvals.view": "approvalsView",
  "orders.manage": "ordersManage",
  "leads.manage": "leadsManage",
};

export function useDeskCan(permission: AcademorixPermission): DeskAllowed {
  const t = useT();
  const { me } = useConsoleSession();
  const can = roleCan(me?.consoleRole ?? null, permission);
  const verb = VERB[permission] ?? "other";
  return {
    can,
    reason: can
      ? ""
      : t.dynamic(
          `console.rest.frontDesk.cannot.${verb}`,
          t("console.rest.frontDesk.cannot.other"),
        ),
  };
}

type Tone = "default" | "accent" | "success" | "warning" | "danger";

const ARRIVAL_TONE: Record<ArrivalState, { tone: Tone; icon: typeof Check }> = {
  expected: { tone: "default", icon: Clock },
  // rtl-mirrored: ArrivalPill flips the exit arrow
  not_coming: { tone: "default", icon: ArrowRightFromSquare },
  arrived: { tone: "accent", icon: Person },
  checked_in: { tone: "success", icon: CircleCheck },
  in_session: { tone: "success", icon: CircleCheck },
  done: { tone: "warning", icon: Clock },
  picked_up: { tone: "default", icon: Check },
};

export function ArrivalPill({ state }: { state: ArrivalState }) {
  const { tone, icon: I } = ARRIVAL_TONE[state];
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className={state === "not_coming" ? "size-3 rtl:-scale-x-100" : "size-3"} />
      <Chip.Label>{ARRIVAL_STATE_LABELS[state]}</Chip.Label>
    </Chip>
  );
}

export function VisitorFlagPill({ flag }: { flag: VisitorFlag }) {
  const danger = flag === "unescorted_with_minors";
  return (
    <Chip color={danger ? "danger" : "warning"} size="sm" variant="soft">
      {danger ? (
        <ShieldExclamation aria-hidden className="size-3" />
      ) : (
        <TriangleExclamation aria-hidden className="size-3" />
      )}
      <Chip.Label>{VISITOR_FLAG_LABELS[flag]}</Chip.Label>
    </Chip>
  );
}

export function VisitorStatusPill({ v }: { v: Pick<VisitorView, "outAt" | "redactedAt"> }) {
  const t = useT();
  if (v.redactedAt)
    return (
      <Chip size="sm" variant="soft">
        <Chip.Label>{t("console.rest.frontDesk.redacted")}</Chip.Label>
      </Chip>
    );
  return v.outAt ? (
    <Chip size="sm" variant="soft">
      <ArrowRightFromSquare aria-hidden className="size-3 rtl:-scale-x-100" />
      <Chip.Label>{t("console.rest.frontDesk.signedOut")}</Chip.Label>
    </Chip>
  ) : (
    <Chip color="success" size="sm" variant="soft">
      <CircleCheck aria-hidden className="size-3" />
      <Chip.Label>{t("console.rest.frontDesk.onSite")}</Chip.Label>
    </Chip>
  );
}

export function ApprovalKindChip({ kind }: { kind: ApprovalKind }) {
  return (
    <Chip size="sm" variant="soft">
      <Chip.Label>{APPROVAL_KINDS[kind].label}</Chip.Label>
    </Chip>
  );
}

export const timeOf = formatTime;

// --- branch filter (spec 057 V.28) ----------------------------------------------------------

/**
 * The board's branch filter: opens on the member's `frontDesk.defaultBranch` (else the first
 * branch on the board) until they pick one; `null` = every branch.
 */
export function useDeskBranch(sessions: readonly ReceptionSession[]) {
  const preferred = useEffectiveSettings("user").data?.entries.find(
    (e) => e.key === "frontDesk.defaultBranch",
  )?.value;
  const branches = useMemo(() => deskBranches(sessions), [sessions]);
  // undefined = not picked yet (follow the default); null = all branches.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const branch = deskBranchShown(branches, picked, preferred);
  const shown = branch ? sessions.filter((s) => s.branchId === branch) : sessions;
  return { branches, branch, setBranch: setPicked, sessions: shown };
}

export function DeskBranchFilter({
  desk,
}: {
  desk: Pick<ReturnType<typeof useDeskBranch>, "branches" | "branch" | "setBranch">;
}) {
  const t = useT();
  const level = useScopeLabel();
  if (desk.branches.length < 2) return null;
  return (
    <div className="w-56">
      <EnumCombobox
        allLabel={t("console.rest.reception.branchAll")}
        label={level("branch")}
        options={desk.branches.map((b) => ({ id: b.id, label: b.name }))}
        value={desk.branch}
        onChange={(id) => desk.setBranch(!id || id === ALL ? null : id)}
      />
    </div>
  );
}
