import type { VisitorView } from "@academorix/api";
import {
  APPROVAL_KINDS,
  ARRIVAL_STATE_LABELS,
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

import { useConsoleSession } from "@/lib/console-session";

/*
 * Front desk (M9) shared bits: the permission hook (iam over the console role — the server
 * re-checks every call), arrival / visitor / approval pills. Status is soft chip + icon +
 * word, never colour alone; "success" renders in the brand's status teal.
 */

export interface DeskAllowed {
  can: boolean;
  reason: string;
}

const VERB: Partial<Record<AcademorixPermission, string>> = {
  "reception.use": "use the front desk",
  "reception.checkin": "check athletes in",
  "visitors.manage": "log visitors or sell day passes",
  "approvals.view": "see the approvals inbox",
  "orders.manage": "take payments",
  "leads.manage": "register leads",
};

export function useDeskCan(permission: AcademorixPermission): DeskAllowed {
  const { me } = useConsoleSession();
  const can = roleCan(me?.consoleRole ?? null, permission);
  return { can, reason: can ? "" : `Your role can't ${VERB[permission] ?? "do this"}.` };
}

type Tone = "default" | "accent" | "success" | "warning" | "danger";

const ARRIVAL_TONE: Record<ArrivalState, { tone: Tone; icon: typeof Check }> = {
  expected: { tone: "default", icon: Clock },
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
      <I aria-hidden className="size-3" />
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
  if (v.redactedAt)
    return (
      <Chip size="sm" variant="soft">
        <Chip.Label>Redacted</Chip.Label>
      </Chip>
    );
  return v.outAt ? (
    <Chip size="sm" variant="soft">
      <ArrowRightFromSquare aria-hidden className="size-3 rtl:-scale-x-100" />
      <Chip.Label>Signed out</Chip.Label>
    </Chip>
  ) : (
    <Chip color="success" size="sm" variant="soft">
      <CircleCheck aria-hidden className="size-3" />
      <Chip.Label>On site</Chip.Label>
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

export const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
