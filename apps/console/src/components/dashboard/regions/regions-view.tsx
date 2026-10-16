import type { BillingRegionRow, RegionBranch, RegionRow, RegionsBoard } from "@academorix/api";
import {
  useAdminRegions,
  useArchiveRegion,
  useMoveBranchToRegion,
  useSaveBillingRegion,
  useSaveRegion,
  useSetScopeLevels,
  useTenancy,
} from "@academorix/api/react";
import { ACADEMORIX_SCOPE_TYPES, validateBillingRegion, type Id } from "@academorix/domain";
import { Button, FieldError, Input, Label, TextField } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { notify } from "@/components/platform/notify";
import { useFieldErrors } from "@/components/platform/use-field-errors";
import { Pencil } from "@gravity-ui/icons";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import {
  ConfirmDialog,
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
} from "../crud";
import {
  DrawerSection,
  OverlayForm,
  OverlaySheet,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
  useOverlayLayer,
} from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { useOpenPageHelp } from "../help/page-help";
import { fieldHelp } from "../help/registry";
import { useI18n, useT } from "@/lib/i18n";
import { formatBps } from "../format";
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

type Translate = ReturnType<typeof useT>;

const billingLine = (t: Translate, b: RegionBranch) =>
  b.billing
    ? t("console.regions.regions.vatLine", {
        currency: b.billing.currency,
        rate: formatBps(b.billing.taxBps),
        timezone: b.billing.timezone,
      })
    : t("console.regions.regions.noBillingRegion");

const teamsLine = (t: Translate, b: RegionBranch) =>
  [b.city, t("console.regions.regions.teamCount", { count: b.teamCount }), billingLine(t, b)]
    .filter(Boolean)
    .join(" · ");

export function RegionsView() {
  const t = useT();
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
  const label = data?.label ?? t("console.regions.regions.regionFallback");
  const pluralLabel = data?.pluralLabel ?? t("console.regions.regions.regionsFallback");

  const countryName = useCallback((c: string) => t.dynamic(`console.signup.country.${c}`, c), [t]);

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
            <span className="type-small block truncate text-muted">
              {t("console.regions.regions.inParent", { parent: r.parentName })}
            </span>
          </span>
        ),
      },
      {
        id: "branches",
        header: t("console.plan.page.branches"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.branchCount,
        cell: (r) => <span className="tabular-nums">{r.branchCount}</span>,
      },
      {
        id: "teams",
        header: t("console.analytics.coach.teams"),
        align: "end",
        card: "field",
        value: (r) => r.branches.reduce((n, b) => n + b.teamCount, 0),
      },
      {
        id: "names",
        header: t("console.regions.regions.branchNames"),
        card: "subtitle",
        value: (r) => r.branches.map((b) => b.name).join(", "),
        cell: (r) =>
          r.branches.length ? (
            <span className="block truncate">{r.branches.map((b) => b.name).join(", ")}</span>
          ) : (
            <span className="text-muted">{t("console.regions.regions.noBranchesYet")}</span>
          ),
      },
      {
        id: "country",
        header: t("console.settings.organization.country"),
        card: "field",
        value: (r) => countryName(r.country),
        cell: (r) => countryName(r.country) || <span className="text-muted">—</span>,
      },
      {
        id: "currency",
        header: t("console.commerce.discounts.field.currency"),
        card: "field",
        value: (r) => r.currency,
        cell: (r) => r.currency || <span className="text-muted">—</span>,
      },
      {
        id: "status",
        header: t("console.goals.fact.status"),
        card: "status",
        value: (r) => r.node.status ?? "active",
        cell: (r) =>
          r.node.status === "archived" ? (
            <ToneChip label={t("console.athletes.status.archived")} tone="default" />
          ) : (
            <ToneChip label={t("console.goals.status.active")} tone="success" />
          ),
      },
    ],
    [label, t, countryName],
  );

  const active = (data?.regions ?? []).filter((r) => r.node.status !== "archived");
  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={data ? active.length : null}
        help="regions"
        description={t("console.regions.regions.descriptionTpl", {
          plural: pluralLabel.toLowerCase(),
          label: label.toLowerCase(),
        })}
        module="M1"
        primary={
          data?.canManage && data.levelEnabled
            ? {
                label: t("console.regions.regions.newLabel", { label: label.toLowerCase() }),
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
        <KpiStripSkeleton
          count={3}
          label={t("console.regions.regions.summary", { plural: pluralLabel })}
        />
      ) : !data.levelEnabled ? (
        <LevelOff board={data} />
      ) : (
        <>
          <KpiStrip label={t("console.regions.regions.summary", { plural: pluralLabel })}>
            <MetricKpi label={pluralLabel} value={active.length} />
            <MetricKpi
              label={t("console.regions.regions.branchesIn", { plural: pluralLabel.toLowerCase() })}
              value={active.reduce((n, r) => n + r.branchCount, 0)}
            />
            <MetricKpi
              detail={data.unassigned.length ? t("console.regions.regions.openToMove") : undefined}
              label={t("console.regions.regions.branchesNotInOne")}
              tone={data.unassigned.length ? "warning" : undefined}
              value={data.unassigned.length}
            />
          </KpiStrip>
          <ResourceTable<RegionRow>
            ariaLabel={pluralLabel}
            columns={columns}
            csvFilename="regions"
            empty={{
              title: t("console.regions.regions.noneYet", { plural: pluralLabel.toLowerCase() }),
              description: data.canManage
                ? t("console.regions.regions.createFirst", { label: label.toLowerCase() })
                : t("console.regions.regions.ownersCreate", { plural: pluralLabel.toLowerCase() }),
              illustration: "onboarding",
            }}
            filters={[
              {
                id: "status",
                label: t("console.goals.fact.status"),
                allLabel: t("console.regions.regions.anyStatus"),
                options: [
                  { id: "active", label: t("console.goals.status.active") },
                  { id: "archived", label: t("console.athletes.status.archived") },
                ],
                match: (r, v) => (r.node.status ?? "active") === v,
              },
            ]}
            getRowId={(r) => r.node.id}
            resource={resource}
            search={(r) => `${r.node.name} ${r.branches.map((b) => b.name).join(" ")}`}
            searchPlaceholder={t("console.regions.regions.labelOrBranch", { label })}
            selectable={false}
            rowActions={
              data?.canManage
                ? [
                    {
                      id: "edit",
                      label: t("console.regions.edit.title"),
                      icon: <Pencil aria-hidden className="size-4" />,
                      onAction: (r) => void navigate(`${r.node.id}/edit`),
                    },
                  ]
                : []
            }
            onView={(r) => void navigate(r.node.id)}
          />
          {data.unassigned.length ? (
            <Panel
              title={t("console.regions.regions.branchesNotIn", { label: label.toLowerCase() })}
            >
              <ul className="divide-y divide-separator">
                {data.unassigned.map((b) => (
                  <li
                    key={b.scopeId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{b.name}</span>
                      <span className="type-small block text-muted">{teamsLine(t, b)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </>
      )}
      {data ? <BillingRegions board={data} /> : null}
    </div>
  );
}

/**
 * The commercial regions branches bill under — currency, tax, locale, time zone. Not scope
 * nodes: the list above is where branches sit, this is what they bill in. Owners and admins edit.
 */
function BillingRegions({ board }: { board: RegionsBoard }) {
  const t = useT();
  const [editing, setEditing] = useState<BillingRegionRow | "new" | null>(null);
  return (
    <>
      <Panel
        description={t("console.regions.billing.description")}
        title={t("console.regions.billing.title")}
      >
        <ul className="divide-y divide-separator">
          {board.billingRegions.map((r) => (
            <li
              key={r.region.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span className="min-w-0">
                <span className="block font-medium">
                  {r.region.name}
                  {!r.saved ? (
                    <span className="type-small ms-2 text-muted">
                      {t("console.regions.billing.derived")}
                    </span>
                  ) : null}
                </span>
                <span className="type-small block text-muted">
                  {t("console.regions.regions.vatLine", {
                    currency: r.region.currency,
                    rate: formatBps(r.region.taxBps),
                    timezone: r.region.timezone,
                  })}
                  {` · ${r.region.locale} · ${r.region.countries.join(", ")}`}
                </span>
                <span className="type-small block text-muted">
                  {r.branches.length
                    ? r.branches.map((b) => b.name).join(", ")
                    : t("console.regions.regions.noBranchesYet")}
                </span>
              </span>
              {board.canManage ? (
                <Button
                  aria-label={t("console.regions.billing.editNamed", { name: r.region.name })}
                  className="min-h-11 sm:min-h-9"
                  size="sm"
                  variant="secondary"
                  onPress={() => setEditing(r)}
                >
                  {t("console.regions.billing.edit")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {board.canManage ? (
          <Button
            className="mt-3 min-h-11 sm:min-h-9"
            size="sm"
            variant="secondary"
            onPress={() => setEditing("new")}
          >
            {t("console.regions.billing.new")}
          </Button>
        ) : null}
      </Panel>
      <OverlaySheet
        ariaLabel={t("console.regions.billing.title")}
        isOpen={editing !== null}
        size="md"
        onOpenChange={(o) => !o && setEditing(null)}
      >
        {editing ? (
          <BillingRegionEditor board={board} row={editing === "new" ? null : editing} />
        ) : null}
      </OverlaySheet>
    </>
  );
}

/** Percent text ("5", "7.5") → basis points; null when it isn't 0–100 with ≤ 2 decimals. */
const parsePercent = (text: string): number | null =>
  /^\d{1,3}(\.\d{1,2})?$/.test(text.trim()) && Number(text) <= 100
    ? Math.round(Number(text) * 100)
    : null;

function BillingRegionEditor({
  board,
  row,
}: {
  board: RegionsBoard;
  row: BillingRegionRow | null;
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const save = useSaveBillingRegion();
  const r = row?.region;
  const allBranches = board.billingRegions.flatMap((b) => b.branches);
  const [name, setName] = useState(r?.name ?? "");
  const [currency, setCurrency] = useState(
    r?.currency ?? board.billingRegions[0]?.region.currency ?? "",
  );
  const [locale, setLocale] = useState(r?.locale ?? board.billingRegions[0]?.region.locale ?? "");
  const [timezone, setTimezone] = useState(
    r?.timezone ?? board.billingRegions[0]?.region.timezone ?? "",
  );
  const [tax, setTax] = useState(r ? String(r.taxBps / 100) : "");
  const [countries, setCountries] = useState(r?.countries.join(", ") ?? "");
  const [branchIds, setBranchIds] = useState<string[]>(row?.branches.map((b) => b.scopeId) ?? []);
  const taxBps = parsePercent(tax);
  const countryList = countries
    .split(/[\s,]+/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  const draft = {
    name,
    currency: currency.trim().toUpperCase(),
    locale: locale.trim(),
    timezone: timezone.trim(),
    taxBps: taxBps ?? -1,
    countries: countryList,
  };
  const problem =
    taxBps === null
      ? t("console.regions.billing.taxProblem")
      : validateBillingRegion(
          draft,
          board.billingRegions.map((b) => b.region),
          r?.id,
        );
  const isDirty =
    !row ||
    JSON.stringify([draft, branchIds]) !==
      JSON.stringify([
        {
          name: r!.name,
          currency: r!.currency,
          locale: r!.locale,
          timezone: r!.timezone,
          taxBps: r!.taxBps,
          countries: [...r!.countries],
        },
        row.branches.map((b) => b.scopeId),
      ]);
  const submit = async () => {
    if (problem) return;
    try {
      await save.mutateAsync({
        ...(r ? { id: r.id } : {}),
        ...draft,
        branchIds: branchIds as Id<"scope">[],
      });
      notify.success(t("console.regions.billing.saved"), { description: draft.name.trim() });
      layer.forceClose();
    } catch (e) {
      notify.danger(t("console.regions.billing.saveFailed"), { description: errorMessage(e) });
    }
  };
  return (
    <ResourceDrawer
      primary={{
        label: t("console.regions.billing.save"),
        isDisabled: Boolean(problem),
        isPending: save.isPending,
        onPress: () => void submit(),
      }}
      subtitle={t("console.regions.billing.editorHint")}
      title={r ? r.name : t("console.regions.billing.new")}
    >
      <OverlayForm
        className="space-y-4"
        id="billing-region-form"
        isDirty={isDirty}
        onSubmit={() => void submit()}
      >
        <TextField isRequired value={name} onChange={setName}>
          <Label>{t("console.regions.billing.field.name")}</Label>
          <Input />
        </TextField>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField isRequired value={currency} onChange={setCurrency}>
            <Label>{t("console.regions.billing.field.currency")}</Label>
            <Input maxLength={3} />
          </TextField>
          <TextField isInvalid={taxBps === null} isRequired value={tax} onChange={setTax}>
            <Label>{t("console.regions.billing.field.tax")}</Label>
            <Input inputMode="decimal" />
          </TextField>
          <TextField isRequired value={locale} onChange={setLocale}>
            <Label>{t("console.regions.billing.field.locale")}</Label>
            <Input />
          </TextField>
          <TextField isRequired value={timezone} onChange={setTimezone}>
            <Label>{t("console.regions.billing.field.timezone")}</Label>
            <Input />
          </TextField>
        </div>
        <TextField isRequired value={countries} onChange={setCountries}>
          <Label>{t("console.regions.billing.field.countries")}</Label>
          <Input />
        </TextField>
        <EnumCombobox
          label={t("console.regions.billing.field.branches")}
          multiple
          options={allBranches.map((b) => ({ id: b.scopeId, label: b.name }))}
          value={branchIds}
          onChange={setBranchIds}
        />
        <p className="type-small text-muted">{t("console.regions.billing.branchesHint")}</p>
        {problem ? (
          <p className="type-small text-danger" role="alert">
            {problem}
          </p>
        ) : null}
      </OverlayForm>
    </ResourceDrawer>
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
      if (!r.applied)
        throw new Error(r.preview.blocked[0] ?? t("console.regions.regions.couldntTurnOn"));
      await qc.invalidateQueries({ queryKey: ["regions"] });
      notify.success(t("console.regions.regions.turnedOn", { plural: board.pluralLabel }), {
        description: t("console.regions.regions.turnedOnHint", {
          label: board.label.toLowerCase(),
        }),
      });
    } catch (e) {
      notify.danger(t("console.regions.regions.couldntChange"), {
        description: e instanceof Error && !("code" in e) ? e.message : errorMessage(e),
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={t("console.regions.regions.turnOn", { plural: board.pluralLabel.toLowerCase() })}>
      <EmptyNote
        illustration="onboarding"
        title={t("console.regions.regions.notPartYet", { plural: board.pluralLabel })}
      >
        {t("console.regions.regions.offBody", { label: board.label.toLowerCase() })}
        {board.unassigned.length
          ? ` ${t("console.regions.regions.offUnassigned", {
              branches: t("console.regions.regions.branchCount", {
                count: board.unassigned.length,
              }),
              label: board.label.toLowerCase(),
            })}`
          : ""}
      </EmptyNote>
      <div className="flex flex-wrap items-center justify-center gap-2 pb-6">
        {board.canManage ? (
          <Button className="min-h-11 sm:min-h-9" isPending={busy} onPress={() => void enable()}>
            {t("console.regions.regions.turnOn", { plural: board.pluralLabel.toLowerCase() })}
          </Button>
        ) : (
          <p className="type-small text-muted">
            {t("console.regions.regions.ownersAndAdminsCanTurn")}
          </p>
        )}
        <Link
          className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-link sm:min-h-9"
          to="/settings/structure"
        >
          {t("help.related.structureSettings.label")}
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

const regionFlow = (t: Translate) =>
  defineCreateFlow<RegionValues, RegionsBoard>({
    id: "regions.create",
    resource: "branches",
    tier: "drawer",
    module: "M1",
    title: t("console.regions.regions.newRegion"),
    description: t("console.regions.regions.aRegionGroupsBranchesMove"),
    submitLabel: t("console.regions.regions.submit"),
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
        title: t("console.goals.fact.description"),
        fields: (d) => [
          {
            name: "name",
            label: t("console.onb.staff.name"),
            kind: "text",
            required: true,
            placeholder: "UAE", // i18n-ignore: example value
            help: fieldHelp("newRegion", "name"),
          },
          {
            name: "parentId",
            label: t("console.settings.structure.parentLabelEdit"),
            kind: "select",
            required: true,
            description: t("console.regions.regions.theAcademyOrOrganizationThe"),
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
          if (!v.name.trim()) e.name = t("console.regions.regions.giveName");
          else if (v.name.trim().length > 80) e.name = t("console.regions.regions.max80");
          if (!v.parentId) e.parentId = t("console.regions.regions.chooseWhere");
          return e;
        },
      },
    ],
  });

export function RegionCreateRoute() {
  const t = useT();
  const flow = useMemo(() => regionFlow(t), [t]);
  const board = useAdminRegions();
  const save = useSaveRegion();
  return (
    <CreateFlow
      data={board.data}
      flow={flow}
      onSubmit={async (v) => {
        const node = await save.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          parentId: v.parentId as Id<"scope">,
        });
        notify.success(t("console.regions.regions.created"), { description: node.name });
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
  const fe = useFieldErrors(["name"]);
  /** A typed rename or a picked branch not yet moved in: closing or leaving asks first. */
  const isDirty = !!row && ((name !== null && name.trim() !== row.node.name) || adding !== null);

  const rename = async () => {
    if (!row || !name?.trim() || name.trim() === row.node.name) return;
    try {
      await save.mutateAsync({ id: row.node.id, name: name.trim(), parentId: row.node.parentId! });
      notify.success(t("console.regions.regions.renamed"), { description: name.trim() });
      setName(null);
    } catch (e) {
      const rest = fe.capture(e);
      notify.danger(t("console.regions.regions.couldntRename"), {
        description: rest.length ? rest.join("; ") : undefined,
      });
    }
  };
  const moveBranch = async (branchId: string, into: boolean) => {
    if (!row) return;
    try {
      await move.mutateAsync({
        branchId: branchId as Id<"scope">,
        regionId: into ? row.node.id : null,
      });
      notify.success(
        into ? t("console.regions.regions.movedIn") : t("console.regions.regions.movedOut"),
      );
      setAdding(null);
    } catch (e) {
      notify.danger(t("console.regions.regions.couldntMove"), { description: errorMessage(e) });
    }
  };

  return (
    <RouteDrawer
      ariaLabel={row?.node.name ?? t("console.regions.regions.regionFallback")}
      size="lg"
    >
      {board.isError ? (
        <ResourceDrawer hideCancel title={t("console.care.safety.settings.region")}>
          <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
        </ResourceDrawer>
      ) : !row ? (
        <ResourceDrawer
          hideCancel
          title={
            board.isPending
              ? t("console.common.loading.ellipsis")
              : t("console.regions.regions.notFound")
          }
        >
          {board.isPending ? (
            <RowsSkeleton label={t("console.common.loading.region")} rows={4} />
          ) : null}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel={t("console.goals.close")}
          meta={
            row.node.status === "archived" ? (
              <ToneChip label={t("console.athletes.status.archived")} tone="default" />
            ) : (
              <ToneChip
                label={t("console.regions.regions.branchCount", { count: row.branchCount })}
                tone="default"
              />
            )
          }
          secondary={
            manage && row.branchCount === 0
              ? [
                  {
                    label: t("console.athletes.statusAction.archive"),
                    variant: "danger-soft",
                    onPress: () => setConfirmArchive(true),
                  },
                ]
              : []
          }
          subtitle={t("console.regions.regions.inParent", { parent: row.parentName })}
          title={row.node.name}
        >
          <RouteOverlayForm
            className="space-y-6"
            id="region-edit"
            isDirty={isDirty}
            onSubmit={() => void rename()}
          >
            {manage ? (
              <DrawerSection title={t("console.onb.staff.name")}>
                <div className="flex flex-wrap items-end gap-2">
                  <TextField
                    className="min-w-0 flex-1"
                    value={name ?? row.node.name}
                    onChange={(v) => {
                      setName(v);
                      fe.clear("name");
                    }}
                    isInvalid={!!fe.errorOf("name")}
                  >
                    <Label>{t("console.regions.regions.regionName")}</Label>
                    <Input maxLength={80} />
                    {fe.errorOf("name") && <FieldError>{fe.errorOf("name")}</FieldError>}
                  </TextField>
                  <Button
                    className="min-h-11 sm:min-h-9"
                    isDisabled={!name?.trim() || name.trim() === row.node.name}
                    isPending={save.isPending}
                    variant="secondary"
                    onPress={() => void rename()}
                  >
                    {t("console.regions.regions.rename")}
                  </Button>
                </div>
              </DrawerSection>
            ) : null}
            <DrawerSection title={t("console.plan.page.branches")}>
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
                        <span className="type-small block text-muted">{teamsLine(t, b)}</span>
                      </span>
                      {manage ? (
                        <Button
                          className="min-h-11 sm:min-h-9"
                          isPending={move.isPending}
                          size="sm"
                          variant="tertiary"
                          onPress={() => void moveBranch(b.scopeId, false)}
                        >
                          {t("console.regions.regions.moveOut")}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="type-small text-muted">
                  {t("console.regions.regions.noBranchesInThisRegion")}
                </p>
              )}
            </DrawerSection>
            {manage && board.data!.unassigned.length ? (
              <DrawerSection title={t("console.regions.regions.moveABranchIn")}>
                <div className="flex flex-wrap items-end gap-2">
                  <EnumCombobox
                    className="min-w-0 flex-1"
                    label={t("console.analytics.branches.branch")}
                    options={board.data!.unassigned.map((b) => ({
                      id: b.scopeId,
                      label: b.name,
                      description: billingLine(t, b),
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
                    {t("console.regions.regions.moveIn")}
                  </Button>
                </div>
                <p className="type-small text-muted">{t("console.regions.regions.movesWith")}</p>
              </DrawerSection>
            ) : null}
          </RouteOverlayForm>
        </ResourceDrawer>
      )}
      <ConfirmDialog
        isOpen={confirmArchive}
        spec={{
          title: t("console.regions.regions.archiveTitle", {
            name: row?.node.name ?? t("console.regions.regions.regionFallback"),
          }),
          body: row?.branchCount
            ? t("console.regions.regions.archiveBlocked")
            : t("console.regions.regions.archiveBody"),
          confirmLabel: t("console.athletes.statusAction.archive"),
          tone: "danger",
        }}
        onConfirm={async () => {
          if (!row) return;
          try {
            await archive.mutateAsync({ regionId: row.node.id });
            notify.success(t("console.regions.regions.archived"));
            // The region is gone: leave without the discard prompt.
            void navigate("/academy/regions", { state: { isSubmitSuccessful: true } });
          } catch (e) {
            notify.danger(t("console.regions.regions.couldntArchive"), {
              description: errorMessage(e),
            });
          }
        }}
        onOpenChange={setConfirmArchive}
      />
    </RouteDrawer>
  );
}
