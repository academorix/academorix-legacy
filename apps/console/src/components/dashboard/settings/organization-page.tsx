import {
  isSignupCountry,
  isSignupLanguage,
  maskTaxNumber,
  missingTaxDetails,
  normalizeWorkspaceSlug,
  SIGNUP_COUNTRIES,
  SIGNUP_LANGUAGES,
  SIGNUP_SPORTS,
  sport,
  workspaceSlugProblem,
  type Account,
  type BusinessEntity,
  type BusinessEntityType,
  type SignupLanguage,
} from "@academorix/domain";
import { CircleCheck, Clock, Plus, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Chip, SearchField, Table, Tooltip } from "@heroui/react";
import { useCan, useCreate, useOne, useUpdate, type HttpError } from "@refinedev/core";
import { useMemo, useState } from "react";
import { Outlet, useNavigate, useParams } from "react-router";

import type { AccountAcademy as AcademyRow } from "@academorix/api";
import { useCreateAcademy } from "@academorix/api/react";

import { CreateFlow, defineCreateFlow } from "../flows";
import { useConsoleList } from "../refine";
import { EmptyNote, RowsSkeleton } from "../ui";
import { WorkspaceLogo } from "../workspace/workspace-picker";
import { ContextualSaveBar, ReadOnlyNote, SettingsCard, SettingsFields, SettingsPage } from "./kit";
import { EnumCombobox } from "../pickers";
import { ViewSegment } from "../layout";

/*
 * /settings/organization (≈ Shopify's Organization page): the account's name, the
 * business entities that invoice (legal name, country, type, masked VAT / CR, how many
 * scopes use each, a warning when tax details are missing) and the academies under the
 * account. Entities open in drawers: entities/new, entities/:entityId; "Create academy"
 * is a drawer stub (academies/new).
 */

const COUNTRIES: readonly [string, string][] = [
  ["AE", "United Arab Emirates"],
  ["SA", "Saudi Arabia"],
  ["BH", "Bahrain"],
  ["OM", "Oman"],
  ["QA", "Qatar"],
  ["KW", "Kuwait"],
  ["GB", "United Kingdom"],
];
const countryName = (c: string) => COUNTRIES.find(([k]) => k === c)?.[1] ?? c;
/** Regional-indicator flag from an ISO code (decorative; the name is always written). */
const flag = (c: string) =>
  c.length === 2
    ? String.fromCodePoint(...[...c.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65))
    : "";
const TYPE_LABEL: Record<BusinessEntityType, string> = {
  company: "Company",
  individual: "Individual",
};

type Sort = "name" | "country" | "scopes";

function EntitiesTable({
  rows,
  onOpen,
}: {
  rows: readonly BusinessEntity[];
  onOpen: (id: string) => void;
}) {
  if (rows.length === 0) return <EmptyNote title="No entities here" />;
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label="Business entities" className="min-w-[620px]">
          <Table.Header>
            <Table.Column isRowHeader>Legal name</Table.Column>
            <Table.Column>Type</Table.Column>
            <Table.Column>VAT / CR</Table.Column>
            <Table.Column className="text-end">Scopes</Table.Column>
          </Table.Header>
          <Table.Body>
            {rows.map((e) => {
              const missing = missingTaxDetails(e);
              return (
                <Table.Row
                  key={e.id}
                  className="cursor-pointer"
                  id={e.id}
                  onAction={() => onOpen(e.id)}
                >
                  <Table.Cell>
                    <span className="flex items-center gap-2.5">
                      <span aria-hidden className="text-lg leading-none">
                        {flag(e.country)}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-semibold">
                          {e.legalName}
                          {missing.length ? (
                            <Tooltip delay={150}>
                              <Tooltip.Trigger
                                aria-label={`Missing ${missing.join(" and ")}`}
                                className="inline-flex"
                              >
                                <TriangleExclamation
                                  aria-hidden
                                  className="size-3.5 text-warning"
                                />
                              </Tooltip.Trigger>
                              <Tooltip.Content>Missing {missing.join(" and ")}</Tooltip.Content>
                            </Tooltip>
                          ) : null}
                        </span>
                        <span className="type-small text-muted">{countryName(e.country)}</span>
                      </span>
                    </span>
                  </Table.Cell>
                  <Table.Cell>{TYPE_LABEL[e.type]}</Table.Cell>
                  <Table.Cell className="type-data text-sm">
                    <span className="block">VAT {maskTaxNumber(e.vatNumber)}</span>
                    <span className="block text-muted">CR {maskTaxNumber(e.crNumber)}</span>
                  </Table.Cell>
                  <Table.Cell className="type-data text-end">
                    {e.assignedScopeIds.length}
                  </Table.Cell>
                </Table.Row>
              );
            })}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

const STATUS: Record<
  AcademyRow["status"],
  { label: string; color: "success" | "default" | "warning"; icon: typeof Clock }
> = {
  active: { label: "Active", color: "success", icon: CircleCheck },
  setup: { label: "Setting up", color: "default", icon: Clock },
  suspended: { label: "Suspended", color: "warning", icon: TriangleExclamation },
};

export function OrganizationSettingsPage() {
  const navigate = useNavigate();
  const canTenant = useCan({ resource: "tenant-settings", action: "list" });
  const canEdit = useCan({ resource: "account", action: "edit" });
  const account = useOne<Account, HttpError>({
    resource: "account",
    id: "current",
    errorNotification: false,
  });
  const rename = useUpdate<Account, HttpError>();
  const entities = useConsoleList<BusinessEntity>("business-entities");
  const academies = useConsoleList<AcademyRow>("academies");

  const [name, setName] = useState<string | null>(null);
  const [tab, setTab] = useState<"active" | "archived">("active");
  const [q, setQ] = useState("");
  const [type, setType] = useState<"all" | BusinessEntityType>("all");
  const [sort, setSort] = useState<Sort>("name");

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (entities.data ?? [])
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
  }, [entities.data, tab, type, q, sort]);

  if (canTenant.data && !canTenant.data.can)
    return (
      <SettingsPage title="Organization">
        <ReadOnlyNote>Only owners and admins can see the organization.</ReadOnlyNote>
      </SettingsPage>
    );

  const saved = account.result?.name ?? "";
  const current = name ?? saved;
  const dirty = name !== null && name !== saved;
  const count = (s: "active" | "archived") =>
    entities.data?.filter((e) => e.status === s).length ?? 0;

  return (
    <SettingsPage
      description="The account your academies belong to, and the legal entities that invoice."
      title="Organization"
    >
      <SettingsCard helper="Shown on your Academorix bills and to support." title="Account">
        {account.result ? (
          <SettingsFields
            disabled={!canEdit.data?.can}
            fields={[
              { name: "name", label: "Account name", kind: "text", required: true, wide: true },
            ]}
            values={{ name: current }}
            onChange={(_, v) => setName(typeof v === "string" ? v : "")}
          />
        ) : (
          <RowsSkeleton label="Loading account" rows={1} />
        )}
      </SettingsCard>

      <SettingsCard
        action={
          <Button size="sm" variant="secondary" onPress={() => void navigate("entities/new")}>
            <Plus aria-hidden className="size-4" />
            Add
          </Button>
        }
        flush
        helper="Legal entities that issue invoices. Each organization or branch invoices through one; a branch without its own inherits its organization's."
        title="Business entities"
      >
        <>
          <div className="flex flex-wrap items-end gap-2 px-4 pt-3 sm:px-5">
            <ViewSegment
              ariaLabel="Entity status"
              options={[
                {
                  id: "active",
                  label: (
                    <>
                      Active <span className="ms-1 tabular-nums text-muted">{count("active")}</span>
                    </>
                  ),
                  textValue: `Active ${count("active")}`,
                },
                {
                  id: "archived",
                  label: (
                    <>
                      Archived{" "}
                      <span className="ms-1 tabular-nums text-muted">{count("archived")}</span>
                    </>
                  ),
                  textValue: `Archived ${count("archived")}`,
                },
              ]}
              value={tab}
              onChange={setTab}
            />
            <div className="ms-auto flex flex-wrap gap-2">
              <SearchField aria-label="Search entities" className="w-44" value={q} onChange={setQ}>
                <SearchField.Group>
                  <SearchField.SearchIcon />
                  <SearchField.Input placeholder="Search" />
                  <SearchField.ClearButton />
                </SearchField.Group>
              </SearchField>
              <EnumCombobox
                allLabel="All types"
                className="w-40"
                hideLabel
                label="Type"
                options={[
                  { id: "company", label: "Companies" },
                  { id: "individual", label: "Individuals" },
                ]}
                value={type}
                onChange={(k) => setType((k ?? "all") as typeof type)}
              />
              <EnumCombobox
                className="w-40"
                hideLabel
                label="Sort by"
                options={[
                  { id: "name", label: "Name" },
                  { id: "country", label: "Country" },
                  { id: "scopes", label: "Most scopes" },
                ]}
                value={sort}
                onChange={(k) => k && setSort(k as Sort)}
              />
            </div>
          </div>
          {(["active", "archived"] as const).map((s) => (
            <div key={s} className="pt-2" hidden={s !== tab}>
              {!entities.data ? (
                <div className="px-4 pb-4">
                  <RowsSkeleton label="Loading entities" rows={3} />
                </div>
              ) : (
                <EntitiesTable rows={rows} onOpen={(id) => void navigate(`entities/${id}`)} />
              )}
            </div>
          ))}
        </>
      </SettingsCard>

      <SettingsCard
        action={
          <Button size="sm" variant="secondary" onPress={() => void navigate("academies/new")}>
            <Plus aria-hidden className="size-4" />
            Create academy
          </Button>
        }
        flush
        helper="Academies (workspaces) under this account. Each has its own data, staff and address."
        title="Academies"
      >
        {!academies.data ? (
          <div className="px-4 py-4">
            <RowsSkeleton label="Loading academies" rows={2} />
          </div>
        ) : (
          <Table variant="secondary">
            <Table.ScrollContainer>
              <Table.Content aria-label="Academies" className="min-w-[560px]">
                <Table.Header>
                  <Table.Column isRowHeader>Academy</Table.Column>
                  <Table.Column>Type</Table.Column>
                  <Table.Column>Status</Table.Column>
                </Table.Header>
                <Table.Body>
                  {academies.data.map((a) => {
                    const st = STATUS[a.status];
                    return (
                      <Table.Row key={a.id} id={a.id}>
                        <Table.Cell>
                          <span className="flex items-center gap-2.5">
                            <WorkspaceLogo
                              size={32}
                              workspace={{ name: a.name, logoUrl: null, brandColor: a.brandColor }}
                            />
                            <span className="min-w-0">
                              <span className="block font-semibold">{a.name}</span>
                              <span className="block font-mono text-xs text-muted">
                                {a.slug}.academorix.app
                              </span>
                            </span>
                          </span>
                        </Table.Cell>
                        <Table.Cell className="text-sm">{a.businessTypeLabel}</Table.Cell>
                        <Table.Cell>
                          <Chip color={st.color} size="sm" variant="soft">
                            <st.icon aria-hidden className="size-3" />
                            <Chip.Label>{st.label}</Chip.Label>
                          </Chip>
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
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
              successNotification: () => ({ type: "success", message: "Account name saved" }),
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

interface EntityValues {
  [k: string]: unknown;
  legalName: string;
  country: string;
  type: string;
  vatNumber: string;
  crNumber: string;
  address: string;
}

const entityFields = () =>
  [
    { name: "legalName", label: "Legal name", kind: "text" as const, required: true, wide: true },
    {
      name: "type",
      label: "Type",
      kind: "select" as const,
      required: true,
      options: [
        { id: "company", label: "Company" },
        { id: "individual", label: "Individual (sole trader)" },
      ],
    },
    {
      name: "country",
      label: "Country",
      kind: "select" as const,
      required: true,
      options: COUNTRIES.map(([id, label]) => ({ id, label })),
    },
    {
      name: "vatNumber",
      label: "VAT number",
      kind: "text" as const,
      description: "TRN in the UAE; required to invoice VAT in the GCC.",
    },
    {
      name: "crNumber",
      label: "Commercial registration",
      kind: "text" as const,
      hidden: (v: Record<string, unknown>) => v.type !== "company",
    },
    { name: "address", label: "Registered address", kind: "textarea" as const },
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
  const create = useCreate<BusinessEntity, HttpError>();
  const flow = useMemo(
    () =>
      defineCreateFlow<EntityValues, object>({
        id: "settings.entity",
        resource: "business-entities",
        tier: "drawer",
        module: "M6",
        title: "Add business entity",
        description: "A legal entity that issues invoices.",
        submitLabel: "Add entity",
        review: false,
        initialValues: () => ({
          legalName: "",
          country: "AE",
          type: "company",
          vatNumber: "",
          crNumber: "",
          address: "",
        }),
        steps: [{ id: "entity", title: "Entity", fields: () => [...entityFields()] }],
      }),
    [],
  );
  return (
    <CreateFlow
      data={{}}
      flow={flow}
      onSubmit={async (v) => {
        await create.mutateAsync({
          resource: "business-entities",
          values: toVars(v),
          successNotification: () => ({ type: "success", message: `${v.legalName.trim()} added` }),
          errorNotification: false,
        });
      }}
    />
  );
}

export function EntityEditRoute() {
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
        title: e ? e.legalName : "Business entity",
        submitLabel: "Save",
        review: false,
        initialValues: (x) => ({
          legalName: x.legalName,
          country: x.country,
          type: x.type,
          vatNumber: x.vatNumber ?? "",
          crNumber: x.crNumber ?? "",
          address: x.address,
        }),
        steps: [{ id: "entity", title: "Entity", fields: () => [...entityFields()] }],
      }),
    [e],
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
                label: e.status === "active" ? "Archive" : "Restore",
                variant: e.status === "active" ? "danger-soft" : "secondary",
                access: { resource: "business-entities", action: "edit" },
                onPress: () =>
                  void update.mutateAsync({
                    resource: "business-entities",
                    id: e.id,
                    values: { status: e.status === "active" ? "archived" : "active" },
                    successNotification: () => ({
                      type: "success",
                      message: `${e.legalName} ${e.status === "active" ? "archived" : "restored"}`,
                    }),
                  }),
              },
            ]
          : undefined
      }
      subtitle={
        e ? (
          <>
            {e.assignedScopeIds.length} scope{e.assignedScopeIds.length === 1 ? "" : "s"} invoice
            through this entity
            {missing.length ? (
              <span className="block text-warning">Missing {missing.join(" and ")}.</span>
            ) : null}
          </>
        ) : undefined
      }
      onSubmit={async (v) => {
        await update.mutateAsync({
          resource: "business-entities",
          id: entityId,
          values: toVars(v),
          successNotification: () => ({ type: "success", message: `${v.legalName.trim()} saved` }),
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

const regionName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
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
 * new academy, so the console reloads into it.
 */
const academyFlow = defineCreateFlow<AcademyValues, Record<string, never>>({
  id: "settings.academy",
  // Access: `settings.tenant.edit` — `academies` is read-only in the console policy map.
  resource: "tenant-settings",
  tier: "drawer",
  module: "M1",
  title: "Create academy",
  description: "A new academy gets its own data, staff and address under this account.",
  submitLabel: "Create academy",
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
      title: "Academy",
      fields: () => [
        { name: "name", label: "Academy name", kind: "text", required: true, wide: true },
        {
          name: "slug",
          label: "Address",
          kind: "text",
          required: true,
          description: "Letters, numbers and hyphens — your academy's web address.",
        },
        {
          name: "country",
          label: "Country",
          kind: "select",
          required: true,
          options: SIGNUP_COUNTRIES.map((c) => ({ id: c, label: regionName(c) })),
        },
        {
          name: "language",
          label: "Language",
          kind: "select",
          required: true,
          options: SIGNUP_LANGUAGES.map((l) => ({ id: l, label: LANGUAGE_LABEL[l] })),
        },
        {
          name: "sports",
          label: "Sports",
          kind: "multiselect",
          required: true,
          wide: true,
          options: SIGNUP_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
        },
      ],
      validate: (v): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!v.name.trim()) e.name = "Name the academy.";
        const problem = workspaceSlugProblem(normalizeWorkspaceSlug(v.slug));
        if (problem === "reserved") e.slug = "That address is reserved. Try another.";
        else if (problem) e.slug = "Use 3+ letters, numbers and single hyphens.";
        if (!isSignupCountry(v.country)) e.country = "Choose the country.";
        if (!isSignupLanguage(v.language)) e.language = "Choose the language.";
        if (v.sports.length === 0) e.sports = "Choose at least one sport.";
        return e;
      },
    },
  ],
});

export function AcademyCreateRoute() {
  const create = useCreateAcademy();
  return (
    <CreateFlow
      data={{}}
      flow={academyFlow}
      onSubmit={async (v) => {
        if (!isSignupCountry(v.country) || !isSignupLanguage(v.language))
          throw new Error("Choose the country and language.");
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
