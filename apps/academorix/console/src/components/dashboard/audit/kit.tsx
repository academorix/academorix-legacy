import type { AuditChainStatus, AuditEventView } from "@academorix/api";
import {
  AUDIT_ACTIONS,
  AUDIT_TARGET_LABELS,
  CHAIN_BREAK_LABELS,
  FIELD_CLASS_LABELS,
  MASK,
  type AuditValue,
} from "@academorix/audit";
import { recordTypeOf } from "@academorix/domain";
import { EyeSlash, ShieldCheck, ShieldExclamation } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";

type Translate = ReturnType<typeof useT>;

import { formatShortDate, formatTime } from "../format";
import { formatAuditMoney } from "./audit-money";

/*
 * Shared audit presentation: labels, value formatting, the chain-verified badge and
 * the redaction marker. Values arrive already redacted by the server; this file never
 * decides what a reader may see.
 */

export const actionLabel = (e: Pick<AuditEventView, "action">) =>
  AUDIT_ACTIONS[e.action]?.label ?? e.action;

export const targetLabel = (e: Pick<AuditEventView, "target">) =>
  `${AUDIT_TARGET_LABELS[e.target.type] ?? e.target.type}${e.target.label ? ` · ${e.target.label}` : ""}`;

/**
 * The record an event is about (its target, else the record it hangs off), when it has a display
 * id. A user id is a record only where the event names a guardian: a member, an invite or a role
 * change points at a user too, and none of those is a Guardian 360. A composite id (a guardian
 * link's `ath_…:usr_…`) is no record id, so such an event falls through to its parent.
 */
export const auditRecordId = (e: Pick<AuditEventView, "target">): string | null => {
  for (const ref of [e.target, e.target.parent]) {
    if (!ref?.id || !/^[a-z0-9]+_[A-Za-z0-9]+$/.test(ref.id)) continue;
    const type = recordTypeOf(ref.id);
    if (!type || (type === "guardian" && ref.type !== "guardian")) continue;
    return ref.id;
  }
  return null;
};

export const roleLabel = (t: Translate, role: string) =>
  role === "system"
    ? t("console.finance.audit.role.system")
    : t.dynamic(
        `console.shell.role.${role}`,
        role.charAt(0).toUpperCase() + role.slice(1).replace(/_/g, " "),
      );

export const formatWhen = (iso: string) =>
  `${formatShortDate(iso.slice(0, 10))} · ${formatTime(iso)}`;

/** "address.city" → "Address › city". */
export const fieldLabel = (path: string) =>
  path
    .split(".")
    .map((s, i) => {
      const words = s
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/_/g, " ")
        .toLowerCase();
      return i === 0 ? words.charAt(0).toUpperCase() + words.slice(1) : words;
    })
    .join(" › ");

export function formatAuditValue(t: Translate, v: AuditValue | undefined): string {
  if (v === undefined) return "—";
  if (v === null) return t("console.finance.audit.value.empty");
  if (v === MASK) return MASK;
  if (typeof v === "boolean")
    return v ? t("console.finance.audit.value.yes") : t("console.finance.audit.value.no");
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v))
    return v.length
      ? v.map((x) => formatAuditValue(t, x)).join(", ")
      : t("console.finance.audit.value.none");
  // Money-shaped objects read as money; anything else as compact JSON.
  const o = v as Record<string, AuditValue>;
  if (typeof o.amountMinor === "number" && typeof o.currency === "string")
    return formatAuditMoney(o.amountMinor, o.currency);
  if (typeof o.name === "string") return o.name;
  return JSON.stringify(v);
}

export function ChainBadge({ chain }: { chain: AuditChainStatus | undefined }) {
  const t = useT();
  if (!chain) return null;
  if (chain.ok)
    return (
      <span
        title={t("console.finance.audit.chain.tooltip", {
          count: chain.count,
          head: chain.headHash ?? "—",
          time: formatTime(chain.checkedAt),
        })}
      >
        <Chip color="success" size="sm" variant="soft">
          <ShieldCheck aria-hidden className="size-3" />
          <Chip.Label>
            {t("console.finance.audit.chain.verified", { count: chain.count })}
          </Chip.Label>
        </Chip>
      </span>
    );
  return (
    <Chip color="danger" size="sm" variant="soft">
      <ShieldExclamation aria-hidden className="size-3" />
      <Chip.Label>
        {t("console.finance.audit.chain.broken", { seq: chain.broken?.seq })}
        {chain.broken ? ` — ${CHAIN_BREAK_LABELS[chain.broken.reason]}` : ""}
      </Chip.Label>
    </Chip>
  );
}

export function RedactedChip({ e }: { e: Pick<AuditEventView, "redacted" | "revealable"> }) {
  const t = useT();
  if (!e.redacted || !e.revealable) return null;
  return (
    <Chip size="sm" variant="soft">
      <EyeSlash aria-hidden className="size-3" />
      <Chip.Label>
        {t("console.finance.audit.redacted", { kind: FIELD_CLASS_LABELS[e.revealable] })}
      </Chip.Label>
    </Chip>
  );
}

/** "3 fields" / "Adam › level 2 → 3" — a one-line summary for lists. */
export function changeSummary(t: Translate, e: AuditEventView): string {
  if (e.changes.length === 0) return e.reason && !e.reasonMasked ? e.reason : "—";
  if (e.changes.length === 1) {
    const c = e.changes[0]!;
    const structured = (v: unknown) => typeof v === "object" && v !== null;
    return c.masked || structured(c.before) || structured(c.after)
      ? t("console.finance.audit.summary.changed", { field: fieldLabel(c.field) })
      : `${fieldLabel(c.field)}: ${formatAuditValue(t, c.before)} → ${formatAuditValue(t, c.after)}`;
  }
  return t("console.finance.audit.summary.fields", {
    count: e.changes.length,
    fields: `${e.changes
      .slice(0, 3)
      .map((c) => fieldLabel(c.field))
      .join(", ")}${e.changes.length > 3 ? "…" : ""}`,
  });
}
