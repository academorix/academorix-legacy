/**
 * @file safeguarding-lead-drawer.tsx
 * @description "Name your safeguarding lead" (ACA-2881): the approved requirements board's section C
 * route drawer, opened from the Requirements centre's safeguarding lead row at
 * `/settings/requirements?item=safeguarding-lead` (ids only in the address).
 *
 * Purpose: an owner or admin asks one staff member to be the academy's safeguarding lead, or sees
 * the open request (who, asked by whom, until when) and cancels it. The person asked becomes the
 * lead only once they accept on their own page (`/me/safeguarding-lead`); nothing changes before.
 * Boundary: reads and writes only through `@academorix/api/react` hooks. Who may ask
 * (`canNominate`) and who may be asked (`candidates`) are the server's answers, shown as they are.
 * The person asking is never offered as a choice and never gains anything here.
 * Runtime: console (React, HeroUI v3 + the console's drawer kit).
 * Governing contract: Linear ACA-2881; board requirements.html section C (C3, C6); ui.md 5g.4–5g.6.
 *
 * Anatomy (ui.md 5g.5): narrow route drawer (560, standard below 1100 px, a full-height sheet on a
 * phone), head with the title, width menu and Close, one field column, a sticky foot with Cancel
 * then Save. Save is never disabled: with no one chosen it marks the field (danger edge, icon and
 * "Choose a safeguarding lead"), moves focus to it, and the message clears once someone is chosen.
 * A button that waits shows its spinner and ignores presses; the toast says what happened.
 */
import { isApiError, type SafeguardingLeadNomination } from "@academorix/api";
import {
  useCancelSafeguardingLeadNomination,
  useNominateSafeguardingLead,
  useSafeguardingLead,
} from "@academorix/api/react";
import { Hourglass, Lock, ShieldCheck } from "@gravity-ui/icons";
import { useRef, useState } from "react";

import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
  useRouteOverlay,
} from "../drawer";
import { formatDate } from "../format";
import { EntityCombobox, type PickerOption } from "../pickers";
import { ErrorNote, FormSkeleton } from "../ui";

/** Where the drawer returns: the Requirements page, focused on the row. */
const BACK = "/settings/requirements#safeguarding_lead";

/** The route drawer: mounted while the address carries `?item=safeguarding-lead`. */
export function SafeguardingLeadDrawer() {
  const { t } = useI18n();
  return (
    <RouteDrawer
      ariaLabel={t("console.setup.requirements.lead.title")}
      kind="named-person"
      layout="create"
      prev={BACK}
    >
      <DrawerBody />
    </RouteDrawer>
  );
}

/** Loading, an error with Retry, the open request, the form, or "only an owner or admin". */
function DrawerBody() {
  const { t } = useI18n();
  const q = useSafeguardingLead();
  const kind = t("console.setup.requirements.lead.kind");
  if (q.isPending)
    return (
      <ResourceDrawer hideCancel subtitle={kind} title={t("console.setup.requirements.lead.title")}>
        <FormSkeleton label={t("console.setup.requirements.lead.loading")} rows={3} />
      </ResourceDrawer>
    );
  if (q.isError)
    return (
      <ResourceDrawer hideCancel subtitle={kind} title={t("console.setup.requirements.lead.title")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (q.data.open) return <OpenRequest canCancel={q.data.canNominate} request={q.data.open} />;
  if (!q.data.canNominate)
    return (
      <ResourceDrawer
        cancelLabel={t("console.setup.requirements.lead.close")}
        subtitle={kind}
        title={t("console.setup.requirements.lead.title")}
      >
        <p className="type-small">{t("console.setup.requirements.lead.ownersOnly")}</p>
      </ResourceDrawer>
    );
  return (
    <NameForm
      candidates={q.data.candidates.map((c) => ({ id: c.userId, label: c.name }))}
      onStale={() => void q.refetch()}
    />
  );
}

/** The form: one Picker, what it unlocks, the audit line, Cancel and Save. */
function NameForm({
  candidates,
  onStale,
}: {
  candidates: readonly PickerOption[];
  onStale: () => void;
}) {
  const { t } = useI18n();
  const overlay = useRouteOverlay();
  const nominate = useNominateSafeguardingLead();
  const [chosen, setChosen] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const formId = "safeguarding-lead-form";
  const busy = nominate.isPending;

  const focusField = () => {
    const el = field.current?.querySelector<HTMLElement>("input, button, [tabindex]");
    el?.focus();
  };

  const save = () => {
    if (busy) return;
    if (!chosen) {
      setInvalid(true);
      focusField();
      return;
    }
    const name = candidates.find((c) => c.id === chosen)?.label ?? "";
    nominate.mutate(
      { nomineeUserId: chosen },
      {
        onSuccess: () => {
          notify.success(t("console.setup.requirements.lead.sent", { name }), {
            description: t("console.setup.requirements.lead.sentBody"),
          });
          overlay.handleSuccess(BACK);
        },
        onError: (e) => {
          notify.apiError(e);
          // The answer about who may be asked changed (someone else asked first, or a rule now
          // refuses): read it again.
          if (isApiError(e, "failed_precondition") || isApiError(e, "not_found")) onStale();
        },
      },
    );
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.setup.requirements.lead.cancel")}
      primary={{
        label: t("console.setup.requirements.lead.save"),
        form: formId,
        isPending: busy,
      }}
      subtitle={t("console.setup.requirements.lead.kind")}
      title={t("console.setup.requirements.lead.title")}
    >
      <RouteOverlayForm
        blockSearchParams
        className="space-y-5"
        id={formId}
        isDirty={chosen !== null && !busy}
        onSubmit={save}
      >
        <div ref={field}>
          <EntityCombobox
            clearable={false}
            data-testid="lead-picker"
            description={t("console.setup.requirements.lead.hint")}
            emptyLabel={t("console.setup.requirements.lead.noneToChoose")}
            errorMessage={
              invalid && !chosen ? t("console.setup.requirements.lead.required") : undefined
            }
            isRequired
            label={t("console.setup.requirements.lead.field")}
            options={candidates}
            placeholder={t("console.setup.requirements.lead.placeholder")}
            value={chosen}
            onChange={(id) => {
              setChosen(id);
              if (id) setInvalid(false);
            }}
          />
        </div>
        {candidates.length === 0 ? (
          <Notice kind="info" title={t("console.setup.requirements.lead.noneTitle")}>
            {t("console.setup.requirements.lead.noneBody")}
          </Notice>
        ) : null}
        <DrawerSection title={t("console.setup.requirements.lead.unlocksTitle")}>
          <p className="type-small">
            {t.dynamic("console.setup.requirements.centre.unlocks.safeguarding_lead", "")}
          </p>
        </DrawerSection>
        <p className="type-caption flex items-start gap-2 text-muted">
          <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>{t("console.setup.requirements.lead.audit")}</span>
        </p>
      </RouteOverlayForm>
    </ResourceDrawer>
  );
}

/** The academy's open request: who was asked, by whom, until when; Cancel the request. */
function OpenRequest({
  request,
  canCancel,
}: {
  request: SafeguardingLeadNomination;
  canCancel: boolean;
}) {
  const { t } = useI18n();
  const overlay = useRouteOverlay();
  const cancel = useCancelSafeguardingLeadNomination();
  const busy = cancel.isPending;

  const run = () => {
    if (busy) return;
    cancel.mutate(
      { nominationId: request.id },
      {
        onSuccess: () => {
          notify.success(
            t("console.setup.requirements.lead.cancelled", { name: request.nomineeName }),
          );
          overlay.handleSuccess(BACK);
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.setup.requirements.lead.close")}
      secondary={
        canCancel
          ? [
              {
                label: t("console.setup.requirements.lead.cancelRequest"),
                variant: "danger-soft",
                onPress: run,
                isPending: busy,
              },
            ]
          : undefined
      }
      subtitle={t("console.setup.requirements.lead.kind")}
      title={t("console.setup.requirements.lead.waitingTitle")}
    >
      <div className="space-y-5">
        <p className="type-small flex items-start gap-2" role="status">
          <Hourglass aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          <span>
            {t("console.setup.requirements.lead.waitingBody", {
              name: request.nomineeName,
              date: formatDate(request.expiresAt),
            })}
          </span>
        </p>
        <DrawerFacts
          items={[
            { label: t("console.setup.requirements.lead.asked"), value: request.nomineeName },
            { label: t("console.setup.requirements.lead.askedBy"), value: request.nominatedByName },
            {
              label: t("console.setup.requirements.lead.askedOn"),
              value: formatDate(request.createdAt),
            },
            {
              label: t("console.setup.requirements.lead.endsOn"),
              value: formatDate(request.expiresAt),
            },
          ]}
        />
        <p className="type-caption flex items-start gap-2 text-muted">
          <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>{t("console.setup.requirements.lead.nothingYet")}</span>
        </p>
      </div>
    </ResourceDrawer>
  );
}
