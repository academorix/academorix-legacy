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
import { useCan, useScopeLabel, useScopeLevels, useTenant } from "@academorix/tenancy";
import { Plus, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Chip, Input, Label, Switch, TextField } from "@heroui/react";
import { useNotification } from "@refinedev/core";
import { useEffect, useMemo, useState } from "react";

import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";
import { ScopePicker } from "../tenancy/scope-picker";
import { ContextualSaveBar, ReadOnlyNote, SettingsCard } from "./kit";
import { EnumCombobox } from "../pickers";
import { useI18n, useT } from "@/components/i18n/i18n";
import { createI18n, scopeLabelKey } from "@academorix/i18n";
import { Notice } from "@/components/platform";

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
  const t = useT();
  const { levels, scopes, scopeTypes, error, retry } = useScopeLevels();
  const canEdit = useCan("structure.edit", null);
  const setLevels = useSetScopeLevels();
  const notify = useNotification();
  const toastError = useErrorToast();
  const [enabled, setEnabled] = useState<string[]>([]);
  const [labels, setLabels] = useState<LabelDraft>({});
  const [preview, setPreview] = useState<ScopeLevelsResult | null>(null);
  // The level's own word in the reader's language, before the academy's rename (ACA-2154): the
  // shell layers the renames over the catalogue, so read it from a translator without them.
  const { options } = useI18n();
  const baseT = useMemo(() => createI18n(options).t, [options]);
  const defaultWord = (
    l: { key: string; defaultLabel: string; defaultPluralLabel: string },
    plural = false,
  ) => baseT.dynamic(scopeLabelKey(l.key, plural), plural ? l.defaultPluralLabel : l.defaultLabel);

  // A field holds the academy's rename only; empty shows the translated default as its hint.
  const baseline = useMemo(() => {
    if (!levels) return null;
    return {
      enabled: levels.enabled.map((l) => l.key),
      labels: Object.fromEntries(
        levels.all.map((l) => [
          l.key,
          {
            label: l.label !== l.defaultLabel ? l.label : "",
            pluralLabel: l.pluralLabel !== l.defaultPluralLabel ? l.pluralLabel : "",
          },
        ]),
      ) as LabelDraft,
    };
  }, [levels]);
  // Starts empty, like the form: levels already cached when the page opens still load it.
  const [seenBaseline, setSeenBaseline] = useState<typeof baseline>(null);
  if (baseline && seenBaseline !== baseline) {
    setSeenBaseline(baseline);
    setEnabled(baseline.enabled);
    setLabels(baseline.labels);
  }

  if (error && !levels) return <ErrorNote error={error} onRetry={retry} />;
  if (!levels || !baseline)
    return <RowsSkeleton label={t("console.settings.structure.loadingLevels")} rows={5} />;

  const levelsChanged =
    enabled.length !== baseline.enabled.length ||
    enabled.some((k) => !baseline.enabled.includes(k));
  const labelsChanged = levels.all.some(
    (l) =>
      (labels[l.key]?.label ?? "").trim() !== baseline.labels[l.key]?.label ||
      (labels[l.key]?.pluralLabel ?? "").trim() !== baseline.labels[l.key]?.pluralLabel,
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
      notify.open?.({ type: "success", message: t("console.settings.structure.saved") });
    } catch (e) {
      toastError(e, t("console.settings.structure.saveFailed"));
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
        helper={t("console.settings.structure.levelsHelper")}
        title={t("console.settings.structure.levelsTitle")}
      >
        {!canEdit ? (
          <div className="px-4 pt-3 sm:px-5">
            <ReadOnlyNote>{t("console.settings.structure.ownersOnly")}</ReadOnlyNote>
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
                    <Label>
                      {t("console.settings.structure.levelLabel", { level: defaultWord(l) })}
                    </Label>
                    <Input maxLength={32} placeholder={defaultWord(l)} />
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
                    <Label>{t("console.settings.structure.plural")}</Label>
                    <Input maxLength={32} placeholder={defaultWord(l, true)} />
                  </TextField>
                </div>
                <div className="flex items-center gap-3 sm:justify-end sm:pt-6">
                  <span className="type-small text-muted">
                    {t("console.settings.structure.nodeCount", { count: n })}
                    {on && hidden.has(l.key) && n > 0
                      ? t("console.settings.structure.hiddenSuffix")
                      : ""}
                  </span>
                  {locked ? (
                    <Chip size="sm" variant="soft">
                      {t("console.settings.structure.alwaysOn")}
                    </Chip>
                  ) : (
                    <Switch
                      aria-label={t("console.settings.structure.useLevel", {
                        level: defaultWord(l).toLocaleLowerCase(options.locale),
                      })}
                      isDisabled={!canEdit}
                      isSelected={on}
                      onChange={(v) =>
                        setEnabled((e) => (v ? [...e, l.key] : e.filter((k) => k !== l.key)))
                      }
                    >
                      <Switch.Content className="type-small">
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                        {on
                          ? t("console.settings.structure.on")
                          : t("console.settings.structure.off")}
                      </Switch.Content>
                    </Switch>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="type-small border-t border-separator px-4 py-3 text-muted sm:px-5">
          {t("console.settings.structure.inheritNote")}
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
        ariaLabel={t("console.settings.structure.reviewTitle")}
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
                notify.open?.({
                  type: "success",
                  message: t("console.settings.structure.levelsChanged"),
                });
                setPreview(null);
              } catch (e) {
                toastError(e, t("console.settings.structure.applyFailed"));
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
  const t = useT();
  const label = useScopeLevels();
  const nameOf = (id: string | null) =>
    [...preview.after, ...preview.removed.map((r) => r.node)].find((n) => n.id === id)?.name ?? "—";
  const blocked = preview.blocked.length > 0;
  return (
    <ResourceDrawer
      primary={{
        label: t("console.settings.structure.apply"),
        onPress: onApply,
        isPending: applying,
        isDisabled: blocked,
      }}
      subtitle={t("console.settings.structure.reviewSubtitle")}
      title={t("console.settings.structure.reviewTitle")}
    >
      <div className="space-y-5">
        {blocked ? (
          <Notice kind="warning" role="alert" title={t("console.settings.structure.blocked")}>
            <ul className="list-disc space-y-0.5 ps-5">
              {preview.blocked.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        <ReviewList
          empty={t("console.settings.structure.noCreated")}
          items={preview.created.map((n) => ({
            key: n.id,
            title: n.name,
            detail: t("console.settings.structure.createdDetail", {
              type: n.type,
              parent: nameOf(n.parentId),
            }),
          }))}
          title={t("console.settings.structure.created")}
        />
        <ReviewList
          empty={t("console.settings.structure.noRemoved")}
          items={preview.removed.map((r) => ({
            key: r.node.id,
            title: r.node.name,
            detail: t("console.settings.structure.removedDetail", { owner: nameOf(r.ownerAfter) }),
          }))}
          title={t("console.settings.structure.removed")}
        />
        <ReviewList
          empty={t("console.settings.structure.noMoves")}
          items={preview.moves.map((m) => ({
            key: m.nodeId,
            title: m.name,
            detail: `${m.fromPath} → ${m.toPath}`,
            mono: true,
          }))}
          title={t("console.settings.structure.moved", { count: preview.moves.length })}
        />
        <p className="type-small text-muted">
          {label.levels
            ? t("console.settings.structure.levelsInUse", { count: label.levels.enabled.length })
            : null}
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
      <h3 className="mb-1.5 type-small font-semibold">{title}</h3>
      {items.length ? (
        <ul className="divide-y divide-separator rounded-surface border border-separator">
          {items.map((i) => (
            <li key={i.key} className="px-3 py-2">
              <span className="block type-small font-medium">{i.title}</span>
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
  const t = useT();
  const { tenant } = useTenant();
  const canEdit = useCan("structure.edit", null);
  const [drawer, setDrawer] = useState<NodeDrawer | null>(null);
  const scopeLabel = useScopeLabel();
  const tree = useMemo(() => buildScopeTree(scopes), [scopes]);
  if (!levels) return null;
  const labelOf = (key: string) => scopeLabel(key);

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
              {t("console.settings.structure.archived")}
            </Chip>
          ) : null}
          <Chip size="sm" variant="soft">
            {labelOf(n.type)}
          </Chip>
          {canEdit && n.status !== "archived" ? (
            <span className="flex shrink-0 gap-1">
              {!isLeaf ? (
                <Button
                  aria-label={t("console.settings.structure.addUnder", { name: n.name })}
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
                  {t("console.settings.structure.edit")}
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
              {t("console.settings.structure.add")}
            </Button>
          ) : undefined
        }
        flush
        helper={
          tenant?.name
            ? t("console.settings.structure.treeHelper", { name: tenant.name })
            : t("console.settings.structure.treeHelperFallback")
        }
        title={t("console.settings.structure.treeTitle")}
      >
        <ul className="[&>li:first-child>div]:border-t-0">{tree.map(renderItem)}</ul>
      </SettingsCard>
      <OverlaySheet
        ariaLabel={
          drawer?.mode === "edit"
            ? t("console.settings.structure.editNode")
            : t("console.settings.structure.addNode")
        }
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
  const scopeLabel = useScopeLabel();
  const { locale } = useI18n();
  const t = useT();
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
  // A type the choices no longer offer falls back to the first one (a guarded reset while rendering).
  const firstType = typeChoices[0]?.key ?? null;
  if (type !== firstType && !typeChoices.some((l) => l.key === type)) setType(firstType);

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
  const typeLabel =
    type && levels.all.some((l) => l.key === type)
      ? scopeLabel(type).toLocaleLowerCase(locale)
      : t("console.settings.structure.nodeWord");

  return (
    <ResourceDrawer
      primary={{
        label: editing
          ? t("console.settings.kit.save")
          : t("console.settings.structure.addLevel", { level: typeLabel }),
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
              message: t(
                editing
                  ? "console.settings.structure.nodeSaved"
                  : "console.settings.structure.nodeAdded",
                { name: name.trim() },
              ),
            });
            layer.forceClose();
          } catch (e) {
            notify.open?.({
              type: "error",
              message:
                e instanceof Error ? e.message : t("console.settings.structure.nodeSaveFailed"),
            });
          }
        },
      }}
      subtitle={
        editing
          ? t("console.settings.structure.editSubtitle")
          : t("console.settings.structure.addSubtitle")
      }
      title={
        editing
          ? t("console.settings.structure.editTitle", { name: editing.name })
          : t("console.settings.structure.addTitle")
      }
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
          description={
            editing
              ? t("console.settings.structure.parentHintEdit")
              : t("console.settings.structure.parentHintAdd")
          }
          isRequired
          label={
            editing
              ? t("console.settings.structure.parentLabelEdit")
              : t("console.settings.structure.parentLabelAdd")
          }
          showSingle
          value={parentId}
          onChange={setParentId}
        />
        {!editing ? (
          <EnumCombobox
            isDisabled={typeChoices.length < 2}
            isRequired
            label={t("console.settings.structure.level")}
            options={typeChoices.map((l) => ({ id: l.key, label: scopeLabel(l.key) }))}
            value={type}
            onChange={setType}
          />
        ) : null}
        <TextField isRequired value={name} onChange={setName}>
          <Label>{t("console.settings.structure.name")}</Label>
          <Input
            maxLength={80}
            placeholder={editing ? editing.name : t("console.settings.structure.namePlaceholder")}
          />
        </TextField>
        {issue ? (
          <p className="flex items-center gap-1.5 type-small" role="alert">
            <TriangleExclamation aria-hidden className="size-4 text-warning" />
            <span>{t("console.settings.structure.warning", { message: issue.message })}</span>
          </p>
        ) : null}
      </div>
    </ResourceDrawer>
  );
}
