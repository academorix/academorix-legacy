/**
 * @file safeguarding-lead-drawer.tsx
 * @description "Name your safeguarding lead" / "Change the safeguarding lead" (ACA-2881, ACA-2886):
 * the approved requirements board's section C route drawer, opened from the Requirements centre's
 * safeguarding lead row at `/settings/requirements?item=safeguarding-lead` (ids only in the
 * address).
 *
 * Purpose: an owner or admin asks one staff member to be the academy's safeguarding lead and,
 * optionally, another to be the deputy who covers when the lead is away (ACA-2886); or, on a
 * finished row, asks for a new lead or deputy ("Change"), who replaces the current one only once
 * they accept; or sees the open requests (who, asked by whom, until when) and cancels one. The
 * people asked become lead or deputy only once they accept on their own page
 * (`/me/safeguarding-lead`); nothing changes before.
 * Boundary: reads and writes only through `@academorix/api/react` hooks. Who may ask
 * (`canNominate`), who may be asked (`candidates`, already only staff with in-date safeguarding
 * training) and who was left out and why (`excluded`) are the server's answers, shown as they are.
 * The person asking is never offered as a choice and never gains anything here. The rules of the
 * form are safeguarding-lead-drawer-model.ts.
 * Runtime: console (React, HeroUI v3 + the console's drawer kit).
 * Governing contract: Linear ACA-2881, ACA-2886; board requirements.html section C (C3, C6);
 * ui.md 5g.4–5g.6.
 *
 * Anatomy (ui.md 5g.5): narrow route drawer (560, standard below 1100 px, a full-height sheet on a
 * phone), head with the title, width menu and Close, one field column (the lead Picker, then the
 * optional deputy Picker), a sticky foot with Cancel then Save. Save is never disabled: with no one
 * chosen it marks the lead field (danger edge, icon and "Choose a safeguarding lead"), moves focus
 * to it, and the message clears once someone is chosen. A button that waits shows its spinner and
 * ignores presses; the toast says what happened.
 */
import {
  isApiError,
  type SafeguardingLeadNomination,
  type SafeguardingLeadState,
} from "@academorix/api";
import {
  useCancelSafeguardingLeadNomination,
  useNominateSafeguardingLead,
  useSafeguardingLead,
} from "@academorix/api/react";
import { Button } from "@heroui/react";
import { CircleInfo, Hourglass, Lock, ShieldCheck } from "@gravity-ui/icons";
import { useMemo, useRef, useState } from "react";

import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useI18n } from "@/components/i18n/i18n";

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
import {
  deputyOptions,
  drawerMode,
  EXCLUSION_KEYS,
  openRequests,
  planSave,
  replaces,
  trainingCounts,
  type DrawerMode,
  type DrawerSend,
} from "./safeguarding-lead-drawer-model";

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

/** Loading, an error with Retry, the open requests, the form, or "only an owner or admin". */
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
  const waiting = openRequests(q.data);
  if (waiting.length > 0) return <OpenRequests canCancel={q.data.canNominate} requests={waiting} />;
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
  return <NameForm state={q.data} onStale={() => void q.refetch()} />;
}

/** A candidate as a Picker option: their name, and until when their training is in date. */
function useOptions(state: SafeguardingLeadState) {
  const { t } = useI18n();
  return useMemo(() => {
    const toOption = (c: SafeguardingLeadState["candidates"][number]): PickerOption => ({
      id: c.userId,
      label: c.name,
      description: t("console.setup.requirements.lead.trainingValidTo", {
        date: formatDate(c.trainingValidTo),
      }),
    });
    return { toOption, all: state.candidates.map(toOption) };
  }, [state.candidates, t]);
}

/**
 * The form: the lead Picker (in-date training only, with how many of how many and why the rest are
 * left out), the optional deputy Picker, who stays until the new person accepts (Change), what it
 * unlocks, the audit line, Cancel and Save.
 */
function NameForm({ state, onStale }: { state: SafeguardingLeadState; onStale: () => void }) {
  const { t } = useI18n();
  const overlay = useRouteOverlay();
  const nominate = useNominateSafeguardingLead();
  const mode: DrawerMode = drawerMode(state);
  const { toOption, all } = useOptions(state);
  const [lead, setLead] = useState<string | null>(null);
  const [deputy, setDeputy] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<"lead_required" | "choose_someone" | null>(null);
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const formId = "safeguarding-lead-form";
  const busy = sending || nominate.isPending;
  const counts = trainingCounts(state);
  const nameOf = (id: string) => state.candidates.find((c) => c.userId === id)?.name ?? "";
  const deputyList = deputyOptions(state.candidates, lead).map(toOption);
  const replacedLead = mode === "change" ? replaces(state.current, "lead", lead) : null;
  const replacedDeputy = mode === "change" ? replaces(state.current, "deputy", deputy) : null;

  const focusField = () => {
    const el = field.current?.querySelector<HTMLElement>("input, button, [tabindex]");
    el?.focus();
  };

  /** The toast after every request went: who was asked, and that nothing changes until they accept. */
  const done = (sent: readonly DrawerSend[]) => {
    const leadSent = sent.find((s) => s.position === "lead");
    const deputySent = sent.find((s) => s.position === "deputy");
    const title =
      leadSent && deputySent
        ? t("console.setup.requirements.lead.sentBoth", {
            lead: nameOf(leadSent.userId),
            deputy: nameOf(deputySent.userId),
          })
        : leadSent
          ? t("console.setup.requirements.lead.sent", { name: nameOf(leadSent.userId) })
          : t("console.setup.requirements.lead.sentDeputy", {
              name: nameOf(deputySent?.userId ?? ""),
            });
    notify.success(title, {
      description: replacedLead
        ? t("console.setup.requirements.lead.sentChangeBody", { name: replacedLead })
        : t("console.setup.requirements.lead.sentBody"),
    });
    overlay.handleSuccess(BACK);
  };

  const save = async () => {
    if (busy) return;
    const plan = planSave(mode, { lead, deputy });
    if (plan.kind === "invalid") {
      setInvalid(plan.error);
      focusField();
      return;
    }
    setSending(true);
    const sent: DrawerSend[] = [];
    try {
      // The lead first, then the deputy: each is its own request with its own answer.
      for (const s of plan.sends) {
        await nominate.mutateAsync({ nomineeUserId: s.userId, position: s.position });
        sent.push(s);
      }
      done(sent);
    } catch (e) {
      notify.apiError(e);
      // The answer about who may be asked changed (someone else asked first, a rule now refuses,
      // or a first request went before a second failed): read it again.
      if (sent.length > 0 || isApiError(e, "failed_precondition") || isApiError(e, "not_found"))
        onStale();
    } finally {
      setSending(false);
    }
  };

  const title =
    mode === "change"
      ? t("console.setup.requirements.lead.changeTitle")
      : t("console.setup.requirements.lead.title");

  return (
    <ResourceDrawer
      cancelLabel={t("console.setup.requirements.lead.cancel")}
      primary={{
        label: t("console.setup.requirements.lead.save"),
        form: formId,
        isPending: busy,
      }}
      subtitle={t("console.setup.requirements.lead.kind")}
      title={title}
    >
      <RouteOverlayForm
        blockSearchParams
        className="space-y-5"
        id={formId}
        isDirty={(lead !== null || deputy !== null) && !busy}
        onSubmit={() => void save()}
      >
        {mode === "change" ? (
          <DrawerSection title={t("console.setup.requirements.lead.nowTitle")}>
            <DrawerFacts
              items={[
                {
                  label: t("console.setup.requirements.lead.field"),
                  value:
                    state.current.lead?.name ??
                    t("console.setup.requirements.lead.namedElsewhere", {
                      count: state.holderCount,
                    }),
                },
                {
                  label: t("console.setup.requirements.lead.deputyTitle"),
                  value:
                    state.current.deputy?.name ?? t("console.setup.requirements.lead.noDeputy"),
                },
              ]}
            />
          </DrawerSection>
        ) : null}
        <div ref={field}>
          <EntityCombobox
            clearable={mode === "change"}
            data-testid="lead-picker"
            description={t("console.setup.requirements.lead.hint", counts)}
            emptyLabel={t("console.setup.requirements.lead.noneToChoose")}
            errorMessage={
              invalid && !lead && !(invalid === "choose_someone" && deputy)
                ? t(
                    invalid === "lead_required"
                      ? "console.setup.requirements.lead.required"
                      : "console.setup.requirements.lead.chooseSomeone",
                  )
                : undefined
            }
            isRequired={mode === "name"}
            label={
              mode === "change"
                ? t("console.setup.requirements.lead.newLead")
                : t("console.setup.requirements.lead.field")
            }
            options={all}
            placeholder={t("console.setup.requirements.lead.placeholder")}
            value={lead}
            onChange={(id) => {
              setLead(id);
              if (id && deputy === id) setDeputy(null);
              if (id) setInvalid(null);
            }}
          />
        </div>
        {replacedLead && lead ? (
          <p className="type-caption flex items-start gap-2" data-testid="lead-stays">
            <Hourglass aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />
            <span>
              {t("console.setup.requirements.lead.staysUntil", {
                current: replacedLead,
                name: nameOf(lead),
              })}
            </span>
          </p>
        ) : null}
        <EntityCombobox
          clearable
          data-testid="deputy-picker"
          description={t("console.setup.requirements.lead.deputyHint")}
          emptyLabel={t("console.setup.requirements.lead.noneToChoose")}
          label={t("console.setup.requirements.lead.deputyField")}
          options={deputyList}
          placeholder={t("console.setup.requirements.lead.deputyPlaceholder")}
          value={deputy}
          onChange={(id) => {
            setDeputy(id);
            if (id && invalid === "choose_someone") setInvalid(null);
          }}
        />
        {replacedDeputy && deputy ? (
          <p className="type-caption flex items-start gap-2" data-testid="deputy-stays">
            <Hourglass aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />
            <span>
              {t("console.setup.requirements.lead.deputyStaysUntil", {
                current: replacedDeputy,
                name: nameOf(deputy),
              })}
            </span>
          </p>
        ) : null}
        {state.candidates.length === 0 ? (
          <Notice kind="info" title={t("console.setup.requirements.lead.noneTitle")}>
            {t("console.setup.requirements.lead.noneBody")}
          </Notice>
        ) : null}
        {state.excluded.length > 0 ? (
          <DrawerSection title={t("console.setup.requirements.lead.excludedTitle")}>
            <ul className="space-y-1" data-testid="lead-excluded">
              {state.excluded.map((x) => (
                <li key={x.userId} className="type-small flex items-start gap-2">
                  <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />
                  <span>
                    <span className="font-semibold">{x.name}</span>
                    {" · "}
                    {t.dynamic(EXCLUSION_KEYS[x.reason], x.reason)}
                  </span>
                </li>
              ))}
            </ul>
          </DrawerSection>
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

/** The academy's open requests (lead, then deputy): who was asked, by whom, until when; Cancel each. */
function OpenRequests({
  requests,
  canCancel,
}: {
  requests: readonly SafeguardingLeadNomination[];
  canCancel: boolean;
}) {
  const { t } = useI18n();
  const overlay = useRouteOverlay();
  const cancel = useCancelSafeguardingLeadNomination();
  const [cancelling, setCancelling] = useState<string | null>(null);

  const run = (request: SafeguardingLeadNomination) => {
    if (cancel.isPending) return;
    setCancelling(request.id);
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
        onSettled: () => setCancelling(null),
      },
    );
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.setup.requirements.lead.close")}
      subtitle={t("console.setup.requirements.lead.kind")}
      title={t("console.setup.requirements.lead.waitingTitle")}
    >
      <div className="space-y-6">
        {requests.map((request) => {
          const deputy = request.position === "deputy";
          return (
            <section
              key={request.id}
              aria-label={t(
                deputy
                  ? "console.setup.requirements.lead.deputyRequest"
                  : "console.setup.requirements.lead.leadRequest",
              )}
              className="space-y-3"
              data-testid={`open-${request.position}`}
            >
              <p className="type-small flex items-start gap-2" role="status">
                <Hourglass aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                <span>
                  {t(
                    deputy
                      ? "console.setup.requirements.lead.waitingDeputyBody"
                      : "console.setup.requirements.lead.waitingBody",
                    { name: request.nomineeName, date: formatDate(request.expiresAt) },
                  )}
                </span>
              </p>
              <DrawerFacts
                items={[
                  { label: t("console.setup.requirements.lead.asked"), value: request.nomineeName },
                  {
                    label: t("console.setup.requirements.lead.askedBy"),
                    value: request.nominatedByName,
                  },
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
              {canCancel ? (
                <Button
                  aria-label={t("console.setup.requirements.lead.cancelRequestOf", {
                    name: request.nomineeName,
                  })}
                  isPending={cancelling === request.id}
                  size="sm"
                  variant="danger-soft"
                  onPress={() => run(request)}
                >
                  {t("console.setup.requirements.lead.cancelRequest")}
                </Button>
              ) : null}
            </section>
          );
        })}
        <p className="type-caption flex items-start gap-2 text-muted">
          <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>{t("console.setup.requirements.lead.nothingYet")}</span>
        </p>
      </div>
    </ResourceDrawer>
  );
}
