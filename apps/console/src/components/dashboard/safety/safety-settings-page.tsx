import type { SafetySettings } from "@academorix/api";
import {
  useAdminPickupEvents,
  useSafetySettings,
  useSaveAutonomyPolicy,
  useSavePickupPolicy,
  useSaveRatioRules,
} from "@academorix/api/react";
import {
  AUTONOMY_LABELS,
  DEFAULT_AUTONOMY_POLICY,
  validateAutonomyPolicy,
  validateRatioRules,
  type AutonomyLevel,
  type AutonomyPolicy,
  type Id,
  type RatioRule,
} from "@academorix/domain";
import { CircleCheck, CircleXmark, Plus, TrashBin, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { useEffect, useMemo, useState } from "react";

import { ConfirmPressButton } from "@/components/platform/confirm-press-button";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useFieldErrors } from "@/components/platform/use-field-errors";
import type { Translate } from "@academorix/i18n";
import { scopeLevelWord, useScopeLevels } from "@academorix/tenancy";
import { useI18n, useT } from "@/lib/i18n";

import { Field, runWithToast } from "../crud";
import { formatTimeRange } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import { ReadOnlyNote, SettingsCard, SettingsPage } from "../settings/kit";
import { ToneChip, formatWhen, useSafetyLabels } from "./kit";
import { fieldHelp } from "../help/registry";
import { Notice } from "@/components/platform";

/*
 * Settings → Safeguarding (/settings/safeguarding): supervision ratios (with a live
 * preview of upcoming sessions), the pickup policy and its recent log, and graduated
 * autonomy per region. Each card saves on its own; the server re-validates everything
 * and only owners, admins and branch managers may save.
 */

const noop = () => undefined;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function useCanEdit() {
  const can = useCan({ resource: "safety-settings", action: "edit" });
  return { canEdit: can.data?.can ?? false, reason: can.data?.reason };
}

function CardActions({
  dirty,
  saving,
  disabled,
  onReset,
  onSave,
}: {
  dirty: boolean;
  saving: boolean;
  disabled: boolean;
  onReset: () => void;
  onSave: () => void;
}) {
  const t = useT();
  return (
    <div className="flex items-center justify-end gap-2 border-t border-separator px-4 py-3 sm:px-5">
      {dirty ? (
        <span className="type-small me-auto text-muted">
          {t("console.care.safety.settings.unsavedChanges")}
        </span>
      ) : null}
      {/* Throws away edits you can retype: press twice, no dialog (ui.md, "Confirming"). */}
      <ConfirmPressButton
        armedLabel={t("console.confirmPress.discard")}
        isDisabled={!dirty || saving}
        label={t("console.care.safety.settings.discard")}
        size="sm"
        variant="tertiary"
        onConfirm={onReset}
      />
      <Button isDisabled={!dirty || disabled} isPending={saving} size="sm" onPress={onSave}>
        {t("console.care.safety.settings.save")}
      </Button>
    </div>
  );
}

function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Notice kind="danger" role="alert">
      {message}
    </Notice>
  );
}

export function SafeguardingSettingsPage() {
  const t = useT();
  const q = useSafetySettings();
  const { canEdit, reason } = useCanEdit();
  return (
    <SettingsPage
      description={t("console.care.safety.settings.description")}
      // The academy's safety settings (`PUT /safety/settings/…`, safety.manage, no scope).
      editing="academy-wide"
      title={t("console.care.safety.settings.title")}
    >
      {!canEdit ? <ReadOnlyNote>{reason ?? undefined}</ReadOnlyNote> : null}
      {q.isError ? (
        <Card>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : !q.data ? (
        <Card className="p-4">
          <RowsSkeleton label={t("console.care.safety.settings.loading")} rows={6} />
        </Card>
      ) : (
        <>
          <SettingsCard
            helper={t("console.care.safety.settings.rotaHelper")}
            title={t("console.care.safety.settings.rotaTitle")}
          >
            {q.data.dslNames.length === 0 ? (
              // The attention item (owner review 2026-11-15, B1): a concern raised now reaches
              // nobody. The server's list is the answer; nothing is recomputed here.
              <Notice
                data-testid="no-safeguarding-lead"
                kind="warning"
                role="alert"
                title={t("console.care.safety.settings.noLeadTitle")}
              >
                {t("console.care.safety.settings.noLeadBody")}
              </Notice>
            ) : null}
            <p className="type-small">
              {q.data.dslNames.join(", ") || t("console.care.safety.settings.nobodyYet")}
            </p>
          </SettingsCard>
          <RatioCard canEdit={canEdit} settings={q.data} />
          <PickupCard canEdit={canEdit} settings={q.data} />
          <PickupLogCard />
          <AutonomyCard canEdit={canEdit} settings={q.data} />
        </>
      )}
    </SettingsPage>
  );
}

// --- ratios -------------------------------------------------------------------------------

function RatioCard({ settings, canEdit }: { settings: SafetySettings; canEdit: boolean }) {
  const t = useT();
  const save = useSaveRatioRules();
  const [rules, setRules] = useState<RatioRule[]>(() => [...settings.ratioRules]);
  const [submitted, setSubmitted] = useState(false);
  const baseline = JSON.stringify(settings.ratioRules);
  // oxlint-disable-next-line react/set-state-in-effect -- a saved change from the server resets the editable copy to the new baseline
  useEffect(() => setRules(JSON.parse(baseline) as RatioRule[]), [baseline]);
  const fe = useFieldErrors(["label", "underAge", "athletesPerStaff", "minStaff"]);

  const dirty = JSON.stringify(rules) !== baseline;
  const error = validateRatioRules(rules);

  const setRule = (i: number, patch: Partial<RatioRule>) =>
    setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  // The preview re-applies the edited rule (same id) to each session's saved counts.
  const preview = useMemo(
    () =>
      settings.ratioPreview.map((p) => {
        const r = p.ratio;
        const draft = r.rule ? rules.find((x) => x.id === r.rule!.id) : undefined;
        if (!draft || r.athleteCount === 0) return { ...p, check: r };
        const requiredStaff = Math.max(
          draft.minStaff || 1,
          Math.ceil(r.athleteCount / Math.max(1, draft.athletesPerStaff || 1)),
        );
        const shortBy = Math.max(0, requiredStaff - r.staffCount);
        return {
          ...p,
          check: {
            ...r,
            rule: draft,
            requiredStaff,
            shortBy,
            ok: shortBy === 0,
            ratioLabel: `1:${draft.athletesPerStaff}`,
          },
        };
      }),
    [settings.ratioPreview, rules],
  );

  return (
    <Card className="gap-0 p-0">
      <div className="px-4 pt-4 pb-3 sm:px-5">
        <h2 className="font-semibold">{t("console.care.safety.settings.ratiosTitle")}</h2>
        <p className="type-small mt-0.5 text-muted">
          {t("console.care.safety.settings.ratiosHelp")}
        </p>
      </div>
      <fieldset className="space-y-3 px-4 pb-4 sm:px-5" disabled={!canEdit}>
        <legend className="sr-only">{t("console.care.safety.settings.ratioRules")}</legend>
        {rules.map((r, i) => (
          <div
            key={r.id || i}
            className="grid grid-cols-2 items-end gap-3 rounded-surface border border-separator p-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto]"
          >
            <Field
              field={{
                kind: "text",
                name: "label",
                label: t("console.care.safety.settings.label"),
                required: true,
              }}
              error={fe.errorOf("label")}
              value={r.label}
              onBlur={noop}
              onChange={(v) => {
                fe.clear("label");
                setRule(i, { label: typeof v === "string" ? v : "" });
              }}
            />
            <Field
              field={{
                kind: "number",
                name: "underAge",
                help: fieldHelp("safetySettings", "underAge"),
                label: t("console.care.safety.settings.underAge"),
                min: 3,
                max: 21,
                description:
                  r.underAge === null ? t("console.care.safety.settings.openOldest") : undefined,
              }}
              error={fe.errorOf("underAge")}
              value={r.underAge}
              onBlur={noop}
              onChange={(v) => {
                fe.clear("underAge");
                setRule(i, { underAge: num(v) });
              }}
            />
            <Field
              field={{
                kind: "number",
                name: "athletesPerStaff",
                help: fieldHelp("safetySettings", "athletesPerStaff"),
                label: t("console.care.safety.settings.athletesPerStaff"),
                min: 1,
                max: 40,
              }}
              error={fe.errorOf("athletesPerStaff")}
              value={r.athletesPerStaff}
              onBlur={noop}
              onChange={(v) => {
                fe.clear("athletesPerStaff");
                setRule(i, { athletesPerStaff: num(v) ?? 0 });
              }}
            />
            <Field
              field={{
                kind: "number",
                name: "minStaff",
                help: fieldHelp("safetySettings", "minStaff"),
                label: t("console.care.safety.settings.minStaff"),
                min: 1,
                max: 5,
              }}
              error={fe.errorOf("minStaff")}
              value={r.minStaff}
              onBlur={noop}
              onChange={(v) => {
                fe.clear("minStaff");
                setRule(i, { minStaff: num(v) ?? 0 });
              }}
            />
            <Button
              isIconOnly
              aria-label={t("console.care.safety.settings.remove", {
                name: r.label || t("console.care.safety.settings.rule"),
              })}
              isDisabled={rules.length <= 1}
              variant="ghost"
              onPress={() => setRules((rs) => rs.filter((_, j) => j !== i))}
            >
              <TrashBin aria-hidden className="size-4" />
            </Button>
          </div>
        ))}
        <Button
          size="sm"
          variant="secondary"
          onPress={() =>
            setRules((rs) => [
              ...rs,
              {
                id: `rto_new_${Date.now()}`,
                label: "",
                underAge: 10,
                athletesPerStaff: 10,
                minStaff: 1,
              },
            ])
          }
        >
          <Plus aria-hidden className="size-4" />
          {t("console.care.safety.settings.addRule")}
        </Button>
        {submitted || dirty ? <ErrorLine message={error} /> : null}
      </fieldset>

      <div className="border-t border-separator px-4 py-3 sm:px-5">
        <h3 className="type-label text-muted">
          {t("console.care.safety.settings.upcomingSessions")}
          {dirty ? ` — ${t("console.care.safety.settings.previewWithEdits")}` : ""}
        </h3>
        {preview.length === 0 ? (
          <p className="type-small mt-2 text-muted">
            {t("console.care.safety.settings.noSessions")}
          </p>
        ) : (
          <ul aria-live="polite" className="mt-2 divide-y divide-separator">
            {preview.map(({ session: s, check }) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block type-small font-medium">
                    {s.title} · {s.teamName}
                  </span>
                  <span className="type-small block text-muted">
                    {formatWhen(s.startsAt).split(" · ")[0]} {formatTimeRange(s.startsAt, s.endsAt)}{" "}
                    ·{" "}
                    {t("console.care.safety.settings.staffAthletes", {
                      staff: check.staffCount,
                      athletes: check.athleteCount,
                    })}
                    {check.rule
                      ? ` · ${check.rule.label || t("console.care.safety.settings.rule")} ${check.ratioLabel}`
                      : ""}
                  </span>
                </span>
                {check.athleteCount === 0 ? (
                  <span className="type-small text-muted">
                    {t("console.care.safety.settings.noAthletesYet")}
                  </span>
                ) : check.ok ? (
                  <ToneChip
                    icon={CircleCheck}
                    label={t("console.care.safety.settings.inRatio")}
                    tone="success"
                  />
                ) : (
                  <ToneChip
                    icon={CircleXmark}
                    label={t("console.care.safety.settings.shortBy", { count: check.shortBy })}
                    tone="danger"
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <CardActions
        dirty={dirty}
        disabled={!canEdit}
        saving={save.isPending}
        onReset={() => {
          setRules(JSON.parse(baseline) as RatioRule[]);
          setSubmitted(false);
          fe.clear();
        }}
        onSave={() => {
          setSubmitted(true);
          if (error) return;
          void (async () => {
            const ok = await runWithToast(
              () =>
                save.mutateAsync({
                  rules: rules.map((r) => ({ ...r, label: r.label.trim() })),
                }),
              t("console.care.safety.settings.ratiosSaved"),
            );
            if (!ok) {
              const rest = fe.captureLast();
              if (rest.length > 0) {
                // Non-field errors were already shown in the toast
              }
            }
          })();
        }}
      />
    </Card>
  );
}

// --- pickup ---------------------------------------------------------------------------------

const DSL = "__dsl";

function PickupCard({ settings, canEdit }: { settings: SafetySettings; canEdit: boolean }) {
  const t = useT();
  const save = useSavePickupPolicy();
  const baseline = JSON.stringify(settings.pickupPolicy);
  const [policy, setPolicy] = useState(settings.pickupPolicy);
  // oxlint-disable-next-line react/set-state-in-effect -- a saved change from the server resets the editable copy to the new baseline
  useEffect(() => setPolicy(JSON.parse(baseline) as SafetySettings["pickupPolicy"]), [baseline]);
  const fe = useFieldErrors(["requireCodeForNonGuardians", "codeTtlMinutes", "alertUserId"]);
  const dirty = JSON.stringify(policy) !== baseline;
  const ttlError =
    !Number.isInteger(policy.codeTtlMinutes) ||
    policy.codeTtlMinutes < 15 ||
    policy.codeTtlMinutes > 24 * 60
      ? t("console.care.safety.settings.ttlError")
      : null;

  return (
    <Card className="gap-0 p-0">
      <div className="px-4 pt-4 pb-3 sm:px-5">
        <h2 className="font-semibold">{t("console.care.safety.settings.pickupTitle")}</h2>
        <p className="type-small mt-0.5 text-muted">
          {t("console.care.safety.settings.pickupHelp")}
        </p>
      </div>
      <fieldset className="space-y-4 px-4 pb-4 sm:px-5" disabled={!canEdit}>
        <legend className="sr-only">{t("console.care.safety.settings.pickupTitle")}</legend>
        <Field
          field={{
            kind: "switch",
            name: "requireCodeForNonGuardians",
            help: fieldHelp("safetySettings", "requireCode"),
            label: t("console.care.safety.settings.requireCode"),
            description: t("console.care.safety.settings.requireCodeHint"),
          }}
          error={fe.errorOf("requireCodeForNonGuardians")}
          value={policy.requireCodeForNonGuardians}
          onBlur={noop}
          onChange={(v) => {
            fe.clear("requireCodeForNonGuardians");
            setPolicy((p) => ({ ...p, requireCodeForNonGuardians: v === true }));
          }}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            error={ttlError ?? fe.errorOf("codeTtlMinutes")}
            field={{
              kind: "number",
              name: "codeTtlMinutes",
              help: fieldHelp("safetySettings", "codeLifetime"),
              label: t("console.care.safety.settings.codeLifetime"),
              min: 15,
              max: 1440,
              description: t("console.care.safety.settings.codeLifetimeHint"),
            }}
            value={policy.codeTtlMinutes}
            onBlur={noop}
            onChange={(v) => {
              fe.clear("codeTtlMinutes");
              setPolicy((p) => ({ ...p, codeTtlMinutes: num(v) ?? 0 }));
            }}
          />
          <Field
            field={{
              kind: "select",
              name: "alertUserId",
              help: fieldHelp("safetySettings", "alertUser"),
              label: t("console.care.safety.settings.pickupLead"),
              description: t("console.care.safety.settings.pickupLeadHint"),
              options: [
                { id: DSL, label: t("console.care.safety.settings.dslRota") },
                ...settings.leadOptions.map((o) => ({ id: o.userId, label: o.name })),
              ],
            }}
            error={fe.errorOf("alertUserId")}
            value={policy.alertUserId ?? DSL}
            onBlur={noop}
            onChange={(v) => {
              fe.clear("alertUserId");
              setPolicy((p) => ({
                ...p,
                alertUserId: typeof v === "string" && v !== DSL ? (v as Id<"user">) : null,
              }));
            }}
          />
        </div>
      </fieldset>
      <CardActions
        dirty={dirty}
        disabled={!canEdit || Boolean(ttlError)}
        saving={save.isPending}
        onReset={() => {
          setPolicy(JSON.parse(baseline) as SafetySettings["pickupPolicy"]);
          fe.clear();
        }}
        onSave={() =>
          void (async () => {
            const ok = await runWithToast(
              () => save.mutateAsync({ policy }),
              t("console.care.safety.settings.pickupSaved"),
            );
            if (!ok) {
              const rest = fe.captureLast();
              if (rest.length > 0) {
                // Non-field errors were already shown in the toast
              }
            }
          })()
        }
      />
    </Card>
  );
}

function PickupLogCard() {
  const t = useT();
  const methodLabel = (m: string) =>
    m === "code"
      ? t("console.care.safety.settings.methodCode")
      : m === "list"
        ? t("console.care.safety.settings.methodList")
        : m === "unknown"
          ? t("console.care.safety.settings.methodUnknown")
          : m;

  const [from, setFrom] = useState<string>("");
  const [to, setTo] = useState<string>("");
  const q = useAdminPickupEvents({ from: from || undefined, to: to || undefined });
  const events = q.data?.pages.flatMap((p) => p.events) ?? [];
  const blocked = events.filter((e) => e.outcome === "blocked").length;

  const columns: SummaryColumn<(typeof events)[number]>[] = useMemo(
    () => [
      {
        id: "athlete",
        header: t("console.care.safety.settings.athlete"),
        cell: (e) => (
          <>
            <span className="font-semibold">{e.athleteName}</span>
            {e.eventTitle ? (
              <span className="type-small block text-muted">{e.eventTitle}</span>
            ) : null}
          </>
        ),
      },
      {
        id: "outcome",
        header: t("console.care.safety.settings.outcome"),
        cell: (e) =>
          e.outcome === "blocked" ? (
            <span className="flex flex-col items-start gap-1">
              <ToneChip
                icon={TriangleExclamation}
                label={t("console.care.safety.settings.blocked")}
                tone="danger"
              />
              <span className="type-small text-danger">{e.reason}</span>
            </span>
          ) : (
            <span className="flex flex-col items-start gap-1">
              <ToneChip
                icon={CircleCheck}
                label={t("console.care.safety.settings.released")}
                tone="success"
              />
              <span className="type-small text-muted">{e.reason}</span>
            </span>
          ),
      },
      {
        id: "collector",
        header: t("console.care.safety.settings.collector"),
        cell: (e) => (
          <>
            {e.collectorName}
            <span className="type-small block text-muted">{methodLabel(e.method)}</span>
          </>
        ),
      },
      {
        id: "when",
        header: t("console.care.safety.settings.when"),
        cell: (e) => (
          <time className="type-data type-small whitespace-nowrap">{formatWhen(e.at)}</time>
        ),
      },
      {
        id: "verifiedBy",
        header: t("console.care.safety.settings.verifiedBy"),
        cell: (e) => <span className="type-small">{e.verifiedByName}</span>,
      },
    ],
    // oxlint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps -- `methodLabel` is made from `t`, which is listed: the columns change only with the language
    [t],
  );

  return (
    <SettingsCard
      flush
      helper={
        q.data
          ? `${t("console.care.safety.settings.recentPickupsCount", { count: events.length })}${blocked ? ` · ${t("console.care.safety.settings.blockedCount", { count: blocked })}` : ""}. ${t("console.care.safety.settings.blockedAlert")}`
          : t("console.care.safety.settings.recentPickupsHelp")
      }
      title={t("console.care.safety.settings.recentPickups")}
    >
      <div className="flex flex-wrap items-end gap-3 border-b border-separator px-4 py-3 sm:px-5">
        <Field
          field={{
            kind: "date",
            name: "from",
            label: t("console.care.safety.settings.pickupsFrom"),
          }}
          value={from}
          onBlur={noop}
          onChange={(v) => setFrom(typeof v === "string" ? v : "")}
        />
        <Field
          field={{
            kind: "date",
            name: "to",
            label: t("console.care.safety.settings.pickupsTo"),
          }}
          value={to}
          onBlur={noop}
          onChange={(v) => setTo(typeof v === "string" ? v : "")}
        />
      </div>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <div className="p-4">
          <RowsSkeleton label={t("console.care.safety.settings.loadingPickups")} rows={4} />
        </div>
      ) : events.length === 0 ? (
        <p className="type-small px-5 py-4 text-muted">
          {t("console.care.safety.settings.noPickups")}
        </p>
      ) : (
        <SummaryTable
          caption={t("console.care.safety.settings.recentPickups")}
          columns={columns}
          rows={events}
          getRowId={(e) => e.id}
          minWidth={640}
        />
      )}
      {q.hasNextPage ? (
        <div className="border-t border-separator px-4 py-3 sm:px-5">
          <Button
            isDisabled={q.isFetchingNextPage}
            isPending={q.isFetchingNextPage}
            size="sm"
            variant="secondary"
            onPress={() => void q.fetchNextPage()}
          >
            {t("console.care.safety.settings.loadMore")}
          </Button>
        </div>
      ) : null}
    </SettingsCard>
  );
}

// --- autonomy ------------------------------------------------------------------------------

const LEVELS = Object.keys(AUTONOMY_LABELS) as AutonomyLevel[];

function AutonomyCard({ settings, canEdit }: { settings: SafetySettings; canEdit: boolean }) {
  const t = useT();
  const { t: translate, definition } = useI18n();
  const { levels } = useScopeLevels();
  const labels = useSafetyLabels();
  const save = useSaveAutonomyPolicy();
  const policies = settings.autonomy.length ? settings.autonomy : [DEFAULT_AUTONOMY_POLICY];
  const [region, setRegion] = useState(policies[0]!.region);
  const [newRegion, setNewRegion] = useState("");
  const saved = policies.find((p) => p.region === region);
  const baseline = JSON.stringify(saved ?? { region, bands: DEFAULT_AUTONOMY_POLICY.bands });
  const [draft, setDraft] = useState<AutonomyPolicy>(() => JSON.parse(baseline) as AutonomyPolicy);
  // oxlint-disable-next-line react/set-state-in-effect -- a saved change from the server resets the editable copy to the new baseline
  useEffect(() => setDraft(JSON.parse(baseline) as AutonomyPolicy), [baseline]);
  const fe = useFieldErrors(["fromAge", "level"]);

  const dirty = JSON.stringify(draft) !== baseline || !saved;
  const error = validateAutonomyPolicy(draft);
  const setBand = (i: number, patch: Partial<AutonomyPolicy["bands"][number]>) =>
    setDraft((d) => ({ ...d, bands: d.bands.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));

  // The "default" policy covers every region: name the level the way the academy words it.
  const defaultLabel = levels
    ? t("console.care.safety.settings.defaultLevel", {
        levelPlural: scopeLevelWord(
          levels,
          "region",
          { t: translate as unknown as Translate, language: definition.catalog },
          { plural: true },
        ).toLocaleLowerCase(definition.catalog),
      })
    : t("console.care.safety.settings.defaultRegion");
  const regionLabel = (r: string) => (r === "default" ? defaultLabel : r);

  return (
    <Card className="gap-0 p-0">
      <div className="px-4 pt-4 pb-3 sm:px-5">
        <h2 className="font-semibold">{t("console.care.safety.settings.autonomyTitle")}</h2>
        <p className="type-small mt-0.5 text-muted">
          {t("console.care.safety.settings.autonomyHelp")}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3 px-4 pb-3 sm:px-5">
        <div className="w-full sm:w-60">
          <Field
            field={{
              kind: "select",
              name: "region",
              label: t("console.care.safety.settings.region"),
              options: [
                ...policies.map((p) => ({ id: p.region, label: regionLabel(p.region) })),
                ...(policies.some((p) => p.region === region)
                  ? []
                  : [
                      {
                        id: region,
                        label: t("console.care.safety.settings.regionNew", {
                          region: regionLabel(region),
                        }),
                      },
                    ]),
              ],
            }}
            value={region}
            onBlur={noop}
            onChange={(v) => typeof v === "string" && v && setRegion(v)}
          />
        </div>
        {canEdit ? (
          <div className="flex items-end gap-2">
            <div className="w-32">
              <Field
                field={{
                  kind: "text",
                  name: "newRegion",
                  label: t("console.care.safety.settings.addRegion"),
                  placeholder: t("console.care.safety.settings.addRegionPlaceholder"),
                }}
                value={newRegion}
                onBlur={noop}
                onChange={(v) =>
                  setNewRegion(typeof v === "string" ? v.toUpperCase().slice(0, 2) : "")
                }
              />
            </div>
            <Button
              isDisabled={
                !/^[A-Z]{2}$/.test(newRegion) || policies.some((p) => p.region === newRegion)
              }
              size="sm"
              variant="secondary"
              onPress={() => {
                setRegion(newRegion);
                setNewRegion("");
              }}
            >
              <Plus aria-hidden className="size-4" />
              {t("console.care.safety.settings.add")}
            </Button>
          </div>
        ) : null}
      </div>
      <fieldset className="space-y-3 px-4 pb-4 sm:px-5" disabled={!canEdit}>
        <legend className="sr-only">
          {t("console.care.safety.settings.bandsFor", { region: regionLabel(region) })}
        </legend>
        {draft.bands.map((b, i) => (
          <div
            key={i}
            className="grid grid-cols-[1fr_auto] items-end gap-3 rounded-surface border border-separator p-3 sm:grid-cols-[8rem_1fr_auto]"
          >
            <Field
              field={{
                kind: "number",
                name: "fromAge",
                label: t("console.care.safety.settings.fromAge"),
                min: 0,
                max: 18,
              }}
              error={fe.errorOf("fromAge")}
              value={b.fromAge}
              onBlur={noop}
              onChange={(v) => {
                fe.clear("fromAge");
                setBand(i, { fromAge: num(v) ?? 0 });
              }}
            />
            <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
              <Field
                field={{
                  kind: "select",
                  name: "level",
                  label: t("console.care.safety.settings.level"),
                  description: labels.autonomyDescription(b.level),
                  options: LEVELS.map((l) => ({ id: l, label: labels.autonomy(l) })),
                }}
                error={fe.errorOf("level")}
                value={b.level}
                onBlur={noop}
                onChange={(v) => {
                  fe.clear("level");
                  if (typeof v === "string") setBand(i, { level: v as AutonomyLevel });
                }}
              />
            </div>
            <Button
              isIconOnly
              aria-label={t("console.care.safety.settings.removeBand", { age: b.fromAge })}
              className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto"
              isDisabled={draft.bands.length <= 1}
              variant="ghost"
              onPress={() => setDraft((d) => ({ ...d, bands: d.bands.filter((_, j) => j !== i) }))}
            >
              <TrashBin aria-hidden className="size-4" />
            </Button>
          </div>
        ))}
        <Button
          isDisabled={draft.bands.length >= LEVELS.length}
          size="sm"
          variant="secondary"
          onPress={() =>
            setDraft((d) => {
              const last = d.bands[d.bands.length - 1];
              const next =
                LEVELS[
                  Math.min(LEVELS.length - 1, LEVELS.indexOf(last?.level ?? "guardian_managed") + 1)
                ]!;
              return {
                ...d,
                bands: [
                  ...d.bands,
                  { fromAge: Math.min(18, (last?.fromAge ?? 0) + 3), level: next },
                ],
              };
            })
          }
        >
          <Plus aria-hidden className="size-4" />
          {t("console.care.safety.settings.addBand")}
        </Button>
        {dirty ? <ErrorLine message={error} /> : null}
      </fieldset>
      <CardActions
        dirty={dirty}
        disabled={!canEdit || Boolean(error)}
        saving={save.isPending}
        onReset={() => {
          setDraft(JSON.parse(baseline) as AutonomyPolicy);
          if (!saved) setRegion(policies[0]!.region);
          fe.clear();
        }}
        onSave={() =>
          void (async () => {
            const ok = await runWithToast(
              () => save.mutateAsync({ policy: { ...draft, region } }),
              t("console.care.safety.settings.autonomySaved", { region: regionLabel(region) }),
            );
            if (!ok) {
              const rest = fe.captureLast();
              if (rest.length > 0) {
                // Non-field errors were already shown in the toast
              }
            }
          })()
        }
      />
    </Card>
  );
}
