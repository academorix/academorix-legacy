import {
  maskTaxNumber,
  missingTaxDetails,
  type BusinessEntity,
  type BusinessEntityType,
} from "@academorix/domain";
import { TriangleExclamation } from "@gravity-ui/icons";
import { Tooltip, Button, SearchField } from "@heroui/react";
import { useCreate, useUpdate, type HttpError } from "@refinedev/core";
import { Plus } from "@gravity-ui/icons";
import { useCallback, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { useConsoleList } from "../refine";
import { EmptyNote, RowsSkeleton, ErrorNote } from "../ui";
import { SettingsCard } from "./kit";
import { ViewSegment } from "../layout";
import { EnumCombobox } from "../pickers";
import { useI18n, useT } from "@/lib/i18n";

/*
 * Business entities management moved to Settings → Invoicing & tax (entities card).
 */

const COUNTRIES = ["AE", "SA", "BH", "OM", "QA", "KW", "GB"] as const;

/** A country's name in the reader's language (catalog first, then Intl). */
function useCountryName() {
  const { t, formatLocale } = useI18n();
  return useCallback(
    (c: string) => t.dynamic(`console.signup.country.${c}`, regionName(c, formatLocale)),
    [t, formatLocale],
  );
}
/** Regional-indicator flag from an ISO code (decorative; the name is always written). */
const flag = (c: string) =>
  c.length === 2
    ? String.fromCodePoint(...[...c.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65))
    : "";
const TYPE_LABEL = {
  company: "console.settings.organization.type.company",
  individual: "console.settings.organization.type.individual",
} as const satisfies Record<BusinessEntityType, string>;

/** `missingTaxDetails()` names fields in English; show them in the reader's language. */
const MISSING_LABEL: Record<
  string,
  "console.settings.organization.vatNumber" | "console.settings.organization.commercialRegistration"
> = {
  "VAT number": "console.settings.organization.vatNumber",
  "Commercial registration": "console.settings.organization.commercialRegistration",
};
const missingLabel = (t: Translate, x: string) => {
  const key = MISSING_LABEL[x];
  return key ? t(key) : x;
};

const regionName = (code: string, locale = "en") => {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

type Sort = "name" | "country" | "scopes";
type Translate = ReturnType<typeof useT>;

function useEntityColumns(): readonly ResourceColumn<BusinessEntity>[] {
  const t = useT();
  const countryName = useCountryName();
  return useMemo(() => {
    const missingText = (m: readonly string[]) =>
      t("console.settings.organization.missing", {
        items: m.map((x) => missingLabel(t, x)).join(t("console.settings.organization.and")),
      });
    return [
      {
        id: "legalName",
        header: t("console.settings.organization.legalName"),
        isPrimary: true,
        minWidth: 200,
        sortable: true,
        value: (e) => e.legalName,
        cell: (e) => {
          const missing = missingTaxDetails(e);
          return (
            <span className="flex items-center gap-2.5">
              <span aria-hidden className="text-lg leading-none">
                {flag(e.country)}
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 font-semibold">
                  {e.legalName}
                  {missing.length ? (
                    <Tooltip delay={150}>
                      <Tooltip.Trigger aria-label={missingText(missing)} className="inline-flex">
                        <TriangleExclamation aria-hidden className="size-3.5 text-warning" />
                      </Tooltip.Trigger>
                      <Tooltip.Content>{missingText(missing)}</Tooltip.Content>
                    </Tooltip>
                  ) : null}
                </span>
                <span className="type-small text-muted">{countryName(e.country)}</span>
              </span>
            </span>
          );
        },
      },
      {
        id: "type",
        header: t("console.settings.organization.type"),
        sortable: true,
        value: (e) => t(TYPE_LABEL[e.type]),
      },
      {
        id: "vatCr",
        header: t("console.settings.organization.vatCr"),
        minWidth: 140,
        value: (e) => maskTaxNumber(e.vatNumber),
        cell: (e) => (
          <span className="type-data text-sm">
            <span className="block">
              {t("console.settings.organization.vatMasked", { number: maskTaxNumber(e.vatNumber) })}
            </span>
            <span className="block text-muted">
              {t("console.settings.organization.crMasked", { number: maskTaxNumber(e.crNumber) })}
            </span>
          </span>
        ),
      },
      {
        id: "scopes",
        header: t("console.settings.organization.scopes"),
        align: "end",
        sortable: true,
        value: (e) => e.assignedScopeIds.length,
        cell: (e) => <span className="type-data text-end">{e.assignedScopeIds.length}</span>,
      },
    ];
  }, [t, countryName]);
}

function EntitiesTable({
  rows,
  resource,
  onOpen,
}: {
  rows: readonly BusinessEntity[];
  resource: ReturnType<typeof useResource<BusinessEntity>>;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const columns = useEntityColumns();
  if (rows.length === 0) return <EmptyNote title={t("console.settings.organization.noEntities")} />;
  return (
    <ResourceTable
      ariaLabel={t("console.settings.organization.entitiesTitle")}
      columns={columns}
      csvFilename="business-entities"
      getRowId={(e) => e.id}
      resource={resource}
      searchPlaceholder={t("console.settings.organization.entitySearch")}
      selectable={false}
      onView={(e) => onOpen(e.id)}
    />
  );
}

export function BusinessEntitiesCard() {
  const t = useT();
  const countryName = useCountryName();
  const navigate = useNavigate();
  const entitiesList = useConsoleList<BusinessEntity>("business-entities");
  const entities = useResource<BusinessEntity>({
    noun: "entity",
    plural: "entities",
    module: "M6",
    list: entitiesList,
  });

  const [tab, setTab] = useState<"active" | "archived">("active");
  const [q, setQ] = useState("");
  const [type, setType] = useState<"all" | BusinessEntityType>("all");
  const [sort, setSort] = useState<Sort>("name");

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (entitiesList.data ?? [])
      .filter((e) => e.status === tab)
      .filter((e) => type === "all" || e.type === type)
      .filter(
        (e) =>
          !needle ||
          [e.legalName, countryName(e.country), e.vatNumber ?? "", e.crNumber ?? ""].some((s) =>
            s.toLowerCase().includes(needle),
          ),
      )
      .sort((a, b) =>
        sort === "scopes"
          ? b.assignedScopeIds.length - a.assignedScopeIds.length
          : sort === "country"
            ? countryName(a.country).localeCompare(countryName(b.country))
            : a.legalName.localeCompare(b.legalName),
      );
  }, [entitiesList.data, tab, type, q, sort, countryName]);

  const count = (s: "active" | "archived") =>
    entitiesList.data?.filter((e) => e.status === s).length ?? 0;

  return (
    <SettingsCard
      action={
        <Button size="sm" variant="secondary" onPress={() => void navigate("entities/new")}>
          <Plus aria-hidden className="size-4" />
          {t("console.settings.organization.add")}
        </Button>
      }
      flush
      helper={t("console.settings.organization.entitiesHelper")}
      title={t("console.settings.organization.entitiesTitle")}
    >
      <>
        <div className="flex flex-wrap items-end gap-2 px-4 pt-3 sm:px-5">
          <ViewSegment
            ariaLabel={t("console.settings.organization.entityStatus")}
            options={[
              {
                id: "active",
                label: (
                  <>
                    {t("console.settings.organization.active")}{" "}
                    <span className="ms-1 tabular-nums text-muted">{count("active")}</span>
                  </>
                ),
                textValue: `${t("console.settings.organization.active")} ${count("active")}`,
              },
              {
                id: "archived",
                label: (
                  <>
                    {t("console.settings.organization.archived")}{" "}
                    <span className="ms-1 tabular-nums text-muted">{count("archived")}</span>
                  </>
                ),
                textValue: `${t("console.settings.organization.archived")} ${count("archived")}`,
              },
            ]}
            value={tab}
            onChange={setTab}
          />
          <div className="ms-auto flex flex-wrap gap-2">
            <SearchField
              aria-label={t("console.settings.organization.searchEntities")}
              className="w-44"
              value={q}
              onChange={setQ}
            >
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder={t("console.settings.organization.search")} />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
            <EnumCombobox
              allLabel={t("console.settings.organization.allTypes")}
              className="w-40"
              hideLabel
              label={t("console.settings.organization.type")}
              options={[
                { id: "company", label: t("console.settings.organization.companies") },
                { id: "individual", label: t("console.settings.organization.individuals") },
              ]}
              value={type}
              onChange={(k) => setType((k ?? "all") as typeof type)}
            />
            <EnumCombobox
              className="w-40"
              hideLabel
              label={t("console.settings.organization.sortBy")}
              options={[
                { id: "name", label: t("console.settings.organization.sortName") },
                { id: "country", label: t("console.settings.organization.country") },
                { id: "scopes", label: t("console.settings.organization.sortScopes") },
              ]}
              value={sort}
              onChange={(k) => k && setSort(k as Sort)}
            />
          </div>
        </div>
        {(["active", "archived"] as const).map((s) => (
          <div key={s} className="pt-2" hidden={s !== tab}>
            {entitiesList.isError && !entitiesList.data ? (
              <ErrorNote error={entitiesList.error} onRetry={() => void entitiesList.refetch()} />
            ) : !entitiesList.data ? (
              <div className="px-4 pb-4">
                <RowsSkeleton label={t("console.settings.organization.loadingEntities")} rows={3} />
              </div>
            ) : (
              <EntitiesTable
                resource={entities}
                rows={rows}
                onOpen={(id) => void navigate(`entities/${id}`)}
              />
            )}
          </div>
        ))}
      </>
    </SettingsCard>
  );
}

// --- drawers ---------------------------------------------------------------------------

interface EntityValues {
  [k: string]: unknown;
  legalName: string;
  country: string;
  type: string;
  vatNumber: string;
  crNumber: string;
  address: string;
}

const entityFields = (t: Translate, countryName: (c: string) => string) =>
  [
    {
      name: "legalName",
      label: t("console.settings.organization.legalName"),
      kind: "text" as const,
      required: true,
      wide: true,
    },
    {
      name: "type",
      label: t("console.settings.organization.type"),
      kind: "select" as const,
      required: true,
      options: [
        { id: "company", label: t("console.settings.organization.type.company") },
        { id: "individual", label: t("console.settings.organization.type.soleTrader") },
      ],
    },
    {
      name: "country",
      label: t("console.settings.organization.country"),
      kind: "select" as const,
      required: true,
      options: COUNTRIES.map((id) => ({ id, label: countryName(id) })),
    },
    {
      name: "vatNumber",
      label: t("console.settings.organization.vatNumber"),
      kind: "text" as const,
      description: t("console.settings.organization.vatNumberHint"),
    },
    {
      name: "crNumber",
      label: t("console.settings.organization.commercialRegistration"),
      kind: "text" as const,
      hidden: (v: Record<string, unknown>) => v.type !== "company",
    },
    {
      name: "address",
      label: t("console.settings.organization.registeredAddress"),
      kind: "textarea" as const,
    },
  ] as const;

const toVars = (v: EntityValues) => ({
  legalName: v.legalName.trim(),
  country: v.country,
  type: v.type as BusinessEntityType,
  vatNumber: v.vatNumber.trim() || null,
  crNumber: v.type === "company" ? v.crNumber.trim() || null : null,
  address: v.address.trim(),
});

export function EntityCreateRoute() {
  const t = useT();
  const countryName = useCountryName();
  const create = useCreate<BusinessEntity, HttpError>();
  const flow = useMemo(
    () =>
      defineCreateFlow<EntityValues, object>({
        id: "settings.entity",
        resource: "business-entities",
        tier: "drawer",
        module: "M6",
        title: t("console.settings.organization.addEntityTitle"),
        description: t("console.settings.organization.addEntityDescription"),
        submitLabel: t("console.settings.organization.addEntity"),
        review: false,
        initialValues: () => ({
          legalName: "",
          country: "AE",
          type: "company",
          vatNumber: "",
          crNumber: "",
          address: "",
        }),
        steps: [
          {
            id: "entity",
            title: t("console.settings.organization.entity"),
            fields: () => [...entityFields(t, countryName)],
          },
        ],
      }),
    [t, countryName],
  );
  return (
    <CreateFlow
      data={{}}
      flow={flow}
      onSubmit={async (v) => {
        await create.mutateAsync({
          resource: "business-entities",
          values: toVars(v),
          successNotification: () => ({
            type: "success",
            message: t("console.settings.organization.entityAdded", { name: v.legalName.trim() }),
          }),
          errorNotification: false,
        });
      }}
    />
  );
}

export function EntityEditRoute() {
  const t = useT();
  const countryName = useCountryName();
  const { entityId = "" } = useParams();
  const list = useConsoleList<BusinessEntity>("business-entities");
  const e = list.data?.find((x) => x.id === entityId);
  const update = useUpdate<BusinessEntity, HttpError>();
  const flow = useMemo(
    () =>
      defineCreateFlow<EntityValues, BusinessEntity>({
        id: "settings.entity.edit",
        resource: "business-entities",
        action: "edit",
        tier: "drawer",
        module: "M6",
        title: e ? e.legalName : t("console.settings.organization.businessEntity"),
        submitLabel: t("console.settings.kit.save"),
        review: false,
        initialValues: (x) => ({
          legalName: x.legalName,
          country: x.country,
          type: x.type,
          vatNumber: x.vatNumber ?? "",
          crNumber: x.crNumber ?? "",
          address: x.address,
        }),
        steps: [
          {
            id: "entity",
            title: t("console.settings.organization.entity"),
            fields: () => [...entityFields(t, countryName)],
          },
        ],
      }),
    [e, t, countryName],
  );
  const missing = e ? missingTaxDetails(e) : [];
  return (
    <CreateFlow
      data={e}
      flow={flow}
      secondary={
        e
          ? [
              {
                label:
                  e.status === "active"
                    ? t("console.settings.organization.archive")
                    : t("console.settings.organization.restore"),
                variant: e.status === "active" ? "danger-soft" : "secondary",
                access: { resource: "business-entities", action: "edit" },
                onPress: () =>
                  void update.mutateAsync({
                    resource: "business-entities",
                    id: e.id,
                    values: { status: e.status === "active" ? "archived" : "active" },
                    successNotification: () => ({
                      type: "success",
                      message: t(
                        e.status === "active"
                          ? "console.settings.organization.entityArchived"
                          : "console.settings.organization.entityRestored",
                        { name: e.legalName },
                      ),
                    }),
                  }),
              },
            ]
          : undefined
      }
      subtitle={
        e ? (
          <>
            {t("console.settings.organization.scopesInvoice", { count: e.assignedScopeIds.length })}
            {missing.length ? (
              <span className="block text-warning">
                {t("console.settings.organization.missingSentence", {
                  items: missing
                    .map((x) => missingLabel(t, x))
                    .join(t("console.settings.organization.and")),
                })}
              </span>
            ) : null}
          </>
        ) : undefined
      }
      onSubmit={async (v) => {
        await update.mutateAsync({
          resource: "business-entities",
          id: entityId,
          values: toVars(v),
          successNotification: () => ({
            type: "success",
            message: t("console.settings.organization.entitySaved", { name: v.legalName.trim() }),
          }),
          errorNotification: false,
        });
      }}
    />
  );
}
