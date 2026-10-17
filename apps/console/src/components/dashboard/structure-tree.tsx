import type { AdminStructure } from "@academorix/api";
import { sport } from "@academorix/domain";
import { Calendar, ChevronDown, House, MapPin, Person, Star } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState, type ComponentType, type SVGProps } from "react";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";
import { EmptyState } from "@/components/platform/empty-state";

/*
 * StructureTree — read-only hierarchy (organization → branches → sports → teams → age groups)
 * with a type chip and icon per node, and a link to each branch and team.
 */

export interface TreeNode {
  id: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  chip: string;
  href?: string;
  children?: TreeNode[];
}

/** Organization → branches → sports → teams → age groups; a branch's teams grouped by sport. */
export function buildTree(structure: AdminStructure): TreeNode[] {
  const t = structure.terminology;
  return structure.organizations.map((org) => ({
    id: org.organization.scopeId,
    label: org.organization.name,
    icon: House,
    chip: t.organization,
    children: org.branches.map((node): TreeNode => {
      const bySport = Map.groupBy(node.teams, (tm) => tm.team.sportKey);
      return {
        id: node.branch.scopeId,
        label: node.branch.name,
        icon: MapPin,
        chip: t.branch,
        href: `/academy/organizations/branches/${node.branch.scopeId}`,
        children: [...bySport].map(([sportKey, teams]) => ({
          id: `sport-${node.branch.scopeId}-${sportKey}`,
          label: sport(sportKey).name,
          icon: Star,
          chip: sport(sportKey).name,
          children: teams.map((tm) => ({
            id: tm.team.id,
            label: tm.team.name,
            icon: Person,
            chip: t.team,
            href: `/teams?open=${tm.team.id}`,
            children: [
              {
                id: `agegroup-${tm.team.id}`,
                label: tm.team.ageGroup,
                icon: Calendar,
                chip: tm.team.ageGroup,
              },
            ],
          })),
        })),
      };
    }),
  }));
}

interface TreeNodeItemProps {
  node: TreeNode;
  depth: number;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
}

function TreeNodeItem({ node, depth, expandedIds, onToggle }: TreeNodeItemProps) {
  const t = useT();
  const hasChildren = node.children && node.children.length > 0;
  const isExpanded = expandedIds.has(node.id);
  const Icon = node.icon;

  return (
    <li
      role="treeitem"
      aria-expanded={hasChildren ? isExpanded : undefined}
      aria-level={depth + 1}
      className="outline-none"
    >
      <div
        className={clsx(
          "flex items-center gap-2 rounded-md py-1",
          "hover:bg-surface-secondary focus-within:bg-surface-secondary",
        )}
        style={{ paddingInlineStart: `${depth * 1.5 + 0.5}rem` }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={t(
              isExpanded ? "console.structure.tree.collapse" : "console.structure.tree.expand",
              { name: node.label },
            )}
            onClick={() => onToggle(node.id)}
            className="grid size-6 shrink-0 place-items-center rounded text-muted hover:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-focus"
          >
            <ChevronDown
              aria-hidden
              className={clsx("size-4 transition-transform", !isExpanded && "-rotate-90")}
            />
          </button>
        ) : (
          <span className="size-6 shrink-0" aria-hidden />
        )}
        <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        {node.href ? (
          <Link
            to={node.href}
            className="min-w-0 flex-1 no-underline hover:underline focus-visible:outline-2 focus-visible:outline-focus rounded px-1"
          >
            <span className="font-medium truncate block">{node.label}</span>
          </Link>
        ) : (
          <span className="min-w-0 flex-1">
            <span className="font-medium truncate block">{node.label}</span>
          </span>
        )}
        <Chip size="sm" variant="soft" className="shrink-0">
          <Chip.Label>{node.chip}</Chip.Label>
        </Chip>
      </div>
      {hasChildren && isExpanded ? (
        <ul role="group" className="border-s border-separator">
          {node.children!.map((child) => (
            <TreeNodeItem
              key={child.id}
              node={child}
              depth={depth + 1}
              expandedIds={expandedIds}
              onToggle={onToggle}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}


/**
 * Read-only hierarchy tree of the academy structure.
 */
export function StructureTree({ structure }: { structure: AdminStructure }) {
  const t = useT();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const tree = useMemo(() => buildTree(structure), [structure]);

  const toggle = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  if (tree.length === 0) {
    return (
      <EmptyState
        illustration="onboarding"
        title={t("console.structure.view.noneYet", {
          branches: structure.terminology.branches.toLowerCase(),
        })}
        why={t("console.structure.view.addToPlace", {
          branch: structure.terminology.branch.toLowerCase(),
          org: structure.tenant.name,
        })}
      />
    );
  }

  return (
    <ul role="tree" aria-label={t("console.structure.tree.ariaLabel")} className="space-y-0.5">
      {tree.map((node) => (
        <TreeNodeItem
          key={node.id}
          node={node}
          depth={0}
          expandedIds={expandedIds}
          onToggle={toggle}
        />
      ))}
    </ul>
  );
}
