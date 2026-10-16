import {
  isSignupCountry,
  isSignupLanguage,
  normalizeWorkspaceSlug,
  SIGNUP_COUNTRIES,
  SIGNUP_LANGUAGES,
  SIGNUP_SPORTS,
  sport,
  workspaceSlugProblem,
  type Account,
  type BusinessEntityType,
  type SignupLanguage,
} from "@academorix/domain";
import { CircleCheck, Clock, Plus, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useCan, useCreate, useOne, useUpdate, type HttpError } from "@refinedev/core";
import { useCallback, useMemo, useState } from "react";
import { Outlet, useNavigate } from "react-router";

import type { AccountAcademy as AcademyRow } from "@academorix/api";
import { useCreateAcademy } from "@academorix/api/react";

import { CreateFlow, defineCreateFlow } from "../flows";
import { useConsoleList } from "../refine";
import { ErrorNote, RowsSkeleton } from "../ui";
import { WorkspaceLogo } from "../workspace/workspace-picker";
import {
  ContextualSaveBar,
  ReadOnlyNote,
  SettingsCard,
  SettingsFields,
  SettingsPage,
  SettingsRow,
  SettingsRows,
} from "./kit";
import { SummaryTable } from "@/components/platform/summary-table";
import { useI18n, useT } from "@/lib/i18n";

/*
 * /settings/organization (≈ Shopify's Organization page): the account's name, the
 * business entities that invoice (legal name, country, type, masked VAT / CR, how many
 * scopes use each, a warning when tax details are missing) and the academies under the
 * account. Entities open in drawers: entities/new, entities/:entityId; "Create academy"
 * (academies/new) creates a new academy through `POST /signup/academy` and switches into it.
 */

const regionName = (code: string, locale = "en") => {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** A country's name in the reader's language (catalog first, then Intl). */
function useCountryName() {
  const { t, formatLocale } = useI18n();
  return useCallback(
    (c: string) => t.dynamic(`console.signup.country.${c}`, regionName(c, formatLocale)),
    [t, formatLocale],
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
              <span className="block font-mono text-xs text-muted">{a.slug}.academorix.app</span>
            </span>
          </span>
        ),
      },
      {
        id: "type",
        header: t("console.settings.organization.type"),
        cell: (a: AcademyRow) => <span className="text-sm">{a.businessTypeLabel}</span>,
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

      <SettingsCard
        helper={t("console.settings.organization.entitiesHelper")}
        title={t("console.settings.organization.entitiesTitle")}
      >
        <SettingsRows>
          <SettingsRow
            label={t("console.settings.organization.invoicingEntityMoved")}
            description={t("console.settings.organization.invoicingEntityMovedBody")}
            to="/settings/invoicing"
          />
        </SettingsRows>
      </SettingsCard>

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
          <SummaryTable
            caption={t("console.settings.organization.academiesTitle")}
            columns={academyColumns}
            rows={academies.data}
            getRowId={(a) => a.id}
          />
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

// --- academy create ---------------------------------------------------------------------

interface AcademyValues extends Record<string, unknown> {
  name: string;
  slug: string;
  country: string;
  language: string;
  sports: string[];
  idempotencyKey: string;
}

type Translate = ReturnType<typeof useT>;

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
const academyFlow = (t: Translate, countryName: (c: string) => string) =>
  defineCreateFlow<AcademyValues, Record<string, never>>({
    id: "settings.academy",
    // Access: `settings.tenant.edit` — `academies` is read-only in the console policy map.
    resource: "tenant-settings",
    tier: "drawer",
    module: "M1",
    title: t("console.settings.organization.createAcademy"),
    description: t("console.settings.organization.createAcademyDescription"),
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
