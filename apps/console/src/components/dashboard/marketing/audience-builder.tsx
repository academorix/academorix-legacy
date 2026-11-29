import type { AudienceView } from "@academorix/api";
import {
  useAudiences,
  useCreateAudience,
  useMarketingAudienceOptions,
  useMarketingAudiencePreview,
  useUpdateAudience,
} from "@academorix/api/react";
import {
  emptyAudience,
  MARKETING_CHANNELS,
  MARKETING_LOCALES,
  MARKETING_PERSONAS,
  type AudienceFilters,
  type MarketingChannel,
  type MarketingLocale,
  type MarketingPersona,
} from "@academorix/domain";
import { FieldError, Input, Label, Spinner, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { useParams } from "react-router";

import { SummaryTable, Notice } from "@/components/platform";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";
import { useFieldErrors } from "@/components/platform/use-field-errors";

import { ResourceDrawer, RouteDrawer, RouteOverlayForm, useRouteOverlay } from "../drawer";
import { useDebounced } from "../filters";
import { EnumCombobox, TeamCombobox } from "../pickers";
import { ErrorNote, RowsSkeleton } from "../ui";
import { MetricKpi } from "../analytics/metric-kpi";
import { CheckList, useChannelLabel, useErrorText, useFormatNumber } from "./shared";

/*
 * Audience filters (3.1, Phase 1 subset: branch, team, sport, persona, language, consent per
 * channel) and the live counts the server computes for them (2.2): recipients, and per
 * channel who is reachable and who is left out for missing consent; CRM-blocked people are
 * counted apart. Minors are never counted (the server applies the age rule, 3.2).
 */

export function AudienceFilterFields({
  value,
  onChange,
  isDisabled,
}: {
  value: AudienceFilters;
  onChange: (next: AudienceFilters) => void;
  isDisabled?: boolean;
}) {
  const t = useT();
  const opts = useMarketingAudienceOptions();
  return (
    <PageState
      error={opts.error}
      isPending={!opts.data}
      label={t("marketing.audience.loadingOptions")}
      onRetry={() => void opts.refetch()}
      rows={3}
    >
      {opts.data ? (
        <AudienceFilterBody
          isDisabled={isDisabled}
          o={opts.data}
          value={value}
          onChange={onChange}
        />
      ) : null}
    </PageState>
  );
}

type AudienceOptions = NonNullable<ReturnType<typeof useMarketingAudienceOptions>["data"]>;

function AudienceFilterBody({
  o,
  value,
  onChange,
  isDisabled,
}: {
  o: AudienceOptions;
  value: AudienceFilters;
  onChange: (next: AudienceFilters) => void;
  isDisabled?: boolean;
}) {
  const t = useT();
  const channel = useChannelLabel();
  const set = <K extends keyof AudienceFilters>(k: K, v: AudienceFilters[K]) =>
    onChange({ ...value, [k]: v });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <EnumCombobox
          multiple
          description={t("marketing.audience.allBranches")}
          isDisabled={isDisabled}
          label={t("marketing.audience.branches")}
          options={o.branches.map((b) => ({ id: b.id, label: b.name }))}
          value={value.scopeIds}
          onChange={(ids) => set("scopeIds", ids)}
        />
        <TeamCombobox
          multiple
          description={t("marketing.audience.teamsHint")}
          isDisabled={isDisabled}
          label={t("marketing.audience.teams")}
          teams={o.teams.map((tm) => ({
            id: tm.id,
            name: tm.name,
            sportKey: tm.sportKey,
            group: tm.branchName,
          }))}
          value={value.teamIds}
          onChange={(ids) => set("teamIds", ids)}
        />
        <EnumCombobox
          multiple
          isDisabled={isDisabled}
          label={t("marketing.audience.sports")}
          options={o.sports.map((s) => ({ id: s.key, label: s.name }))}
          value={value.sportKeys}
          onChange={(ids) => set("sportKeys", ids)}
        />
      </div>
      <CheckList<MarketingPersona>
        description={t("marketing.audience.personasHint")}
        isDisabled={isDisabled}
        label={t("marketing.audience.personas")}
        options={MARKETING_PERSONAS.map((p) => ({ id: p, label: t(`marketing.persona.${p}`) }))}
        value={value.personas}
        onChange={(v) => set("personas", v)}
      />
      <CheckList<MarketingLocale>
        description={t("marketing.audience.languagesHint")}
        isDisabled={isDisabled}
        label={t("marketing.audience.languages")}
        options={MARKETING_LOCALES.map((l) => ({ id: l, label: t(`marketing.locale.${l}`) }))}
        value={value.languages}
        onChange={(v) => set("languages", v)}
      />
      <CheckList<MarketingChannel>
        description={t("marketing.audience.consentHint")}
        isDisabled={isDisabled}
        label={t("marketing.audience.consentChannels")}
        options={MARKETING_CHANNELS.map((c) => ({ id: c, label: channel(c) }))}
        value={value.consentChannels}
        onChange={(v) => set("consentChannels", v)}
      />
    </div>
  );
}

/** Live recipient counts for filters × channels (2.2). Re-evaluates as the filters settle. */
export function AudienceCounts({
  filters,
  channels,
  compact,
}: {
  filters: AudienceFilters;
  channels: readonly MarketingChannel[];
  compact?: boolean;
}) {
  const t = useT();
  const input = useDebounced(
    useMemo(
      () => ({ filters, channels: channels.length ? channels : MARKETING_CHANNELS }),
      [filters, channels],
    ),
    300,
  );
  const q = useMarketingAudiencePreview(input);
  return (
    <PageState
      error={q.error}
      isPending={!q.data}
      label={t("marketing.audience.counting")}
      onRetry={() => void q.refetch()}
      rows={2}
    >
      {q.data ? (
        <AudienceCountsBody
          channels={channels}
          compact={compact}
          isFetching={q.isFetching}
          p={q.data}
        />
      ) : null}
    </PageState>
  );
}

type AudiencePreview = NonNullable<ReturnType<typeof useMarketingAudiencePreview>["data"]>;

function AudienceCountsBody({
  p,
  channels,
  compact,
  isFetching,
}: {
  p: AudiencePreview;
  isFetching: boolean;
  channels: readonly MarketingChannel[];
  compact?: boolean;
}) {
  const t = useT();
  const channel = useChannelLabel();
  const n = useFormatNumber();
  const shown = (channels.length ? channels : MARKETING_CHANNELS) as readonly MarketingChannel[];
  return (
    <div aria-live="polite" className="space-y-3" data-testid="audience-counts">
      {/* The recipient count on the KPI primitive (E23); the persona split is its detail line. */}
      <div className="flex items-start gap-2">
        <MetricKpi
          className="min-w-0 flex-1"
          detail={`${t("marketing.audience.byPersona", {
            guardians: n(p.byPersona.guardian),
            adults: n(p.byPersona.adult_athlete),
          })}${p.description ? ` · ${p.description}` : ""}`}
          display={n(p.recipients)}
          label={t("marketing.audience.recipients", { count: p.recipients })}
          value={p.recipients}
        />
        {isFetching ? (
          <Spinner aria-label={t("marketing.audience.counting")} className="mt-4" size="sm" />
        ) : null}
      </div>
      {compact ? null : (
        <SummaryTable
          caption={t("marketing.audience.perChannelCaption")}
          columns={[
            { id: "channel", header: t("marketing.audience.channel"), cell: (c) => channel(c) },
            {
              id: "reachable",
              header: t("marketing.audience.reachable"),
              align: "end",
              cell: (c) => n(p.reachable[c] ?? 0),
            },
            {
              id: "noConsent",
              header: t("marketing.audience.noConsent"),
              align: "end",
              cell: (c) => n(p.excludedNoConsent[c] ?? 0),
            },
          ]}
          getRowId={(c) => c}
          minWidth={360}
          rows={shown}
        />
      )}
      <p className="type-small text-muted">
        {t("marketing.audience.blocked", { count: p.excludedBlocked })}
      </p>
      {p.approvalRequired ? (
        <Notice kind="warning">{t("marketing.audience.approvalRequired")}</Notice>
      ) : null}
    </div>
  );
}

// --- save a named audience (/marketing/audiences/new, /marketing/audiences/:audienceId) ----------

export function AudienceBuilderRoute() {
  const { audienceId } = useParams();
  const t = useT();
  const audiences = useAudiences();
  const existing = audienceId ? audiences.data?.items.find((a) => a.id === audienceId) : null;
  return (
    <RouteDrawer kind="audience" ariaLabel={t("marketing.audience.builderTitle")} size="lg">
      {audienceId && audiences.isError ? (
        <ResourceDrawer hideCancel title={t("marketing.audience.builderTitle")}>
          <ErrorNote error={audiences.error} onRetry={() => void audiences.refetch()} />
        </ResourceDrawer>
      ) : audienceId && !existing ? (
        <ResourceDrawer hideCancel title={t("marketing.audience.builderTitle")}>
          {audiences.isPending ? (
            <RowsSkeleton label={t("marketing.audience.loading")} rows={4} />
          ) : (
            <p className="type-small text-muted">{t("marketing.audience.notFound")}</p>
          )}
        </ResourceDrawer>
      ) : (
        <AudienceBuilder existing={existing ?? null} />
      )}
    </RouteDrawer>
  );
}

function AudienceBuilder({ existing }: { existing: AudienceView | null }) {
  const t = useT();
  const errorText = useErrorText();
  const overlay = useRouteOverlay();
  const create = useCreateAudience();
  const update = useUpdateAudience();
  const fe = useFieldErrors(["name", "filters"]);
  const [initial] = useState(() => ({
    name: existing?.name ?? "",
    filters: existing?.filters ?? emptyAudience(),
  }));
  const [name, setName] = useState(initial.name);
  const [filters, setFilters] = useState<AudienceFilters>(initial.filters);
  const pending = create.isPending || update.isPending;
  const formId = "audience-builder-form";
  // Unsaved edits ask "Discard unsaved changes?" on ×, Cancel, Esc, backdrop and navigation.
  const isDirty =
    !pending &&
    (name !== initial.name || JSON.stringify(filters) !== JSON.stringify(initial.filters));

  const save = async () => {
    if (!name.trim()) return void notify.danger(t("marketing.audience.nameRequired"));
    try {
      if (existing)
        await update.mutateAsync({ audienceId: existing.id, name: name.trim(), filters });
      else await create.mutateAsync({ name: name.trim(), filters });
      notify.success(t("marketing.audience.saved"));
      overlay.handleSuccess();
    } catch (e) {
      const rest = fe.capture(e);
      notify.danger(t("marketing.audience.saveFailed"), {
        description: rest.length ? rest.join("; ") : errorText(e),
      });
    }
  };

  const archive = async () => {
    if (!existing) return;
    try {
      await update.mutateAsync({ audienceId: existing.id, archived: true });
      notify.success(t("marketing.audience.archived"));
      overlay.handleSuccess();
    } catch (e) {
      const rest = fe.capture(e);
      notify.danger(t("marketing.audience.saveFailed"), {
        description: rest.length ? rest.join("; ") : errorText(e),
      });
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("marketing.audience.save"),
        onPress: () => void save(),
        isPending: pending,
        isDisabled: !name.trim(),
      }}
      secondary={
        existing
          ? [
              {
                label: t("marketing.audience.archive"),
                variant: "danger-soft",
                onPress: () => void archive(),
                isDisabled: pending,
              },
            ]
          : undefined
      }
      cancelLabel={t("marketing.common.cancel")}
      subtitle={t("marketing.audience.builderSubtitle")}
      title={existing ? existing.name : t("marketing.audience.new")}
    >
      <RouteOverlayForm
        className="space-y-6"
        id={formId}
        isDirty={isDirty}
        onSubmit={() => {
          if (!pending) void save();
        }}
      >
        <TextField
          isRequired
          isInvalid={!!fe.errorOf("name")}
          value={name}
          onChange={(v) => {
            setName(v);
            fe.clear("name");
          }}
        >
          <Label>{t("marketing.audience.name")}</Label>
          <Input maxLength={80} placeholder={t("marketing.audience.namePlaceholder")} />
          <FieldError>{fe.errorOf("name")}</FieldError>
        </TextField>
        <AudienceFilterFields
          value={filters}
          onChange={(f) => {
            setFilters(f);
            fe.clear("filters");
          }}
        />
        <section
          aria-label={t("marketing.audience.liveCount")}
          className="rounded-surface border border-separator p-3"
        >
          <h3 className="type-label mb-2 text-muted">{t("marketing.audience.liveCount")}</h3>
          <AudienceCounts channels={[]} filters={filters} />
        </section>
      </RouteOverlayForm>
    </ResourceDrawer>
  );
}
