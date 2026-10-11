import { useT } from "@/lib/i18n";
import type { RegionBranch, RegionRow, RegionsBoard } from "@academorix/api";
import {
  useAdminRegions,
  useArchiveRegion,
  useMoveBranchToRegion,
  useSaveRegion,
  useSetScopeLevels,
  useTenancy,
} from "@academorix/api/react";
import { ACADEMORIX_SCOPE_TYPES, type Id } from "@academorix/domain";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { notify } from "@/components/platform/notify";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import {
  ConfirmDialog,
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
} from "../crud";
import { DrawerSection, ResourceDrawer, RouteDrawer, RouteOverlayForm } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { useOpenPageHelp } from "../help/page-help";
import { fieldHelp } from "../help/registry";
import { useI18n } from "@/lib/i18n";
import { plural } from "../labels";
import { EnumCombobox } from "../pickers";
import { ToneChip } from "../tone-chip";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton } from "../ui";

/*
 * /regions — the scope tree's optional region level (academy / organization → region →
 * branch), from the tenancy scope types. List with branch counts, create, rename, move
 * branches in and out, archive (once empty). A region is a scope node: grants, the header's
 * scope switcher and reports can target it. Each branch keeps its own commercial region
 * (currency, tax, time zone), shown read-only. Owners and admins write (`structure.edit`);
 * other workspace roles read; coaches never open it.
 */

const bps = (n: number) => `${(n / 100).toFixed(n % 100 ? 1 : 0)}%`;
const billingLine = (b: RegionBranch) =>
  b.billing
    ? `${b.billing.currency} · VAT ${bps(b.billing.taxBps)} · ${b.billing.timezone}`
    : "No billing region";

export function RegionsView() {
  const navigate = useNavigate();
  const board = useAdminRegions();
  const data = board.data;
  const resource = useResource<RegionRow>({
    noun: "region",
    plural: "regions",
    module: "M1",
    list: {
      data: data?.regions,
      isPending: board.isPending,
      isError: board.isError,
      error: board.error,
      isFetching: board.isFetching,
      refetch: () => void board.refetch(),
    },
  });
  const label = data?.label ?? "Region";
  const pluralLabel = data?.pluralLabel ?? "Regions";

  const columns = useMemo<ResourceColumn<RegionRow>[]>(
    () => [
      {
        id: "name",
        header: label,
        isPrimary: true,
        sortable: true,
        value: (r) => r.node.name,
        cell: (r) => (
          <span className="block min-w-0">
            <span className="block truncate font-semibold">{r.node.name}</span>
            <span className="type-small block truncate text-muted">in {r.parentName}</span>
          </span>
        ),
      },
      {
        id: "branches",
        header: "Branches",
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.branchCount,
        cell: (r) => <span className="tabular-nums">{r.branchCount}</span>,
      },
      {
        id: "teams",
        header: "Teams",
        align: "end",
        card: "field",
        value: (r) => r.branches.reduce((n, b) => n + b.teamCount, 0),
      },
      {
        id: "names",
        header: "Branch names",
        card: "subtitle",
        value: (r) => r.branches.map((b) => b.name).join(", "),
        cell: (r) =>
          r.branches.length ? (
            <span className="block truncate">{r.branches.map((b) => b.name).join(", ")}</span>
          ) : (
            <span className="text-muted">No branches yet</span>
          ),
      },
      {
        id: "currency",
        header: "Currency",
        card: "field",
        value: (r) => r.currencies.join(", "),
        cell: (r) => r.currencies.join(", ") || <span className="text-muted">—</span>,
      },
      {
        id: "status",
        header: "Status",
        card: "status",
        value: (r) => r.node.status ?? "active",
        cell: (r) =>
          r.node.status === "archived" ? (
            <ToneChip label="Archived" tone="default" />
          ) : (
            <ToneChip label="Active" tone="success" />
          ),
      },
    ],
    [label],
  );

  const active = (data?.regions ?? []).filter((r) => r.node.status !== "archived");
  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={data ? active.length : null}
        help="regions"
        description={`Group branches into ${pluralLabel.toLowerCase()} — a level of your structure between the academy and its branches. Access, the scope switcher and reports can then cover a whole ${label.toLowerCase()}. Each branch keeps its own currency and tax.`}
        module="M1"
        primary={
          data?.canManage && data.levelEnabled
            ? {
                label: `New ${label.toLowerCase()}`,
                module: "M1",
                onPress: () => void navigate("new"),
              }
            : undefined
        }
        status="live"
        title={pluralLabel}
      />
      {board.isError ? (
        <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
      ) : !data ? (
        <KpiStripSkeleton count={3} label={`${pluralLabel} summary`} />
      ) : !data.levelEnabled ? (
        <LevelOff board={data} />
      ) : (
        <>
          <KpiStrip label={`${pluralLabel} summary`}>
            <MetricKpi label={pluralLabel} value={active.length} />
            <MetricKpi
              label={`Branches in ${pluralLabel.toLowerCase()}`}
              value={active.reduce((n, r) => n + r.branchCount, 0)}
            />
            <MetricKpi
              detail={data.unassigned.length ? "Open a region to move them in" : undefined}
              label="Branches not in one"
              tone={data.unassigned.length ? "warning" : undefined}
              value={data.unassigned.length}
            />
          </KpiStrip>
          <ResourceTable<RegionRow>
            ariaLabel={pluralLabel}
            columns={columns}
            csvFilename="regions"
            empty={{
              title: `No ${pluralLabel.toLowerCase()} yet`,
              description: data.canManage
                ? `Create the first ${label.toLowerCase()}, then move branches into it.`
                : `Owners and admins create ${pluralLabel.toLowerCase()}.`,
              illustration: "onboarding",
            }}
            filters={[
              {
                id: "status",
                label: "Status",
                allLabel: "Any status",
                options: [
                  { id: "active", label: "Active" },
                  { id: "archived", label: "Archived" },
                ],
                match: (r, v) => (r.node.status ?? "active") === v,
              },
            ]}
            getRowId={(r) => r.node.id}
            resource={resource}
            search={(r) => `${r.node.name} ${r.branches.map((b) => b.name).join(" ")}`}
            searchPlaceholder={`${label} or branch`}
            selectable={false}
            onView={(r) => void navigate(r.node.id)}
          />
          {data.unassigned.length ? (
            <Panel title={`Branches not in a ${label.toLowerCase()}`}>
              <ul className="divide-y divide-separator">
                {data.unassigned.map((b) => (
                  <li
                    key={b.scopeId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{b.name}</span>
                      <span className="type-small block text-muted">
                        {[b.city, plural(b.teamCount, "team"), billingLine(b)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </>
      )}
    </div>
  );
}

/** The tenant doesn't use the level yet: explain, and let an owner turn it on. */
function LevelOff({ board }: { board: RegionsBoard }) {
  const tenancy = useTenancy();
  const setLevels = useSetScopeLevels();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const openHelp = useOpenPageHelp();
  const { t } = useI18n();
  const enable = async () => {
    const config = tenancy.data?.scopeConfig;
    const enabled = new Set<string>([...(config?.enabled ?? []), "region"]);
    setBusy(true);
    try {
      const r = await setLevels.mutateAsync({
        config: {
          ...config,
          enabled: ACADEMORIX_SCOPE_TYPES.keys.filter((k) => enabled.has(k)),
        },
        dryRun: false,
      });
      if (!r.applied) throw new Error(r.preview.blocked[0] ?? "Couldn't turn it on");
      await qc.invalidateQueries({ queryKey: ["regions"] });
      notify.success(`${board.pluralLabel} turned on`, {
        description: `Create a ${board.label.toLowerCase()}, then move branches into it.`,
      });
    } catch (e) {
      notify.danger("Couldn't change the structure", {
        description: e instanceof Error && !("code" in e) ? e.message : errorMessage(e),
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={`Turn on ${board.pluralLabel.toLowerCase()}`}>
      <EmptyNote
        illustration="onboarding"
        title={`${board.pluralLabel} aren't part of your structure yet`}
      >
        Your academy goes straight from the academy (or organization) to its branches. Turn on the{" "}
        {board.label.toLowerCase()} level to group branches — nothing moves until you move it.
        {board.unassigned.length
          ? ` ${plural(board.unassigned.length, "branch", "branches")} would start outside any ${board.label.toLowerCase()}.`
          : ""}
      </EmptyNote>
      <div className="flex flex-wrap items-center justify-center gap-2 pb-6">
        {board.canManage ? (
          <Button className="min-h-11 sm:min-h-9" isPending={busy} onPress={() => void enable()}>
            Turn on {board.pluralLabel.toLowerCase()}
          </Button>
        ) : (
          <p className="type-small text-muted">Owners and admins can turn this on.</p>
        )}
        <Link
          className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-link sm:min-h-9"
          to="/settings/structure"
        >
          Structure settings
        </Link>
        {openHelp ? (
          <Button
            className="min-h-11 sm:min-h-9"
            variant="ghost"
            onPress={() => openHelp({ page: "regions", tab: "faq", item: "whatMoves" })}
          >
            {t.dynamic("help.page.regions.faq.whatMoves.q", "")}
          </Button>
        ) : null}
      </div>
    </Panel>
  );
}

// --- create -----------------------------------------------------------------------------------

interface RegionValues extends Record<string, unknown> {
  name: string;
  parentId: string | null;
  idempotencyKey: string;
}

const regionFlow = defineCreateFlow<RegionValues, RegionsBoard>({
  id: "regions.create",
  resource: "branches",
  tier: "drawer",
  module: "M1",
  title: "New region",
  description: "A region groups branches. Move branches into it from its page.",
  submitLabel: "Create region",
  review: false,
  draft: false,
  initialValues: (d) => ({
    name: "",
    parentId:
      d.parents.length === 1
        ? d.parents[0]!.id
        : (d.parents.find((p) => p.type !== "academy")?.id ?? null),
    idempotencyKey: crypto.randomUUID(),
  }),
  steps: [
    {
      id: "details",
      title: "Details",
      fields: (d) => [
        {
          name: "name",
          label: "Name",
          kind: "text",
          required: true,
          placeholder: "UAE",
          help: fieldHelp("newRegion", "name"),
        },
        {
          name: "parentId",
          label: "Sits under",
          kind: "select",
          required: true,
          description: "The academy or organization the region belongs to.",
          help: fieldHelp("newRegion", "parentId", {
            page: "regions",
            tab: "howTo",
            item: "create",
          }),
          options: d.parents.map((p) => ({ id: p.id, label: p.name })),
        },
      ],
      validate: (v): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!v.name.trim()) e.name = "Give it a name.";
        else if (v.name.trim().length > 80) e.name = "80 characters at most.";
        if (!v.parentId) e.parentId = "Choose where it sits.";
        return e;
      },
    },
  ],
});

export function RegionCreateRoute() {
  const board = useAdminRegions();
  const save = useSaveRegion();
  return (
    <CreateFlow
      data={board.data}
      flow={regionFlow}
      onSubmit={async (v) => {
        const node = await save.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          parentId: v.parentId as Id<"scope">,
        });
        notify.success("Region created", { description: node.name });
        return { to: `/academy/regions/${node.id}` };
      }}
    />
  );
}

// --- detail -----------------------------------------------------------------------------------

export function RegionRoute() {
  const t = useT();
  const { regionId } = useParams();
  const navigate = useNavigate();
  const board = useAdminRegions();
  const save = useSaveRegion();
  const move = useMoveBranchToRegion();
  const archive = useArchiveRegion();
  const row = board.data?.regions.find((r) => r.node.id === regionId);
  const [name, setName] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const manage = !!board.data?.canManage && row?.node.status !== "archived";
  /** A typed rename or a picked branch not yet moved in: closing or leaving asks first. */
  const isDirty = !!row && ((name !== null && name.trim() !== row.node.name) || adding !== null);

  const rename = async () => {
    if (!row || !name?.trim() || name.trim() === row.node.name) return;
    try {
      await save.mutateAsync({ id: row.node.id, name: name.trim(), parentId: row.node.parentId! });
      notify.success("Renamed", { description: name.trim() });
      setName(null);
    } catch (e) {
      notify.danger("Couldn't rename", { description: errorMessage(e) });
    }
  };
  const moveBranch = async (branchId: string, into: boolean) => {
    if (!row) return;
    try {
      await move.mutateAsync({
        branchId: branchId as Id<"scope">,
        regionId: into ? row.node.id : null,
      });
      notify.success(into ? "Branch moved in" : "Branch moved out");
      setAdding(null);
    } catch (e) {
      notify.danger("Couldn't move the branch", { description: errorMessage(e) });
    }
  };

  return (
    <RouteDrawer ariaLabel={row?.node.name ?? "Region"} size="lg">
      {board.isError ? (
        <ResourceDrawer hideCancel title="Region">
          <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
        </ResourceDrawer>
      ) : !row ? (
        <ResourceDrawer
          hideCancel
          title={board.isPending ? t("console.common.loading.ellipsis") : "Region not found"}
        >
          {board.isPending ? (
            <RowsSkeleton label={t("console.common.loading.region")} rows={4} />
          ) : null}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel="Close"
          meta={
            row.node.status === "archived" ? (
              <ToneChip label="Archived" tone="default" />
            ) : (
              <ToneChip label={plural(row.branchCount, "branch", "branches")} tone="default" />
            )
          }
          secondary={
            manage && row.branchCount === 0
              ? [
                  {
                    label: "Archive",
                    variant: "danger-soft",
                    onPress: () => setConfirmArchive(true),
                  },
                ]
              : []
          }
          subtitle={`in ${row.parentName}`}
          title={row.node.name}
        >
          <RouteOverlayForm
            className="space-y-6"
            id="region-edit"
            isDirty={isDirty}
            onSubmit={() => void rename()}
          >
            {manage ? (
              <DrawerSection title="Name">
                <div className="flex flex-wrap items-end gap-2">
                  <TextField
                    className="min-w-0 flex-1"
                    value={name ?? row.node.name}
                    onChange={setName}
                  >
                    <Label>Region name</Label>
                    <Input maxLength={80} />
                  </TextField>
                  <Button
                    className="min-h-11 sm:min-h-9"
                    isDisabled={!name?.trim() || name.trim() === row.node.name}
                    isPending={save.isPending}
                    variant="secondary"
                    onPress={() => void rename()}
                  >
                    Rename
                  </Button>
                </div>
              </DrawerSection>
            ) : null}
            <DrawerSection title="Branches">
              {row.branches.length ? (
                <ul className="divide-y divide-separator rounded-md border border-separator">
                  {row.branches.map((b) => (
                    <li key={b.scopeId} className="flex flex-wrap items-center gap-3 p-3">
                      <span className="min-w-0 flex-1">
                        <Link
                          className="font-semibold text-link"
                          to={`/academy/organizations/branches/${b.scopeId}`}
                        >
                          {b.name}
                        </Link>
                        <span className="type-small block text-muted">
                          {[b.city, plural(b.teamCount, "team"), billingLine(b)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      {manage ? (
                        <Button
                          className="min-h-11 sm:min-h-9"
                          isPending={move.isPending}
                          size="sm"
                          variant="tertiary"
                          onPress={() => void moveBranch(b.scopeId, false)}
                        >
                          Move out
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="type-small text-muted">No branches in this region yet.</p>
              )}
            </DrawerSection>
            {manage && board.data!.unassigned.length ? (
              <DrawerSection title="Move a branch in">
                <div className="flex flex-wrap items-end gap-2">
                  <EnumCombobox
                    className="min-w-0 flex-1"
                    label="Branch"
                    options={board.data!.unassigned.map((b) => ({
                      id: b.scopeId,
                      label: b.name,
                      description: billingLine(b),
                    }))}
                    value={adding}
                    onChange={setAdding}
                  />
                  <Button
                    className="min-h-11 sm:min-h-9"
                    isDisabled={!adding}
                    isPending={move.isPending}
                    variant="secondary"
                    onPress={() => adding && void moveBranch(adding, true)}
                  >
                    Move in
                  </Button>
                </div>
                <p className="type-small text-muted">
                  Its teams move with it; grants on the branch keep working.
                </p>
              </DrawerSection>
            ) : null}
          </RouteOverlayForm>
        </ResourceDrawer>
      )}
      <ConfirmDialog
        isOpen={confirmArchive}
        spec={{
          title: `Archive ${row?.node.name ?? "region"}?`,
          body: row?.branchCount
            ? "Move its branches out first — a region with branches can't be archived."
            : "It leaves the structure and the scope switcher. Its history stays.",
          confirmLabel: "Archive",
          tone: "danger",
        }}
        onConfirm={async () => {
          if (!row) return;
          try {
            await archive.mutateAsync({ regionId: row.node.id });
            notify.success("Region archived");
            // The region is gone: leave without the discard prompt.
            void navigate("/academy/regions", { state: { isSubmitSuccessful: true } });
          } catch (e) {
            notify.danger("Couldn't archive", { description: errorMessage(e) });
          }
        }}
        onOpenChange={setConfirmArchive}
      />
    </RouteDrawer>
  );
}
