import type {
  OperatorDpaAcceptance,
  OperatorOwner,
  OperatorPayout,
  OperatorTenantDetail,
} from "@academorix/api";
import { TagChip } from "@/components/tag-chip";
import { OpsGrid } from "@/components/ops-grid";
import { useReasonRule } from "@/components/reason-rule";
import {
  useMarkAcademyLive,
  useOperatorAcademyAiHealth,
  useOperatorTenant,
  useOperatorTenantAction,
  useOperatorTenantPayments,
  useSetAcademySuspended,
  useSupportSession,
  type OperatorTenantAction,
} from "@academorix/api/react";
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  isAcademyPlanId,
  opsCouponProblem,
} from "@academorix/domain";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  Button,
  buttonVariants,
  Description,
  Dropdown,
  FieldError,
  Input,
  Label,
  Link as HeroLink,
  Tabs,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { BillingLabel, LifecycleChip } from "@/components/academy-state";
import { DataRegionName } from "@/components/data-region";
import { AiAction } from "@/components/ai-action";
import { AiMark } from "@/components/ai-mark";
import { CountChip } from "@/components/count-chip";
import { OpsDialogFrame, OpsReasonField } from "@/components/ops-dialog";
import { Picker } from "@/components/picker";
import { ToneChip } from "@/components/tone-chip";
import { FoundingOfferSection } from "@/components/founding-offer";
import { StackingSection } from "@/components/stacking-section";
import { AcademyAddOnsSection } from "@/components/academy-add-ons";
import { ModuleFlags } from "@/components/module-flags";
import { SafeguardingLeadConfirmations } from "@/components/safeguarding-lead-confirmations";
import { TypeModules } from "@/components/type-modules";
import { ACADEMY_TABS, academyTabOf, memberCount, withAcademyTab } from "@/lib/academy-tabs";
import { canDo } from "@/lib/capabilities";
import { creditAmountMinor } from "@/lib/credit-amount";
import { liveNoticeKey, reasonOk as reasonValid, type LiveResult } from "@/lib/go-live";
import { useI18n } from "@/lib/i18n";
import { accountActions, billingOf, lifecycleOf, liveLine } from "@/lib/lifecycle";
import { timelineOf } from "@/lib/timeline";
import {
  ActionError,
  Empty,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  Section,
  StatusNote,
  Trail,
} from "@/ui";

import { CountryReview, hasCountryMismatch } from "./country-review";

/*
 * One academy (feedback #62): overview, owners (name + masked address), plan & subscription,
 * usage against the plan, Academorix Pay (with the live Stripe balance and recent payouts, read
 * on demand and recorded in the trail), the add-ons it runs (an Ops grant of the own domain,
 * ACA-2501), open support access, flag overrides and the operator trail — and the account
 * actions, each with a reason the server audits. No member or athlete
 * data: that needs a Support Grant, which this page can only REQUEST from the owners.
 *
 * Board OpsAcademy: the plan and the region sit beside the lifecycle in the header, "Change plan" is
 * a header button, and the page is six tabs (Overview, Subscription, Payments, Members, Switches,
 * Activity) whose choice lives in the address (`?tab=`, `lib/academy-tabs.ts`).
 */

type Kind =
  | "trial"
  | "plan"
  | "credit"
  | "coupon"
  | "ownerEmail"
  | "accessRequest"
  | "live"
  | "suspend"
  | "reinstate";

export function TenantDetailScreen() {
  const { t, format } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorTenant(id);
  // What this operator is offered (presentation; the server checks the roster on every write).
  const caps = useSupportSession().data?.capabilities;
  const health = useOperatorAcademyAiHealth();
  const [params, setParams] = useSearchParams();
  const tab = academyTabOf(params.get("tab"));
  const chooseTab = (next: string) =>
    setParams(new URLSearchParams(withAcademyTab(params.toString(), next)), { replace: true });
  const [open, setOpen] = useState<{ kind: Kind; owner?: OperatorOwner } | null>(null);
  // The server's answer to "Mark live" in this visit, for the notice (marked now, or live
  // already). Whether the academy is live comes from the academy itself (`tenant.live`), which
  // the mutation refetches; this only hides the button until that refetch lands.
  const [live, setLive] = useState<LiveResult | null>(null);

  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const d = q.data;
  const a = d.tenant;
  const date = (iso: string | null | undefined) => (iso ? format.date(iso) : "—");
  const planName = (p: string | null) => (isAcademyPlanId(p) ? ACADEMY_PLANS[p].name : "—");
  const ratio = (used: number | null, limit: number | null) =>
    `${used === null ? "—" : format.number(used)} / ${
      limit === null ? t("ops.detail.unlimited") : format.number(limit)
    }`;
  const lifecycle = lifecycleOf(a);
  const can = accountActions(a, d.subscription);
  const line = lifecycle === "live" ? liveLine(a, d.liveMarkedBy) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
            <Link
              className={buttonVariants({ variant: "secondary", size: "sm" })}
              to={`/tenants/${a.id}/workbench`}
            >
              {t("ops.workbench.open")}
            </Link>
            <HeroLink
              className={buttonVariants({ variant: "secondary", size: "sm" })}
              href={`/tenants/${a.id}/erasure`}
            >
              {t("ops.erasure.open")}
            </HeroLink>
            <Dropdown>
              <Button size="sm" variant="secondary">
                {t("ops.detail.moreActions")}
              </Button>
              <Dropdown.Popover placement="bottom end">
                <Dropdown.Menu
                  aria-label={t("ops.detail.moreActions")}
                  onAction={(key) => setOpen({ kind: String(key) as Kind })}
                >
                  {/* Only the actions the server would accept for this academy (lib/lifecycle.ts). */}
                  {/* "Change plan" is its own header button (board OpsAcademy). */}
                  {(["trial", "credit", "coupon", "accessRequest"] as const)
                    .filter((k) => canDo(caps, k) && (k === "accessRequest" || can[k]))
                    .map((k) => (
                      <Dropdown.Item key={k} id={k} textValue={t(`ops.detail.action.${k}`)}>
                        <Label>{t(`ops.detail.action.${k}`)}</Label>
                      </Dropdown.Item>
                    ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
            {can.plan && canDo(caps, "plan") ? (
              <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "plan" })}>
                {t("ops.detail.action.plan")}
              </Button>
            ) : null}
            {can.markLive && !live && canDo(caps, "live") ? (
              <Button size="sm" variant="primary" onPress={() => setOpen({ kind: "live" })}>
                {t("ops.detail.action.live")}
              </Button>
            ) : null}
            {!canDo(caps, "suspend") ? null : can.suspend ? (
              <Button size="sm" variant="danger-soft" onPress={() => setOpen({ kind: "suspend" })}>
                {t("ops.tenants.suspend")}
              </Button>
            ) : can.reinstate ? (
              <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "reinstate" })}>
                {t("ops.tenants.reinstate")}
              </Button>
            ) : null}
          </>
        }
        badge={
          <span className="inline-flex flex-wrap items-center gap-2">
            <LifecycleChip lifecycle={lifecycle} size="md" />
            {isAcademyPlanId(a.plan) ? <TagChip>{planName(a.plan)}</TagChip> : null}
            <TagChip>
              <DataRegionName id={a.dataRegion} />
            </TagChip>
          </span>
        }
        description={t("ops.desc.tenantDetail", { slug: a.slug })}
        title={a.name}
      />
      {live ? (
        <StatusNote
          status={live.changed ? "success" : "default"}
          title={t(liveNoticeKey(live), { name: a.name, at: format.dateTime(live.liveAt) })}
        />
      ) : null}
      {line ? (
        // Live: a statement, not an action. There is no way back to setup from ops (the backend
        // has none), so nothing is offered here.
        <div className="space-y-0.5 rounded-control border border-separator bg-surface px-3 py-2 text-sm">
          <p className="font-medium">
            {line.at
              ? t("ops.lifecycle.liveSince", { at: format.dateTime(line.at) })
              : t("ops.lifecycle.live")}
          </p>
          <p className="text-muted">
            {line.kind === "marked"
              ? t("ops.lifecycle.markedBy", {
                  name: line.by,
                  at: format.dateTime(line.markedAt),
                })
              : t("ops.lifecycle.notMarked")}
          </p>
        </div>
      ) : null}

      <Tabs selectedKey={tab} onSelectionChange={(k) => chooseTab(String(k))}>
        <Tabs.ListContainer className="overflow-x-auto">
          <Tabs.List aria-label={t("ops.detail.tabs")}>
            {ACADEMY_TABS.map((tabId) => (
              <Tabs.Tab key={tabId} id={tabId}>
                {t(`ops.detail.tab.${tabId}`)}
                {tabId === "members" ? (
                  // The count is part of the tab's name ("Members 23"), read out with it.
                  <CountChip className="ms-1" n={format.number(memberCount(d.owners, d.staff))} />
                ) : null}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>

        <Tabs.Panel className="space-y-4 pt-4" id="overview">
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={t("ops.detail.overview")}>
              <Facts
                items={[
                  { label: t("ops.tenants.col.slug"), value: <span dir="ltr">{a.slug}</span> },
                  {
                    label: t("ops.lifecycle.label"),
                    value: (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <LifecycleChip lifecycle={lifecycle} />
                        {lifecycle === "live" && a.liveAt ? (
                          <span className="text-muted">{date(a.liveAt)}</span>
                        ) : null}
                      </span>
                    ),
                  },
                  { label: t("ops.tenants.col.country"), value: a.country ?? "—" },
                  {
                    label: t("ops.tenants.col.region"),
                    value: <DataRegionName id={a.dataRegion} />,
                  },
                  { label: t("ops.tenants.col.created"), value: date(a.createdAt) },
                  { label: t("ops.detail.dpa.label"), value: <DpaAccepted dpa={d.dpa} /> },
                ]}
              />
            </Section>
            <Section
              actions={
                <AiAction
                  action={t("ops.ai.assist.health")}
                  isPending={health.isPending}
                  onPress={() => health.mutate(id)}
                />
              }
              title={t("ops.detail.usage")}
            >
              {health.data ? (
                <div
                  aria-live="polite"
                  className="mb-3 space-y-1 rounded-surface border border-separator p-3"
                >
                  <p className="flex items-center gap-2 text-xs text-muted">
                    <AiMark height={12} width={12} />
                    {t("ops.ai.assist.healthLabel")}
                  </p>
                  <p className="whitespace-pre-wrap text-sm" dir="auto">
                    {health.data.summary}
                  </p>
                </div>
              ) : null}
              <ActionError error={health.error} />
              <Facts
                items={(["athletes", "branches", "staffLogins"] as const).map((k) => ({
                  label: t(`ops.tenants.col.${k}`),
                  value: <span className="tabular-nums">{ratio(a.usage[k], a.limits[k])}</span>,
                }))}
              />
            </Section>
          </div>
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="subscription">
          <Section title={t("ops.detail.plan")}>
            <Facts
              items={[
                { label: t("ops.tenants.col.plan"), value: planName(a.plan) },
                {
                  label: t("ops.billing.label"),
                  value: <BillingLabel billing={billingOf(a, d.subscription)} />,
                },
                {
                  label: t("ops.subs.col.trialEnds"),
                  value: a.planStatus === "trialing" ? date(a.trialEndsAt) : "—",
                },
                {
                  label: t("ops.subs.col.billing"),
                  value: <code dir="ltr">{d.subscription?.billingStatus ?? "—"}</code>,
                },
                {
                  label: t("ops.subs.col.interval"),
                  value:
                    d.subscription?.interval === "month"
                      ? t("ops.subs.interval.month")
                      : d.subscription?.interval === "year"
                        ? t("ops.subs.interval.year")
                        : "—",
                },
                { label: t("ops.subs.col.renews"), value: date(d.subscription?.currentPeriodEnd) },
              ]}
            />
            {hasCountryMismatch(d.subscription) ? (
              <CountryReview name={a.name} note={d.subscription.reviewNote} tenantId={a.id} />
            ) : null}
          </Section>
          <FoundingOfferSection detail={d} />
          <StackingSection detail={d} />
          <AcademyAddOnsSection detail={d} />
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="payments">
          <Section title={t("ops.detail.pay")}>
            {d.payments?.available ? (
              <Facts
                items={[
                  {
                    label: t("ops.pay.col.connect"),
                    value: t(`ops.pay.state.${d.payments.connectState}`),
                  },
                  {
                    label: t("ops.pay.col.charges"),
                    value: d.payments.chargesEnabled ? t("ops.pay.yes") : t("ops.pay.no"),
                  },
                  {
                    label: t("ops.pay.col.payouts"),
                    value: d.payments.payoutsEnabled ? t("ops.pay.yes") : t("ops.pay.no"),
                  },
                  {
                    label: t("ops.pay.col.requirements"),
                    value: format.number(d.payments.currentlyDueCount),
                  },
                  {
                    label: t("ops.pay.col.disputes"),
                    value: format.number(d.payments.openDisputes),
                  },
                ]}
              />
            ) : (
              <p className="text-sm text-muted">{t("ops.pay.unavailable")}</p>
            )}
          </Section>
          <LiveMoney detail={d} />
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="members">
          <Section title={t("ops.detail.owners")}>
            {d.owners.length === 0 ? (
              <Empty>{t("ops.detail.noOwners")}</Empty>
            ) : (
              <ul className="divide-y divide-separator">
                {d.owners.map((o) => (
                  <li
                    key={o.userId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium">{o.name}</p>
                      <p className="text-xs text-muted" dir="ltr">
                        {o.emailMasked}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <EmailVerifiedChip verified={o.emailVerified} />
                      {o.emailVerified ? null : (
                        <Button
                          aria-label={t("ops.detail.action.ownerEmailOf", { name: o.name })}
                          size="sm"
                          variant="secondary"
                          onPress={() => setOpen({ kind: "ownerEmail", owner: o })}
                        >
                          {t("ops.detail.action.ownerEmail")}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={t("ops.detail.staff")}>
            {d.staff.length === 0 ? (
              <Empty>{t("ops.detail.noStaff")}</Empty>
            ) : (
              <ul className="divide-y divide-separator">
                {d.staff.map((m) => (
                  <li
                    key={`${m.userId}:${m.role}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium">{m.name}</p>
                      <p className="text-xs text-muted" dir="ltr">
                        {m.emailMasked}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <TagChip>{t(`ops.detail.role.${m.role}`)}</TagChip>
                      <EmailVerifiedChip verified={m.emailVerified} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <SafeguardingLeadConfirmations canAct={canDo(caps, "safeguardingLead")} tenantId={a.id} />
          <Section title={t("ops.detail.grants")}>
            {d.grants.length === 0 ? (
              <p className="text-sm text-muted">{t("ops.detail.noGrants")}</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {d.grants.map((g) => (
                  <li key={g.id}>
                    <p className="font-medium">
                      {t("ops.detail.grantBy", {
                        name: g.grantorName,
                        until: format.date(g.expiresAt),
                      })}
                    </p>
                    <p className="text-muted">{g.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="switches">
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={t("ops.detail.modules")}>
              <ModuleFlags canEdit={canDo(caps, "flags")} flags={d.flags} tenantId={d.tenant.id} />
              <p className="text-xs text-muted">{t("ops.detail.modulesHint")}</p>
            </Section>
            <Section title={t("ops.typeModules.title")}>
              <TypeModules
                canEdit={canDo(caps, "flags")}
                tenantId={d.tenant.id}
                typeModules={d.typeModules}
              />
            </Section>
            <Section title={t("ops.detail.flags")}>
              {d.flags.length === 0 ? (
                <p className="text-sm text-muted">{t("ops.detail.noFlags")}</p>
              ) : (
                <Facts
                  items={d.flags.map((f) => ({
                    label: f.key,
                    value: <code dir="ltr">{String(f.value)}</code>,
                  }))}
                />
              )}
              <p className="text-xs text-muted">{t("ops.detail.flagsHint")}</p>
            </Section>
          </div>
        </Tabs.Panel>
        <Tabs.Panel className="space-y-4 pt-4" id="activity">
          <TrailSection detail={d} />
        </Tabs.Panel>
      </Tabs>

      <ActionDialog detail={d} open={open} onClose={() => setOpen(null)} onLive={setLive} />
    </div>
  );
}

const PAYOUT_COLOR = {
  paid: "success",
  pending: "warning",
  in_transit: "warning",
  canceled: "default",
  failed: "danger",
} as const;

type PayoutRow = OperatorPayout & { rowId: string };

/*
 * The academy's live Stripe balance and recent payouts (row 20.19). Read-only: amounts, statuses
 * and dates, never a bank detail. Nothing is fetched until the operator asks, because the server
 * records every read in the operator trail; "Refresh" is another recorded read.
 */
function LiveMoney({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format } = useI18n();
  const [asked, setAsked] = useState(false);
  const notConnected =
    !!detail.payments?.available && detail.payments.connectState === "not_started";
  const q = useOperatorTenantPayments(detail.tenant.id, { enabled: asked && !notConnected });
  const m = q.data;

  const payoutStatus = (s: string) =>
    s === "paid"
      ? t("ops.pay.live.status.paid")
      : s === "pending"
        ? t("ops.pay.live.status.pending")
        : s === "in_transit"
          ? t("ops.pay.live.status.in_transit")
          : s === "canceled"
            ? t("ops.pay.live.status.canceled")
            : s === "failed"
              ? t("ops.pay.live.status.failed")
              : s;
  const money = (amountMinor: number, currency: string) => (
    <span className="tabular-nums">{format.money({ amountMinor, currency })}</span>
  );
  const columns: DataGridColumn<PayoutRow>[] = [
    {
      id: "created",
      header: t("ops.pay.live.col.created"),
      isRowHeader: true,
      cell: (p) => format.date(p.createdAt),
    },
    {
      id: "amount",
      header: t("ops.pay.live.col.amount"),
      cell: (p) => money(p.amountMinor, p.currency),
    },
    {
      id: "status",
      header: t("ops.pay.live.col.status"),
      cell: (p) => (
        <ToneChip
          label={payoutStatus(p.status)}
          tone={PAYOUT_COLOR[p.status as keyof typeof PAYOUT_COLOR] ?? "default"}
        />
      ),
    },
    {
      id: "arrival",
      header: t("ops.pay.live.col.arrival"),
      cell: (p) => format.date(p.arrivalDate),
    },
    {
      id: "ref",
      header: t("ops.pay.live.col.ref"),
      cell: (p) => <code dir="ltr">{p.ref}</code>,
    },
  ];
  const refresh = (label: string) => (
    <Button isPending={q.isFetching} size="sm" variant="secondary" onPress={() => void q.refetch()}>
      {label}
    </Button>
  );

  return (
    <Section
      actions={
        m ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">
              {t("ops.pay.live.asOf", { at: format.dateTime(m.fetchedAt) })}
            </span>
            {refresh(t("ops.health.refresh"))}
          </div>
        ) : null
      }
      title={t("ops.pay.live.title")}
    >
      {notConnected ? (
        <p className="text-sm text-muted">{t("ops.pay.live.notConnected")}</p>
      ) : !asked ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted">{t("ops.pay.live.intro")}</p>
          <Button size="sm" variant="secondary" onPress={() => setAsked(true)}>
            {t("ops.pay.live.show")}
          </Button>
        </div>
      ) : !m && q.isError ? (
        <div className="flex flex-col items-start gap-3">
          <ActionError error={q.error} />
          {refresh(t("ops.state.retry"))}
        </div>
      ) : !m ? (
        <p aria-live="polite" className="text-sm text-muted" role="status">
          {t("ops.state.loading")}
        </p>
      ) : !m.live ? (
        <p className="text-sm text-warning" role="alert">
          {m.connectState === "not_started"
            ? t("ops.pay.live.notConnected")
            : t("ops.pay.live.unreachable")}
        </p>
      ) : (
        <div className="space-y-4">
          {q.isError ? <ActionError error={q.error} /> : null}
          {m.payoutsEnabled ? null : (
            <p className="text-sm text-warning">{t("ops.pay.live.payoutsOff")}</p>
          )}
          {m.balances.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.pay.live.noBalance")}</p>
          ) : (
            <Facts
              items={m.balances.flatMap((b) => [
                {
                  label: t("ops.pay.live.available", { currency: b.currency }),
                  value: money(b.availableMinor, b.currency),
                },
                {
                  label: t("ops.pay.live.pending", { currency: b.currency }),
                  value: money(b.pendingMinor, b.currency),
                },
              ])}
            />
          )}
          <h3 className="text-sm font-medium">{t("ops.pay.live.payouts")}</h3>
          {m.payouts.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.pay.live.noPayouts")}</p>
          ) : (
            <OpsGrid<PayoutRow>
              aria-label={t("ops.pay.live.payouts")}
              columns={columns}
              contentClassName="min-w-[640px]"
              data={m.payouts.map((p, i) => ({ ...p, rowId: `${i}:${p.ref}` }))}
              getRowId={(p) => p.rowId}
            />
          )}
        </div>
      )}
    </Section>
  );
}

/** Whether a person's sign-in address is confirmed: tone, icon and word. */
function EmailVerifiedChip({ verified }: { verified: boolean }) {
  const { t } = useI18n();
  return verified ? (
    <ToneChip label={t("ops.detail.verified")} tone="success" />
  ) : (
    <ToneChip label={t("ops.detail.unverified")} tone="warning" />
  );
}

/** The academy's timeline: created, live, notes and every operator action, newest first, with a note box. */
function TrailSection({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format } = useI18n();
  const act = useOperatorTenantAction();
  const [note, setNote] = useState("");
  const add = () => {
    const body = note.trim();
    if (!body) return;
    act.mutate({ kind: "note", id: detail.tenant.id, body }, { onSuccess: () => setNote("") });
  };
  return (
    <Section title={t("ops.detail.trail")}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <TextField className="flex-1" name="note" value={note} onChange={setNote}>
          <Label>{t("ops.detail.note")}</Label>
          <TextArea maxLength={2000} rows={2} />
        </TextField>
        <Button
          isDisabled={!note.trim()}
          isPending={act.isPending}
          variant="secondary"
          onPress={add}
        >
          {t("ops.detail.addNote")}
        </Button>
      </div>
      <ActionError error={act.error} />
      <Trail
        getKey={(e) => e.id}
        items={timelineOf(detail)}
        label={t("ops.detail.trail")}
        render={(e) => (
          <>
            <p className="flex flex-wrap items-center gap-2">
              {e.kind === "action" ? (
                <ToneChip label={e.action ?? ""} tone="accent" />
              ) : (
                <TagChip>
                  {e.kind === "note"
                    ? t("ops.detail.kind.note")
                    : e.kind === "created"
                      ? t("ops.detail.kind.created")
                      : t("ops.detail.kind.live")}
                </TagChip>
              )}
              <span className="text-muted">
                {e.who
                  ? t("ops.detail.by", { name: e.who, at: format.date(e.at) })
                  : format.date(e.at)}
              </span>
            </p>
            {e.body ? <p dir="auto">{e.body}</p> : null}
          </>
        )}
      />
    </Section>
  );
}

function ActionDialog({
  detail,
  open,
  onClose,
  onLive,
}: {
  detail: OperatorTenantDetail;
  open: { kind: Kind; owner?: OperatorOwner } | null;
  onClose: () => void;
  onLive: (result: LiveResult) => void;
}) {
  const { t, format } = useI18n();
  const act = useOperatorTenantAction();
  const suspend = useSetAcademySuspended();
  const markLive = useMarkAcademyLive();
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("7");
  const [plan, setPlan] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [percent, setPercent] = useState("50");
  const [months, setMonths] = useState("3");
  const [tried, setTried] = useState(false);
  const id = detail.tenant.id;
  const currency = detail.subscription?.currency ?? null;
  const kind = open?.kind ?? null;

  const close = () => {
    setReason("");
    setDays("7");
    setPlan(null);
    setAmount("");
    setPercent("50");
    setMonths("3");
    setTried(false);
    act.reset();
    suspend.reset();
    markLive.reset();
    onClose();
  };

  const rule = useReasonRule();
  const reasonOk = reasonValid(reason, rule);
  const daysN = Number(days);
  const daysOk = Number.isInteger(daysN) && daysN >= 1 && daysN <= 90;
  const amountMinor = creditAmountMinor(amount, currency);
  const percentN = Number(percent);
  const monthsN = Number(months);
  // ACA-2135: the server's bounds (@academorix/domain OPS_COUPON_BOUNDS); it re-checks them.
  const couponOk = opsCouponProblem(percentN, monthsN) === null;
  const extraOk =
    kind === "trial"
      ? daysOk
      : kind === "plan"
        ? !!plan
        : kind === "credit"
          ? !!amountMinor
          : kind === "coupon"
            ? couponOk
            : true;

  const confirm = () => {
    setTried(true);
    if (!kind || !reasonOk || !extraOk) return;
    const r = reason.trim();
    if (kind === "suspend" || kind === "reinstate") {
      suspend.mutate({ id, suspend: kind === "suspend", reason: r }, { onSuccess: close });
      return;
    }
    if (kind === "live") {
      markLive.mutate(
        { id, reason: r },
        {
          onSuccess: (result) => {
            onLive(result);
            close();
          },
        },
      );
      return;
    }
    const input: OperatorTenantAction | null =
      kind === "trial"
        ? { kind, id, reason: r, days: daysN }
        : kind === "plan"
          ? { kind, id, reason: r, plan: plan! }
          : kind === "credit"
            ? { kind, id, reason: r, amountMinor: amountMinor! }
            : kind === "coupon"
              ? { kind, id, reason: r, percentOff: percentN, months: monthsN }
              : kind === "ownerEmail" && open?.owner
                ? { kind, id, reason: r, userId: open.owner.userId }
                : kind === "accessRequest"
                  ? { kind, id, reason: r }
                  : null;
    if (input) act.mutate(input, { onSuccess: close });
  };

  const danger = kind === "suspend";
  const title = kind
    ? t(`ops.detail.dialog.${kind}.title`, {
        name: detail.tenant.name,
        owner: open?.owner?.name ?? "",
      })
    : "";
  return (
    <OpsDialogFrame
      canConfirm={!(kind === "credit" && !currency)}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={
        kind === "credit" && amountMinor && currency
          ? // The confirm names the exact amount the request carries, read by the shared parser
            // and printed from integer minor units with its currency (O3-d, ACA-1141).
            t("ops.detail.dialog.credit.confirmAmount", {
              amount: format.money({ amountMinor, currency }),
            })
          : kind
            ? t(`ops.detail.dialog.${kind}.confirm`)
            : ""
      }
      danger={danger}
      isOpen={!!open}
      isPending={act.isPending || suspend.isPending || markLive.isPending}
      maxWidth="sm:max-w-[500px]"
      title={title}
      onClose={close}
      onConfirm={confirm}
    >
      {kind ? <p className="text-sm text-muted">{t(`ops.detail.dialog.${kind}.body`)}</p> : null}
      {kind === "trial" ? (
        <TextField
          isInvalid={tried && !daysOk}
          isRequired
          name="days"
          type="number"
          value={days}
          onChange={setDays}
        >
          <Label>{t("ops.detail.days")}</Label>
          <Input inputMode="numeric" max={90} min={1} />
          <FieldError>{t("ops.detail.daysInvalid")}</FieldError>
        </TextField>
      ) : null}
      {kind === "plan" ? (
        <Picker
          isRequired
          label={t("ops.tenants.col.plan")}
          options={ACADEMY_PLAN_IDS.map((p) => ({ id: p, label: ACADEMY_PLANS[p].name }))}
          value={plan}
          onChange={(planId) => {
            // A plan is a money change: only a listed plan id, and clearing keeps the pick.
            if (isAcademyPlanId(planId)) setPlan(planId);
          }}
        />
      ) : null}
      {kind === "credit" ? (
        currency ? (
          <TextField
            isInvalid={tried && !amountMinor}
            isRequired
            name="amount"
            value={amount}
            onChange={setAmount}
          >
            <Label>{t("ops.detail.amount", { currency })}</Label>
            <Input dir="ltr" inputMode="decimal" />
            {amountMinor ? (
              <Description>{format.money({ amountMinor, currency })}</Description>
            ) : null}
            <FieldError>{t("ops.detail.amountInvalid")}</FieldError>
          </TextField>
        ) : (
          <p className="text-sm text-warning">{t("ops.detail.noBillingCustomer")}</p>
        )
      ) : null}
      {kind === "coupon" ? (
        <div className="grid grid-cols-2 gap-3">
          <TextField
            isInvalid={tried && !couponOk}
            isRequired
            name="percentOff"
            type="number"
            value={percent}
            onChange={setPercent}
          >
            <Label>{t("ops.detail.coupon.percent")}</Label>
            <Input inputMode="numeric" max={100} min={1} />
          </TextField>
          <TextField
            isInvalid={tried && !couponOk}
            isRequired
            name="months"
            type="number"
            value={months}
            onChange={setMonths}
          >
            <Label>{t("ops.detail.coupon.months")}</Label>
            <Input inputMode="numeric" max={24} min={1} />
          </TextField>
          {tried && !couponOk ? (
            <p className="col-span-2 text-sm text-danger" role="alert">
              {t("ops.detail.coupon.invalid")}
            </p>
          ) : null}
        </div>
      ) : null}
      <OpsReasonField fullWidth invalid={tried && !reasonOk} value={reason} onChange={setReason} />
      <ActionError error={act.error ?? suspend.error ?? markLive.error} />
    </OpsDialogFrame>
  );
}

/**
 * The data processing agreement the academy accepted, read-only: the version as recorded, then when
 * and by whom. A pre-record academy (founded before acceptance was recorded) has no time or name.
 */
function DpaAccepted({ dpa }: { dpa: OperatorDpaAcceptance | null }) {
  const { t, format } = useI18n();
  if (!dpa) return <span className="text-muted">{t("ops.detail.dpa.none")}</span>;
  const at = dpa.acceptedAt ? format.dateTime(dpa.acceptedAt) : null;
  const line = dpa.preRecord
    ? t("ops.detail.dpa.preRecord")
    : at && dpa.acceptedByName
      ? t("ops.detail.dpa.acceptedBy", { at, name: dpa.acceptedByName })
      : at
        ? t("ops.detail.dpa.acceptedAt", { at })
        : null;
  return (
    <span className="inline-flex flex-col gap-0.5">
      <code dir="ltr">{dpa.version}</code>
      {line ? <span className="text-xs text-muted">{line}</span> : null}
    </span>
  );
}
