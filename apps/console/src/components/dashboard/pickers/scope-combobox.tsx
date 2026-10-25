import { useScopeWord, useT, word } from "@/lib/i18n";
import { ancestors, type ScopeNode } from "@academorix/domain";
import { useActiveScope, useScopeLevels } from "@academorix/tenancy";
import { MapPin } from "@gravity-ui/icons";
import { useMemo } from "react";

import { SelectField } from "./select-field";
import type { PickerFieldProps, PickerOption } from "./types";

/*
 * Scope picker: the tenant's tree, grouped by level with the tenant's own level words
 * ("Branches", "Squads"), each node with its trail as the description ("Elite Sport ›
 * Downtown"). One component for every scope field (create flows, filters, the Structure
 * move drawer) and — as `HeaderScopeCombobox` — the header's "All branches" switcher.
 */

export interface ScopeOptionRow extends PickerOption {
  level: string;
  depth: number;
}

/** Tree-ordered options (parents first), grouped by the tenant's level label. */
export function scopeOptions(
  nodes: readonly ScopeNode[],
  levelName: (key: string, plural?: boolean) => string,
  allow: (node: ScopeNode) => boolean = () => true,
): ScopeOptionRow[] {
  const ordered = [...nodes].sort((a, b) => a.path.localeCompare(b.path));
  return ordered
    .filter((n) => n.status !== "archived" && allow(n))
    .map((n) => {
      const trail = ancestors(nodes, n.id)
        .reverse()
        .map((a) => a.name)
        .join(" › ");
      const level = levelName(n.type);
      return {
        id: n.id,
        label: n.name,
        level,
        group: levelName(n.type, true),
        description: trail || level,
        textValue: `${n.name} ${level} ${trail}`,
        depth: n.path.split(".").length - 1,
      };
    });
}

/** Level order (root first) so groups read Academy → Organizations → Branches → Teams. */
function byLevelDepth(rows: ScopeOptionRow[]): ScopeOptionRow[] {
  return [...rows].sort((a, b) => a.depth - b.depth || 0).map((r) => ({ ...r, depth: 0 }));
}

interface Base extends PickerFieldProps {
  /** Which nodes may be picked. Default: every active node. */
  allow?: (node: ScopeNode) => boolean;
  /** Render even when only one option is allowed (e.g. the "Move" drawer). */
  showSingle?: boolean;
  clearable?: boolean;
  variant?: "primary" | "secondary";
}

export interface ScopeComboboxProps extends Base {
  multiple?: false;
  value: string | null;
  onChange: (id: string | null) => void;
}

export interface ScopeMultiComboboxProps extends Base {
  multiple: true;
  value: readonly string[];
  onChange: (ids: string[]) => void;
}

export function ScopeCombobox(props: ScopeComboboxProps | ScopeMultiComboboxProps) {
  const t = useT();
  const { allow, showSingle, placeholder, ...rest } = props;
  const { scopes } = useScopeLevels();
  const levelLabel = useScopeWord();
  const options = useMemo(
    () => byLevelDepth(scopeOptions(scopes, (k, plural) => levelLabel(k, { plural }), allow)),
    [scopes, levelLabel, allow],
  );
  if (options.length === 0) return null;
  if (!props.multiple && options.length === 1 && !showSingle) return null;
  return props.multiple ? (
    <SelectField
      {...(rest as ScopeMultiComboboxProps)}
      multiple
      options={options}
      placeholder={placeholder ?? t("console.scope.addScope")}
    />
  ) : (
    <SelectField
      {...(rest as ScopeComboboxProps)}
      multiple={false}
      options={options}
      placeholder={placeholder ?? t("console.scope.chooseWhere")}
    />
  );
}

/**
 * The header's scope switcher ("All branches ▾"): the caller's granted scopes, grouped by
 * level; picking one sets the tenancy provider's active scope (validated against grants) and
 * every list re-reads through it. Hidden with fewer than two scopes.
 */
export function HeaderScopeCombobox({
  label = "Scope",
  className,
  hideLabel = true,
  compact = false,
}: {
  label?: string;
  className?: string;
  hideLabel?: boolean;
  /** Tablet header: an icon + a short label. */
  compact?: boolean;
}) {
  const t = useT();
  const { scope, setScope, options } = useActiveScope();
  const rows = useMemo<PickerOption[]>(
    () =>
      options.map((o) => ({
        id: o.id ?? "all",
        // The "All …" option is built in English by @academorix/tenancy: rebuild it from the catalog.
        label: o.id
          ? o.label
          : t("scope.all", { levelPlural: word(o.label.replace(/^All /, "")) }),
        group: o.levelLabel ? word(o.levelLabel) : undefined,
        description: o.context ?? undefined,
        textValue: `${o.label} ${o.levelLabel ?? ""} ${o.context ?? ""}`,
      })),
    [options, t],
  );
  if (options.length < 2) return null;
  return (
    <SelectField
      ariaLabel={label}
      className={className}
      data-testid="header-scope"
      hideLabel={hideLabel}
      label={label}
      options={rows}
      startAdornment={
        compact ? <MapPin aria-hidden className="ms-2 size-3.5 shrink-0 text-muted" /> : undefined
      }
      value={scope?.id ?? "all"}
      variant="secondary"
      onChange={(id) => setScope(!id || id === "all" ? null : id)}
    />
  );
}
