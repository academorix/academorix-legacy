import { OpsGrid } from "@/components/ops-grid";
import {
  FLAG_CATALOGUE,
  flagValueProblem,
  type FlagDefinition,
  type OperatorFlag,
} from "@academorix/api";
import { useReasonRule } from "@/components/reason-rule";
import { reasonOkFor } from "@/lib/reason-rule";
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
  AlertDialog,
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Chip,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { Picker } from "@/components/picker";
import { canDo } from "@/lib/capabilities";
import { flagFormatHint, userOverridableKeys } from "@/lib/flag-values";
import { useI18n } from "@/lib/i18n";
import { hasOverride } from "@/lib/platform";
import { AiMark } from "@/components/ai-mark";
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
} from "@/ui";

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

  const columns: DataGridColumn<OperatorFlag>[] = [
    {
      id: "key",
      header: t("ops.flags.col.flag"),
      isRowHeader: true,
      cell: (f) => (
        <div>
          <p className="font-medium">{f.label}</p>
          <code className="type-caption text-muted" dir="ltr">
            {f.key}
          </code>
        </div>
      ),
    },
    { id: "kind", header: t("ops.flags.col.kind"), cell: (f) => f.kind },
    { id: "default", header: t("ops.flags.col.default"), cell: (f) => show(f.default) },
    { id: "override", header: t("ops.flags.col.override"), cell: (f) => show(f.override) },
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
          <OpsGrid<OperatorFlag>
            aria-label={t("ops.flags.title")}
            columns={columns}
            contentClassName="min-w-[860px]"
            data={[...q.data.flags]}
            getRowId={(f) => f.key}
          />
        </>
      )}
      {q.data ? <CapabilitySwitches flags={q.data.flags} /> : null}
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
  const close = () => {
    setPick(null);
    setText("");
    setReason("");
    setTried(false);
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
  const confirm = () => {
    setTried(true);
    if (!flag || value === undefined || !reasonOk || problem) return;
    set.mutate({ key: flag.key, value, reason: reason.trim() }, { onSuccess: close });
  };
  return (
    <AlertDialog.Backdrop isOpen={!!flag} onOpenChange={(o) => (o ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[480px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="accent" />
            <AlertDialog.Heading>
              {t("ops.flags.dialogTitle", { name: flag?.label ?? "" })}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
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
              }}
            />
            {pick === "value" ? (
              <TextField
                isInvalid={tried && !!problem}
                name="value"
                value={text}
                onChange={setText}
              >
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
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isDisabled={value === undefined}
              isPending={set.isPending}
              variant="primary"
              onPress={confirm}
            >
              {t("ops.flags.save")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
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
    <AlertDialog.Backdrop isOpen onOpenChange={(o) => (o ? null : onClose())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[520px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="accent" />
            <AlertDialog.Heading>{t("ops.flags.user.title")}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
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
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isDisabled={!userId || !current.data || !key || value === undefined}
              isPending={set.isPending}
              variant="primary"
              onPress={confirm}
            >
              {t("ops.flags.save")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

const SWITCH_KEY = "ai.capabilities.off";

/**
 * The operator's per-capability AI switches (`ai.capabilities.off`, plan ai-full-scope §11): one
 * row per capability with its state in words, and Switch off / Switch on behind a reason (config
 * keeps the history). A switched-off capability answers the AI-off message everywhere; nothing is
 * spent. An academy's own additions to the list are on its page.
 */
function CapabilitySwitches({ flags }: { flags: readonly OperatorFlag[] }) {
  const { t } = useI18n();
  const set = useSetGlobalFlag();
  const [target, setTarget] = useState<string | null>(null);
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
  return (
    <Section title={t("ops.ai.switches.title")} actions={<AiMark height={18} width={18} />}>
      <p className="type-small text-muted">{t("ops.ai.switches.note")}</p>
      <ul className="divide-y divide-separator">
        {AI_CAPABILITY_SWITCHES.map((c) => (
          <li key={c} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="flex items-center gap-2">
              <code dir="ltr">{c}</code>
              <Chip color={isOff(c) ? "danger" : "success"} size="sm" variant="soft">
                <Chip.Label>
                  {isOff(c) ? t("ops.ai.switches.off") : t("ops.ai.switches.on")}
                </Chip.Label>
              </Chip>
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
    </Section>
  );
}
