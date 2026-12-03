/**
 * @file step-up-page.tsx
 * @description Purpose: Settings → Roles and permissions → the "Confirm it's you" tab (ACA-3565,
 * board SettingsStepUp on the console-direction canvas): what always asks for a passkey or an app code
 * (set by Academorix, locked), the academy's own rows (a switch and a 5 / 10 / 30 minute window
 * each; refunds above an amount), what staff see when asked, the audit line and the save bar.
 * Boundary: presentation. The server decides and checks every act (platform/service-kit
 * step-up-policy.ts); saving writes `security.stepUp.actions` through the Settings Service, which
 * itself asks "Confirm it's you" (the API client's prompt, then the save is sent again).
 * A tab of Roles and permissions (users-access-page.tsx, `?tab=step-up`), shown while the platform
 * flag `security.stepUpPolicy` is on, rather than a route of its own: the console router is a
 * central list that only shrinks (ADR 0084, `check contribution-boundaries`).
 * Governing contract: apps/academorix/docs/src/internal/standards/ui.md (settings kit, segmented
 * control 5g.17, notices); AGENTS.md rules 3 and 5.
 */
import {
  formatMoney,
  STEP_UP_POLICY_SETTING_KEY,
  stepUpPolicyChanges,
  type StepUpOptionalAction,
  type StepUpPolicy,
} from "@academorix/domain";
import { useEffectiveSettings, useSaveSetting, useTenantContext } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import {
  ArrowRotateLeft,
  CircleCheck,
  CircleInfo,
  FileText,
  Fingerprint,
  Key,
  Lock,
  Megaphone,
  PersonGear,
  Persons,
  ShieldCheck,
} from "@gravity-ui/icons";
import { Button, Chip, Label, Switch } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { errorSentence, notify } from "@/components/platform/notify";
import { MoneyField } from "@/components/platform/schema-form/money-field";

import { ViewSegment } from "../layout/view-segment";
import { RowsSkeleton } from "../ui";
import {
  ContextualSaveBar,
  SettingsCard,
  SettingsErrorNote,
  SettingsRow,
  SettingsRows,
} from "./kit";
import {
  ALWAYS_ROWS,
  OPTIONAL_ROWS,
  WINDOW_IDS,
  draftFrom,
  saveLine,
  windowId,
  windowOf,
  withAmount,
  withMinutes,
  withOn,
  type WindowId,
} from "./step-up-model";

const ROW_ICON: Record<StepUpOptionalAction, ReactNode> = {
  refunds: <ArrowRotateLeft className="rtl:-scale-x-100" />,
  teamDelete: <Persons />,
  messageAllFamilies: <Megaphone />,
  roleChange: <PersonGear />,
};

/** The tab: owners and admins (`settings.tenant.edit`) edit; the server refuses anyone else. */
export function StepUpPanel() {
  const t = useT();
  const settings = useEffectiveSettings("tenant");
  const save = useSaveSetting();
  const canEdit = useCan("settings.tenant.edit", null);
  const currency = useTenantContext().data?.tenant.reportingCurrency ?? "AED";
  const entry = settings.data?.entries.find((e) => e.key === STEP_UP_POLICY_SETTING_KEY);
  const saved = useMemo(() => draftFrom(entry?.value), [entry?.value]);
  const [draft, setDraft] = useState<StepUpPolicy | null>(null);
  const current = draft ?? saved;
  const changes = stepUpPolicyChanges(saved, current).length;
  const editable = canEdit && (entry?.editable ?? false);
  const rowTitle = (a: StepUpOptionalAction) => t(`console.settings.stepUp.also.${a}.title`);

  const line = saveLine(saved, current);
  const helper =
    line.kind === "asked"
      ? t("console.settings.stepUp.save.asked", { action: rowTitle(line.action) })
      : line.kind === "notAsked"
        ? t("console.settings.stepUp.save.notAsked", { action: rowTitle(line.action) })
        : undefined;

  const onSave = () =>
    save.mutate(
      {
        scope: "tenant",
        key: STEP_UP_POLICY_SETTING_KEY,
        value: current,
        expectedVersion: entry?.rowVersion,
      },
      {
        onSuccess: () => {
          setDraft(null);
          notify.success(t("console.settings.stepUp.save.saved"));
        },
        onError: (e) => notify.danger(errorSentence(e)),
      },
    );

  return (
    <div className="space-y-6">
      <p className="type-small text-muted">{t("console.settings.stepUp.description")}</p>

      <AlwaysCard />

      {settings.isError && !settings.data ? (
        <SettingsErrorNote error={settings.error} onRetry={() => void settings.refetch()} />
      ) : !settings.data ? (
        <RowsSkeleton />
      ) : (
        <SettingsCard
          flush
          helper={t("console.settings.stepUp.also.helper")}
          title={t("console.settings.stepUp.also.title")}
        >
          <SettingsRows>
            {OPTIONAL_ROWS.map((a) => (
              <SettingsRow
                key={a}
                control={
                  <OptionalControl
                    action={a}
                    currency={currency}
                    disabled={!editable || save.isPending}
                    policy={current}
                    title={rowTitle(a)}
                    onChange={setDraft}
                  />
                }
                controlWidth={a === "refunds" ? 420 : 280}
                description={t(`console.settings.stepUp.also.${a}.body`)}
                dirty={stepUpPolicyChanges(saved, current).includes(a)}
                icon={ROW_ICON[a]}
                title={rowTitle(a)}
              />
            ))}
          </SettingsRows>
          <p className="flex items-start gap-2 border-t border-separator px-4 py-3 type-small text-muted">
            <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
            {t("console.settings.stepUp.also.note")}
          </p>
        </SettingsCard>
      )}

      <PreviewCard currency={currency} policy={current} />

      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 type-small text-muted">
        <FileText aria-hidden className="size-4 shrink-0" />
        <span className="flex-1">{t("console.settings.stepUp.audit.line")}</span>
        <Link
          className="font-semibold text-foreground underline-offset-2 hover:underline"
          to="/settings/audit"
        >
          {t("console.settings.stepUp.audit.history")}
        </Link>
      </p>

      <ContextualSaveBar
        count={changes}
        dirty={changes > 0}
        helper={helper}
        saving={save.isPending}
        onDiscard={() => setDraft(null)}
        onSave={onSave}
      />
    </div>
  );
}

/** "Always asked · Set by Academorix": the locked rows in two columns, each with its window. */
function AlwaysCard() {
  const t = useT();
  return (
    <SettingsCard
      flush
      helper={t("console.settings.stepUp.always.helper")}
      title={
        <span className="inline-flex items-center gap-2">
          {t("console.settings.stepUp.always.title")}
          <Chip size="sm" variant="secondary">
            <Lock aria-hidden className="size-3" />
            <Chip.Label>{t("console.settings.stepUp.always.badge")}</Chip.Label>
          </Chip>
        </span>
      }
    >
      <p className="px-4 pt-3 type-small text-muted">{t("console.settings.stepUp.always.body")}</p>
      <ul
        aria-label={t("console.settings.stepUp.always.title")}
        className="grid grid-cols-1 md:grid-cols-2"
      >
        {ALWAYS_ROWS.map((r) => (
          <li
            key={r.action}
            className="flex items-center gap-3 border-t border-separator px-4 py-3 md:odd:border-e"
          >
            <Lock aria-hidden className="size-4 shrink-0 text-muted" />
            <span className="min-w-0 flex-1">
              {t(`console.settings.stepUp.always.${r.action}`)}
            </span>
            <span className="type-small text-muted">
              {r.everyTime
                ? t("console.settings.stepUp.always.everyTime")
                : t("console.settings.stepUp.always.again", { minutes: r.minutes })}
            </span>
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}

/** One optional row's controls: the refund amount, the window and the switch. */
function OptionalControl({
  action,
  policy,
  currency,
  title,
  disabled,
  onChange,
}: {
  action: StepUpOptionalAction;
  policy: StepUpPolicy;
  currency: string;
  title: string;
  disabled: boolean;
  onChange: (p: StepUpPolicy) => void;
}) {
  const t = useT();
  const row = policy[action];
  return (
    <span className="flex flex-wrap items-center justify-end gap-3">
      {action === "refunds" ? (
        <span className="w-40">
          <MoneyField
            hideLabel
            currency={currency}
            label={t("console.settings.stepUp.also.amountLabel")}
            name="step-up-refund-amount"
            value={policy.refunds.amountMinor}
            onBlur={() => undefined}
            onChange={(minor) => onChange(withAmount(policy, minor))}
          />
        </span>
      ) : null}
      <ViewSegment<WindowId>
        ariaLabel={t("console.settings.stepUp.also.windowLabel", { action: title })}
        options={WINDOW_IDS.map((id) => ({
          id,
          label: t("console.settings.stepUp.also.minutes", { minutes: Number(id) }),
          isDisabled: disabled || !row.on,
        }))}
        value={windowId(row.minutes)}
        onChange={(id) => onChange(withMinutes(policy, action, windowOf(id)))}
      />
      <Switch
        isDisabled={disabled}
        isSelected={row.on}
        onChange={(next) => onChange(withOn(policy, action, next))}
      >
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Label className="sr-only">
            {t("console.settings.stepUp.also.switchLabel", { action: title })}
          </Label>
        </Switch.Content>
      </Switch>
    </span>
  );
}

/**
 * "What staff see when asked": the prompt, the "add a passkey first" sheet and the confirmed note,
 * drawn from the refund row (the board's example). Static: the real prompt is the shared
 * `ConfirmItsYou` the API client opens on `step_up_required`.
 */
function PreviewCard({ policy, currency }: { policy: StepUpPolicy; currency: string }) {
  const t = useT();
  const amount = formatMoney({ amountMinor: policy.refunds.amountMinor, currency });
  const minutes = policy.refunds.minutes;
  return (
    <SettingsCard title={t("console.settings.stepUp.preview.title")}>
      <div aria-hidden className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="space-y-3 rounded-surface border border-separator p-3">
          <p className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="size-4 text-success" />
            {t("console.settings.stepUp.preview.prompt.title")}
          </p>
          <Button fullWidth isDisabled size="sm">
            <Fingerprint className="size-4" />
            {t("console.settings.stepUp.preview.prompt.passkey")}
          </Button>
          <Button fullWidth isDisabled size="sm" variant="secondary">
            {t("console.settings.stepUp.preview.prompt.code")}
          </Button>
          <p className="type-small text-muted">
            {t("console.settings.stepUp.preview.prompt.why", { amount, minutes })}
          </p>
        </div>
        <div className="space-y-3 rounded-surface border border-separator p-3">
          <p className="flex items-center gap-2 font-semibold">
            <Key className="size-4 text-muted" />
            {t("console.settings.stepUp.preview.first.title")}
          </p>
          <p className="type-small text-muted">{t("console.settings.stepUp.preview.first.body")}</p>
          <span className="flex gap-2">
            <Button isDisabled size="sm" variant="secondary">
              {t("console.settings.stepUp.preview.first.add")}
            </Button>
            <Button isDisabled size="sm" variant="ghost">
              {t("console.settings.stepUp.preview.first.cancel")}
            </Button>
          </span>
        </div>
        <div className="space-y-2 rounded-surface bg-surface-secondary p-3">
          <Chip color="success" size="sm" variant="soft">
            <CircleCheck className="size-3" />
            <Chip.Label>
              {t("console.settings.stepUp.preview.confirmed.chip", { minutes })}
            </Chip.Label>
          </Chip>
          <p className="type-small">{t("console.settings.stepUp.preview.confirmed.body")}</p>
          <p className="type-small text-muted">
            {t("console.settings.stepUp.preview.confirmed.other")}
          </p>
        </div>
      </div>
      <p className="sr-only">{t("console.settings.stepUp.preview.srOnly")}</p>
    </SettingsCard>
  );
}
