import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform";
import {
  canRequestVerification,
  dataRegion,
  dataRegionName,
  DPA_VERSION,
  isSignupCountry,
  isSignupLanguage,
  isValidIban,
  maskTaxNumber,
  missingTaxDetails,
  normalizeWorkspaceSlug,
  SIGNUP_COUNTRIES,
  SIGNUP_LANGUAGES,
  SIGNUP_SPORTS,
  sport,
  verificationBlockers,
  workspaceSlugProblem,
  type Account,
  type BusinessEntity,
  type BusinessEntityType,
  type BusinessEntityVerification,
  type SignupLanguage,
} from "@academorix/domain";
import {
  CircleCheck,
  CircleDashed,
  CircleXmark,
  Clock,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Chip, SearchField, Tooltip } from "@heroui/react";
import {
  useCan,
  useCreate,
  useCustomMutation,
  useInvalidate,
  useOne,
  useUpdate,
  type HttpError,
} from "@refinedev/core";
import { useCallback, useMemo, useState } from "react";
import { Outlet, useNavigate, useParams } from "react-router";

import type { AccountAcademy as AcademyRow, FileRef } from "@academorix/api";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useCreateAcademy, useSetEntityVatStatus } from "@academorix/api/react";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { useConsoleList } from "../refine";
import { ErrorNote, RowsSkeleton } from "../ui";
import { WorkspaceLogo } from "../workspace/workspace-picker";
import { toEditPatch, toVars, type EntityEditValues, type EntityValues } from "./entity-form-model";
import { ContextualSaveBar, ReadOnlyNote, SettingsCard, SettingsFields, SettingsPage } from "./kit";
import { OrganizationMembersCard, OrganizationOverviewCard } from "./organization-overview";
import { VatStatusCard } from "./vat-status";
import { EnumCombobox } from "../pickers";
import { ViewSegment } from "../layout";
import { SummaryTable } from "@/components/platform/summary-table";
import { DataRegionHostingLabel, DataRegionLabel } from "@/components/platform/data-region";
import { T, useI18n, useT } from "@/components/i18n/i18n";
import { workspaceHost } from "@/functions/workspace-host.function";

/*
 * /settings/organization (≈ Shopify's Organization page): the account's name and the
 * academies under the account. The business entities that invoice (legal name, country, type,
 * masked VAT / CR, how many scopes use each, a warning when tax details are missing) render
 * through `BusinessEntitiesCard` on /settings/invoicing (spec 056), with drawers at
 * invoicing/entities/new and invoicing/entities/:entityId; "Create academy"
 * (academies/new) creates a new academy through `POST /signup/academy` and switches into it.
 * The academies table names two facts per academy (ACA-2872 r3): the academy's region (flag +
 * the country's full name) and where its personal data is hosted (map pin + the place).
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

/** `missingTaxDetails()` / `verificationBlockers()` name fields in English; show them translated. */
const MISSING_LABEL: Record<
  string,
  | "console.settings.organization.vatNumber"
  | "console.settings.organization.commercialRegistration"
  | "console.settings.organization.iban"
  | "console.settings.organization.legalDocument"
> = {
  "VAT number": "console.settings.organization.vatNumber",
  "Commercial registration": "console.settings.organization.commercialRegistration",
  IBAN: "console.settings.organization.iban",
  "Legal document": "console.settings.organization.legalDocument",
};

/** Verification (KYB) status: a word and an icon, never colour alone. */
const VERIFICATION: Record<
  BusinessEntityVerification,
  {
    labelKey:
      | "console.settings.organization.verification.unverified"
      | "console.settings.organization.verification.pending"
      | "console.settings.organization.verification.verified"
      | "console.settings.organization.verification.rejected";
    color: "default" | "warning" | "success" | "danger";
    icon: typeof Clock;
  }
> = {
  unverified: {
    labelKey: "console.settings.organization.verification.unverified",
    color: "default",
    icon: CircleDashed,
  },
  pending: {
    labelKey: "console.settings.organization.verification.pending",
    color: "warning",
    icon: Clock,
  },
  verified: {
    labelKey: "console.settings.organization.verification.verified",
    color: "success",
    icon: CircleCheck,
  },
  rejected: {
    labelKey: "console.settings.organization.verification.rejected",
    color: "danger",
    icon: CircleXmark,
  },
};

function VerificationChip({ status }: { status: BusinessEntityVerification | undefined }) {
  const t = useT();
  const v = VERIFICATION[status ?? "unverified"];
  return (
    <Chip color={v.color} size="sm" variant="soft">
      <v.icon aria-hidden className="size-3" />
      <Chip.Label>{t(v.labelKey)}</Chip.Label>
    </Chip>
  );
}

const missingLabel = (t: Translate, x: string) => {
  const key = MISSING_LABEL[x];
  return key ? t(key) : x;
};

type Sort = "name" | "country" | "scopes";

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
              <span aria-hidden className="type-body-lg leading-none">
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
          <span className="type-data type-small">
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
        id: "verification",
        header: t("console.settings.organization.verification"),
        sortable: true,
        value: (e) => t(VERIFICATION[e.verificationStatus ?? "unverified"].labelKey),
        cell: (e) => <VerificationChip status={e.verificationStatus} />,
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
  if (rows.length === 0)
    return (
      <EmptyState
        title={t("console.settings.organization.noEntities")}
        why={t("console.settings.organization.noEntitiesWhy")}
      />
    );
  return (
    <ResourceTable
      ariaLabel={t("console.settings.organization.entitiesTitle")}
      columns={columns}
      csvFilename="business-entities"
      getRowId={(e) => e.id}
      resource={resource}
      searchPlaceholder={t("console.settings.organization.entitySearch")}
      onView={(e) => onOpen(e.id)}
    />
  );
}

const STATUS: Record<
  AcademyRow["status"],
  {
    labelKey:
      | "console.settings.organization.status.active"
      | "console.settings.organization.status.setup"
      | "console.settings.organization.status.suspended";
    color: "success" | "default" | "warning";
    icon: typeof Clock;
  }
> = {
  active: {
    labelKey: "console.settings.organization.status.active",
    color: "success",
    icon: CircleCheck,
  },
  setup: { labelKey: "console.settings.organization.status.setup", color: "default", icon: Clock },
  suspended: {
    labelKey: "console.settings.organization.status.suspended",
    color: "warning",
    icon: TriangleExclamation,
  },
};

function useAcademyColumns() {
  const t = useT();
  return useMemo(
    () => [
      {
        id: "name",
        header: t("console.settings.organization.academy"),
        cell: (a: AcademyRow) => (
          <span className="flex items-center gap-2.5">
            <WorkspaceLogo
              size={32}
              workspace={{ name: a.name, logoUrl: null, brandColor: a.brandColor }}
            />
            <span className="min-w-0">
              <span className="block font-semibold">{a.name}</span>
              <span className="block font-mono type-caption text-muted">
                {workspaceHost(a.slug) ?? a.slug}
              </span>
            </span>
          </span>
        ),
      },
      {
        id: "type",
        header: t("console.settings.organization.type"),
        cell: (a: AcademyRow) => <span className="type-small">{a.businessTypeLabel}</span>,
      },
      {
        // ACA-2872 r3 (ADR 0046): two facts, never one chip. The region the academy operates in:
        // its flag, then the country's full name. A property of the academy, read-only.
        id: "region",
        header: t("console.settings.organization.academyRegion"),
        cell: (a: AcademyRow) => {
          const r = dataRegion(a.dataRegion);
          return r ? <DataRegionLabel region={r} /> : null;
        },
      },
      {
        // Where the academy's personal data is hosted: the map pin, then the place, drawn by the
        // one hosting label every console screen uses (ui.md "Flags", ACA-2872 r2). The flag and
        // the pin are decorative, so the words are the cell's whole accessible text.
        id: "hosting",
        header: t("dataRegion.personalDataHostedIn"),
        cell: (a: AcademyRow) => {
          const r = dataRegion(a.dataRegion);
          return r ? <DataRegionHostingLabel region={r} /> : null;
        },
      },
      {
        id: "status",
        header: t("console.settings.organization.status"),
        cell: (a: AcademyRow) => {
          const st = STATUS[a.status];
          return (
            <Chip color={st.color} size="sm" variant="soft">
              <st.icon aria-hidden className="size-3" />
              <Chip.Label>{t(st.labelKey)}</Chip.Label>
            </Chip>
          );
        },
      },
    ],
    [t],
  );
}

/** The business entities that invoice; lives on /settings/invoicing (spec 056: not under Organization). */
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

export function OrganizationSettingsPage() {
  const t = useT();
  const academyColumns = useAcademyColumns();
  const navigate = useNavigate();
  const canTenant = useCan({ resource: "tenant-settings", action: "list" });
  const canEdit = useCan({ resource: "account", action: "edit" });
  const account = useOne<Account, HttpError>({
    resource: "account",
    id: "current",
    errorNotification: false,
  });
  const rename = useUpdate<Account, HttpError>();
  const academies = useConsoleList<AcademyRow>("academies");
  const [name, setName] = useState<string | null>(null);
  // ADR 0046: a region filter only when the organization's academies live in 2+ regions.
  const { locale } = useI18n();
  const [region, setRegion] = useState<string>("all");
  const academyRegions = useMemo(
    () => [...new Set((academies.data ?? []).map((a) => a.dataRegion))],
    [academies.data],
  );
  const shownAcademies = useMemo(
    () =>
      (academies.data ?? []).filter(
        (a) => academyRegions.length < 2 || region === "all" || a.dataRegion === region,
      ),
    [academies.data, academyRegions, region],
  );

  if (canTenant.data && !canTenant.data.can)
    return (
      <SettingsPage title={t("console.settings.organization.title")}>
        <ReadOnlyNote>{t("console.settings.organization.ownersOnly")}</ReadOnlyNote>
      </SettingsPage>
    );

  const saved = account.result?.name ?? "";
  const current = name ?? saved;
  const dirty = name !== null && name !== saved;

  return (
    <SettingsPage
      description={t("console.settings.organization.description")}
      title={t("console.settings.organization.title")}
    >
      <SettingsCard
        helper={t("console.settings.organization.accountHelper")}
        title={t("console.settings.organization.accountTitle")}
      >
        {account.result ? (
          <SettingsFields
            disabled={!canEdit.data?.can}
            fields={[
              {
                name: "name",
                label: t("console.settings.organization.accountName"),
                kind: "text",
                required: true,
                wide: true,
              },
            ]}
            values={{ name: current }}
            onChange={(_, v) => setName(typeof v === "string" ? v : "")}
          />
        ) : account.query.isError ? (
          <ErrorNote error={account.query.error} onRetry={() => void account.query.refetch()} />
        ) : (
          <RowsSkeleton label={t("console.settings.organization.loadingAccount")} rows={1} />
        )}
      </SettingsCard>

      <OrganizationOverviewCard organizationId={account.result?.id} />
      <OrganizationMembersCard
        academyNames={Object.fromEntries((academies.data ?? []).map((a) => [a.id, a.name]))}
        organizationId={account.result?.id}
      />

      <SettingsCard
        action={
          <Button size="sm" variant="secondary" onPress={() => void navigate("academies/new")}>
            <Plus aria-hidden className="size-4" />
            {t("console.settings.organization.createAcademy")}
          </Button>
        }
        flush
        helper={t("console.settings.organization.academiesHelper")}
        title={t("console.settings.organization.academiesTitle")}
      >
        {academies.isError && !academies.data ? (
          <ErrorNote error={academies.error} onRetry={() => void academies.refetch()} />
        ) : !academies.data ? (
          <div className="px-4 py-4">
            <RowsSkeleton label={t("console.settings.organization.loadingAcademies")} rows={2} />
          </div>
        ) : (
          <>
            {academyRegions.length >= 2 ? (
              <div className="px-4 pt-3 sm:px-5">
                <EnumCombobox
                  allLabel={t("console.settings.organization.allRegions")}
                  className="w-48"
                  hideLabel
                  label={t("console.settings.organization.academyRegion")}
                  options={academyRegions.flatMap((id) => {
                    const r = dataRegion(id);
                    return r ? [{ id, label: dataRegionName(r, locale) }] : [];
                  })}
                  value={region}
                  onChange={(k) => setRegion(k ?? "all")}
                />
              </div>
            ) : null}
            <SummaryTable
              caption={t("console.settings.organization.academiesTitle")}
              columns={academyColumns}
              rows={shownAcademies}
              getRowId={(a) => a.id}
            />
          </>
        )}
      </SettingsCard>

      <ContextualSaveBar
        dirty={dirty}
        saving={rename.mutation.isPending}
        onDiscard={() => setName(null)}
        onSave={() =>
          void rename
            .mutateAsync({
              resource: "account",
              id: "current",
              values: { name: current },
              successNotification: () => ({
                type: "success",
                message: t("console.settings.organization.accountSaved"),
              }),
            })
            .then(() => setName(null))
            .catch(() => undefined)
        }
      />
      <Outlet />
    </SettingsPage>
  );
}

// --- drawers ---------------------------------------------------------------------------

type Translate = ReturnType<typeof useT>;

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
      name: "vatEffectiveFrom",
      label: t("console.vat.effectiveFrom"),
      kind: "date" as const,
      description: t("console.vat.effectiveFromHint"),
      // A tax number registers the entity for VAT from this day (review finding 6).
      hidden: (v: Record<string, unknown>) =>
        typeof v.vatNumber !== "string" || !v.vatNumber.trim(),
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
      // Issuing refuses an entity without an address (commerce `invoicing_entity_incomplete`).
      required: true,
    },
  ] as const;

/** Bank account fields for the edit drawer; `saved` is the masked IBAN on file, if any. */
const bankFields = (t: Translate, saved: string | null) =>
  [
    {
      name: "bankName",
      label: t("console.settings.organization.bankName"),
      kind: "text" as const,
      section: t("console.settings.organization.bankSection"),
    },
    {
      name: "bankAccountName",
      label: t("console.settings.organization.bankAccountName"),
      kind: "text" as const,
      section: t("console.settings.organization.bankSection"),
    },
    {
      name: "iban",
      label: t("console.settings.organization.iban"),
      kind: "text" as const,
      wide: true,
      section: t("console.settings.organization.bankSection"),
      placeholder: saved ?? "AE07 0331 2345 6789 0123 456",
      description: saved
        ? t("console.settings.organization.ibanSaved", { iban: saved })
        : t("console.settings.organization.ibanHint"),
      validate: (value: unknown) =>
        typeof value === "string" && value.trim() && !isValidIban(value)
          ? t("console.settings.organization.ibanInvalid")
          : null,
    },
  ] as const;

export function EntityCreateRoute() {
  const t = useT();
  const countryName = useCountryName();
  const create = useCreate<BusinessEntity, HttpError>();
  const saveVat = useSetEntityVatStatus();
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
          vatEffectiveFrom: "",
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
        const made = await create.mutateAsync({
          resource: "business-entities",
          values: toVars(v),
          successNotification: () => ({
            type: "success",
            message: t("console.settings.organization.entityAdded", { name: v.legalName.trim() }),
          }),
          errorNotification: false,
        });
        // A number given at creation registers the entity; the day VAT applies from is explicit.
        // The entity exists by now: a failure here must not leave the drawer open (a second submit
        // would create a second entity), so it is reported and the drawer closes.
        const number = v.vatNumber.trim();
        if (number && v.vatEffectiveFrom && made.data?.id)
          await saveVat
            .mutateAsync({
              id: made.data.id,
              status: "registered",
              vatNumber: number,
              effectiveFrom: v.vatEffectiveFrom,
            })
            .catch(() =>
              notify.warning(t("console.vat.createDateFailed"), {
                description: t("console.vat.createDateFailedBody"),
              }),
            );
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
  const verify = useCustomMutation<BusinessEntity, HttpError>();
  const invalidate = useInvalidate();
  const flow = useMemo(
    () =>
      defineCreateFlow<EntityEditValues, BusinessEntity>({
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
          bankName: x.bankName ?? "",
          bankAccountName: x.bankAccountName ?? "",
          iban: "",
          // A saved document was attached once its upload finished; files re-checks the scan
          // verdict on every download.
          documents: (x.documents ?? []).map((d): FileRef => ({
            ...d,
            id: d.id as FileRef["id"],
            status: "clean",
          })),
        }),
        steps: [
          {
            id: "entity",
            title: t("console.settings.organization.entity"),
            // The VAT number is part of the VAT answer below (registered from a day), not a
            // free field: typing it here would leave the entity unregistered (review finding 6).
            fields: () => [
              ...entityFields(t, countryName).filter(
                (f) => f.name !== "vatNumber" && f.name !== "vatEffectiveFrom",
              ),
              ...bankFields(t, e?.ibanMasked ?? null),
            ],
            render: ({ values, set }) => (
              <>
                {e ? <VatStatusCard entity={e} /> : null}
                <section className="space-y-2">
                  <h3 className="type-label">
                    {t("console.settings.organization.documentsSection")}
                  </h3>
                  <FileDropzone
                    multiple
                    accept={["application/pdf", "image/*"]}
                    description={t("console.settings.organization.documentsHint")}
                    label={t("console.settings.organization.documentsLabel")}
                    maxFiles={10}
                    entityId={e?.id}
                    purpose="entity_document"
                    value={values.documents as readonly FileRef[]}
                    onChange={(v) => set("documents", v)}
                  />
                </section>
              </>
            ),
          },
        ],
      }),
    [e, t, countryName],
  );
  const missing = e ? missingTaxDetails(e) : [];
  const blockers = e ? verificationBlockers(e) : [];
  const requestVerification = async (entity: BusinessEntity) => {
    await verify.mutateAsync({
      url: "business-entities/verification",
      method: "post",
      values: { id: entity.id },
      successNotification: () => ({
        type: "success",
        message: t("console.settings.organization.verificationRequested", {
          name: entity.legalName,
        }),
      }),
    });
    await invalidate({ resource: "business-entities", invalidates: ["list"] });
  };
  return (
    <CreateFlow
      data={e}
      flow={flow}
      secondary={
        e
          ? [
              ...(e.status === "active" &&
              (e.verificationStatus ?? "unverified") !== "verified" &&
              e.verificationStatus !== "pending"
                ? [
                    {
                      label: t("console.settings.organization.requestVerification"),
                      variant: "secondary" as const,
                      access: { resource: "business-entities", action: "edit" },
                      isPending: verify.mutation.isPending,
                      isDisabled: !canRequestVerification(e),
                      onPress: () => void requestVerification(e).catch(() => undefined),
                    },
                  ]
                : []),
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
            <span className="mt-1.5 flex flex-wrap items-center gap-2">
              <VerificationChip status={e.verificationStatus} />
              {blockers.length && e.status === "active" ? (
                <span className="type-small text-muted">
                  {t("console.settings.organization.verificationBlocked", {
                    items: blockers
                      .map((x) => missingLabel(t, x))
                      .join(t("console.settings.organization.and")),
                  })}
                </span>
              ) : null}
            </span>
            {(e.verificationStatus ?? "unverified") !== "unverified" ? (
              <span className="type-small block text-muted">
                {t("console.settings.organization.verificationEditNote")}
              </span>
            ) : null}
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
          values: toEditPatch(v),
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

interface AcademyValues extends Record<string, unknown> {
  name: string;
  slug: string;
  country: string;
  language: string;
  sports: string[];
  idempotencyKey: string;
}

const regionName = (code: string, locale = "en") => {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};
const LANGUAGE_LABEL: Record<SignupLanguage, string> = {
  en: "English",
  ar: "العربية",
  ru: "Русский",
};

/**
 * Settings → Organization → Create academy: a real `createAcademy` for the signed-in owner
 * (`POST /signup/academy` — a new tenant with its own data and staff). The session enters the
 * new academy, so the console reloads into it. Creating it accepts the data processing agreement
 * for the new academy (`DPA_VERSION`, said in the description); the server records it.
 */
const academyFlow = (t: Translate, countryName: (c: string) => string) =>
  defineCreateFlow<AcademyValues, Record<string, never>>({
    id: "settings.academy",
    // Access: `settings.tenant.edit` — `academies` is read-only in the console policy map.
    resource: "tenant-settings",
    tier: "drawer",
    module: "M1",
    title: t("console.settings.organization.createAcademy"),
    // The DPA sentence is a legal text: drawn through <T>, marked when shown in English (ACA-3020).
    description: (
      <>
        {t("console.settings.organization.createAcademyDescription")}{" "}
        <T k="console.signup.academy.dpa" values={{ version: DPA_VERSION }} />
      </>
    ),
    submitLabel: t("console.settings.organization.createAcademy"),
    review: false,
    draft: false,
    initialValues: () => ({
      name: "",
      slug: "",
      country: "",
      language: "en",
      sports: [],
      idempotencyKey: crypto.randomUUID(),
    }),
    steps: [
      {
        id: "academy",
        title: t("console.settings.organization.academy"),
        fields: () => [
          {
            name: "name",
            label: t("console.settings.organization.academyName"),
            kind: "text",
            required: true,
            wide: true,
          },
          {
            name: "slug",
            label: t("console.settings.organization.address"),
            kind: "text",
            required: true,
            description: t("console.settings.organization.addressHint"),
          },
          {
            name: "country",
            label: t("console.settings.organization.country"),
            kind: "select",
            required: true,
            options: SIGNUP_COUNTRIES.map((c) => ({ id: c, label: countryName(c) })),
          },
          {
            name: "language",
            label: t("console.settings.organization.language"),
            kind: "select",
            required: true,
            options: SIGNUP_LANGUAGES.map((l) => ({ id: l, label: LANGUAGE_LABEL[l] })),
          },
          {
            name: "sports",
            label: t("console.settings.organization.sports"),
            kind: "multiselect",
            required: true,
            wide: true,
            options: SIGNUP_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.name.trim()) e.name = t("console.settings.organization.errName");
          const problem = workspaceSlugProblem(normalizeWorkspaceSlug(v.slug));
          if (problem === "reserved") e.slug = t("console.settings.organization.errSlugReserved");
          else if (problem) e.slug = t("console.settings.organization.errSlug");
          if (!isSignupCountry(v.country))
            e.country = t("console.settings.organization.errCountry");
          if (!isSignupLanguage(v.language))
            e.language = t("console.settings.organization.errLanguage");
          if (v.sports.length === 0) e.sports = t("console.settings.organization.errSports");
          return e;
        },
      },
    ],
  });

export function AcademyCreateRoute() {
  const t = useT();
  const countryName = useCountryName();
  const create = useCreateAcademy();
  const flow = useMemo(() => academyFlow(t, countryName), [t, countryName]);
  return (
    <CreateFlow
      data={{}}
      flow={flow}
      onSubmit={async (v) => {
        if (!isSignupCountry(v.country) || !isSignupLanguage(v.language))
          throw new Error(t("console.settings.organization.errCountryLanguage"));
        const sports = SIGNUP_SPORTS.filter((k) => v.sports.includes(k));
        await create.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          name: v.name.trim(),
          slug: normalizeWorkspaceSlug(v.slug),
          country: v.country,
          language: v.language,
          sports,
        });
        // The session is now in the new academy: load the console fresh inside it.
        window.location.assign("/?welcome=1");
      }}
    />
  );
}
