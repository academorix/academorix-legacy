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
import { TriangleExclamation } from "@gravity-ui/icons";
import { Input, Label, Spinner, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { useParams } from "react-router";

import { useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";

import { ResourceDrawer, RouteDrawer, RouteOverlayForm, useRouteOverlay } from "../drawer";
import { useDebounced } from "../filters";
import { EnumCombobox, TeamCombobox } from "../pickers";
import { ErrorNote, RowsSkeleton } from "../ui";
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
  const channel = useChannelLabel();
  const opts = useMarketingAudienceOptions();
  const set = <K extends keyof AudienceFilters>(k: K, v: AudienceFilters[K]) =>
    onChange({ ...value, [k]: v });

  if (opts.isError) return <ErrorNote error={opts.error} onRetry={() => void opts.refetch()} />;
  if (!opts.data) return <RowsSkeleton label={t("marketing.audience.loadingOptions")} rows={3} />;
  const o = opts.data;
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
  const channel = useChannelLabel();
  const n = useFormatNumber();
  const input = useDebounced(
    useMemo(
      () => ({ filters, channels: channels.length ? channels : MARKETING_CHANNELS }),
      [filters, channels],
    ),
    300,
  );
  const q = useMarketingAudiencePreview(input);
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label={t("marketing.audience.counting")} rows={2} />;
  const p = q.data;
  const shown = (channels.length ? channels : MARKETING_CHANNELS) as readonly MarketingChannel[];
  return (
    <div aria-live="polite" className="space-y-3" data-testid="audience-counts">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="type-data text-2xl font-semibold tabular-nums">{n(p.recipients)}</p>
        <p className="text-sm">{t("marketing.audience.recipients", { count: p.recipients })}</p>
        {q.isFetching ? <Spinner aria-label={t("marketing.audience.counting")} size="sm" /> : null}
      </div>
      <p className="type-small text-muted">
        {t("marketing.audience.byPersona", {
          guardians: n(p.byPersona.guardian),
          adults: n(p.byPersona.adult_athlete),
        })}
        {p.description ? ` · ${p.description}` : ""}
      </p>
      {compact ? null : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[360px] text-sm">
            <caption className="sr-only">{t("marketing.audience.perChannelCaption")}</caption>
            <thead>
              <tr className="border-b border-separator text-xs text-muted">
                <th className="py-1.5 pe-2 text-start font-medium" scope="col">
                  {t("marketing.audience.channel")}
                </th>
                <th className="px-2 py-1.5 text-end font-medium" scope="col">
                  {t("marketing.audience.reachable")}
                </th>
                <th className="py-1.5 ps-2 text-end font-medium" scope="col">
                  {t("marketing.audience.noConsent")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c} className="border-b border-separator last:border-b-0">
                  <th className="py-1.5 pe-2 text-start font-normal" scope="row">
                    {channel(c)}
                  </th>
                  <td className="px-2 py-1.5 text-end tabular-nums">{n(p.reachable[c] ?? 0)}</td>
                  <td className="py-1.5 ps-2 text-end text-muted tabular-nums">
                    {n(p.excludedNoConsent[c] ?? 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="type-small text-muted">
        {t("marketing.audience.blocked", { count: p.excludedBlocked })}
      </p>
      {p.approvalRequired ? (
        <p className="type-small flex items-start gap-1.5 rounded-sm bg-warning-soft px-2 py-1.5 text-warning-soft-foreground">
          <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("marketing.audience.approvalRequired")}
        </p>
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
    <RouteDrawer ariaLabel={t("marketing.audience.builderTitle")} size="lg">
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
      notify.danger(t("marketing.audience.saveFailed"), { description: errorText(e) });
    }
  };

  const archive = async () => {
    if (!existing) return;
    try {
      await update.mutateAsync({ audienceId: existing.id, archived: true });
      notify.success(t("marketing.audience.archived"));
      overlay.handleSuccess();
    } catch (e) {
      notify.danger(t("marketing.audience.saveFailed"), { description: errorText(e) });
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
        <TextField isRequired value={name} onChange={setName}>
          <Label>{t("marketing.audience.name")}</Label>
          <Input maxLength={80} placeholder={t("marketing.audience.namePlaceholder")} />
        </TextField>
        <AudienceFilterFields value={filters} onChange={setFilters} />
        <section
          aria-label={t("marketing.audience.liveCount")}
          className="rounded-md border border-separator p-3"
        >
          <h3 className="type-label mb-2 text-muted">{t("marketing.audience.liveCount")}</h3>
          <AudienceCounts channels={[]} filters={filters} />
        </section>
      </RouteOverlayForm>
    </ResourceDrawer>
  );
}
