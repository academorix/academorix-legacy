import { ancestors, type ScopeNode } from "@academorix/domain";
import { useScopeLabel, useScopeLevels } from "@academorix/tenancy";
import { Description, Label, ListBox, Select } from "@heroui/react";
import { useMemo } from "react";

/*
 * The scope picker every create flow uses to say where a record lives ("Under: Elite Sport ›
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
}: ScopePickerProps) {
  const { scopes } = useScopeLevels();
  const levelName = useScopeLabel();
  const options = useMemo(
    () => scopePickerOptions(scopes, levelName, allow),
    [scopes, levelName, allow],
  );
  if (options.length === 0) return null;
  if (options.length === 1 && !showSingle) return null;

  return (
    <Select
      className={className ?? "w-full"}
      isDisabled={isDisabled}
      isRequired={isRequired}
      placeholder="Choose where it sits"
      value={value}
      onChange={(k) => onChange(k === null ? null : String(k))}
    >
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      {description ? <Description>{description}</Description> : null}
      <Select.Popover>
        <ListBox>
          {options.map((o) => (
            <ListBox.Item key={o.id} id={o.id} textValue={`${o.label} (${o.level})`}>
              <span className="flex min-w-0 flex-col" style={{ paddingInlineStart: o.depth * 12 }}>
                <span className="truncate">{o.label}</span>
                <span className="type-small truncate text-muted">
                  {o.level}
                  {o.trail ? ` · ${o.trail}` : ""}
                </span>
              </span>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
