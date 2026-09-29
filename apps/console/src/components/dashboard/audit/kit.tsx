import type { AuditChainStatus, AuditEventView } from "@academorix/api";
import {
  AUDIT_ACTIONS,
  AUDIT_TARGET_LABELS,
  CHAIN_BREAK_LABELS,
  FIELD_CLASS_LABELS,
  MASK,
  type AuditValue,
} from "@academorix/audit";
import { EyeSlash, ShieldCheck, ShieldExclamation } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

import { formatShortDate, formatTime } from "../format";
import { ROLE_LABEL } from "../workspace/labels";

/*
 * Shared audit presentation: labels, value formatting, the chain-verified badge and
 * the redaction marker. Values arrive already redacted by the server; this file never
 * decides what a reader may see.
 */

export const actionLabel = (e: Pick<AuditEventView, "action">) =>
  AUDIT_ACTIONS[e.action]?.label ?? e.action;

export const targetLabel = (e: Pick<AuditEventView, "target">) =>
  `${AUDIT_TARGET_LABELS[e.target.type] ?? e.target.type}${e.target.label ? ` · ${e.target.label}` : ""}`;

export const roleLabel = (role: string) =>
  role === "system"
    ? "System"
    : (ROLE_LABEL[role as keyof typeof ROLE_LABEL] ??
      role.charAt(0).toUpperCase() + role.slice(1).replace(/_/g, " "));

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

export function formatAuditValue(v: AuditValue | undefined): string {
  if (v === undefined) return "—";
  if (v === null) return "empty";
  if (v === MASK) return MASK;
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.length ? v.map((x) => formatAuditValue(x)).join(", ") : "none";
  // Money-shaped objects read as money; anything else as compact JSON.
  const o = v as Record<string, AuditValue>;
  if (typeof o.amountMinor === "number" && typeof o.currency === "string")
    return `${(o.amountMinor / 100).toFixed(2)} ${o.currency}`;
  if (typeof o.name === "string") return o.name;
  return JSON.stringify(v);
}

export function ChainBadge({ chain }: { chain: AuditChainStatus | undefined }) {
  if (!chain) return null;
  if (chain.ok)
    return (
      <span
        title={`${chain.count} events link by hash · head ${chain.headHash ?? "—"}… · checked ${formatTime(chain.checkedAt)}`}
      >
        <Chip color="success" size="sm" variant="soft">
          <ShieldCheck aria-hidden className="size-3" />
          <Chip.Label>Chain verified · {chain.count}</Chip.Label>
        </Chip>
      </span>
    );
  return (
    <Chip color="danger" size="sm" variant="soft">
      <ShieldExclamation aria-hidden className="size-3" />
      <Chip.Label>
        Chain broken at #{chain.broken?.seq}
        {chain.broken ? ` — ${CHAIN_BREAK_LABELS[chain.broken.reason]}` : ""}
      </Chip.Label>
    </Chip>
  );
}

export function RedactedChip({ e }: { e: Pick<AuditEventView, "redacted" | "revealable"> }) {
  if (!e.redacted || !e.revealable) return null;
  return (
    <Chip size="sm" variant="soft">
      <EyeSlash aria-hidden className="size-3" />
      <Chip.Label>{FIELD_CLASS_LABELS[e.revealable]} hidden</Chip.Label>
    </Chip>
  );
}

/** "3 fields" / "Adam › level 2 → 3" — a one-line summary for lists. */
export function changeSummary(e: AuditEventView): string {
  if (e.changes.length === 0) return e.reason && !e.reasonMasked ? e.reason : "—";
  if (e.changes.length === 1) {
    const c = e.changes[0]!;
    return c.masked
      ? `${fieldLabel(c.field)} changed`
      : `${fieldLabel(c.field)}: ${formatAuditValue(c.before)} → ${formatAuditValue(c.after)}`;
  }
  return `${e.changes.length} fields: ${e.changes
    .slice(0, 3)
    .map((c) => fieldLabel(c.field))
    .join(", ")}${e.changes.length > 3 ? "…" : ""}`;
}
