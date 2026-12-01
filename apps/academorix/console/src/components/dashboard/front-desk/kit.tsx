import { formatTime } from "../format";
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
  EyeSlash,
  Person,
  ShieldExclamation,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { StatusChip } from "@/components/platform/status";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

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

/**
 * Who may open the arrivals board: the desk (`reception.use`) or a head coach, who holds
 * `reception.checkin` on their own teams. `desk` is true only for the desk: the walk-in search
 * (every athlete and guardian), the check-in station, visitors and the idle sign-out are the
 * desk's. The server decides what the board holds for a head coach (`canSeeSession`, ACA-2207).
 */
export function useBoardAccess(): DeskAllowed & { desk: boolean } {
  const desk = useDeskCan("reception.use");
  const checkIn = useDeskCan("reception.checkin");
  return { can: desk.can || checkIn.can, reason: desk.can ? "" : checkIn.reason, desk: desk.can };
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

export function ArrivalPill({ state, label }: { state: ArrivalState; label?: string }) {
  const { tone, icon: I } = ARRIVAL_TONE[state];
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className={state === "not_coming" ? "size-3 rtl:-scale-x-100" : "size-3"} />
      <Chip.Label>{label ?? ARRIVAL_STATE_LABELS[state]}</Chip.Label>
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
      <StatusChip icon={EyeSlash} label={t("console.rest.frontDesk.redacted")} tone="default" />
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
