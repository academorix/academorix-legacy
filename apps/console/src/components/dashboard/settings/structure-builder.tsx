import type { ScopeLevelsResult } from "@academorix/api";
import { useSaveScopeNode, useSetScopeLevels } from "@academorix/api/react";
import {
  buildScopeTree,
  checkScopePlacement,
  visibleScopeLevels,
  type ScopeLevelChangePreview,
  type ScopeNode,
  type ScopeTreeItem,
  type TenantScopeConfig,
} from "@academorix/domain";
import { useCan, useScopeLevels, useTenant } from "@academorix/tenancy";
import { Plus, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Chip, Input, Label, Switch, TextField } from "@heroui/react";
import { useNotification } from "@refinedev/core";
import { useEffect, useMemo, useState } from "react";

import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { RowsSkeleton } from "../ui";
import { ScopePicker } from "../tenancy/scope-picker";
import { ContextualSaveBar, ReadOnlyNote, SettingsCard } from "./kit";
import { EnumCombobox } from "../pickers";

/*
 * Settings → Structure: the levels the academy uses, what it calls them, and the tree.
 *
 *   Levels  optional levels on/off (academy and team are always on), renamed labels. Turning a
 *           level on or off once nodes exist is a migration — the save opens a preview of what
 *           moves (created default nodes, removed nodes, rewritten paths) before it applies.
 *   Tree    every node the caller can see; add a node under any node, rename, move (drawers).
 *
 * Writes go through `setScopeLevels` / `saveScopeNode` (owners and admins; the server checks).
 */

type LabelDraft = Record<string, { label: string; pluralLabel: string }>;

function useErrorToast() {
  const { open } = useNotification();
  return (e: unknown, fallback: string) =>
    open?.({ type: "error", message: e instanceof Error ? e.message : fallback });
}

// --- levels ------------------------------------------------------------------------------

export function StructureLevelsCard() {
  const { levels, scopes, scopeTypes } = useScopeLevels();
  const canEdit = useCan("structure.edit", null);
  const setLevels = useSetScopeLevels();
  const notify = useNotification();
  const toastError = useErrorToast();
  const [enabled, setEnabled] = useState<string[]>([]);
  const [labels, setLabels] = useState<LabelDraft>({});
  const [preview, setPreview] = useState<ScopeLevelsResult | null>(null);

  const baseline = useMemo(() => {
    if (!levels) return null;
    return {
      enabled: levels.enabled.map((l) => l.key),
      labels: Object.fromEntries(
        levels.all.map((l) => [l.key, { label: l.label, pluralLabel: l.pluralLabel }]),
      ) as LabelDraft,
    };
  }, [levels]);
  useEffect(() => {
    if (!baseline) return;
    setEnabled(baseline.enabled);
    setLabels(baseline.labels);
  }, [baseline]);

  if (!levels || !baseline) return <RowsSkeleton label="Loading levels" rows={5} />;

  const levelsChanged =
    enabled.length !== baseline.enabled.length ||
    enabled.some((k) => !baseline.enabled.includes(k));
  const labelsChanged = levels.all.some(
    (l) => labels[l.key]?.label !== l.label || labels[l.key]?.pluralLabel !== l.pluralLabel,
  );
  const dirty = levelsChanged || labelsChanged;

  const config = (): TenantScopeConfig => ({
    enabled: scopeTypes.keys.filter((k) => enabled.includes(k)),
    labels: Object.fromEntries(
      levels.all
        .map((l) => {
          const d = labels[l.key];
          const o: { label?: string; pluralLabel?: string } = {};
          if (d && d.label.trim() && d.label.trim() !== l.defaultLabel) o.label = d.label.trim();
          if (d && d.pluralLabel.trim() && d.pluralLabel.trim() !== l.defaultPluralLabel)
            o.pluralLabel = d.pluralLabel.trim();
          return [l.key, o] as const;
        })
        .filter(([, o]) => Object.keys(o).length),
    ),
  });

  const save = async () => {
    try {
      const dry = await setLevels.mutateAsync({ config: config(), dryRun: true });
      const p = dry.preview;
      if (
        levelsChanged &&
        (p.created.length || p.removed.length || p.moves.length || p.blocked.length)
      )
        return setPreview(dry);
      await setLevels.mutateAsync({ config: config(), dryRun: false });
      notify.open?.({ type: "success", message: "Structure saved" });
    } catch (e) {
      toastError(e, "Couldn't save the structure");
    }
  };

  const counts = new Map<string, number>();
  for (const n of scopes) counts.set(n.type, (counts.get(n.type) ?? 0) + 1);
  const hidden = new Set(
    levels.enabled
      .filter((l) => !visibleScopeLevels(levels, scopes).some((v) => v.key === l.key))
      .map((l) => l.key),
  );

  return (
    <>
      <SettingsCard
        flush
        helper="Academy is always the top and team always the bottom — sports, rosters and sessions hang off teams. A level with one node is hidden in lists and pickers."
        title="Levels"
      >
        {!canEdit ? (
          <div className="px-4 pt-3 sm:px-5">
            <ReadOnlyNote>Only owners and admins change the structure.</ReadOnlyNote>
          </div>
        ) : null}
        <ul>
          {levels.all.map((l) => {
            const on = enabled.includes(l.key);
            const locked = l.role !== "level";
            const n = counts.get(l.key) ?? 0;
            return (
              <li
                key={l.key}
                className="grid grid-cols-1 gap-3 border-t border-separator px-4 py-3 first:border-t-0 sm:grid-cols-[1fr_auto] sm:px-5"
              >
                <div className="grid min-w-0 grid-cols-2 gap-3">
                  <TextField
                    isDisabled={!canEdit || !on}
                    value={labels[l.key]?.label ?? ""}
                    onChange={(v) =>
                      setLabels((d) => ({
                        ...d,
                        [l.key]: { label: v, pluralLabel: d[l.key]?.pluralLabel ?? "" },
                      }))
                    }
                  >
                    <Label>{`${l.defaultLabel} — label`}</Label>
                    <Input maxLength={32} placeholder={l.defaultLabel} />
                  </TextField>
                  <TextField
                    isDisabled={!canEdit || !on}
                    value={labels[l.key]?.pluralLabel ?? ""}
                    onChange={(v) =>
                      setLabels((d) => ({
                        ...d,
                        [l.key]: { label: d[l.key]?.label ?? "", pluralLabel: v },
                      }))
                    }
                  >
                    <Label>Plural</Label>
                    <Input maxLength={32} placeholder={l.defaultPluralLabel} />
                  </TextField>
                </div>
                <div className="flex items-center gap-3 sm:justify-end sm:pt-6">
                  <span className="type-small text-muted">
                    {n} {n === 1 ? "node" : "nodes"}
                    {on && hidden.has(l.key) && n > 0 ? " · hidden" : ""}
                  </span>
                  {locked ? (
                    <Chip size="sm" variant="soft">
                      Always on
                    </Chip>
                  ) : (
                    <Switch
                      aria-label={`Use the ${l.defaultLabel.toLowerCase()} level`}
                      isDisabled={!canEdit}
                      isSelected={on}
                      onChange={(v) =>
                        setEnabled((e) => (v ? [...e, l.key] : e.filter((k) => k !== l.key)))
                      }
                    >
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      <Switch.Content className="text-sm">{on ? "On" : "Off"}</Switch.Content>
                    </Switch>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="type-small border-t border-separator px-4 py-3 text-muted sm:px-5">
          Currency, tax, locale and time zone aren't a level: they're settings a node inherits from
          the nearest one above it that sets them (General).
        </p>
      </SettingsCard>
      <ContextualSaveBar
        dirty={dirty}
        saving={setLevels.isPending}
        onDiscard={() => {
          setEnabled(baseline.enabled);
          setLabels(baseline.labels);
        }}
        onSave={() => void save()}
      />
      <OverlaySheet
        ariaLabel="Review the level change"
        isOpen={preview !== null}
        size="lg"
        onOpenChange={(o) => (o ? undefined : setPreview(null))}
      >
        {preview ? (
          <LevelChangeReview
            applying={setLevels.isPending}
            preview={preview.preview}
            onApply={async () => {
              try {
                await setLevels.mutateAsync({ config: config(), dryRun: false });
                notify.open?.({ type: "success", message: "Levels changed and paths rewritten" });
                setPreview(null);
              } catch (e) {
                toastError(e, "Couldn't apply the change");
              }
            }}
          />
        ) : null}
      </OverlaySheet>
    </>
  );
}

function LevelChangeReview({
  preview,
  applying,
  onApply,
}: {
  preview: ScopeLevelChangePreview;
  applying: boolean;
  onApply: () => void;
}) {
  const label = useScopeLevels();
  const nameOf = (id: string | null) =>
    [...preview.after, ...preview.removed.map((r) => r.node)].find((n) => n.id === id)?.name ?? "—";
  const blocked = preview.blocked.length > 0;
  return (
    <ResourceDrawer
      primary={{
        label: "Apply change",
        onPress: onApply,
        isPending: applying,
        isDisabled: blocked,
      }}
      subtitle="Nothing changes until you apply. Records follow their node; paths below a moved node are rewritten."
      title="Review the level change"
    >
      <div className="space-y-5">
        {blocked ? (
          <div className="rounded-lg border border-separator bg-surface-secondary p-3" role="alert">
            <p className="flex items-center gap-2 font-semibold">
              <TriangleExclamation aria-hidden className="size-4 text-warning" />
              Warning: this change can't run yet
            </p>
            <ul className="type-small mt-1.5 list-disc space-y-0.5 ps-9 text-muted">
              {preview.blocked.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <ReviewList
          empty="No new nodes."
          items={preview.created.map((n) => ({
            key: n.id,
            title: n.name,
            detail: `New ${n.type} under ${nameOf(n.parentId)}`,
          }))}
          title="Created"
        />
        <ReviewList
          empty="No nodes removed."
          items={preview.removed.map((r) => ({
            key: r.node.id,
            title: r.node.name,
            detail: `Its records move to ${nameOf(r.ownerAfter)}`,
          }))}
          title="Removed"
        />
        <ReviewList
          empty="No paths change."
          items={preview.moves.map((m) => ({
            key: m.nodeId,
            title: m.name,
            detail: `${m.fromPath} → ${m.toPath}`,
            mono: true,
          }))}
          title={`Moved (${preview.moves.length})`}
        />
        <p className="type-small text-muted">
          {label.levels ? `${label.levels.enabled.length} levels in use today.` : null}
        </p>
      </div>
    </ResourceDrawer>
  );
}

function ReviewList({
  title,
  items,
  empty,
}: {
  title: string;
  items: { key: string; title: string; detail: string; mono?: boolean }[];
  empty: string;
}) {
  return (
    <section aria-label={title}>
      <h3 className="mb-1.5 text-sm font-semibold">{title}</h3>
      {items.length ? (
        <ul className="divide-y divide-separator rounded-lg border border-separator">
          {items.map((i) => (
            <li key={i.key} className="px-3 py-2">
              <span className="block text-sm font-medium">{i.title}</span>
              <span className={`type-small block text-muted ${i.mono ? "font-mono" : ""}`}>
                {i.detail}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-small text-muted">{empty}</p>
      )}
    </section>
  );
}

// --- tree ----------------------------------------------------------------------------------

type NodeDrawer = { mode: "add"; parentId: string | null } | { mode: "edit"; node: ScopeNode };

export function StructureTreeCard() {
  const { levels, scopes } = useScopeLevels();
  const { tenant } = useTenant();
  const canEdit = useCan("structure.edit", null);
  const [drawer, setDrawer] = useState<NodeDrawer | null>(null);
  const tree = useMemo(() => buildScopeTree(scopes), [scopes]);
  if (!levels) return null;
  const labelOf = (key: string) => levels.all.find((l) => l.key === key)?.label ?? key;

  const renderItem = (item: ScopeTreeItem) => {
    const n = item.node;
    const isLeaf = n.type === levels.leaf.key;
    return (
      <li key={n.id}>
        <div
          className="flex items-center gap-3 border-t border-separator py-2.5 pe-4 sm:pe-5"
          style={{ paddingInlineStart: 16 + (item.depth - 1) * 20 }}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{n.name}</span>
            <span className="type-small block truncate font-mono text-muted">{n.path}</span>
          </span>
          {n.status === "archived" ? (
            <Chip size="sm" variant="tertiary">
              Archived
            </Chip>
          ) : null}
          <Chip size="sm" variant="soft">
            {labelOf(n.type)}
          </Chip>
          {canEdit && n.status !== "archived" ? (
            <span className="flex shrink-0 gap-1">
              {!isLeaf ? (
                <Button
                  aria-label={`Add under ${n.name}`}
                  size="sm"
                  variant="ghost"
                  onPress={() => setDrawer({ mode: "add", parentId: n.id })}
                >
                  <Plus aria-hidden className="size-4" />
                </Button>
              ) : null}
              {n.parentId ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => setDrawer({ mode: "edit", node: n })}
                >
                  Edit
                </Button>
              ) : null}
            </span>
          ) : null}
        </div>
        {item.children.length ? <ul>{item.children.map(renderItem)}</ul> : null}
      </li>
    );
  };

  return (
    <>
      <SettingsCard
        action={
          canEdit ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => setDrawer({ mode: "add", parentId: null })}
            >
              <Plus aria-hidden className="size-4" />
              Add
            </Button>
          ) : undefined
        }
        flush
        helper={`Everything in ${tenant?.name ?? "the academy"} sits somewhere in this tree; a grant on a node covers everything below it.`}
        title="Tree"
      >
        <ul className="[&>li:first-child>div]:border-t-0">{tree.map(renderItem)}</ul>
      </SettingsCard>
      <OverlaySheet
        ariaLabel={drawer?.mode === "edit" ? "Edit node" : "Add node"}
        isOpen={drawer !== null}
        size="md"
        onOpenChange={(o) => (o ? undefined : setDrawer(null))}
      >
        {drawer ? <NodeDrawerBody drawer={drawer} /> : null}
      </OverlaySheet>
    </>
  );
}

function NodeDrawerBody({ drawer }: { drawer: NodeDrawer }) {
  const layer = useOverlayLayer();
  const { levels, scopes } = useScopeLevels();
  const save = useSaveScopeNode();
  const notify = useNotification();
  const editing = drawer.mode === "edit" ? drawer.node : null;
  const initialParentId = editing
    ? editing.parentId
    : drawer.mode === "add"
      ? drawer.parentId
      : null;
  const initialName = editing?.name ?? "";
  const [parentId, setParentId] = useState<string | null>(initialParentId);
  const [name, setName] = useState(initialName);
  const parent = scopes.find((n) => n.id === parentId) ?? null;

  // Levels that may sit under the chosen parent (add); the node's own level (edit).
  const typeChoices = useMemo(() => {
    if (!levels) return [];
    if (editing) return levels.all.filter((l) => l.key === editing.type);
    if (!parent) return [];
    return levels.enabled.filter((l) => l.parentsInUse.includes(parent.type));
  }, [levels, editing, parent]);
  const [type, setType] = useState<string | null>(editing?.type ?? null);
  useEffect(() => {
    if (!typeChoices.some((l) => l.key === type)) setType(typeChoices[0]?.key ?? null);
  }, [typeChoices, type]);

  // Closing (×, Cancel, Esc, backdrop) with unsaved edits asks "Discard unsaved changes?".
  // The level counts only when picked away from its default (the first choice).
  const defaultType = editing?.type ?? typeChoices[0]?.key ?? null;
  const isDirty =
    parentId !== initialParentId ||
    name.trim() !== initialName.trim() ||
    (type !== null && type !== defaultType);
  const { setDirty } = layer;
  useEffect(() => setDirty(isDirty), [isDirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  if (!levels) return null;
  const issue =
    type && parentId
      ? checkScopePlacement(scopes, levels, {
          type,
          parentId: parentId as ScopeNode["id"],
          ...(editing ? { nodeId: editing.id } : {}),
        })
      : null;
  const typeLabel = levels.all.find((l) => l.key === type)?.label.toLowerCase() ?? "node";

  return (
    <ResourceDrawer
      primary={{
        label: editing ? "Save" : `Add ${typeLabel}`,
        isPending: save.isPending,
        isDisabled: !name.trim() || !type || !parentId || issue !== null,
        onPress: async () => {
          try {
            await save.mutateAsync({
              ...(editing ? { id: editing.id } : {}),
              type: type!,
              parentId: parentId as ScopeNode["id"],
              name: name.trim(),
            });
            notify.open?.({
              type: "success",
              message: editing ? `${name.trim()} saved` : `${name.trim()} added`,
            });
            layer.forceClose();
          } catch (e) {
            notify.open?.({
              type: "error",
              message: e instanceof Error ? e.message : "Couldn't save",
            });
          }
        },
      }}
      subtitle={
        editing
          ? "Moving a node moves everything under it and rewrites their paths."
          : "Nodes own and grant things — a court or a pool is a facility, not a node."
      }
      title={editing ? `Edit ${editing.name}` : "Add to the structure"}
    >
      <div className="space-y-4">
        <ScopePicker
          allow={(n) =>
            n.type !== levels.leaf.key &&
            (!editing ||
              checkScopePlacement(scopes, levels, {
                type: editing.type,
                parentId: n.id,
                nodeId: editing.id,
              }) === null)
          }
          description={editing ? "Its new parent." : "The node it sits under."}
          isRequired
          label={editing ? "Sits under" : "Under"}
          showSingle
          value={parentId}
          onChange={setParentId}
        />
        {!editing ? (
          <EnumCombobox
            isDisabled={typeChoices.length < 2}
            isRequired
            label="Level"
            options={typeChoices.map((l) => ({ id: l.key, label: l.label }))}
            value={type}
            onChange={setType}
          />
        ) : null}
        <TextField isRequired value={name} onChange={setName}>
          <Label>Name</Label>
          <Input maxLength={80} placeholder={editing ? editing.name : "Downtown"} />
        </TextField>
        {issue ? (
          <p className="flex items-center gap-1.5 text-sm" role="alert">
            <TriangleExclamation aria-hidden className="size-4 text-warning" />
            <span>Warning: {issue.message}</span>
          </p>
        ) : null}
      </div>
    </ResourceDrawer>
  );
}
