import { ToneChip } from "@/components/tone-chip/tone-chip";
import { OpsDialogFrame } from "@/components/ops-dialog/ops-dialog";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import {
  BEDROCK_REGION,
  FLAG_CATALOGUE,
  MODEL_TIER_ALLOW,
  MODEL_TIER_FALLBACK,
  MODEL_TIER_FLAG,
  MODEL_TIERS,
  VISION_TEXT_FALLBACK,
  bedrockModelEolWarning,
  bedrockModelLabel,
  bedrockOfferedIn,
  flagValueProblem,
  tierModelFrom,
  type FlagDefinition,
  type ModelTier,
  type OperatorFlag,
} from "@academorix/api";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { reasonOkFor } from "@/functions/reason-rule.function";
import {
  useOperatorFlags,
  useOperatorUserFlags,
  useSetGlobalFlag,
  useSetUserFlag,
  useSupportSession,
} from "@academorix/api/react";
import {
  AI_CAPABILITY_SWITCHES,
  capabilitySwitchedOff,
  formatCapabilitySwitches,
  parseCapabilitySwitches,
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  type AcademyPlanId,
} from "@academorix/domain";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  Alert,
  Button,
  Checkbox,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { Picker } from "@/components/picker/picker";
import { allStopped, startAllList, stopAllList } from "@/functions/ai-stop";
import {
  attestationPayload,
  attestationStatusKey,
  attestationTone,
  needsConfirmation,
  staleAttestations,
} from "@/functions/attestations";
import { canDo } from "@/functions/capabilities.function";
import { flagFormatHint, userOverridableKeys } from "@/functions/flag-values.function";
import { useI18n, useTn } from "@/components/i18n/i18n";
import { hasOverride } from "@/functions/platform.function";
import { AiMark } from "@/components/ai-mark/ai-mark";
import {
  ActionError,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
  Section,
  SummaryTable,
  type SummaryColumn,
} from "@/components/ui";

type I18n = ReturnType<typeof useI18n>;

/**
 * A flag the screen explains in one line, by an owner or CTO ruling:
 *   - `ai.provider.bedrock` is always on in staging and production, and its global off is the
 *     incident kill switch (30 Nov 2026, ACA-2892).
 *   - `ai.provider.byCapability`, the per-capability provider overrides: athlete data never
 *     follows an override to the Claude API (CTO, 2 Dec 2026, ACA-2554): such a call runs on
 *     Bedrock or is refused; only the athlete-data gate plus the academy's own Claude API choice
 *     sends it there (services/platform/ai provider-policy.function.ts).
 */
const FLAG_NOTES: Readonly<
  Record<string, "ops.flags.bedrockAlwaysOn" | "ops.flags.athleteDataNeverFollows">
> = {
  "ai.provider.bedrock": "ops.flags.bedrockAlwaysOn",
  "ai.provider.byCapability": "ops.flags.athleteDataNeverFollows",
};

/** The grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function flagColumns({
  t,
  canEdit,
  setTarget,
  show,
}: Pick<I18n, "t"> & {
  canEdit: boolean;
  setTarget: (flag: OperatorFlag) => void;
  show: (v: boolean | number | string | null) => string;
}): DataGridColumn<OperatorFlag>[] {
  return [
    {
      id: "key",
      header: t("ops.flags.col.flag"),
      isRowHeader: true,
      cell: (f) => {
        const note = FLAG_NOTES[f.key];
        return (
          <div>
            <p className="font-medium">{f.label}</p>
            <code className="type-caption text-muted" dir="ltr">
              {f.key}
            </code>
            {note ? <p className="type-caption text-muted">{t(note)}</p> : null}
          </div>
        );
      },
    },
    { id: "kind", header: t("ops.flags.col.kind"), cell: (f) => f.kind },
    { id: "default", header: t("ops.flags.col.default"), cell: (f) => show(f.default) },
    {
      id: "override",
      header: t("ops.flags.col.override"),
      cell: (f) => (
        <div className="space-y-1">
          <p>{show(f.override)}</p>
          {f.attestation ? <AttestationState flag={f} /> : null}
        </div>
      ),
    },
    {
      id: "plans",
      header: t("ops.flags.col.plans"),
      cell: (f) => (f.plans ? f.plans.join(", ") : t("ops.flags.allPlans")),
    },
    ...(canEdit
      ? [
          {
            id: "actions",
            header: t("ops.tenants.col.actions"),
            align: "end" as const,
            cell: (f: OperatorFlag) => (
              <Button
                aria-label={t("ops.flags.setOf", { name: f.label })}
                size="sm"
                variant="secondary"
                onPress={() => setTarget(f)}
              >
                {t("ops.flags.set")}
              </Button>
            ),
          },
        ]
      : []),
  ];
}

/*
 * Feature flags and plan limits (feedback #62). Flags: the catalogue with this environment's
 * default and the platform-wide override; setting one needs a reason (config keeps the history).
 * An academy's own overrides are on its page. Plan limits are the published plan catalogue.
 *
 * Every operator reads the list; changing a flag needs the roster's `platform_config` (the
 * controls are hidden without it and the server refuses anyway) and a fresh second factor (the
 * "Confirm it's you" dialog opens by itself when the server asks). A text flag that is really a
 * value — a model id, a token cap, a domain list — says what it takes and is checked before it is
 * sent; the server checks again. A flag that allows it can also be set for one account.
 */
export function FlagsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorFlags();
  const canEdit = canDo(useSupportSession().data?.capabilities, "flags");
  const [target, setTarget] = useState<OperatorFlag | null>(null);
  const [userFlags, setUserFlags] = useState(false);
  const show = (v: boolean | number | string | null) =>
    v === null
      ? "—"
      : typeof v === "boolean"
        ? v
          ? t("ops.flags.on")
          : t("ops.flags.off")
        : String(v);
  const limit = (n: number | null) => (n === null ? t("ops.detail.unlimited") : format.number(n));

  const columns = flagColumns({ t, canEdit, setTarget, show });

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
            {canEdit && userOverridableKeys(FLAG_CATALOGUE).length > 0 ? (
              <Button size="sm" variant="secondary" onPress={() => setUserFlags(true)}>
                {t("ops.flags.user.open")}
              </Button>
            ) : null}
          </>
        }
        description={t("ops.desc.flags")}
        title={t("ops.flags.title")}
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : (
        <>
          <p className="type-caption text-muted">
            {t("ops.flags.note", { environment: q.data.environment })}
          </p>
          <StaleAttestations
            canEdit={canEdit}
            flags={q.data.flags}
            onConfirm={(f) => setTarget(f)}
          />
          <OpsGrid<OperatorFlag>
            aria-label={t("ops.flags.title")}
            columns={columns}
            contentClassName="min-w-[860px]"
            data={[...q.data.flags]}
            getRowId={(f) => f.key}
          />
        </>
      )}
      {q.data ? <CapabilitySwitches canEdit={canEdit} flags={q.data.flags} /> : null}
      {q.data ? <ModelTiers canEdit={canEdit} flags={q.data.flags} /> : null}
      <Section title={t("ops.limits.title")}>
        <SummaryTable
          caption={t("ops.limits.title")}
          columns={[
            { id: "plan", header: t("ops.tenants.col.plan"), cell: (id) => ACADEMY_PLANS[id].name },
            ...(["athletes", "branches", "staffLogins"] as const).map(
              (k): SummaryColumn<AcademyPlanId> => ({
                id: k,
                header: t(`ops.tenants.col.${k}`),
                align: "end",
                cell: (id) => limit(ACADEMY_PLANS[id].limits[k]),
              }),
            ),
            {
              id: "price",
              header: t("ops.limits.price"),
              align: "end",
              cell: (id) =>
                format.money({ amountMinor: ACADEMY_PLANS[id].monthlyPriceMinor, currency: "AED" }),
            },
          ]}
          getRowId={(id) => id}
          minWidth={640}
          rows={ACADEMY_PLAN_IDS}
        />
        <p className="type-caption text-muted">{t("ops.limits.note")}</p>
      </Section>
      <FlagDialog flag={target} onClose={() => setTarget(null)} />
      {userFlags ? <UserFlagDialog onClose={() => setUserFlags(false)} /> : null}
    </div>
  );
}

type FlagPick = "on" | "off" | "default" | "value";

function FlagDialog({ flag, onClose }: { flag: OperatorFlag | null; onClose: () => void }) {
  const { t } = useI18n();
  const set = useSetGlobalFlag();
  const [pick, setPick] = useState<FlagPick | null>(null);
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  // An attestation flag (ACA-2587) is switched on only by confirming its statement.
  const [confirmed, setConfirmed] = useState(false);
  const close = () => {
    setPick(null);
    setText("");
    setReason("");
    setTried(false);
    setConfirmed(false);
    set.reset();
    onClose();
  };
  const boolean = flag?.type === "boolean";
  const value: boolean | number | string | null | undefined =
    pick === "default"
      ? null
      : pick === "on"
        ? true
        : pick === "off"
          ? false
          : pick === "value" && (text.trim() || flag?.type === "string")
            ? flag?.type === "number"
              ? Number.isFinite(Number(text))
                ? Number(text)
                : undefined
              : // A text flag may be set to nothing where its shape allows it (the check says).
                text
            : undefined;
  const rule = useReasonRule();
  const reasonOk = reasonOkFor(rule, reason);
  // What a text flag takes (a model id, a token cap, a domain list): said before it is typed and
  // checked before it is sent. The server refuses a bad value with the same sentence.
  const def: FlagDefinition | undefined = flag
    ? (FLAG_CATALOGUE as Record<string, FlagDefinition>)[flag.key]
    : undefined;
  const hint = flagFormatHint(def?.format);
  const problem = pick === "value" && def ? flagValueProblem(def, text) : null;
  const attest = attestationPayload(flag, pick, confirmed);
  const confirm = () => {
    setTried(true);
    if (!flag || value === undefined || !reasonOk || problem || attest.kind === "blocked") return;
    set.mutate(
      {
        key: flag.key,
        value,
        reason: reason.trim(),
        ...(attest.kind === "attest" ? { attestedVersion: attest.attestedVersion } : {}),
      },
      { onSuccess: close },
    );
  };
  return (
    <OpsDialogFrame
      canConfirm={value !== undefined}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.flags.save")}
      isOpen={!!flag}
      isPending={set.isPending}
      maxWidth="sm:max-w-[480px]"
      title={t("ops.flags.dialogTitle", { name: flag?.label ?? "" })}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="type-small text-muted">{t("ops.flags.dialogBody")}</p>
      <Picker
        isRequired
        label={t("ops.flags.col.override")}
        options={[
          ...(boolean
            ? [
                { id: "on", label: t("ops.flags.on") },
                { id: "off", label: t("ops.flags.off") },
              ]
            : [{ id: "value", label: t("ops.flags.value") }]),
          // Back to the default only undoes an override; with none it would change nothing.
          ...(hasOverride(flag) ? [{ id: "default", label: t("ops.flags.useDefault") }] : []),
        ]}
        value={pick}
        onChange={(id) => {
          if (id === "on" || id === "off" || id === "default" || id === "value") setPick(id);
          setConfirmed(false);
        }}
      />
      {flag?.attestation && needsConfirmation(flag, pick) ? (
        <AttestationConfirm
          attestation={flag.attestation}
          confirmed={confirmed}
          isInvalid={tried && attest.kind === "blocked"}
          onChange={setConfirmed}
        />
      ) : null}
      {pick === "value" ? (
        <TextField isInvalid={tried && !!problem} name="value" value={text} onChange={setText}>
          <Label>{t("ops.flags.value")}</Label>
          <Input dir="ltr" />
          {hint ? <Description>{t(hint.key, hint.values)}</Description> : null}
          <FieldError>
            <span dir="auto">{problem}</span>
          </FieldError>
        </TextField>
      ) : null}
      <TextField
        isInvalid={tried && !reasonOk}
        isRequired
        name="reason"
        value={reason}
        onChange={setReason}
      >
        <Label>{t("ops.tenants.reason")}</Label>
        <TextArea maxLength={rule.max} rows={3} />
        <Description>{t("ops.tenants.reasonHint")}</Description>
        <FieldError>{t("ops.detail.reasonShort", { min: rule.min })}</FieldError>
      </TextField>
      <ActionError error={set.error} />
    </OpsDialogFrame>
  );
}

type Attestation = NonNullable<OperatorFlag["attestation"]>;

/**
 * An attestation flag's state under its value (ACA-2587): the status in words with a tone and an
 * icon, and the newest record (who, when, which version) as ids and dates.
 */
function AttestationState({ flag }: { flag: OperatorFlag }) {
  const { t, format } = useI18n();
  const a = flag.attestation;
  if (!a) return null;
  return (
    <div className="space-y-1">
      <ToneChip
        label={t(attestationStatusKey(a.status), { version: a.version })}
        tone={attestationTone(a.status)}
      />
      {a.record ? (
        <p className="type-caption text-muted">
          {t(
            a.record.state === "attested"
              ? "ops.flags.attest.recordAttested"
              : "ops.flags.attest.recordWithdrawn",
            {
              user: a.record.actorUserId,
              date: format.date(a.record.at),
              version: a.record.version,
            },
          )}
        </p>
      ) : a.status === "legacy" ? (
        <p className="type-caption text-muted">{t("ops.flags.attest.legacyNote")}</p>
      ) : null}
    </div>
  );
}

/**
 * Attestations switched on whose statement changed since they were confirmed: they read off until
 * an operator reads the new version and confirms it (ACA-2587). Hidden when there are none.
 */
function StaleAttestations({
  flags,
  canEdit,
  onConfirm,
}: {
  flags: readonly OperatorFlag[];
  canEdit: boolean;
  onConfirm: (flag: OperatorFlag) => void;
}) {
  const { t } = useI18n();
  const stale = staleAttestations(flags);
  if (stale.length === 0) return null;
  return (
    <Alert role="alert" status="danger">
      <Alert.Indicator />
      <Alert.Content className="space-y-2">
        <Alert.Title>{t("ops.flags.attest.staleTitle", { count: stale.length })}</Alert.Title>
        <p className="type-small">{t("ops.flags.attest.staleBody")}</p>
        <ul className="space-y-2">
          {stale.map((f) => (
            <li key={f.key} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                <span className="font-medium">{f.label}</span>{" "}
                <code className="type-caption text-muted" dir="ltr">
                  {f.key}
                </code>
              </span>
              {canEdit ? (
                <Button
                  aria-label={t("ops.flags.attest.confirmAgainOf", { name: f.label })}
                  size="sm"
                  variant="secondary"
                  onPress={() => onConfirm(f)}
                >
                  {t("ops.flags.attest.confirmAgain")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </Alert.Content>
    </Alert>
  );
}

/**
 * The statement an operator confirms to switch an attestation on: the document, the version and
 * the exact English text (never translated: the version describes what was read), then a box to
 * tick. The version shown is the one sent; the server refuses it if it is no longer in force.
 */
function AttestationConfirm({
  attestation,
  confirmed,
  isInvalid,
  onChange,
}: {
  attestation: Attestation;
  confirmed: boolean;
  isInvalid: boolean;
  onChange: (on: boolean) => void;
}) {
  const { t } = useI18n();
  const tn = useTn();
  return (
    <div className="space-y-3 rounded-surface border border-separator bg-surface-secondary p-3">
      <p className="type-small font-medium">
        {t("ops.flags.attest.statementTitle", { version: attestation.version })}
      </p>
      <blockquote className="type-small" dir="ltr" lang="en">
        {attestation.statement}
      </blockquote>
      <p className="type-caption text-muted">
        {t("ops.flags.attest.document")} <code dir="ltr">{attestation.document}</code>
      </p>
      <p className="type-caption text-muted">{t("ops.flags.attest.englishNote")}</p>
      <Checkbox isInvalid={isInvalid} isSelected={confirmed} name="attest" onChange={onChange}>
        <Checkbox.Content className="items-start">
          <Checkbox.Control className="mt-0.5">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="text-sm">{tn("ops.flags.attest.confirm")}</span>
        </Checkbox.Content>
      </Checkbox>
      {isInvalid ? (
        <p className="type-small text-danger" role="alert">
          {t("ops.flags.attest.confirmNeeded")}
        </p>
      ) : null}
      <p className="type-caption text-muted">{t("ops.flags.attest.recorded")}</p>
    </div>
  );
}

/*
 * A flag for one account (config's user layer). Only a flag the catalogue marks user-overridable
 * can be set this way (today: early-access previews). The operator pastes the account id; the
 * server answers `not_found` for an id that is no account and shows nothing about it but its
 * overrides. `platform_config`, a reason and a fresh second factor, like every flag write.
 */
function UserFlagDialog({ onClose }: { onClose: () => void }) {
  const { t, format } = useI18n();
  const keys = userOverridableKeys(FLAG_CATALOGUE);
  const [typed, setTyped] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(keys.length === 1 ? keys[0]!.id : null);
  const [pick, setPick] = useState<"on" | "off" | "default" | null>(null);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const current = useOperatorUserFlags(userId);
  const set = useSetUserFlag();
  const idOk = /^usr_[A-Za-z0-9]+$/.test(typed.trim());
  const rule = useReasonRule();
  const reasonOk = reasonOkFor(rule, reason);
  const has = (k: string | null) => !!current.data?.overrides.some((o) => o.key === k);
  const value =
    pick === "on" ? true : pick === "off" ? false : pick === "default" ? null : undefined;
  const confirm = () => {
    setTried(true);
    if (!userId || !key || value === undefined || !reasonOk) return;
    set.mutate({ userId, key, value, reason: reason.trim() }, { onSuccess: onClose });
  };
  return (
    <OpsDialogFrame
      canConfirm={!!userId && !!current.data && !!key && value !== undefined}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.flags.save")}
      isOpen
      isPending={set.isPending}
      title={t("ops.flags.user.title")}
      onClose={onClose}
      onConfirm={confirm}
    >
      <p className="type-small text-muted">{t("ops.flags.user.body")}</p>
      <div className="flex flex-wrap items-end gap-2">
        <TextField
          className="min-w-0 flex-1"
          isInvalid={tried && !idOk}
          isRequired
          name="userId"
          value={typed}
          onChange={(v) => {
            setTyped(v);
            setUserId(null);
            setPick(null);
          }}
        >
          <Label>{t("ops.flags.user.id")}</Label>
          <Input dir="ltr" placeholder="usr_…" />
          <FieldError>{t("ops.flags.user.idInvalid")}</FieldError>
        </TextField>
        <Button
          isDisabled={!idOk}
          isPending={current.isFetching}
          variant="secondary"
          onPress={() => setUserId(typed.trim())}
        >
          {t("ops.flags.user.look")}
        </Button>
      </div>
      {userId && current.isError ? (
        <p className="type-small text-danger" role="alert">
          {t("ops.flags.user.notFound")}
        </p>
      ) : null}
      {userId && current.data ? (
        <>
          <div className="space-y-1 type-small" role="status">
            <p className="font-medium">{t("ops.flags.user.current")}</p>
            {current.data.overrides.length === 0 ? (
              <p className="text-muted">{t("ops.flags.user.none")}</p>
            ) : (
              <ul className="space-y-1">
                {current.data.overrides.map((o) => (
                  <li key={o.key} className="flex flex-wrap justify-between gap-2">
                    <code className="type-caption" dir="ltr">
                      {o.key}
                    </code>
                    <span className="text-muted">
                      {o.value === true
                        ? t("ops.flags.on")
                        : o.value === false
                          ? t("ops.flags.off")
                          : String(o.value)}
                      {" · "}
                      {format.date(o.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Picker
            isRequired
            label={t("ops.flags.col.flag")}
            options={keys}
            value={key}
            onChange={(id) => {
              setKey(id);
              setPick(null);
            }}
          />
          <Picker
            isRequired
            label={t("ops.flags.col.override")}
            options={[
              { id: "on", label: t("ops.flags.on") },
              { id: "off", label: t("ops.flags.off") },
              // Removing only undoes an override; with none it would change nothing.
              ...(has(key) ? [{ id: "default", label: t("ops.flags.user.remove") }] : []),
            ]}
            value={pick}
            onChange={(id) => {
              if (id === "on" || id === "off" || id === "default") setPick(id);
            }}
          />
          <TextField
            isInvalid={tried && !reasonOk}
            isRequired
            name="reason"
            value={reason}
            onChange={setReason}
          >
            <Label>{t("ops.tenants.reason")}</Label>
            <TextArea maxLength={rule.max} rows={3} />
            <Description>{t("ops.tenants.reasonHint")}</Description>
            <FieldError>{t("ops.detail.reasonShort", { min: rule.min })}</FieldError>
          </TextField>
        </>
      ) : null}
      <ActionError error={set.error} />
    </OpsDialogFrame>
  );
}

const SWITCH_KEY = "ai.capabilities.off";

/**
 * The operator's per-capability AI switches (`ai.capabilities.off`, plan ai-full-scope §11): one
 * row per capability with its state in words, and Switch off / Switch on behind a reason (config
 * keeps the history). A switched-off capability answers the AI-off message everywhere; nothing is
 * spent. An academy's own additions to the list are on its page.
 *
 * "Stop all AI now" (board OpsSettings, ACA-2635 client part) writes the same list once with every
 * feature here switched off, behind a reason; "Switch all back on" takes them off it again. Shown
 * to operators who may change flags (the server refuses anyone else).
 */
function CapabilitySwitches({
  flags,
  canEdit,
}: {
  flags: readonly OperatorFlag[];
  canEdit: boolean;
}) {
  const { t } = useI18n();
  const set = useSetGlobalFlag();
  const [target, setTarget] = useState<string | null>(null);
  const [allTarget, setAllTarget] = useState<"stop" | "start" | null>(null);
  const flag = flags.find((f) => f.key === SWITCH_KEY);
  if (!flag) return null;
  const current = parseCapabilitySwitches(
    String(typeof flag.override === "string" ? flag.override : flag.default),
  );
  const isOff = (c: string) => capabilitySwitchedOff(current, c);
  const extra = current.filter((c) => !AI_CAPABILITY_SWITCHES.some((k) => k === c));
  const turningOff = target !== null && !isOff(target);
  const next = (c: string) => (isOff(c) ? current.filter((x) => x !== c) : [...current, c]);
  const confirm = (reason: string) => {
    if (!target) return;
    const list = formatCapabilitySwitches(next(target));
    set.mutate(
      { key: SWITCH_KEY, value: list === "" ? null : list, reason },
      { onSuccess: () => setTarget(null) },
    );
  };
  const stopped = allStopped(current, AI_CAPABILITY_SWITCHES, capabilitySwitchedOff);
  const confirmAll = (reason: string) => {
    if (!allTarget) return;
    const list = formatCapabilitySwitches(
      allTarget === "stop"
        ? stopAllList(current, AI_CAPABILITY_SWITCHES, capabilitySwitchedOff)
        : startAllList(current, AI_CAPABILITY_SWITCHES),
    );
    set.mutate(
      { key: SWITCH_KEY, value: list === "" ? null : list, reason },
      { onSuccess: () => setAllTarget(null) },
    );
  };
  return (
    <Section title={t("ops.ai.switches.title")} actions={<AiMark height={18} width={18} />}>
      <p className="type-small text-muted">{t("ops.ai.switches.note")}</p>
      {canEdit ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-separator px-3 py-2">
          <p className="type-small text-muted">
            {stopped ? t("ops.ai.stopAll.allOff") : t("ops.ai.stopAll.hint")}
          </p>
          {stopped ? (
            <Button size="sm" variant="secondary" onPress={() => setAllTarget("start")}>
              {t("ops.ai.stopAll.start")}
            </Button>
          ) : (
            <Button size="sm" variant="danger-soft" onPress={() => setAllTarget("stop")}>
              {t("ops.ai.stopAll.stop")}
            </Button>
          )}
        </div>
      ) : null}
      <ul className="divide-y divide-separator">
        {AI_CAPABILITY_SWITCHES.map((c) => (
          <li key={c} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="flex items-center gap-2">
              <code dir="ltr">{c}</code>
              <ToneChip
                label={isOff(c) ? t("ops.ai.switches.off") : t("ops.ai.switches.on")}
                tone={isOff(c) ? "danger" : "success"}
              />
            </div>
            <Button
              aria-label={
                isOff(c)
                  ? t("ops.ai.switches.turnOnOf", { name: c })
                  : t("ops.ai.switches.turnOffOf", { name: c })
              }
              size="sm"
              variant={isOff(c) ? "secondary" : "danger-soft"}
              onPress={() => setTarget(c)}
            >
              {isOff(c) ? t("ops.ai.switches.turnOn") : t("ops.ai.switches.turnOff")}
            </Button>
          </li>
        ))}
      </ul>
      {extra.length > 0 ? (
        <p className="type-caption text-muted">
          {t("ops.ai.switches.extra")} <code dir="ltr">{extra.join(", ")}</code>
        </p>
      ) : null}
      <ReasonDialog
        body={turningOff ? t("ops.ai.switches.offBody") : t("ops.ai.switches.onBody")}
        confirmLabel={turningOff ? t("ops.ai.switches.turnOff") : t("ops.ai.switches.turnOn")}
        danger={turningOff}
        error={set.error}
        isOpen={target !== null}
        isPending={set.isPending}
        title={t(turningOff ? "ops.ai.switches.offTitle" : "ops.ai.switches.onTitle", {
          name: target ?? "",
        })}
        onClose={() => {
          set.reset();
          setTarget(null);
        }}
        onConfirm={confirm}
      />
      <ReasonDialog
        body={
          allTarget === "stop"
            ? t("ops.ai.stopAll.stopBody", { count: AI_CAPABILITY_SWITCHES.length })
            : t("ops.ai.stopAll.startBody")
        }
        confirmLabel={allTarget === "stop" ? t("ops.ai.stopAll.stop") : t("ops.ai.stopAll.start")}
        danger={allTarget === "stop"}
        error={set.error}
        isOpen={allTarget !== null}
        isPending={set.isPending}
        title={
          allTarget === "stop" ? t("ops.ai.stopAll.stopTitle") : t("ops.ai.stopAll.startTitle")
        }
        onClose={() => {
          set.reset();
          setAllTarget(null);
        }}
        onConfirm={confirmAll}
      />
    </Section>
  );
}

const TIER_LABEL = {
  deep: "ops.ai.tiers.deep",
  main: "ops.ai.tiers.main",
  fast: "ops.ai.tiers.fast",
  vision: "ops.ai.tiers.vision",
} as const satisfies Record<ModelTier, string>;

/** A text flag's value as it applies: the override, else this environment's default. */
const textOf = (flag: OperatorFlag | undefined): string =>
  typeof flag?.override === "string" && flag.override.trim() !== ""
    ? flag.override.trim()
    : typeof flag?.default === "string"
      ? flag.default
      : "";

/**
 * The model tiers (ACA-2616): one selector per tier (`ai.model.deep` / `.main` / `.fast`, and
 * `ai.model.vision` for any request with an image, Idris r2) listing
 * only the models on that tier's allow-list (`MODEL_TIER_ALLOW`, shared with the server). A model
 * with no offer, so no price, in the Region in effect stays in the list, greyed, with the reason
 * (ui.md: "Not available yet"). Choosing one opens the reason dialog; the write goes through the
 * same flag door as every flag (`platform_config`, a fresh second factor, a reason, config's
 * history and the operator trail), and the server checks the allow-list and the Region again.
 * A model in effect within 60 days of its end of life (bedrock-offers.ts `eol`, GLM-4.7 Flash:
 * 2027-03-30) carries a warning beside its tier, date-driven from the catalogue (ACA-2616 r3).
 */
function ModelTiers({ flags, canEdit }: { flags: readonly OperatorFlag[]; canEdit: boolean }) {
  const { t } = useI18n();
  const [now] = useState(() => new Date());
  const set = useSetGlobalFlag();
  const [target, setTarget] = useState<{ tier: ModelTier; model: string } | null>(null);
  const regionText = textOf(flags.find((f) => f.key === "ai.bedrock.region"));
  const region = regionText || BEDROCK_REGION;
  const inEffect = (tier: ModelTier): string => {
    const value = textOf(flags.find((f) => f.key === MODEL_TIER_FLAG[tier]));
    return tierModelFrom(tier, value) ?? value;
  };
  const optionsOf = (tier: ModelTier) =>
    MODEL_TIER_ALLOW[tier].map((id) => {
      const offered = bedrockOfferedIn(id, region);
      return {
        id,
        label: bedrockModelLabel(id),
        textValue: id,
        disabled: !offered,
        ...(offered ? {} : { note: t("ops.ai.tiers.notOffered", { region }) }),
      };
    });
  const confirm = (reason: string) => {
    if (!target) return;
    set.mutate(
      { key: MODEL_TIER_FLAG[target.tier], value: target.model, reason },
      { onSuccess: () => setTarget(null) },
    );
  };
  return (
    <Section title={t("ops.ai.tiers.title")} actions={<AiMark height={18} width={18} />}>
      <p className="type-small text-muted">{t("ops.ai.tiers.note")}</p>
      <p className="type-caption text-muted" dir="auto">
        {t("ops.ai.tiers.region", { region })}
      </p>
      <ul className="space-y-4">
        {MODEL_TIERS.map((tier) => {
          const model = inEffect(tier);
          // The vision tier's fallback is GLM-5 answering WITHOUT the image (bedrock-offers.ts).
          const to = tier === "vision" ? VISION_TEXT_FALLBACK : MODEL_TIER_FALLBACK[tier][model];
          const fallback = to !== undefined && bedrockOfferedIn(to, region) ? to : null;
          const fallbackKey =
            tier === "vision" ? "ops.ai.tiers.visionFallback" : "ops.ai.tiers.fallback";
          const eol = bedrockModelEolWarning(model, now);
          return (
            <li key={tier} className="space-y-1">
              <Picker
                description={
                  fallback
                    ? t(fallbackKey, { model: bedrockModelLabel(fallback) })
                    : t("ops.ai.tiers.noFallback")
                }
                isDisabled={!canEdit}
                label={t(TIER_LABEL[tier])}
                options={optionsOf(tier)}
                value={model}
                onChange={(id) => {
                  if (id && id !== model) setTarget({ tier, model: id });
                }}
              />
              <code className="type-caption text-muted" dir="ltr">
                {MODEL_TIER_FLAG[tier]} = {model}
              </code>
              {eol ? (
                <div className="flex flex-wrap items-center gap-2" role="status">
                  <ToneChip label={t("ops.ai.tiers.eol", { date: eol.eol })} tone="warning" />
                  <span className="type-caption text-muted">
                    {t("ops.ai.tiers.eolNote", { model: bedrockModelLabel(model) })}
                  </span>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <ReasonDialog
        body={
          target
            ? t("ops.ai.tiers.confirmBody", {
                tier: t(TIER_LABEL[target.tier]),
                from: bedrockModelLabel(inEffect(target.tier)),
                to: bedrockModelLabel(target.model),
              })
            : undefined
        }
        confirmLabel={t("ops.ai.tiers.save")}
        error={set.error}
        isOpen={target !== null}
        isPending={set.isPending}
        title={t("ops.ai.tiers.confirmTitle")}
        onClose={() => {
          set.reset();
          setTarget(null);
        }}
        onConfirm={confirm}
      />
    </Section>
  );
}
