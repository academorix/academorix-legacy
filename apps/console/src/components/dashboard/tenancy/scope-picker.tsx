import { ancestors, type ScopeNode } from "@academorix/domain";
import { useScopeLabel, useScopeLevels } from "@academorix/tenancy";
import { useEffect, useMemo } from "react";

import { ScopeCombobox } from "../pickers";

/*
 * The scope picker every create flow uses (a ScopeCombobox, grouped by the tenant's levels) to say where a record lives ("Under: Elite Sport ›
 * Downtown"). Options come from TenantProvider's tree — the part the caller can see —
 * narrowed by `allow` (e.g. only levels a branch may sit under). Indented by depth, labelled
 * with the tenant's level words. When exactly one option remains the picker renders nothing
 * and the flow uses it (a single-node level is hidden, like the default organization).
 */

export interface ScopePickerProps {
  label: string;
  value: string | null;
  onChange: (id: string | null) => void;
  /** Which nodes may be picked. Default: every active node. */
  allow?: (node: ScopeNode) => boolean;
  description?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
  className?: string;
  /** Render even when only one option is allowed (e.g. the "Move" drawer). */
  showSingle?: boolean;
  /** Form wiring (used by the `scope` form field kind). */
  name?: string;
  errorMessage?: string;
  onBlur?: () => void;
}

export interface ScopePickerOption {
  id: string;
  label: string;
  depth: number;
  level: string;
  trail: string;
}

/** Tree-ordered options (parents before children) for the picker or a flow's select field. */
export function scopePickerOptions(
  nodes: readonly ScopeNode[],
  levelName: (key: string) => string,
  allow: (node: ScopeNode) => boolean = () => true,
): ScopePickerOption[] {
  const ordered = [...nodes].sort((a, b) => a.path.localeCompare(b.path));
  return ordered
    .filter((n) => n.status !== "archived" && allow(n))
    .map((n) => {
      const trail = ancestors(nodes, n.id)
        .reverse()
        .map((a) => a.name)
        .join(" › ");
      return {
        id: n.id,
        label: n.name,
        depth: n.path.split(".").length - 1,
        level: levelName(n.type),
        trail,
      };
    });
}

export function ScopePicker({
  label,
  value,
  onChange,
  allow,
  description,
  isRequired,
  isDisabled,
  className,
  showSingle,
  name,
  errorMessage,
  onBlur,
}: ScopePickerProps) {
  return (
    <ScopeCombobox
      allow={allow}
      className={className}
      description={description}
      errorMessage={errorMessage}
      isDisabled={isDisabled}
      isRequired={isRequired}
      label={label}
      name={name}
      showSingle={showSingle}
      value={value}
      onBlur={onBlur}
      onChange={onChange}
    />
  );
}

/**
 * The `scope` form-field kind (ResourceForm / CreateFlow): one node through {@link ScopePicker},
 * or several (`multiple`, e.g. an announcement audience) as an indented checkbox tree. When
 * exactly one node is allowed the single picker hides and the value is set to it, so a
 * required scope is never left empty on a one-branch academy.
 */
export function ScopeField({
  label,
  value,
  onChange,
  allow,
  multiple,
  description,
  isRequired,
  name,
  errorMessage,
  onBlur,
}: {
  label: string;
  value: string | readonly string[] | null;
  onChange: (v: string | string[] | null) => void;
  allow?: (node: ScopeNode) => boolean;
  multiple?: boolean;
  description?: string;
  isRequired?: boolean;
  name?: string;
  errorMessage?: string;
  onBlur?: () => void;
}) {
  const { scopes } = useScopeLevels();
  const levelName = useScopeLabel();
  const options = useMemo(
    () => scopePickerOptions(scopes, levelName, allow),
    [scopes, levelName, allow],
  );
  const only = !multiple && options.length === 1 ? options[0]!.id : null;
  useEffect(() => {
    if (only && value !== only) onChange(only);
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies -- a single offered scope is picked once, when it appears; value and onChange are not triggers
  }, [only]);

  if (!multiple)
    return (
      <ScopePicker
        allow={allow}
        description={description}
        errorMessage={errorMessage}
        isRequired={isRequired}
        label={label}
        name={name}
        value={typeof value === "string" && value ? value : null}
        onBlur={onBlur}
        onChange={onChange}
      />
    );
  return (
    <ScopeCombobox
      allow={allow}
      description={description}
      errorMessage={errorMessage}
      isRequired={isRequired}
      label={label}
      multiple
      name={name}
      value={Array.isArray(value) ? value : []}
      onBlur={onBlur}
      onChange={(ids) => onChange(ids)}
    />
  );
}

/** Scope ids as names ("Downtown, Marina") — for review steps and summaries. */
export function ScopeNames({ ids }: { ids: readonly string[] }) {
  const { scopes } = useScopeLevels();
  return <>{ids.map((id) => scopes.find((n) => n.id === id)?.name ?? id).join(", ")}</>;
}

/** True when `nodeId` is `ancestorId` or sits below it in the tree (ltree containment). */
export function isUnderScope(
  nodes: readonly ScopeNode[],
  nodeId: string | null | undefined,
  ancestorId: string | null | undefined,
): boolean {
  if (!ancestorId) return true;
  const node = nodes.find((n) => n.id === nodeId);
  const anc = nodes.find((n) => n.id === ancestorId);
  if (!node || !anc) return false;
  return node.path === anc.path || node.path.startsWith(`${anc.path}.`);
}

/** `allow` for "where" pickers that narrow a team list: any level above a team. */
export const aboveTeam = (n: ScopeNode) => n.type !== "team";

/** `allow` for branch pickers (sessions, enrollments and orders sit at a branch). */
export const isBranch = (n: ScopeNode) => n.type === "branch";
