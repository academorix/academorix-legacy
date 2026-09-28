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
import { Button, Card, Table } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { clsx } from "clsx";
import { useEffect, useMemo, useState } from "react";

import { runWithToast } from "../crud";
import { Field } from "../crud/resource-form";
import { formatTimeRange } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import { ReadOnlyNote, SettingsCard, SettingsPage } from "../settings/kit";
import { ToneChip, formatWhen } from "./kit";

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
  return (
    <div className="flex items-center justify-end gap-2 border-t border-separator px-4 py-3 sm:px-5">
      {dirty ? <span className="type-small me-auto text-muted">Unsaved changes</span> : null}
      <Button isDisabled={!dirty || saving} size="sm" variant="tertiary" onPress={onReset}>
        Discard
      </Button>
      <Button isDisabled={!dirty || disabled} isPending={saving} size="sm" onPress={onSave}>
        Save
      </Button>
    </div>
  );
}

function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      className="type-small flex items-start gap-1.5 rounded-md bg-danger-soft px-3 py-2 text-danger-soft-foreground"
      role="alert"
    >
      <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      {message}
    </p>
  );
}

export function SafeguardingSettingsPage() {
  const q = useSafetySettings();
  const { canEdit, reason } = useCanEdit();
  return (
    <SettingsPage
      description="Supervision ratios, how children are collected, and what athletes may do for themselves as they grow up."
      title="Safeguarding"
    >
      {!canEdit ? <ReadOnlyNote>{reason ?? undefined}</ReadOnlyNote> : null}
      {q.isError ? (
        <Card>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : !q.data ? (
        <Card className="p-4">
          <RowsSkeleton label="Loading safeguarding settings" rows={6} />
        </Card>
      ) : (
        <>
          <SettingsCard
            helper="Only these people can read safeguarding cases, plus anyone they add to a case."
            title="Designated Safeguarding Lead rota"
          >
            <p className="text-sm">{q.data.dslNames.join(", ") || "Nobody yet"}</p>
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
  const save = useSaveRatioRules();
  const [rules, setRules] = useState<RatioRule[]>(() => [...settings.ratioRules]);
  const [submitted, setSubmitted] = useState(false);
  const baseline = JSON.stringify(settings.ratioRules);
  useEffect(() => setRules(JSON.parse(baseline) as RatioRule[]), [baseline]);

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
        <h2 className="font-semibold">Supervision ratios</h2>
        <p className="type-small mt-0.5 text-muted">
          At most this many athletes per member of staff, by age. The youngest athlete&apos;s rule
          applies. A session below ratio can&apos;t be started.
        </p>
      </div>
      <fieldset className="space-y-3 px-4 pb-4 sm:px-5" disabled={!canEdit}>
        <legend className="sr-only">Ratio rules</legend>
        {rules.map((r, i) => (
          <div
            key={r.id || i}
            className="grid grid-cols-2 items-end gap-3 rounded-lg border border-separator p-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto]"
          >
            <Field
              field={{ kind: "text", name: "label", label: "Label", required: true }}
              value={r.label}
              onBlur={noop}
              onChange={(v) => setRule(i, { label: typeof v === "string" ? v : "" })}
            />
            <Field
              field={{
                kind: "number",
                name: "underAge",
                label: "Under age",
                min: 3,
                max: 21,
                description: r.underAge === null ? "Open — oldest group" : undefined,
              }}
              value={r.underAge}
              onBlur={noop}
              onChange={(v) => setRule(i, { underAge: num(v) })}
            />
            <Field
              field={{
                kind: "number",
                name: "athletesPerStaff",
                label: "Athletes / staff",
                min: 1,
                max: 40,
              }}
              value={r.athletesPerStaff}
              onBlur={noop}
              onChange={(v) => setRule(i, { athletesPerStaff: num(v) ?? 0 })}
            />
            <Field
              field={{ kind: "number", name: "minStaff", label: "Min staff", min: 1, max: 5 }}
              value={r.minStaff}
              onBlur={noop}
              onChange={(v) => setRule(i, { minStaff: num(v) ?? 0 })}
            />
            <Button
              isIconOnly
              aria-label={`Remove ${r.label || "rule"}`}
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
          Add rule
        </Button>
        {submitted || dirty ? <ErrorLine message={error} /> : null}
      </fieldset>

      <div className="border-t border-separator px-4 py-3 sm:px-5">
        <h3 className="type-label text-muted">
          Upcoming sessions{dirty ? " — preview with your edits" : ""}
        </h3>
        {preview.length === 0 ? (
          <p className="type-small mt-2 text-muted">No sessions coming up.</p>
        ) : (
          <ul aria-live="polite" className="mt-2 divide-y divide-separator">
            {preview.map(({ session: s, check }) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">
                    {s.title} · {s.teamName}
                  </span>
                  <span className="type-small block text-muted">
                    {formatWhen(s.startsAt).split(" · ")[0]} {formatTimeRange(s.startsAt, s.endsAt)}{" "}
                    · {check.staffCount} staff, {check.athleteCount} athletes
                    {check.rule ? ` · ${check.rule.label || "rule"} ${check.ratioLabel}` : ""}
                  </span>
                </span>
                {check.athleteCount === 0 ? (
                  <span className="type-small text-muted">No athletes yet</span>
                ) : check.ok ? (
                  <ToneChip icon={CircleCheck} label="In ratio" tone="success" />
                ) : (
                  <ToneChip
                    icon={CircleXmark}
                    label={`Short by ${check.shortBy} — can't start`}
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
        }}
        onSave={() => {
          setSubmitted(true);
          if (error) return;
          void runWithToast(
            () =>
              save.mutateAsync({
                rules: rules.map((r) => ({ ...r, label: r.label.trim() })),
              }),
            "Ratio rules saved",
          );
        }}
      />
    </Card>
  );
}

// --- pickup ---------------------------------------------------------------------------------

const DSL = "__dsl";

function PickupCard({ settings, canEdit }: { settings: SafetySettings; canEdit: boolean }) {
  const save = useSavePickupPolicy();
  const baseline = JSON.stringify(settings.pickupPolicy);
  const [policy, setPolicy] = useState(settings.pickupPolicy);
  useEffect(() => setPolicy(JSON.parse(baseline) as SafetySettings["pickupPolicy"]), [baseline]);
  const dirty = JSON.stringify(policy) !== baseline;
  const ttlError =
    !Number.isInteger(policy.codeTtlMinutes) ||
    policy.codeTtlMinutes < 15 ||
    policy.codeTtlMinutes > 24 * 60
      ? "A code lives between 15 minutes and 24 hours (1440 minutes)"
      : null;

  return (
    <Card className="gap-0 p-0">
      <div className="px-4 pt-4 pb-3 sm:px-5">
        <h2 className="font-semibold">Pickup policy</h2>
        <p className="type-small mt-0.5 text-muted">
          Who may collect a child, and who is alerted when a pickup is blocked.
        </p>
      </div>
      <fieldset className="space-y-4 px-4 pb-4 sm:px-5" disabled={!canEdit}>
        <legend className="sr-only">Pickup policy</legend>
        <Field
          field={{
            kind: "switch",
            name: "requireCodeForNonGuardians",
            label: "Require a pickup code for anyone who isn't a guardian",
            description: "Being on the pickup list isn't enough — they must show a live code.",
          }}
          value={policy.requireCodeForNonGuardians}
          onBlur={noop}
          onChange={(v) => setPolicy((p) => ({ ...p, requireCodeForNonGuardians: v === true }))}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            error={ttlError ?? undefined}
            field={{
              kind: "number",
              name: "codeTtlMinutes",
              label: "Code lifetime (minutes)",
              min: 15,
              max: 1440,
              description: "How long a guardian-issued code stays valid.",
            }}
            value={policy.codeTtlMinutes}
            onBlur={noop}
            onChange={(v) => setPolicy((p) => ({ ...p, codeTtlMinutes: num(v) ?? 0 }))}
          />
          <Field
            field={{
              kind: "select",
              name: "alertUserId",
              label: "Pickup lead",
              description: "Alerted, with the guardians, when a pickup is blocked.",
              options: [
                { id: DSL, label: "The DSL rota" },
                ...settings.leadOptions.map((o) => ({ id: o.userId, label: o.name })),
              ],
            }}
            value={policy.alertUserId ?? DSL}
            onBlur={noop}
            onChange={(v) =>
              setPolicy((p) => ({
                ...p,
                alertUserId: typeof v === "string" && v !== DSL ? (v as Id<"user">) : null,
              }))
            }
          />
        </div>
      </fieldset>
      <CardActions
        dirty={dirty}
        disabled={!canEdit || Boolean(ttlError)}
        saving={save.isPending}
        onReset={() => setPolicy(JSON.parse(baseline) as SafetySettings["pickupPolicy"])}
        onSave={() => void runWithToast(() => save.mutateAsync({ policy }), "Pickup policy saved")}
      />
    </Card>
  );
}

const METHOD_LABEL: Record<string, string> = {
  code: "Pickup code",
  list: "Pickup list",
  unknown: "Not on the list",
};

function PickupLogCard() {
  const q = useAdminPickupEvents();
  const events = q.data ?? [];
  const blocked = events.filter((e) => e.outcome === "blocked").length;
  return (
    <SettingsCard
      flush
      helper={
        q.data
          ? `${events.length} recent pickups${blocked ? ` · ${blocked} blocked` : ""}. Blocked attempts alert the pickup lead and the guardians.`
          : "Recent collections verified by coaches."
      }
      title="Recent pickups"
    >
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <div className="p-4">
          <RowsSkeleton label="Loading pickups" rows={4} />
        </div>
      ) : events.length === 0 ? (
        <p className="type-small px-5 py-4 text-muted">No pickups recorded yet.</p>
      ) : (
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content aria-label="Recent pickups" className="min-w-[640px]">
              <Table.Header>
                <Table.Column isRowHeader>Athlete</Table.Column>
                <Table.Column>Outcome</Table.Column>
                <Table.Column>Collector</Table.Column>
                <Table.Column>When</Table.Column>
                <Table.Column>Verified by</Table.Column>
              </Table.Header>
              <Table.Body>
                {events.map((e) => (
                  <Table.Row
                    key={e.id}
                    className={clsx(e.outcome === "blocked" && "bg-danger-soft/50")}
                    id={e.id}
                  >
                    <Table.Cell>
                      <span className="font-semibold">{e.athleteName}</span>
                      {e.eventTitle ? (
                        <span className="type-small block text-muted">{e.eventTitle}</span>
                      ) : null}
                    </Table.Cell>
                    <Table.Cell>
                      {e.outcome === "blocked" ? (
                        <span className="flex flex-col items-start gap-1">
                          <ToneChip icon={TriangleExclamation} label="Blocked" tone="danger" />
                          <span className="type-small text-danger">{e.reason}</span>
                        </span>
                      ) : (
                        <span className="flex flex-col items-start gap-1">
                          <ToneChip icon={CircleCheck} label="Released" tone="success" />
                          <span className="type-small text-muted">{e.reason}</span>
                        </span>
                      )}
                    </Table.Cell>
                    <Table.Cell>
                      {e.collectorName}
                      <span className="type-small block text-muted">
                        {METHOD_LABEL[e.method] ?? e.method}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="type-data text-sm whitespace-nowrap">
                      {formatWhen(e.at)}
                    </Table.Cell>
                    <Table.Cell className="text-sm">{e.verifiedByName}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      )}
    </SettingsCard>
  );
}

// --- autonomy ------------------------------------------------------------------------------

const LEVELS = Object.keys(AUTONOMY_LABELS) as AutonomyLevel[];

function AutonomyCard({ settings, canEdit }: { settings: SafetySettings; canEdit: boolean }) {
  const save = useSaveAutonomyPolicy();
  const policies = settings.autonomy.length ? settings.autonomy : [DEFAULT_AUTONOMY_POLICY];
  const [region, setRegion] = useState(policies[0]!.region);
  const [newRegion, setNewRegion] = useState("");
  const saved = policies.find((p) => p.region === region);
  const baseline = JSON.stringify(saved ?? { region, bands: DEFAULT_AUTONOMY_POLICY.bands });
  const [draft, setDraft] = useState<AutonomyPolicy>(() => JSON.parse(baseline) as AutonomyPolicy);
  useEffect(() => setDraft(JSON.parse(baseline) as AutonomyPolicy), [baseline]);

  const dirty = JSON.stringify(draft) !== baseline || !saved;
  const error = validateAutonomyPolicy(draft);
  const setBand = (i: number, patch: Partial<AutonomyPolicy["bands"][number]>) =>
    setDraft((d) => ({ ...d, bands: d.bands.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));

  const regionLabel = (r: string) => (r === "default" ? "Default (all regions)" : r);

  return (
    <Card className="gap-0 p-0">
      <div className="px-4 pt-4 pb-3 sm:px-5">
        <h2 className="font-semibold">Graduated autonomy</h2>
        <p className="type-small mt-0.5 text-muted">
          What athletes may do for themselves, by age. The age of digital consent differs between
          jurisdictions, so each region can have its own bands.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3 px-4 pb-3 sm:px-5">
        <div className="w-full sm:w-60">
          <Field
            field={{
              kind: "select",
              name: "region",
              label: "Region",
              options: [
                ...policies.map((p) => ({ id: p.region, label: regionLabel(p.region) })),
                ...(policies.some((p) => p.region === region)
                  ? []
                  : [{ id: region, label: `${regionLabel(region)} (new)` }]),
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
                  label: "Add region",
                  placeholder: "e.g. SA",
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
              Add
            </Button>
          </div>
        ) : null}
      </div>
      <fieldset className="space-y-3 px-4 pb-4 sm:px-5" disabled={!canEdit}>
        <legend className="sr-only">Autonomy bands for {regionLabel(region)}</legend>
        {draft.bands.map((b, i) => (
          <div
            key={i}
            className="grid grid-cols-[1fr_auto] items-end gap-3 rounded-lg border border-separator p-3 sm:grid-cols-[8rem_1fr_auto]"
          >
            <Field
              field={{
                kind: "number",
                name: "fromAge",
                label: "From age",
                min: 0,
                max: 18,
              }}
              value={b.fromAge}
              onBlur={noop}
              onChange={(v) => setBand(i, { fromAge: num(v) ?? 0 })}
            />
            <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
              <Field
                field={{
                  kind: "select",
                  name: "level",
                  label: "Level",
                  description: AUTONOMY_LABELS[b.level].description,
                  options: LEVELS.map((l) => ({ id: l, label: AUTONOMY_LABELS[l].label })),
                }}
                value={b.level}
                onBlur={noop}
                onChange={(v) => typeof v === "string" && setBand(i, { level: v as AutonomyLevel })}
              />
            </div>
            <Button
              isIconOnly
              aria-label={`Remove band from age ${b.fromAge}`}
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
          Add band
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
        }}
        onSave={() =>
          void runWithToast(
            () => save.mutateAsync({ policy: { ...draft, region } }),
            `Autonomy for ${regionLabel(region)} saved`,
          )
        }
      />
    </Card>
  );
}
