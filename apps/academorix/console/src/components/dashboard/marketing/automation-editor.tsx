import type { AutomationView } from "@academorix/api";
import {
  useAudiences,
  useCreateAutomation,
  useMarketingAutomations,
  useMarketingSettings,
  useMarketingTemplates,
  useSetAutomationStatus,
  useUpdateAutomation,
} from "@academorix/api/react";
import {
  AUTOMATION_MAX_DELAY_DAYS,
  MARKETING_CHANNELS,
  validateContent,
  type AutomationStatus,
  type MarketingChannel,
  type MarketingContent,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  NumberField,
  TextField,
} from "@heroui/react";
import { useState } from "react";
import { Link, useParams } from "react-router";

import { fieldErrorsOf } from "@/components/platform/errors";
import { notify } from "@/components/platform/notify";
import { useFieldErrors } from "@/components/platform/use-field-errors";
import { useT } from "@/components/i18n/i18n";

import { ResourceDrawer, RouteDrawer, RouteOverlayForm, useRouteOverlay } from "../drawer";
import { EnumCombobox } from "../pickers";
import { ErrorNote, RowsSkeleton } from "../ui";
import { AutomationStatusChip } from "./automations-view";
import { ContentEditor } from "./content-editor";
import { KpiStrip } from "../analytics/kpi-strip";
import { MetricKpi } from "../analytics/metric-kpi";
import { AutomationFlow, type AutomationFlowNode } from "./automation-flow";
import {
  stepIsValid,
  stepOfErrors,
  type AutomationFlowState,
  type AutomationFlowStep,
} from "./automation-flow-model";
import { CheckList, useChannelLabel, useErrorText } from "./shared";
import { Notice } from "@/components/platform";

/*
 * /marketing/automations/new and /marketing/automations/:automationId — the automation as a vertical flow
 * (side panel edits the selected step) of the three steps the server holds: trigger (someone joins a saved audience) → wait (0–90 days) → message (per
 * channel, EN / AR / RU, allow-listed fields only). "Switch on" saves first, then turns it on;
 * the server decides what this member may do (`can`).
 */
export function AutomationEditorRoute() {
  const { automationId } = useParams();
  const t = useT();
  const q = useMarketingAutomations();
  const templates = useMarketingTemplates();
  const existing = automationId ? q.data?.items.find((x) => x.id === automationId) : null;
  const error = q.error ?? templates.error;
  return (
    <RouteDrawer kind="automation" ariaLabel={t("marketing.automation.editorTitle")} size="xl">
      {error ? (
        <ResourceDrawer hideCancel title={t("marketing.automation.editorTitle")}>
          <ErrorNote
            error={error}
            onRetry={() => void Promise.all([q.refetch(), templates.refetch()])}
          />
        </ResourceDrawer>
      ) : !q.data || !templates.data || (automationId && !existing) ? (
        <ResourceDrawer hideCancel title={t("marketing.automation.editorTitle")}>
          {q.isPending || templates.isPending ? (
            <RowsSkeleton label={t("marketing.automation.loading")} rows={4} />
          ) : (
            <p className="type-small text-muted">{t("marketing.automation.notFound")}</p>
          )}
        </ResourceDrawer>
      ) : (
        <AutomationEditor existing={existing ?? null} fields={templates.data.fields} />
      )}
    </RouteDrawer>
  );
}

function AutomationEditor({
  existing,
  fields,
}: {
  existing: AutomationView | null;
  fields: NonNullable<ReturnType<typeof useMarketingTemplates>["data"]>["fields"];
}) {
  const t = useT();
  const channel = useChannelLabel();
  const errorText = useErrorText();
  const overlay = useRouteOverlay();
  const settings = useMarketingSettings();
  const audiences = useAudiences();
  const { tenant } = useTenant();
  const create = useCreateAutomation();
  const update = useUpdateAutomation();
  const setStatus = useSetAutomationStatus();
  const fe = useFieldErrors([
    "name",
    "audienceId",
    "delayDays",
    "channels",
    "trigger",
    "subject",
    "body",
  ]);
  const [initial] = useState(() => ({
    name: existing?.name ?? "",
    audienceId: (existing?.audienceId ?? null) as string | null,
    delayDays: existing?.delayDays ?? 0,
    channels: [...(existing?.channels ?? ["email"])] as MarketingChannel[],
    content: existing?.content ?? ({ default: { en: { body: "" } } } as MarketingContent),
  }));
  const [name, setName] = useState(initial.name);
  const [audienceId, setAudienceId] = useState(initial.audienceId);
  const [delayDays, setDelayDays] = useState(initial.delayDays);
  const [channels, setChannels] = useState<MarketingChannel[]>(initial.channels);
  const [content, setContent] = useState<MarketingContent>(initial.content);
  const [selected, setSelected] = useState<AutomationFlowStep>("trigger");
  const [confirmArchive, setConfirmArchive] = useState(false);

  const editable = existing ? existing.can.edit : true;
  const pending = create.isPending || update.isPending || setStatus.isPending;
  const valid =
    name.trim().length >= 2 &&
    !!audienceId &&
    channels.length > 0 &&
    Number.isInteger(delayDays) &&
    delayDays >= 0 &&
    delayDays <= AUTOMATION_MAX_DELAY_DAYS &&
    validateContent(content).length === 0;
  const changed =
    name !== initial.name ||
    audienceId !== initial.audienceId ||
    delayDays !== initial.delayDays ||
    JSON.stringify(channels) !== JSON.stringify(initial.channels) ||
    JSON.stringify(content) !== JSON.stringify(initial.content);
  // Unsaved edits ask "Discard unsaved changes?" on ×, Cancel, Esc, backdrop and navigation.
  const isDirty = !pending && changed;
  const academy = settings.data?.emailFromName || tenant?.name || t("common.academy");
  const formId = "automation-editor-form";

  /** Saves the form when it changed (or is new) and returns the saved automation. */
  const persist = async (): Promise<AutomationView> => {
    const fieldsIn = {
      name: name.trim(),
      audienceId: audienceId as AutomationView["audienceId"],
      channels,
      content,
      delayDays,
    };
    if (!existing) return create.mutateAsync(fieldsIn);
    if (!changed) return existing;
    return update.mutateAsync({ automationId: existing.id, ...fieldsIn });
  };

  const save = async () => {
    try {
      await persist();
      notify.success(t("marketing.automation.saved"));
      overlay.handleSuccess();
    } catch (e) {
      const rest = fe.capture(e);
      // Only the selected step's fields are mounted: open the step that holds the server's error.
      const step = stepOfErrors(Object.keys(fieldErrorsOf(e)));
      if (step) setSelected(step);
      notify.danger(t("marketing.automation.saveFailed"), {
        description: rest.length ? rest.join("; ") : errorText(e),
      });
    }
  };

  const switchTo = async (status: Exclude<AutomationStatus, "draft">) => {
    try {
      const saved = status === "active" ? await persist() : existing!;
      await setStatus.mutateAsync({ automationId: saved.id, status });
      notify.success(t(`marketing.automation.done.${status}`));
      overlay.handleSuccess();
    } catch (e) {
      const rest = fe.capture(e);
      // Only the selected step's fields are mounted: open the step that holds the server's error.
      const step = stepOfErrors(Object.keys(fieldErrorsOf(e)));
      if (step) setSelected(step);
      notify.danger(t("marketing.automation.statusFailed"), {
        description: rest.length ? rest.join("; ") : errorText(e),
      });
    }
  };

  const can = existing?.can ?? { edit: true, activate: true, pause: false, archive: false };
  const secondary = [
    ...(can.activate && editable
      ? [
          {
            label: t("marketing.automation.activate"),
            variant: "secondary" as const,
            onPress: () => void switchTo("active"),
            isDisabled: pending || !valid,
          },
        ]
      : []),
    ...(can.pause
      ? [
          {
            label: t("marketing.automation.pause"),
            variant: "secondary" as const,
            onPress: () => void switchTo("paused"),
            isDisabled: pending || changed,
          },
        ]
      : []),
  ];

  const flowState: AutomationFlowState = {
    audienceId,
    delayDays,
    channelCount: channels.length,
    contentValid: validateContent(content).length === 0,
    maxDelayDays: AUTOMATION_MAX_DELAY_DAYS,
  };
  const nodes: AutomationFlowNode[] = [
    {
      step: "trigger",
      title: t("marketing.automation.step.trigger"),
      summary:
        audiences.data?.items.find((a) => a.id === audienceId)?.name ??
        t("console.marketing.automation.flow.notSet"),
      valid: stepIsValid("trigger", flowState),
    },
    {
      step: "wait",
      title: t("marketing.automation.step.wait"),
      summary: t("console.marketing.automation.flow.waitDays", { count: delayDays }),
      valid: stepIsValid("wait", flowState),
    },
    {
      step: "message",
      title: t("marketing.automation.step.message"),
      summary: channels.length
        ? channels.map((c) => channel(c)).join(", ")
        : t("console.marketing.automation.flow.notSet"),
      valid: stepIsValid("message", flowState),
    },
  ];

  const audienceOptions = (audiences.data?.items ?? []).map((a) => ({ id: a.id, label: a.name }));
  const picked = audiences.data?.items.find((a) => a.id === audienceId);

  return (
    <ResourceDrawer
      cancelLabel={t("marketing.common.cancel")}
      meta={existing ? <AutomationStatusChip status={existing.status} /> : undefined}
      primary={
        editable
          ? {
              label: t("marketing.automation.save"),
              onPress: () => void save(),
              isPending: create.isPending || update.isPending,
              isDisabled: !valid || pending,
            }
          : undefined
      }
      footerStart={
        // Archive is final and cancels queued messages: it sits apart and asks first.
        can.archive && !confirmArchive ? (
          <Button
            isDisabled={pending}
            variant="danger-soft"
            onPress={() => setConfirmArchive(true)}
          >
            {t("marketing.automation.archive")}
          </Button>
        ) : null
      }
      secondary={secondary}
      subtitle={t("marketing.automation.editorSubtitle")}
      title={existing ? existing.name : t("marketing.automation.new")}
    >
      <RouteOverlayForm
        className="space-y-6"
        id={formId}
        isDirty={isDirty}
        onSubmit={() => {
          if (valid && !pending && editable) void save();
        }}
      >
        {confirmArchive ? (
          <div aria-label={t("marketing.automation.archiveConfirmTitle")} role="alertdialog">
            <Notice
              kind="danger"
              actions={
                <>
                  {/* Focus moves here when the footer button that opened it goes away. */}
                  <Button
                    autoFocus
                    size="sm"
                    variant="secondary"
                    onPress={() => setConfirmArchive(false)}
                  >
                    {t("marketing.automation.keep")}
                  </Button>
                  <Button
                    isPending={setStatus.isPending}
                    size="sm"
                    variant="danger"
                    onPress={() => void switchTo("archived")}
                  >
                    {t("marketing.automation.archiveConfirmAction")}
                  </Button>
                </>
              }
            >
              {t("marketing.automation.archiveConfirm")}
            </Notice>
          </div>
        ) : null}
        {existing?.status === "paused" ? (
          <Notice kind="info">{t("marketing.automation.pausedNote")}</Notice>
        ) : null}
        {existing ? (
          <KpiStrip label={t("marketing.automation.metricsLabel")}>
            <MetricKpi label={t("marketing.automation.enrolled")} value={existing.enrolled} />
            <MetricKpi label={t("marketing.automation.waiting")} value={existing.waiting} />
            <MetricKpi
              label={t("marketing.automation.delivered")}
              value={existing.results.delivered}
            />
            <MetricKpi label={t("marketing.automation.skipped")} value={existing.results.skipped} />
          </KpiStrip>
        ) : null}

        <TextField
          isDisabled={!editable}
          isRequired
          isInvalid={!!fe.errorOf("name")}
          value={name}
          onChange={(v) => {
            setName(v);
            fe.clear("name");
          }}
        >
          <Label>{t("marketing.automation.name")}</Label>
          <Input maxLength={80} />
          <FieldError>{fe.errorOf("name")}</FieldError>
        </TextField>

        <AutomationFlow
          nodes={nodes}
          panel={
            selected === "trigger" ? (
              <>
                {audiences.isError ? (
                  <ErrorNote error={audiences.error} onRetry={() => void audiences.refetch()} />
                ) : audiences.data && audienceOptions.length === 0 ? (
                  <p className="type-small text-muted">
                    {t("marketing.automation.noAudiences")}{" "}
                    <Link className="text-link" to="/marketing/audiences/new">
                      {t("marketing.automation.createAudience")}
                    </Link>
                  </p>
                ) : (
                  <EnumCombobox
                    description={picked?.description ?? t("marketing.automation.triggerHint")}
                    isDisabled={!editable || !audiences.data}
                    isRequired
                    errorMessage={fe.errorOf("trigger")}
                    label={t("marketing.automation.trigger")}
                    options={audienceOptions}
                    value={audienceId}
                    onChange={(v) => {
                      setAudienceId(v);
                      fe.clear("trigger");
                    }}
                  />
                )}
                <p className="type-small text-muted">{t("marketing.automation.existingNote")}</p>
              </>
            ) : selected === "wait" ? (
              <NumberField
                className="max-w-xs"
                isDisabled={!editable}
                isRequired
                isInvalid={!!fe.errorOf("delayDays")}
                maxValue={AUTOMATION_MAX_DELAY_DAYS}
                minValue={0}
                value={delayDays}
                onChange={(v) => {
                  setDelayDays(Number.isNaN(v) ? 0 : Math.round(v));
                  fe.clear("delayDays");
                }}
              >
                <Label>{t("marketing.automation.wait")}</Label>
                <NumberField.Group>
                  <NumberField.DecrementButton />
                  <NumberField.Input className="w-full" />
                  <NumberField.IncrementButton />
                </NumberField.Group>
                <Description>{t("marketing.automation.waitHint")}</Description>
                <FieldError>{fe.errorOf("delayDays")}</FieldError>
              </NumberField>
            ) : (
              <>
                <CheckList<MarketingChannel>
                  isDisabled={!editable}
                  label={t("marketing.automation.channels")}
                  options={MARKETING_CHANNELS.map((c) => ({ id: c, label: channel(c) }))}
                  value={channels}
                  onChange={(v) => {
                    setChannels(v);
                    fe.clear("channels");
                  }}
                />
                <ContentEditor
                  academyName={academy}
                  channels={channels.length ? channels : MARKETING_CHANNELS}
                  fields={fields}
                  isDisabled={!editable}
                  value={content}
                  onChange={setContent}
                />
              </>
            )
          }
          selected={selected}
          onSelect={setSelected}
        />
      </RouteOverlayForm>
    </ResourceDrawer>
  );
}
