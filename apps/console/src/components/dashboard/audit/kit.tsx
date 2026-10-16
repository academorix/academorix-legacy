import type { AuditChainStatus, AuditEventView } from "@academorix/api";
import { useRecordRef } from "@academorix/api/react";
import {
  AUDIT_ACTIONS,
  AUDIT_TARGET_LABELS,
  CHAIN_BREAK_LABELS,
  FIELD_CLASS_LABELS,
  MASK,
  type AuditTargetType,
  type AuditValue,
} from "@academorix/audit";
import { recordTypeOf } from "@academorix/domain";
import { EyeSlash, ShieldCheck, ShieldExclamation } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

import { useT } from "@/lib/i18n";

type Translate = ReturnType<typeof useT>;

import { formatShortDate, formatTime } from "../format";

/*
 * Shared audit presentation: labels, value formatting, the chain-verified badge and
 * the redaction marker. Values arrive already redacted by the server; this file never
 * decides what a reader may see.
 */

export const actionLabel = (e: Pick<AuditEventView, "action">) =>
  AUDIT_ACTIONS[e.action]?.label ?? e.action;

/** "recurring_expense" → "Recurring expense": a record type with no catalogue label still reads as words. */
const humaniseType = (type: string) => {
  const words = type.replace(/[_-]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const targetTypeLabel = (type: string) =>
  AUDIT_TARGET_LABELS[type as AuditTargetType] ?? humaniseType(type);

/** A public id ("inv_01HX…", "ath_k3j…") is a key, never a name. */
const looksLikeRawId = (v: string) => /^[a-z]{2,8}_[A-Za-z0-9]{6,}$/.test(v.trim());

/** What the record is called ("Adam Haddad", "INV-1042"); null when the event carries no usable name. */
export const targetName = (e: Pick<AuditEventView, "target">): string | null => {
  const label = e.target.label?.trim();
  return label && !looksLikeRawId(label) ? label : null;
};

export const targetLabel = (e: Pick<AuditEventView, "target">) => {
  const name = targetName(e);
  return `${targetTypeLabel(e.target.type)}${name ? ` · ${name}` : ""}`;
};

/** The record an event is about (its target, else the record it hangs off), when it has a display id. */
export const auditRecordId = (e: Pick<AuditEventView, "target">): string | null =>
  [e.target.id, e.target.parent?.id].find((id) => !!id && recordTypeOf(id) !== null) ?? null;

/**
 * The "Record" cell: the record's name over its type. With no name on the event the record's
 * display id (ATH-000123) stands in when it has one; the raw public id is never shown.
 */
export function AuditRecordCell({ e }: { e: Pick<AuditEventView, "target"> }) {
  const name = targetName(e);
  const ref = useRecordRef(name ? null : auditRecordId(e));
  const type = targetTypeLabel(e.target.type);
  const display = name ?? ref.data?.displayId ?? null;
  return (
    <span>
      <span className="block font-semibold" dir={name ? undefined : "ltr"}>
        {display ?? type}
      </span>
      {display ? <span className="type-small block text-muted">{type}</span> : null}
    </span>
  );
}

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
    return `${(o.amountMinor / 100).toFixed(2)} ${o.currency}`;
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
    return c.masked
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
